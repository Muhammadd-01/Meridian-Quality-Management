using System.ComponentModel.DataAnnotations;
using Meridian.Api.Features.Crm;

namespace Meridian.Api.Features.Records;

/// <summary>
/// A record whose fields all live in the <c>extra</c> jsonb column: used for
/// collections the web app shapes itself (segments, activities, quotations, …).
/// </summary>
public sealed class StoredRecord : CrmRecord
{
    protected override void ApplyDefaults() { }

    protected override IEnumerable<ValidationResult> ValidateRecord() => [];
}
