using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace Meridian.Api.Features.Auth;

/// <summary>
/// Forgotten password, by emailed code: forgot-password → verify-reset-code → reset-password.
/// Supabase codes work once, so after the code is accepted the browser gets a short-lived
/// encrypted ticket. A rejected new password can then be corrected without another email.
/// The ticket holds the recovery session, which is never readable by the browser.
/// </summary>
public sealed class PasswordResetTickets(IDataProtectionProvider provider)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    private readonly ITimeLimitedDataProtector _protector =
        provider.CreateProtector("Meridian.Auth.PasswordReset.v1").ToTimeLimitedDataProtector();

    public string Create(string accessToken) => _protector.Protect(accessToken, Lifetime);

    /// <summary>The recovery session's access token, or null when the ticket is expired, tampered with or malformed.</summary>
    public string? Read(string ticket)
    {
        try
        {
            return _protector.Unprotect(ticket);
        }
        catch (CryptographicException)
        {
            return null;
        }
    }
}

public sealed record ResetTicketResponse(string Ticket, int ExpiresIn);

public sealed class VerifyResetCodeRequest
{
    [Required, EmailAddress, StringLength(320)] public string Email { get; init; } = string.Empty;

    [Required, RegularExpression(@"^\s*\d{6,10}\s*$", ErrorMessage = "Enter the code from the email (digits only).")]
    public string Code { get; init; } = string.Empty;
}

public sealed class ResetPasswordRequest : IValidatableObject
{
    [Required, StringLength(16384)] public string Ticket { get; init; } = string.Empty;

    [Required, StringLength(72, MinimumLength = 8, ErrorMessage = "The new password must be 8 to 72 characters.")]
    public string NewPassword { get; init; } = string.Empty;

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!PasswordRules.IsStrong(NewPassword)) yield return new ValidationResult(PasswordRules.Message, ["newPassword"]);
    }
}

/// <summary>At least three of: lower case, upper case, digit, symbol.</summary>
public static class PasswordRules
{
    public const string Message = "Use at least three of: lower case, upper case, a number, a symbol.";

    public static bool IsStrong(string password) => new[]
    {
        password.Any(char.IsLower),
        password.Any(char.IsUpper),
        password.Any(char.IsDigit),
        password.Any(c => !char.IsLetterOrDigit(c)),
    }.Count(x => x) >= 3;
}
