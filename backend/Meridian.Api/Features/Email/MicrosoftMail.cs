using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using MimeKit;

namespace Meridian.Api.Features.Email;

/// <summary>
/// Microsoft 365 (work and school) and personal Outlook / Hotmail accounts: sends with Microsoft
/// Graph. Microsoft no longer accepts passwords for sending from personal accounts.
/// </summary>
public sealed class MicrosoftMailClient(
    HttpClient http,
    IOptions<MicrosoftMailOptions> options,
    IDataProtectionProvider protection,
    ILogger<MicrosoftMailClient> logger) : OAuthMailClient(http, options.Value, protection, logger)
{
    public const string Scope = "https://graph.microsoft.com/Mail.Send";

    // "common": work, school and personal accounts
    private const string Authority = "https://login.microsoftonline.com/common/oauth2/v2.0";
    private const string Scopes = $"openid offline_access https://graph.microsoft.com/User.Read {Scope}";

    public override string Id => "microsoft";
    public override string Host => "graph.microsoft.com";
    protected override string Name => "Microsoft";
    protected override string TokenUrl => $"{Authority}/token";
    protected override string SendScope => Scope;

    protected override string ConsentUrl(string state, string? emailHint) =>
        QueryHelpers.AddQueryString($"{Authority}/authorize", new Dictionary<string, string?>
        {
            ["client_id"] = Settings.ClientId,
            ["redirect_uri"] = Settings.RedirectUrl,
            ["response_type"] = "code",
            ["response_mode"] = "query",
            ["scope"] = Scopes,
            // Always ask which account: a browser is often signed in to another one. (A hint would skip the question.)
            ["prompt"] = "select_account",
            ["state"] = state,
        });

    /// <summary>The mailbox's own address: a work account's sign-in name can differ from it.</summary>
    protected override async Task<string?> EmailAsync(JsonDocument token, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Text(token.RootElement, "access_token"));
        using var response = await CallAsync(request, ct);
        if (!response.IsSuccessStatusCode) return null;
        using var me = ParseOrFail(await response.Content.ReadAsStringAsync(ct));
        return Text(me.RootElement, "mail") ?? Text(me.RootElement, "userPrincipalName");
    }

    protected override HttpRequestMessage SendRequest(byte[] mime) => SendRequest("me", mime);

    // Graph takes a ready-made message as Base64 text, and keeps a copy in Sent Items.
    private static HttpRequestMessage SendRequest(string mailbox, byte[] mime) =>
        new(HttpMethod.Post, $"https://graph.microsoft.com/v1.0/{mailbox}/sendMail")
        {
            Content = new StringContent(Convert.ToBase64String(mime), Encoding.ASCII, "text/plain"),
        };

    /// <summary>True when the company's Microsoft 365 is set up (see <see cref="MicrosoftMailOptions.CompanyTenantId"/>).</summary>
    public bool CompanyAvailable => options.Value.CompanyConfigured;

    private const string CompanyNotRight = "Sending through your company's Microsoft 365 isn't set up correctly. Ask your administrator to check it.";

    /// <summary>
    /// Sends from a company mailbox with the company's one-time approval. The approval covers every
    /// mailbox, so <paramref name="mailbox"/> must come from the user's profile (set by an Admin or
    /// CEO), never from the request or from anything the user can write.
    /// </summary>
    public async Task SendAsCompanyAsync(string mailbox, MimeMessage message, CancellationToken ct)
    {
        if (!CompanyAvailable) throw new EmailProblemException(503, CompanyNotRight);
        var tokenUrl = $"https://login.microsoftonline.com/{Uri.EscapeDataString(options.Value.CompanyTenantId!.Trim())}/oauth2/v2.0/token";
        using var token = await TokenAsync(new()
        {
            ["grant_type"] = "client_credentials",
            ["scope"] = "https://graph.microsoft.com/.default",
        }, CompanyNotRight, ct, (tokenUrl, CompanyNotRight));
        await DeliverAsync(token, message, mime => SendRequest($"users/{Uri.EscapeDataString(mailbox)}", mime), (status, reason) => CompanyRefused(mailbox, status, reason), ct);
    }

    private EmailProblemException CompanyRefused(string mailbox, HttpStatusCode status, string reason) => status switch
    {
        HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden =>
            new(503, $"Your company's Microsoft 365 hasn't allowed the CRM to send from {mailbox}. Ask your administrator to approve it."),
        HttpStatusCode.NotFound =>
            new(400, $"{mailbox} isn't a mailbox in your company's Microsoft 365. Ask an Admin or CEO to check your company email in Users."),
        _ => Refused(status, reason),
    };

    protected override EmailProblemException Refused(HttpStatusCode status, string reason) => status switch
    {
        _ when reason is "MailboxNotEnabledForRESTAPI" or "MailboxNotSupportedForRESTAPI" or "ErrorMailboxNotFound" =>
            new(400, "That Microsoft account has no Outlook mailbox. Connect the account you read your email with."),
        HttpStatusCode.TooManyRequests => new(429, "Outlook's sending limit is reached. Please try again later."),
        _ when reason is "ErrorExceededMessageLimit" or "ErrorMessageSubmissionBlocked" or "ErrorAccountSuspend" =>
            new(429, "Outlook has blocked or limited sending from your account. Sign in to Outlook to check it, then try again."),
        HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => new(409, ConnectAgain),
        HttpStatusCode.BadRequest => new(400, "Outlook refused the message. Check the recipients' addresses."),
        _ => new(502, "Outlook couldn't send the message. Please try again."),
    };
}
