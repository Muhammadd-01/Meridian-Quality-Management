using System.Text.Json;

namespace Meridian.Api.Features.Email;

/// <summary>
/// Finds who hosts an email address, so company addresses get the right settings by themselves.
/// Uses the domain's public MX records (over HTTPS, as many hosts block DNS from containers); only
/// the part after the @ is looked up, never the full address.
/// </summary>
public sealed class MailHostLookup(HttpClient http, ILogger<MailHostLookup> logger)
{
    /// <returns>"google", "microsoft", "yahoo", "zoho", or null when it's someone else or can't be told.</returns>
    public async Task<string?> FindAsync(string email, CancellationToken ct)
    {
        var domain = email[(email.LastIndexOf('@') + 1)..].Trim();
        if (Uri.CheckHostName(domain) != UriHostNameType.Dns || !domain.Contains('.')) return null;
        try
        {
            using var response = await http.GetAsync($"https://dns.google/resolve?type=MX&name={Uri.EscapeDataString(domain)}", ct);
            if (!response.IsSuccessStatusCode) return null;
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            return json.RootElement.TryGetProperty("Answer", out var answers) && answers.ValueKind == JsonValueKind.Array
                ? answers.EnumerateArray().Select(a => HostOf(a.TryGetProperty("data", out var d) ? d.GetString() : null)).FirstOrDefault(p => p is not null)
                : null;
        }
        catch (Exception e) when (e is HttpRequestException or JsonException or InvalidOperationException || (e is TaskCanceledException && !ct.IsCancellationRequested))
        {
            logger.LogWarning("Mail host lookup failed ({Type})", e.GetType().Name);
            return null; // the user can still choose the provider
        }
    }

    /// <summary>Reads one MX record, e.g. <c>10 company-com.mail.protection.outlook.com.</c></summary>
    internal static string? HostOf(string? record)
    {
        var server = record?.Split(' ', StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.TrimEnd('.').ToLowerInvariant();
        if (server is null) return null;
        bool Under(string domain) => server.EndsWith("." + domain, StringComparison.Ordinal);
        if (Under("google.com") || Under("googlemail.com")) return "google";
        if (Under("protection.outlook.com") || Under("mx.microsoft")) return "microsoft";
        if (server.StartsWith("mx-aol.", StringComparison.Ordinal)) return null; // AOL shares Yahoo's servers but not its settings
        if (Under("yahoodns.net") || Under("mail.yahoo.com")) return "yahoo";
        if (Under("zoho.com")) return "zoho"; // other Zoho regions use other servers
        return null;
    }
}
