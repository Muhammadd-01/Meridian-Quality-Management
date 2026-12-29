using System.ComponentModel.DataAnnotations;
using Meridian.Api.Features.Users;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Meridian.Api.Features.Email;

/// <summary>
/// The signed-in user's own email account (Settings → Email) and sending from it.
/// Every active role may use it; each user only ever reaches their own account.
/// </summary>
[ApiController]
[Authorize]
[RequireRole]
[Route("api/email")]
[Produces("application/json")]
public sealed class EmailController(EmailAccountService accounts, GoogleMailClient google, MicrosoftMailClient microsoft, MailHostLookup hosts, CurrentUser currentUser, ILogger<EmailController> logger) : ControllerBase
{
    public const string SendPolicy = "email-send";
    public const string LookupPolicy = "email-host";

    private Guid UserId => currentUser.Id ?? throw new UnauthorizedAccessException();

    [HttpGet("account")]
    public Task<IActionResult> Account(CancellationToken ct) => Run(async () =>
    {
        var account = await CompanyAsync(ct) ?? await accounts.GetAsync(UserId, ct);
        return Ok(View(account));
    });

    /// <summary>Checks the details by signing in to the mail server (nothing is sent), then saves them.</summary>
    [HttpPut("account")]
    [EnableRateLimiting(SendPolicy)]
    public Task<IActionResult> Connect(ConnectEmailRequest request, CancellationToken ct) => Run(async () =>
    {
        var saved = await accounts.ConnectAsync(UserId, request, ct);
        logger.LogInformation("User {UserId} connected email ({Provider})", UserId, request.Provider);
        return Ok(View(saved));
    });

    /// <summary>The provider's consent page for the signed-in user. Nothing is saved until they allow it.</summary>
    [HttpPost("{provider:regex(^(google|microsoft)$)}/start")]
    [EnableRateLimiting(SendPolicy)]
    public Task<IActionResult> StartOAuth(string provider, CancellationToken ct) => Run(async () =>
        Ok(new { url = accounts.OAuthClient(provider)!.ConsentUrl(UserId, (await currentUser.ProfileAsync(ct))?.Email) }));

    /// <summary>Finishes "Connect with …" with the code the provider gave the browser.</summary>
    [HttpPost("{provider:regex(^(google|microsoft)$)}/connect")]
    [EnableRateLimiting(SendPolicy)]
    public Task<IActionResult> ConnectOAuth(string provider, ConnectOAuthRequest request, CancellationToken ct) => Run(async () =>
    {
        var saved = await accounts.ConnectOAuthAsync(accounts.OAuthClient(provider)!, UserId, request, ct);
        logger.LogInformation("User {UserId} connected email ({Provider})", UserId, saved.Provider);
        return Ok(View(saved));
    });

    /// <summary>Who hosts an address (google, microsoft, yahoo, zoho or null), so its settings can be chosen for the user.</summary>
    [HttpGet("host")]
    [EnableRateLimiting(LookupPolicy)]
    public async Task<IActionResult> Host([FromQuery, Required, EmailAddress, StringLength(320)] string email, CancellationToken ct) =>
        Ok(new { host = await hosts.FindAsync(email, ct) });

    [HttpDelete("account")]
    public Task<IActionResult> Disconnect(CancellationToken ct) => Run(async () =>
    {
        await accounts.DisconnectAsync(UserId, ct);
        return Ok(View(null));
    });

    [HttpPost("send")]
    [EnableRateLimiting(SendPolicy)]
    public Task<IActionResult> Send(SendEmailRequest request, CancellationToken ct) => Run(async () =>
    {
        var company = await CompanyAsync(ct);
        var account = company ?? await accounts.GetAsync(UserId, ct);
        if (account is null)
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "Connect your email in Settings first.",
                extensions: new Dictionary<string, object?> { ["code"] = "email_not_connected" });
        if (company is not null) await accounts.SendAsCompanyAsync(company, request, ct);
        else await accounts.SendAsync(account, request, ct);
        logger.LogInformation("Email sent by {UserId} to {Count} recipient(s)", UserId, request.To.Count + (request.Cc?.Count ?? 0));
        return Ok(new { sent = true });
    });

    /// <summary>The mailbox an Admin or CEO gave this user, when the company's Microsoft 365 is set up. It comes first.</summary>
    private async Task<EmailAccount?> CompanyAsync(CancellationToken ct) => accounts.CompanyAccount(await currentUser.ProfileAsync(ct));

    private EmailAccountView View(EmailAccount? account) =>
        (account is null ? EmailAccountView.None : EmailAccountView.From(account)) with { GoogleAvailable = google.Available, MicrosoftAvailable = microsoft.Available, CompanyAvailable = microsoft.CompanyAvailable };

    private async Task<IActionResult> Run(Func<Task<IActionResult>> action)
    {
        try
        {
            return await action();
        }
        catch (EmailProblemException e)
        {
            return Problem(statusCode: e.Status, title: e.Message);
        }
    }
}
