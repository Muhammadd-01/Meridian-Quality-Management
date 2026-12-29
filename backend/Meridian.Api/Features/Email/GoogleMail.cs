using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;

namespace Meridian.Api.Features.Email;

/// <summary>Gmail and Google Workspace: sends with the Gmail API.</summary>
public sealed class GoogleMailClient(
    HttpClient http,
    IOptions<GoogleMailOptions> options,
    IDataProtectionProvider protection,
    ILogger<GoogleMailClient> logger) : OAuthMailClient(http, options.Value, protection, logger)
{
    public const string Scope = "https://www.googleapis.com/auth/gmail.send";

    public override string Id => "google";
    public override string Host => "gmail.googleapis.com";
    protected override string Name => "Google";
    protected override string TokenUrl => "https://oauth2.googleapis.com/token";
    protected override string SendScope => Scope;

    protected override string ConsentUrl(string state, string? emailHint)
    {
        var query = new Dictionary<string, string?>
        {
            ["client_id"] = Settings.ClientId,
            ["redirect_uri"] = Settings.RedirectUrl,
            ["response_type"] = "code",
            ["scope"] = $"openid email {Scope}",
            ["access_type"] = "offline", // a refresh token, so users connect only once
            ["prompt"] = "consent",      // Google leaves the refresh token out of repeat sign-ins otherwise
            ["state"] = state,
        };
        if (!string.IsNullOrWhiteSpace(emailHint)) query["login_hint"] = emailHint;
        return QueryHelpers.AddQueryString("https://accounts.google.com/o/oauth2/v2/auth", query);
    }

    /// <summary>From the ID token. It comes straight from Google over HTTPS, so its signature needs no second check.</summary>
    protected override Task<string?> EmailAsync(JsonDocument token, CancellationToken ct)
    {
        var parts = Text(token.RootElement, "id_token")?.Split('.');
        if (parts is not { Length: 3 }) return Task.FromResult<string?>(null);
        try
        {
            using var payload = JsonDocument.Parse(WebEncoders.Base64UrlDecode(parts[1]));
            return Task.FromResult(Text(payload.RootElement, "email"));
        }
        catch (Exception e) when (e is FormatException or JsonException)
        {
            return Task.FromResult<string?>(null);
        }
    }

    protected override HttpRequestMessage SendRequest(byte[] mime) =>
        new(HttpMethod.Post, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
        {
            Content = JsonContent.Create(new { raw = WebEncoders.Base64UrlEncode(mime) }),
        };

    protected override EmailProblemException Refused(HttpStatusCode status, string reason) => status switch
    {
        HttpStatusCode.Forbidden when reason is "SERVICE_DISABLED" or "accessNotConfigured" =>
            new(503, "The Gmail API isn't turned on for the CRM's Google project. Ask your administrator to enable it."),
        HttpStatusCode.TooManyRequests => new(429, "Gmail's sending limit is reached. Please try again later."),
        HttpStatusCode.Forbidden when reason.Contains("LimitExceeded", StringComparison.OrdinalIgnoreCase) || reason == "RATE_LIMIT_EXCEEDED" =>
            new(429, "Gmail's sending limit is reached. Please try again later."),
        HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => new(409, ConnectAgain),
        HttpStatusCode.BadRequest => new(400, "Gmail refused the message. Check the recipients' addresses."),
        _ => new(502, "Gmail couldn't send the message. Please try again."),
    };

    /// <summary>Best effort: the user can also withdraw it in their Google account.</summary>
    public override async Task RevokeAsync(string refreshToken, CancellationToken ct)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://oauth2.googleapis.com/revoke")
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["token"] = refreshToken }),
            };
            using var response = await CallAsync(request, ct);
        }
        catch (EmailProblemException)
        {
            Logger.LogWarning("Google could not be reached to withdraw a permission");
        }
    }
}
