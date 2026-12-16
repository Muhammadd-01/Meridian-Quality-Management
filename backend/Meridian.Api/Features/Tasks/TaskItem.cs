using System.ComponentModel.DataAnnotations;
using Meridian.Api.Features.Crm;

namespace Meridian.Api.Features.Tasks;

/// <summary>A task (Tasks page). Fields other than these are kept in the extra column.</summary>
public sealed class TaskItem : CrmRecord
{
    [StringLength(300)] public string? Title { get; set; }
    [StringLength(200)] public string? Project { get; set; }
    [StringLength(200)] public string? AssignedTo { get; set; }
    [StringLength(50)] public string? Status { get; set; }
    [StringLength(50)] public string? Priority { get; set; }

    protected override void ApplyDefaults()
    {
        Title = Text(Title);
        Project = Text(Project);
        AssignedTo = Text(AssignedTo);
        Status = TextOr(Status, "To Do");
        Priority = TextOr(Priority, "Medium");
    }

    protected override IEnumerable<ValidationResult> ValidateRecord() =>
        Required(Title!, "title", "Task title");
}
