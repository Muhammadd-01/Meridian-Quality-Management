using System.IO.Compression;
using System.Text.Json;
using Meridian.Api.Features.Deals;
using Meridian.Api.Features.Users;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.Records;

/// <summary>Folders on the Proposals page (supabase/proposals.sql). Each keeps its notes.</summary>
[Route("api/proposal-folders")]
public sealed class ProposalFoldersController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "proposal_folders";
    protected override string IdPrefix => "pf";
}

/// <summary>Proposals in those folders: a link and/or a file, with notes.</summary>
[Route("api/proposals")]
public sealed class ProposalsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "proposals";
    protected override string IdPrefix => "prop";
}

/// <summary>
/// The file of a proposal, kept in the private <c>proposal-files</c> bucket under
/// <c>&lt;proposal id&gt;/</c>. Every call runs as the signed-in user, so the proposal must
/// be one they can see, and the bucket's rules only let its creator add or remove files.
/// Files are opened through links that work for 5 minutes, never public URLs.
/// </summary>
[ApiController]
[Authorize]
[RequireRole]
[Route("api/proposals/{id}/file")]
[Produces("application/json")]
public sealed class ProposalFilesController(SupabaseRestClient db, SupabaseStorageClient storage, ILogger<ProposalFilesController> logger)
    : ControllerBase
{
    public const string Bucket = "proposal-files";
    public const int LinkSeconds = 300;

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["pdf"] = "application/pdf",
        ["doc"] = "application/msword",
        ["docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ["pptx"] = "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ["xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };

    private const string NotSetUp = "Proposal files are not set up yet. Run supabase/proposals.sql in the Supabase SQL Editor.";

    /// <summary>Uploads a PDF, Word, PowerPoint or Excel file (up to 4 MB) and returns what to save on the proposal.</summary>
    [HttpPost]
    [RequestSizeLimit(DealDocumentsController.MaxBytes + 64 * 1024)]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<DealDocument>> Upload(string id, IFormFile? file, CancellationToken ct)
    {
        if (file is null || file.Length == 0)
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "Choose a file to upload.");
        if (file.Length > DealDocumentsController.MaxBytes)
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge, title: "That file is larger than 4 MB. Please choose a smaller one.");

        var extension = Path.GetExtension(file.FileName ?? string.Empty).TrimStart('.').ToLowerInvariant();
        if (!ContentTypes.TryGetValue(extension, out var contentType))
            return Problem(statusCode: StatusCodes.Status415UnsupportedMediaType, title: "Use a PDF, DOC, DOCX, PPTX or XLSX file.");

        byte[] bytes;
        using (var buffer = new MemoryStream())
        {
            await file.CopyToAsync(buffer, ct);
            bytes = buffer.ToArray();
        }
        if (!LooksLike(extension, bytes))
            return Problem(statusCode: StatusCodes.Status415UnsupportedMediaType, title: $"That file isn't a valid {extension.ToUpperInvariant()} file.");

        if (await db.GetAsync<StoredRecord>("proposals", id, ct) is null) return NotFoundProposal(id);

        var path = $"{id}/{DateTimeOffset.UtcNow:yyyyMMddHHmmss}-{Guid.NewGuid().ToString("N")[..8]}.{extension}";
        try
        {
            await storage.UploadAsync(Bucket, path, bytes, contentType, ct, upsert: false);
        }
        catch (SupabaseException e) when (e.StatusCode is System.Net.HttpStatusCode.NotFound)
        {
            logger.LogWarning("Proposal file upload failed ({Code}): {Message}", e.Code, e.Message);
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: NotSetUp);
        }
        catch (SupabaseException e) when (e.StatusCode is System.Net.HttpStatusCode.Forbidden or System.Net.HttpStatusCode.Unauthorized
                                            || (e.StatusCode is System.Net.HttpStatusCode.BadRequest && (e.Message.Contains("row-level security", StringComparison.OrdinalIgnoreCase) || e.Code == "42501")))
        {
            return Problem(statusCode: StatusCodes.Status403Forbidden, title: "Only the person who created this proposal can add a file to it.");
        }

        return Ok(new DealDocument(path, DealDocumentsController.CleanName(file.FileName, extension), bytes.LongLength, contentType, DateTimeOffset.UtcNow));
    }

    /// <summary>A link to the proposal's saved file, valid for 5 minutes.</summary>
    [HttpGet("link")]
    public async Task<ActionResult<DealDocumentLink>> Link(string id, CancellationToken ct)
    {
        var proposal = await db.GetAsync<StoredRecord>("proposals", id, ct);
        if (proposal is null) return NotFoundProposal(id);

        var saved = SavedFile(proposal);
        if (saved is null || !saved.Value.Path.StartsWith($"{id}/", StringComparison.Ordinal))
            return Problem(statusCode: StatusCodes.Status404NotFound, title: "This proposal has no file.");

        try
        {
            var url = await storage.SignedUrlAsync(Bucket, saved.Value.Path, LinkSeconds, saved.Value.Name, ct);
            return Ok(new DealDocumentLink(url, LinkSeconds, saved.Value.Name));
        }
        catch (SupabaseException e) when (e.StatusCode is System.Net.HttpStatusCode.NotFound or System.Net.HttpStatusCode.BadRequest)
        {
            logger.LogWarning("Proposal file link failed ({Code}): {Message}", e.Code, e.Message);
            return Problem(statusCode: StatusCodes.Status404NotFound, title: "The file could not be found. It may have been removed.");
        }
    }

    /// <summary>Deletes a file the proposal no longer uses. A file it still points to is never deleted.</summary>
    [HttpDelete]
    public async Task<IActionResult> Delete(string id, [FromQuery] string? path, CancellationToken ct)
    {
        if (!IsOwnPath(id, path))
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "That is not this proposal's file.");

        var proposal = await db.GetAsync<StoredRecord>("proposals", id, ct);
        if (proposal is not null && SavedFile(proposal)?.Path == path)
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "The proposal still uses this file. Remove it from the proposal first.");

        try
        {
            await storage.DeleteAsync(Bucket, [path!], ct);
        }
        catch (SupabaseException e)
        {
            logger.LogWarning("Could not delete proposal file {Path} ({Code})", path, e.Code);
        }
        return NoContent();
    }

    /// <summary>A path inside this proposal's own folder, with no way out of it.</summary>
    internal static bool IsOwnPath(string id, string? path) =>
        !string.IsNullOrWhiteSpace(path) && !path.Contains("..", StringComparison.Ordinal)
        && path.StartsWith($"{id}/", StringComparison.Ordinal) && path.IndexOf('/', id.Length + 1) < 0;

    internal static (string Path, string Name)? SavedFile(StoredRecord proposal)
    {
        if (proposal.Extra is null || !proposal.Extra.TryGetValue("file", out var value) || value.ValueKind != JsonValueKind.Object) return null;
        if (!value.TryGetProperty("path", out var p) || p.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(p.GetString())) return null;
        var name = value.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() : null;
        return (p.GetString()!, string.IsNullOrWhiteSpace(name) ? System.IO.Path.GetFileName(p.GetString()!) : name!);
    }

    /// <summary>Checks the file's content, so a renamed file of another type is rejected.</summary>
    internal static bool LooksLike(string extension, byte[] b)
    {
        var part = extension switch { "pptx" => "ppt/presentation.xml", "xlsx" => "xl/workbook.xml", _ => null };
        if (part is null) return DealDocumentsController.LooksLike(extension, b);
        if (b.Length < 4 || b[0] != (byte)'P' || b[1] != (byte)'K') return false;
        try
        {
            using var zip = new ZipArchive(new MemoryStream(b), ZipArchiveMode.Read);
            return zip.GetEntry(part) is not null;
        }
        catch (InvalidDataException)
        {
            return false;
        }
    }

    private ActionResult NotFoundProposal(string id) =>
        Problem(statusCode: StatusCodes.Status404NotFound, title: $"No proposal with id '{id}' was found.");
}
