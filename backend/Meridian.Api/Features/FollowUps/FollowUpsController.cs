using Meridian.Api.Features.Crm;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.FollowUps;

[Route("api/follow-ups")]
public sealed class FollowUpsController(SupabaseRestClient db) : CrmControllerBase<FollowUp>(db)
{
    protected override string Table => "follow_ups";
    protected override string IdPrefix => "fu";
    protected override IReadOnlyList<string> SearchColumns { get; } = ["title", "contact", "company", "owner"];

    protected override IReadOnlyDictionary<string, string> FilterColumns { get; } = new Dictionary<string, string>
    {
        ["status"] = "status",
        ["priority"] = "priority",
        ["owner"] = "owner",
    };

    protected override IReadOnlyDictionary<string, string> SortColumns { get; } = new Dictionary<string, string>
    {
        ["createdAt"] = "created_at",
        ["updatedAt"] = "updated_at",
        ["title"] = "title",
        ["status"] = "status",
    };
}
