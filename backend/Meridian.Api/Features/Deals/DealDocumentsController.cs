using System.IO.Compression;
using System.Text.Json;
using Meridian.Api.Features.Users;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.Deals;

/// <summary>A document stored for a deal. The deal keeps this in its extra fields (e.g. <c>proposalFile</c>).</summary>
public sealed record DealDocument(string Path, string Name, long Size, string ContentType, DateTimeOffset UploadedAt);

public sealed record DealDocumentLink(string Url, int ExpiresIn, string Name);

/// <summary>
/// Proposal, quotation and purchase-order documents of a deal, kept in the private
/// <c>deal-documents</c> storage bucket under <c>&lt;deal id&gt;/&lt;kind&gt;/</c>.
/// Every call runs as the signed-in user: the deal must be one they can see (Row Level
/// Security on deals), and the bucket's policies (supabase/deal-documents.sql) only let
/// the deal's owner add or remove files and only people who can see the deal open them.
/// Files are opened through short-lived signed links, never public URLs.
/// </summary>
[ApiController]
[Authorize]
[RequireRole]
[Route("api/deals/{id}/documents")]
[Produces("application/json")]
public sealed class DealDocumentsController(SupabaseRestClient db, SupabaseStorageClient storage, ILogger<DealDocumentsController> logger)
    : ControllerBase
{
    public const string Bucket = "deal-documents";

    /// <summary>Kept under Vercel's 4.5 MB request limit (the API runs there).</summary>
    public const int MaxBytes = 4 * 1024 * 1024;

    public const int LinkSeconds = 300;

    /// <summary>Document kind in the URL → the deal field that holds it.</summary>
    public static readonly IReadOnlyDictionary<string, string> Kinds = new Dictionary<string, string>
    {
        ["proposal"] = "proposalFile",
        ["quotation"] = "quotationFile",
        ["po"] = "poFile",
    };

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["pdf"] = "application/pdf",
        ["doc"] = "application/msword",
        ["docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };

    private const string NotSetUp = "Deal documents are not set up yet. Run supabase/deal-documents.sql in the Supabase SQL Editor.";

    /// <summary>Uploads a PDF, DOC or DOCX (up to 4 MB) for the deal and returns what to save on it.</summary>
    [HttpPost("{kind}")]
    [RequestSizeLimit(MaxBytes + 64 * 1024)]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<DealDocument>> Upload(string id, string kind, IFormFile? file, CancellationToken ct)
    {
        if (!Kinds.ContainsKey(kind)) return UnknownKind(kind);
        if (file is null || file.Length == 0)
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "Choose a file to upload.");
        if (file.Length > MaxBytes)
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge, title: "That file is larger than 4 MB. Please choose a smaller one.");

        var extension = Path.GetExtension(file.FileName ?? string.Empty).TrimStart('.').ToLowerInvariant();
        if (!ContentTypes.TryGetValue(extension, out var contentType))
            return Problem(statusCode: StatusCodes.Status415UnsupportedMediaType, title: "Use a PDF, DOC or DOCX file.");

        byte[] bytes;
        using (var buffer = new MemoryStream())
        {
            await file.CopyToAsync(buffer, ct);
            bytes = buffer.ToArray();
        }
        if (!LooksLike(extension, bytes))
            return Problem(statusCode: StatusCodes.Status415UnsupportedMediaType, title: $"That file isn't a valid {extension.ToUpperInvariant()} document.");

        if (await db.GetAsync<Deal>("deals", id, ct) is null) return DealNotFound(id);

        // A new name per upload, so an upload never replaces another file.
        var path = $"{id}/{kind}/{DateTimeOffset.UtcNow:yyyyMMddHHmmss}-{Guid.NewGuid().ToString("N")[..8]}.{extension}";
        try
        {
            await storage.UploadAsync(Bucket, path, bytes, contentType, ct, upsert: false);
        }
        catch (SupabaseException e) when (e.StatusCode is System.Net.HttpStatusCode.NotFound)
        {
            logger.LogWarning("Deal document upload failed ({Code}): {Message}", e.Code, e.Message);
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: NotSetUp);
        }
        catch (SupabaseException e) when (e.StatusCode is System.Net.HttpStatusCode.Forbidden or System.Net.HttpStatusCode.Unauthorized
                                            || (e.StatusCode is System.Net.HttpStatusCode.BadRequest && (e.Message.Contains("row-level security", StringComparison.OrdinalIgnoreCase) || e.Code == "42501")))
        {
            return Problem(statusCode: StatusCodes.Status403Forbidden, title: "Only the person who created this deal can add documents to it.");
        }

        return Ok(new DealDocument(path, CleanName(file.FileName, extension), bytes.LongLength, contentType, DateTimeOffset.UtcNow));
    }

    /// <summary>A link to the deal's saved document of this kind, valid for 5 minutes.</summary>
    [HttpGet("{kind}/link")]
    public async Task<ActionResult<DealDocumentLink>> Link(string id, string kind, CancellationToken ct)
    {
        if (!Kinds.TryGetValue(kind, out var field)) return UnknownKind(kind);
        var deal = await db.GetAsync<Deal>("deals", id, ct);
        if (deal is null) return DealNotFound(id);

        // Only the file the deal itself points to, inside the deal's own folder.
        var saved = SavedDocument(deal, field);
        if (saved is null || !saved.Value.Path.StartsWith($"{id}/{kind}/", StringComparison.Ordinal))
            return Problem(statusCode: StatusCodes.Status404NotFound, title: "This deal has no document of that kind.");

        try
        {
            var url = await storage.SignedUrlAsync(Bucket, saved.Value.Path, LinkSeconds, saved.Value.Name, ct);
            return Ok(new DealDocumentLink(url, LinkSeconds, saved.Value.Name));
        }
        catch (SupabaseException e) when (e.StatusCode is System.Net.HttpStatusCode.NotFound or System.Net.HttpStatusCode.BadRequest)
        {
            logger.LogWarning("Deal document link failed ({Code}): {Message}", e.Code, e.Message);
            return Problem(statusCode: StatusCodes.Status404NotFound, title: "The document could not be found. It may have been removed.");
        }
    }

    /// <summary>
    /// Deletes a file the deal no longer uses (after it was replaced or removed and the deal saved).
    /// A file the deal still points to is never deleted.
    /// </summary>
    [HttpDelete]
    public async Task<IActionResult> Delete(string id, [FromQuery] string? path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path) || path.Contains("..", StringComparison.Ordinal)
            || !Kinds.Keys.Any(k => path.StartsWith($"{id}/{k}/", StringComparison.Ordinal)))
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "That is not one of this deal's documents.");

        var deal = await db.GetAsync<Deal>("deals", id, ct);
        if (deal is null) return DealNotFound(id);
        if (Kinds.Values.Any(field => SavedDocument(deal, field)?.Path == path))
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "The deal still uses this document. Remove it from the deal first.");

        try
        {
            await storage.DeleteAsync(Bucket, [path], ct);
        }
        catch (SupabaseException e)
        {
            // Nothing for the user to fix: an unused file left behind is harmless and private.
            logger.LogWarning("Could not delete deal document {Path} ({Code})", path, e.Code);
        }
        return NoContent();
    }

    /// <summary>The document saved on the deal in <paramref name="field"/>, if any.</summary>
    internal static (string Path, string Name)? SavedDocument(Deal deal, string field)
    {
        if (deal.Extra is null || !deal.Extra.TryGetValue(field, out var value) || value.ValueKind != JsonValueKind.Object) return null;
        if (!value.TryGetProperty("path", out var p) || p.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(p.GetString())) return null;
        var name = value.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() : null;
        return (p.GetString()!, string.IsNullOrWhiteSpace(name) ? System.IO.Path.GetFileName(p.GetString()!) : name!);
    }

    /// <summary>The name shown to users: the original file name, without any folders, at most 150 characters.</summary>
    internal static string CleanName(string? fileName, string extension)
    {
        var name = System.IO.Path.GetFileName((fileName ?? string.Empty).Replace('\\', '/'));
        name = new string(name.Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (name.Length == 0) name = $"document.{extension}";
        return name.Length <= 150 ? name : $"{name[..(146 - extension.Length)]}….{extension}";
    }

    /// <summary>Checks the file's content, so a renamed file of another type is rejected.</summary>
    internal static bool LooksLike(string extension, byte[] b)
    {
        switch (extension)
        {
            case "pdf":
                return b.Length > 5 && b[0] == (byte)'%' && b[1] == (byte)'P' && b[2] == (byte)'D' && b[3] == (byte)'F' && b[4] == (byte)'-';
            case "doc":
                // Word 97-2003 documents are OLE compound files.
                return b.Length > 8 && b[0] == 0xD0 && b[1] == 0xCF && b[2] == 0x11 && b[3] == 0xE0
                       && b[4] == 0xA1 && b[5] == 0xB1 && b[6] == 0x1A && b[7] == 0xE1;
            case "docx":
                if (b.Length < 4 || b[0] != (byte)'P' || b[1] != (byte)'K') return false;
                try
                {
                    using var zip = new ZipArchive(new MemoryStream(b), ZipArchiveMode.Read);
                    return zip.GetEntry("word/document.xml") is not null;
                }
                catch (InvalidDataException)
                {
                    return false;
                }
            default:
                return false;
        }
    }

    private ActionResult UnknownKind(string kind) =>
        Problem(statusCode: StatusCodes.Status404NotFound, title: $"Unknown document kind '{kind}'. Use proposal, quotation or po.");

    private ActionResult DealNotFound(string id) =>
        Problem(statusCode: StatusCodes.Status404NotFound, title: $"No deal with id '{id}' was found.");
}
