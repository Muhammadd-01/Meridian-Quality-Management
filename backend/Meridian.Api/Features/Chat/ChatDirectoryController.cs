using Meridian.Api.Features.Users;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.Chat;

/// <summary>One person you can message: an active CRM user (name, title and role only).</summary>
public sealed class ChatContact
{
    public Guid Id { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string JobTitle { get; set; } = string.Empty;
    public string AppRole { get; set; } = string.Empty;
}

/// <summary>The people any active user can start a chat with (public.chat_directory()).</summary>
[ApiController]
[Authorize]
[RequireRole]
[Route("api/chat/directory")]
[Produces("application/json")]
public sealed class ChatDirectoryController(SupabaseRestClient db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ChatContact>>> List(CancellationToken ct)
    {
        var contacts = await db.RpcAsync<List<ChatContact>>("chat_directory", new Dictionary<string, object?>(), ct);
        return Ok(contacts ?? []);
    }
}
