using System.ComponentModel.DataAnnotations;
using Meridian.Api.Features.Crm;

namespace Meridian.Api.Features.FollowUps;

/// <summary>A team follow-up (Team Follow-ups page). Fields other than these are kept in the extra column.</summary>
public sealed class FollowUp : CrmRecord
{
    [StringLength(300)] public string? Title { get; set; }
    [StringLength(200)] public string? Contact { get; set; }
    [StringLength(200)] public string? Company { get; set; }
    [StringLength(200)] public string? Owner { get; set; }
    [StringLength(50)] public string? Status { get; set; }
    [StringLength(50)] public string? Priority { get; set; }

    protected override void ApplyDefaults()
    {
        Title = Text(Title);
        Contact = Text(Contact);
        Company = Text(Company);
        Owner = Text(Owner);
        Status = TextOr(Status, "Open");
        Priority = TextOr(Priority, "Medium");
    }

    protected override IEnumerable<ValidationResult> ValidateRecord() =>
        Required(Title!, "title", "Follow-up");
}
