using Meridian.Api.Features.Crm;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.Tasks;

[Route("api/tasks")]
public sealed class TasksController(SupabaseRestClient db) : CrmControllerBase<TaskItem>(db)
{
    protected override string Table => "tasks";
    protected override string IdPrefix => "task";
    protected override IReadOnlyList<string> SearchColumns { get; } = ["title", "project", "assigned_to"];

    protected override IReadOnlyDictionary<string, string> FilterColumns { get; } = new Dictionary<string, string>
    {
        ["status"] = "status",
        ["priority"] = "priority",
        ["project"] = "project",
        ["assignedTo"] = "assigned_to",
    };

    protected override IReadOnlyDictionary<string, string> SortColumns { get; } = new Dictionary<string, string>
    {
        ["createdAt"] = "created_at",
        ["updatedAt"] = "updated_at",
        ["title"] = "title",
        ["status"] = "status",
        ["priority"] = "priority",
    };
}
