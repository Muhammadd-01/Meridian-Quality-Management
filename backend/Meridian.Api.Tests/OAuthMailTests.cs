using System.Net;
using System.Text;
using System.Text.Json;
using Meridian.Api.Features.Email;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Meridian.Api.Tests;

/// <summary>"Connect with Google / Microsoft", against stand-ins for them (no real requests).</summary>
public class OAuthMailTests
{
    private static readonly Guid Sarah = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid Hassan = Guid.Parse("22222222-2222-2222-2222-222222222222");

    private sealed class FakeProvider(params (HttpStatusCode Status, string Body)[] answers) : HttpMessageHandler
    {
        public List<(string Url, string Body, string? Bearer)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var (status, body) = answers[Requests.Count];
            Requests.Add((request.RequestUri!.ToString(), request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct), request.Headers.Authorization?.Parameter));
            return new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }

    private static GoogleMailClient Client(HttpMessageHandler handler, bool configured = true) => new(
        new HttpClient(handler),
        Options.Create(configured
            ? new GoogleMailOptions { ClientId = "client-1", ClientSecret = "secret-1", RedirectUrl = "http://localhost:5173/email/google" }
            : new GoogleMailOptions { RedirectUrl = "http://localhost:5173/email/google" }),
        new EphemeralDataProtectionProvider(),
        NullLogger<GoogleMailClient>.Instance);

    private static Dictionary<string, Microsoft.Extensions.Primitives.StringValues> Query(string url) => QueryHelpers.ParseQuery(new Uri(url).Query);

    private static string TokenAnswer(string scope = $"openid email {GoogleMailClient.Scope}", string? refresh = "refresh-1")
    {
        var payload = WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes("""{"email":"Sarah@Gmail.com"}"""));
        return JsonSerializer.Serialize(new { access_token = "access-1", refresh_token = refresh, scope, id_token = $"h.{payload}.s" });
    }

    private static readonly EmailAccount Account = new() { DisplayName = "Sarah", Email = "sarah@gmail.com", Provider = "google" };
    private static MimeKit.MimeMessage Message() => EmailAccountService.BuildMessage(Account,
        new SendEmailRequest { To = ["client@company.test"], Cc = ["boss@company.test"], Subject = "Quotation – عرض", Body = "Dear client,\n<b>hello</b>" });

    [Fact]
    public void The_consent_page_asks_only_to_send_email()
    {
        var q = Query(Client(new FakeProvider()).ConsentUrl(Sarah, "sarah@gmail.com"));
        Assert.Equal("openid email https://www.googleapis.com/auth/gmail.send", q["scope"]);
        Assert.Equal("offline", q["access_type"]);
        Assert.Equal("sarah@gmail.com", q["login_hint"]);
        Assert.Equal("http://localhost:5173/email/google", q["redirect_uri"]);
        Assert.DoesNotContain("secret-1", string.Join(' ', q.Values));
    }

    [Fact]
    public async Task Connecting_returns_the_address_and_refresh_token()
    {
        var google = new FakeProvider((HttpStatusCode.OK, TokenAnswer()));
        var client = Client(google);
        var state = Query(client.ConsentUrl(Sarah, null))["state"].ToString();
        var grant = await client.ConnectAsync(Sarah, new ConnectOAuthRequest { Code = "code-1", State = state }, default);
        Assert.Equal(new OAuthGrant("sarah@gmail.com", "refresh-1"), grant);
        Assert.Contains("code=code-1", google.Requests.Single().Body);
    }

    [Fact]
    public async Task Another_users_or_a_forged_sign_in_is_refused_before_google_is_called()
    {
        var google = new FakeProvider();
        var client = Client(google);
        var state = Query(client.ConsentUrl(Sarah, null))["state"].ToString();
        foreach (var (user, s) in new[] { (Hassan, state), (Sarah, "forged") })
        {
            var e = await Assert.ThrowsAsync<EmailProblemException>(() => client.ConnectAsync(user, new ConnectOAuthRequest { Code = "c", State = s }, default));
            Assert.Equal(400, e.Status);
        }
        Assert.Empty(google.Requests);
    }

    [Fact]
    public async Task Connecting_without_the_send_permission_is_refused()
    {
        var client = Client(new FakeProvider((HttpStatusCode.OK, TokenAnswer(scope: "openid email"))));
        var state = Query(client.ConsentUrl(Sarah, null))["state"].ToString();
        var e = await Assert.ThrowsAsync<EmailProblemException>(() => client.ConnectAsync(Sarah, new ConnectOAuthRequest { Code = "c", State = state }, default));
        Assert.Contains("permission", e.Message);
    }

    [Fact]
    public async Task Emails_go_out_through_gmail_from_the_users_address()
    {
        var google = new FakeProvider((HttpStatusCode.OK, TokenAnswer(refresh: null)), (HttpStatusCode.OK, """{"id":"m1"}"""));
        await Client(google).SendAsync("refresh-1", Message(), default);

        Assert.Contains("refresh_token=refresh-1", google.Requests[0].Body);
        var (url, body, bearer) = google.Requests[1];
        Assert.Equal("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", url);
        Assert.Equal("access-1", bearer);
        using var raw = new MemoryStream(WebEncoders.Base64UrlDecode(JsonDocument.Parse(body).RootElement.GetProperty("raw").GetString()!));
        var sent = MimeKit.MimeMessage.Load(raw);
        Assert.Equal("sarah@gmail.com", sent.From.Mailboxes.Single().Address);
        Assert.Equal("client@company.test", sent.To.Mailboxes.Single().Address);
        Assert.Equal("boss@company.test", sent.Cc.Mailboxes.Single().Address);
        Assert.Equal("Quotation – عرض", sent.Subject);
        Assert.Contains("&lt;b&gt;", sent.HtmlBody); // typed text is never treated as HTML
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, """{"error":"invalid_grant"}""", 409)]   // permission withdrawn: connect again
    [InlineData(HttpStatusCode.Unauthorized, """{"error":"invalid_client"}""", 503)] // wrong company setup
    [InlineData(HttpStatusCode.InternalServerError, "<html>", 502)]
    public async Task Token_problems_are_explained(HttpStatusCode status, string body, int expected)
    {
        var e = await Assert.ThrowsAsync<EmailProblemException>(() => Client(new FakeProvider((status, body))).SendAsync("r", Message(), default));
        Assert.Equal(expected, e.Status);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, """{"error":{"errors":[{"reason":"accessNotConfigured"}]}}""", 503)]
    [InlineData(HttpStatusCode.Forbidden, """{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}""", 429)]
    [InlineData(HttpStatusCode.Forbidden, """{"error":{"errors":[{"reason":"insufficientPermissions"}]}}""", 409)]
    [InlineData(HttpStatusCode.TooManyRequests, "{}", 429)]
    [InlineData(HttpStatusCode.BadRequest, "{}", 400)]
    public async Task Gmail_refusals_are_explained(HttpStatusCode status, string body, int expected)
    {
        var google = new FakeProvider((HttpStatusCode.OK, TokenAnswer()), (status, body));
        var e = await Assert.ThrowsAsync<EmailProblemException>(() => Client(google).SendAsync("r", Message(), default));
        Assert.Equal(expected, e.Status);
    }

    [Fact]
    public void Without_the_company_setup_it_is_not_offered()
    {
        var client = Client(new FakeProvider(), configured: false);
        Assert.False(client.Available);
        Assert.Equal(503, Assert.Throws<EmailProblemException>(() => client.ConsentUrl(Sarah, null)).Status);
    }

    // --- Microsoft ---------------------------------------------------------

    private static MicrosoftMailClient Outlook(HttpMessageHandler handler, IDataProtectionProvider? keys = null) => new(
        new HttpClient(handler),
        Options.Create(new MicrosoftMailOptions { ClientId = "client-2", ClientSecret = "secret-2", RedirectUrl = "http://localhost:5173/email/microsoft" }),
        keys ?? new EphemeralDataProtectionProvider(),
        NullLogger<MicrosoftMailClient>.Instance);

    private static string MicrosoftToken(string scope = "https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send", string refresh = "refresh-2") =>
        JsonSerializer.Serialize(new { access_token = "access-2", refresh_token = refresh, scope });

    [Fact]
    public void Microsoft_consent_asks_only_to_send_and_which_account()
    {
        var url = Outlook(new FakeProvider()).ConsentUrl(Sarah, "sarah@gmail.com");
        Assert.StartsWith("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?", url);
        var q = Query(url);
        Assert.Equal("openid offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send", q["scope"]);
        Assert.Equal("select_account", q["prompt"]);
        Assert.False(q.ContainsKey("login_hint"));
        Assert.DoesNotContain("secret-2", url);
    }

    [Theory]
    [InlineData("https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send", """{"mail":"Sarah@Company.test","userPrincipalName":"s1@tenant.test"}""", "sarah@company.test")]
    [InlineData("User.Read Mail.Send", """{"mail":null,"userPrincipalName":"sarah@outlook.test"}""", "sarah@outlook.test")] // short scope names, no "mail"
    public async Task Connecting_microsoft_uses_the_mailbox_address(string scope, string me, string expected)
    {
        var ms = new FakeProvider((HttpStatusCode.OK, MicrosoftToken(scope)), (HttpStatusCode.OK, me));
        var client = Outlook(ms);
        var state = Query(client.ConsentUrl(Sarah, null))["state"].ToString();
        Assert.Equal(new OAuthGrant(expected, "refresh-2"), await client.ConnectAsync(Sarah, new ConnectOAuthRequest { Code = "c", State = state }, default));
        Assert.Equal("access-2", ms.Requests[1].Bearer);
    }

    [Fact]
    public async Task Connecting_microsoft_without_the_send_permission_is_refused()
    {
        var client = Outlook(new FakeProvider((HttpStatusCode.OK, MicrosoftToken("https://graph.microsoft.com/User.Read"))));
        var state = Query(client.ConsentUrl(Sarah, null))["state"].ToString();
        var e = await Assert.ThrowsAsync<EmailProblemException>(() => client.ConnectAsync(Sarah, new ConnectOAuthRequest { Code = "c", State = state }, default));
        Assert.Contains("permission", e.Message);
    }

    [Fact]
    public async Task A_google_sign_in_cannot_finish_as_microsoft()
    {
        var keys = new EphemeralDataProtectionProvider();
        var google = new GoogleMailClient(new HttpClient(new FakeProvider()),
            Options.Create(new GoogleMailOptions { ClientId = "c", ClientSecret = "s", RedirectUrl = "http://localhost/x" }), keys, NullLogger<GoogleMailClient>.Instance);
        var state = Query(google.ConsentUrl(Sarah, null))["state"].ToString();
        var e = await Assert.ThrowsAsync<EmailProblemException>(() =>
            Outlook(new FakeProvider(), keys).ConnectAsync(Sarah, new ConnectOAuthRequest { Code = "c", State = state }, default));
        Assert.Equal(400, e.Status);
    }

    [Fact]
    public async Task Microsoft_sends_the_whole_message_and_hands_back_the_new_token()
    {
        var ms = new FakeProvider((HttpStatusCode.OK, MicrosoftToken(refresh: "refresh-3")), (HttpStatusCode.Accepted, ""));
        Assert.Equal("refresh-3", await Outlook(ms).SendAsync("refresh-2", Message(), default));
        var (url, body, bearer) = ms.Requests[1];
        Assert.Equal("https://graph.microsoft.com/v1.0/me/sendMail", url);
        Assert.Equal("access-2", bearer);
        using var raw = new MemoryStream(Convert.FromBase64String(body));
        var sent = MimeKit.MimeMessage.Load(raw);
        Assert.Equal("client@company.test", sent.To.Mailboxes.Single().Address);
        Assert.Equal("Quotation – عرض", sent.Subject);
    }

    [Fact]
    public async Task Google_keeps_its_token_when_it_sends_no_new_one() =>
        Assert.Equal("refresh-1", await Client(new FakeProvider((HttpStatusCode.OK, TokenAnswer(refresh: null)), (HttpStatusCode.OK, "{}"))).SendAsync("refresh-1", Message(), default));

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, """{"error":{"code":"ErrorAccessDenied"}}""", 409)]
    [InlineData(HttpStatusCode.NotFound, """{"error":{"code":"MailboxNotEnabledForRESTAPI"}}""", 400)]
    [InlineData(HttpStatusCode.TooManyRequests, """{"error":{"code":"ApplicationThrottled"}}""", 429)]
    [InlineData(HttpStatusCode.ServiceUnavailable, "", 502)]
    public async Task Microsoft_refusals_are_explained(HttpStatusCode status, string body, int expected)
    {
        var ms = new FakeProvider((HttpStatusCode.OK, MicrosoftToken()), (status, body));
        Assert.Equal(expected, (await Assert.ThrowsAsync<EmailProblemException>(() => Outlook(ms).SendAsync("r", Message(), default))).Status);
    }

    // --- Company Microsoft 365, approved once ------------------------------

    private static MicrosoftMailClient Company(HttpMessageHandler handler, string? tenant = "tenant-1") => new(
        new HttpClient(handler),
        Options.Create(new MicrosoftMailOptions { ClientId = "client-2", ClientSecret = "secret-2", CompanyTenantId = tenant }),
        new EphemeralDataProtectionProvider(), NullLogger<MicrosoftMailClient>.Instance);

    private const string AppToken = """{"access_token":"app-token","expires_in":3599}""";

    private static EmailAccountService Service(MicrosoftMailClient company) =>
        new(null!, null!, company, new EphemeralDataProtectionProvider(), NullLogger<EmailAccountService>.Instance);

    private static Meridian.Api.Features.Users.Profile Person(string companyEmail, bool active = true) =>
        new() { Id = Sarah, FullName = "Sarah Khan", Email = "sarah@gmail.com", CompanyEmail = companyEmail, IsActive = active };

    [Fact]
    public async Task Company_mail_goes_out_from_the_users_own_mailbox_without_connecting()
    {
        var ms = new FakeProvider((HttpStatusCode.OK, AppToken), (HttpStatusCode.Accepted, ""));
        var service = Service(Company(ms));
        var account = service.CompanyAccount(Person("sarah@meridian.test"))!;
        await service.SendAsCompanyAsync(account, new SendEmailRequest { To = ["client@company.test"], Subject = "Hello", Body = "Hi" }, default);

        Assert.Equal("https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token", ms.Requests[0].Url);
        Assert.Contains("grant_type=client_credentials", ms.Requests[0].Body);
        Assert.Contains("scope=https%3A%2F%2Fgraph.microsoft.com%2F.default", ms.Requests[0].Body);
        var (url, body, bearer) = ms.Requests[1];
        Assert.Equal("https://graph.microsoft.com/v1.0/users/sarah%40meridian.test/sendMail", url.Replace("sarah@", "sarah%40"));
        Assert.Equal("app-token", bearer);
        using var raw = new MemoryStream(Convert.FromBase64String(body));
        var from = MimeKit.MimeMessage.Load(raw).From.Mailboxes.Single();
        Assert.Equal(("Sarah Khan", "sarah@meridian.test"), (from.Name, from.Address));
    }

    [Fact]
    public void Company_mail_needs_the_setup_an_address_and_an_active_account()
    {
        Assert.Null(Service(Company(new FakeProvider(), tenant: null)).CompanyAccount(Person("sarah@meridian.test")));
        var ready = Service(Company(new FakeProvider()));
        Assert.Null(ready.CompanyAccount(Person("")));
        Assert.Null(ready.CompanyAccount(Person("sarah@meridian.test", active: false)));
        Assert.Null(ready.CompanyAccount(null));
    }

    [Fact]
    public async Task A_row_the_user_wrote_themself_never_uses_the_company_approval()
    {
        // email_accounts is the user's own table: calling the row "company" must not reach Microsoft.
        var ms = new FakeProvider();
        var forged = new EmailAccount { UserId = Sarah, Email = "ceo@meridian.test", Provider = "company", PasswordEncrypted = "x" };
        await Assert.ThrowsAsync<EmailProblemException>(() =>
            Service(Company(ms)).SendAsync(forged, new SendEmailRequest { To = ["a@b.test"], Subject = "s", Body = "b" }, default));
        Assert.Empty(ms.Requests);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, "ErrorAccessDenied", 503, "administrator")]
    [InlineData(HttpStatusCode.NotFound, "ErrorInvalidUser", 400, "isn't a mailbox")]
    [InlineData(HttpStatusCode.NotFound, "MailboxNotEnabledForRESTAPI", 400, "isn't a mailbox")]
    [InlineData(HttpStatusCode.TooManyRequests, "ApplicationThrottled", 429, "limit")]
    public async Task Company_refusals_are_explained(HttpStatusCode status, string code, int expected, string words)
    {
        var ms = new FakeProvider((HttpStatusCode.OK, AppToken), (status, "{\"error\":{\"code\":\"" + code + "\"}}"));
        var e = await Assert.ThrowsAsync<EmailProblemException>(() => Company(ms).SendAsCompanyAsync("sarah@meridian.test", Message(), default));
        Assert.Equal(expected, e.Status);
        Assert.Contains(words, e.Message);
    }

    [Theory]
    [InlineData("invalid_client")] // wrong or expired secret
    [InlineData("invalid_request")] // unknown tenant
    public async Task A_wrong_company_setup_points_to_the_administrator(string error)
    {
        var ms = new FakeProvider((HttpStatusCode.BadRequest, $$"""{"error":"{{error}}"}"""));
        var e = await Assert.ThrowsAsync<EmailProblemException>(() => Company(ms).SendAsCompanyAsync("sarah@meridian.test", Message(), default));
        Assert.Equal(503, e.Status);
        Assert.Contains("administrator", e.Message);
    }

    [Theory]
    [InlineData("sarah@meridian.test", true)]
    [InlineData("", true)] // clears it
    [InlineData("sarah", false)]
    [InlineData("a@b.test/../x", false)]
    public void Company_email_must_look_like_an_address(string value, bool ok)
    {
        var request = new Meridian.Api.Features.Users.UpdateUserRequest { CompanyEmail = value };
        var context = new System.ComponentModel.DataAnnotations.ValidationContext(request);
        Assert.Equal(ok, System.ComponentModel.DataAnnotations.Validator.TryValidateObject(request, context, null, validateAllProperties: true));
    }

    // --- Who hosts an address ----------------------------------------------

    [Theory]
    [InlineData("1 aspmx.l.google.com.", "google")]
    [InlineData("1 smtp.google.com.", "google")]
    [InlineData("0 company-com.mail.protection.outlook.com.", "microsoft")]
    [InlineData("0 company-com.k-v1.mx.microsoft.", "microsoft")]
    [InlineData("10 eur.olc.protection.outlook.com.", "microsoft")]
    [InlineData("10 europe.mta.mail.yahoo.com.", "yahoo")]
    [InlineData("10 mx-aol.mail.gm0.yahoodns.net.", null)]
    [InlineData("10 mx.zoho.com.", "zoho")]
    [InlineData("10 mx.zoho.eu.", null)]
    [InlineData("10 mail.company.com.", null)]
    [InlineData("10 aspmx.l.google.com.evil.example.", null)]
    [InlineData(null, null)]
    public void Mail_servers_tell_who_hosts_the_address(string? record, string? host) => Assert.Equal(host, MailHostLookup.HostOf(record));

    [Fact]
    public async Task Only_the_domain_is_looked_up_and_failures_are_harmless()
    {
        var dns = new FakeProvider((HttpStatusCode.OK, """{"Status":0,"Answer":[{"data":"5 aspmx.l.google.com."}]}"""), (HttpStatusCode.OK, """{"Status":3}"""), (HttpStatusCode.BadGateway, ""));
        var lookup = new MailHostLookup(new HttpClient(dns), NullLogger<MailHostLookup>.Instance);
        Assert.Equal("google", await lookup.FindAsync("sarah@company.test", default));
        Assert.DoesNotContain("sarah", dns.Requests[0].Url);
        Assert.Null(await lookup.FindAsync("a@nowhere.test", default));
        Assert.Null(await lookup.FindAsync("a@down.test", default));
        Assert.Null(await lookup.FindAsync("a@127.0.0.1", default)); // not a domain: no request
        Assert.Equal(3, dns.Requests.Count);
    }
}
