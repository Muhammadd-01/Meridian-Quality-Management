using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using MimeKit;

namespace Meridian.Api.Features.Email;

/// <summary>
/// The company's client at Google or Microsoft ("Connect with …"). Set once by whoever runs the
/// CRM; users never see it. Without it the CRM doesn't offer that button.
/// </summary>
public abstract class OAuthMailOptions
{
    public string? ClientId { get; init; }

    /// <summary>Secret: user-secrets or an environment variable (e.g. <c>Google__ClientSecret</c>), never a committed file.</summary>
    public string? ClientSecret { get; init; }

    /// <summary>The web app's return page. Must be listed at the provider exactly as written here.</summary>
    public string? RedirectUrl { get; init; }

    public bool Configured => !string.IsNullOrWhiteSpace(ClientId) && !string.IsNullOrWhiteSpace(ClientSecret) && !string.IsNullOrWhiteSpace(RedirectUrl);
}

public sealed class GoogleMailOptions : OAuthMailOptions
{
    public const string SectionName = "Google";
}

public sealed class MicrosoftMailOptions : OAuthMailOptions
{
    public const string SectionName = "Microsoft";

    /// <summary>
    /// The company's own Microsoft 365 (Entra "Directory (tenant) ID"). When its admin has approved the
    /// client to send mail, users with a company email send from it without connecting anything.
    /// </summary>
    public string? CompanyTenantId { get; init; }

    public bool CompanyConfigured => !string.IsNullOrWhiteSpace(ClientId) && !string.IsNullOrWhiteSpace(ClientSecret) && !string.IsNullOrWhiteSpace(CompanyTenantId);
}

/// <summary>What the browser brings back from the provider's consent page.</summary>
public sealed class ConnectOAuthRequest
{
    [Required, StringLength(8000)] public string Code { get; init; } = string.Empty;
    [Required, StringLength(2000)] public string State { get; init; } = string.Empty;
    [StringLength(120)] public string? DisplayName { get; init; }
}

public sealed record OAuthGrant(string Email, string RefreshToken);

/// <summary>
/// One-click mailbox connection: the user signs in at their provider and allows the CRM to send
/// from their address. The only mailbox permission asked for is sending: the CRM can't read mail.
/// </summary>
public abstract class OAuthMailClient(HttpClient http, OAuthMailOptions options, IDataProtectionProvider protection, ILogger logger)
{
    /// <summary>"google" or "microsoft": the provider saved with the account.</summary>
    public abstract string Id { get; }
    protected abstract string Name { get; }
    protected abstract string TokenUrl { get; }
    protected abstract string SendScope { get; }

    /// <summary>The API host that sends, for the table's server column.</summary>
    public abstract string Host { get; }

    protected OAuthMailOptions Settings => options;
    protected ILogger Logger => logger;
    protected string ConnectAgain => $"{Name} no longer lets the CRM send from your email. Connect with {Name} again in Settings → Email.";
    private string TryAgain => $"{Name} didn't complete the sign-in. Please try Connect with {Name} again.";

    public bool Available => options.Configured;

    /// <summary>The provider's consent page for this user. The state ties the answer to them for 15 minutes.</summary>
    public string ConsentUrl(Guid userId, string? emailHint)
    {
        EnsureAvailable();
        return ConsentUrl(State.Protect(userId.ToString(), TimeSpan.FromMinutes(15)), emailHint);
    }

    protected abstract string ConsentUrl(string state, string? emailHint);

    /// <summary>The address the account sends from.</summary>
    protected abstract Task<string?> EmailAsync(JsonDocument token, CancellationToken ct);

    /// <summary>Exchanges the one-time code for the user's address and refresh token.</summary>
    public async Task<OAuthGrant> ConnectAsync(Guid userId, ConnectOAuthRequest request, CancellationToken ct)
    {
        EnsureAvailable();
        if (!IsStateFor(userId, request.State))
            throw new EmailProblemException(400, $"This {Name} sign-in has expired. Please try Connect with {Name} again.");

        using var token = await TokenAsync(new()
        {
            ["grant_type"] = "authorization_code",
            ["code"] = request.Code,
            ["redirect_uri"] = options.RedirectUrl!,
        }, TryAgain, ct);

        // People can untick the permission on Google's page. Microsoft may answer with the short name (Mail.Send).
        var granted = (Text(token.RootElement, "scope") ?? string.Empty).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (!granted.Any(s => SendScope.Equals(s, StringComparison.OrdinalIgnoreCase) || SendScope.EndsWith("/" + s, StringComparison.OrdinalIgnoreCase)))
            throw new EmailProblemException(400, $"The CRM needs permission to send email. Connect with {Name} again and allow sending.");

        var refresh = Text(token.RootElement, "refresh_token");
        var email = refresh is null ? null : await EmailAsync(token, ct);
        if (string.IsNullOrWhiteSpace(email)) throw new EmailProblemException(502, TryAgain);
        return new OAuthGrant(email.Trim().ToLowerInvariant(), refresh!);
    }

    /// <summary>Sends the message. Returns the refresh token to keep from now on (Microsoft replaces it at each use).</summary>
    public async Task<string> SendAsync(string refreshToken, MimeMessage message, CancellationToken ct)
    {
        EnsureAvailable();
        using var token = await TokenAsync(new()
        {
            ["grant_type"] = "refresh_token",
            ["refresh_token"] = refreshToken,
        }, ConnectAgain, ct);

        await DeliverAsync(token, message, SendRequest, Refused, ct);
        return Text(token.RootElement, "refresh_token") ?? refreshToken;
    }

    protected async Task DeliverAsync(JsonDocument token, MimeMessage message, Func<byte[], HttpRequestMessage> build,
        Func<System.Net.HttpStatusCode, string, EmailProblemException> refused, CancellationToken ct)
    {
        using var raw = new MemoryStream();
        await message.WriteToAsync(raw, ct);
        using var request = build(raw.ToArray());
        request.Headers.Authorization = new("Bearer", Text(token.RootElement, "access_token"));
        using var response = await CallAsync(request, ct);
        if (!response.IsSuccessStatusCode)
        {
            var reason = ErrorReason(await response.Content.ReadAsStringAsync(ct));
            logger.LogWarning("{Provider} refused a message ({Status}, {Reason})", Name, (int)response.StatusCode, reason);
            throw refused(response.StatusCode, reason);
        }
    }

    protected abstract HttpRequestMessage SendRequest(byte[] mime);

    protected abstract EmailProblemException Refused(System.Net.HttpStatusCode status, string reason);

    /// <summary>Withdraws the CRM's permission at the provider, where it offers that.</summary>
    public virtual Task RevokeAsync(string refreshToken, CancellationToken ct) => Task.CompletedTask;

    private ITimeLimitedDataProtector State => protection.CreateProtector($"Meridian.Email.OAuthState.{Id}.v1").ToTimeLimitedDataProtector();

    private bool IsStateFor(Guid userId, string state)
    {
        try
        {
            return State.Unprotect(state) == userId.ToString();
        }
        catch (System.Security.Cryptography.CryptographicException)
        {
            return false; // changed, expired, or another provider's
        }
    }

    /// <param name="company">Set for the company's own approval: where to ask, and what to say when it isn't right.</param>
    protected async Task<JsonDocument> TokenAsync(Dictionary<string, string> form, string refused, CancellationToken ct, (string Url, string Problem)? company = null)
    {
        form["client_id"] = options.ClientId!;
        form["client_secret"] = options.ClientSecret!;
        using var request = new HttpRequestMessage(HttpMethod.Post, company?.Url ?? TokenUrl) { Content = new FormUrlEncodedContent(form) };
        using var response = await CallAsync(request, ct);
        var body = await response.Content.ReadAsStringAsync(ct);
        if (response.IsSuccessStatusCode) return ParseOrFail(body);

        var reason = ErrorReason(body);
        logger.LogWarning("{Provider} refused a token request ({Status}, {Reason})", Name, (int)response.StatusCode, reason);
        if (company is { } c && (int)response.StatusCode is >= 400 and < 500 and not 429) throw new EmailProblemException(503, c.Problem);
        throw reason switch
        {
            "invalid_grant" or "interaction_required" or "consent_required" => new EmailProblemException(409, refused),
            "invalid_client" or "unauthorized_client" or "redirect_uri_mismatch" =>
                new EmailProblemException(503, $"Connect with {Name} isn't set up correctly. Ask your administrator to check its client settings."),
            _ => new EmailProblemException(502, $"{Name} couldn't complete the request. Please try again."),
        };
    }

    protected JsonDocument ParseOrFail(string body)
    {
        try { return JsonDocument.Parse(body); }
        catch (JsonException) { throw new EmailProblemException(502, $"Couldn't reach {Name}. Please try again."); }
    }

    protected async Task<HttpResponseMessage> CallAsync(HttpRequestMessage request, CancellationToken ct)
    {
        try
        {
            return await http.SendAsync(request, ct);
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
        {
            throw new EmailProblemException(502, $"Couldn't reach {Name}. Please try again.");
        }
    }

    /// <summary>
    /// The short error code in an answer: <c>{"error":"invalid_grant"}</c>, Google's
    /// <c>{"error":{"errors":[{"reason"}],"details":[{"reason"}]}}</c> or Microsoft's <c>{"error":{"code"}}</c>.
    /// </summary>
    private static string ErrorReason(string body)
    {
        try
        {
            using var json = JsonDocument.Parse(body);
            if (json.RootElement.ValueKind != JsonValueKind.Object || !json.RootElement.TryGetProperty("error", out var error)) return "unknown";
            if (error.ValueKind == JsonValueKind.String) return error.GetString()!;
            if (error.ValueKind != JsonValueKind.Object) return "unknown";
            foreach (var list in new[] { "details", "errors" })
                if (error.TryGetProperty(list, out var items) && items.ValueKind == JsonValueKind.Array)
                    foreach (var item in items.EnumerateArray())
                        if (Text(item, "reason") is { } reason) return reason;
            return Text(error, "code") ?? "unknown";
        }
        catch (JsonException)
        {
            return "unknown"; // e.g. a proxy's error page
        }
    }

    protected static string? Text(JsonElement json, string name) =>
        json.ValueKind == JsonValueKind.Object && json.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String
        && !string.IsNullOrWhiteSpace(v.GetString()) ? v.GetString() : null;

    private void EnsureAvailable()
    {
        if (!Available) throw new EmailProblemException(503, $"Connect with {Name} isn't set up yet. Ask your administrator.");
    }
}
