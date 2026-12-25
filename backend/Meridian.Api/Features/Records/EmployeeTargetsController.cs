using Meridian.Api.Features.Users;
using Meridian.Api.Infrastructure.Supabase;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Meridian.Api.Features.Records;

/// <summary>
/// Monthly targets for each employee (supabase/employee-targets.sql). Admin, CEO
/// and Manager set them; the employee a target is for can see it.
/// </summary>
[Route("api/employee-targets")]
public sealed class EmployeeTargetsController(SupabaseRestClient db) : StoredRecordsController(db)
{
    protected override string Table => "employee_targets";
    protected override string IdPrefix => "tgt";
}

/// <summary>What one user achieved in a period: totals only, no records.</summary>
public sealed class TargetProgress
{
    public Guid UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string AppRole { get; set; } = string.Empty;
    public bool IsActive { get; set; }
    public decimal Revenue { get; set; }
    public int DealsWon { get; set; }
    public int NewDeals { get; set; }
    public int FollowUps { get; set; }
}

/// <summary>
/// Achieved figures for the Employee Targets page (public.employee_target_progress):
/// every active user for Admin, CEO and Manager, only yourself for other roles.
/// </summary>
[ApiController]
[Authorize]
[RequireRole]
[Route("api/target-progress")]
[Produces("application/json")]
public sealed class TargetProgressController(SupabaseRestClient db) : ControllerBase
{
    public const int MaxDays = 366;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TargetProgress>>> Get([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct)
    {
        var problem = CheckPeriod(from, to);
        if (problem is not null)
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: problem);

        var rows = await db.RpcAsync<List<TargetProgress>>("employee_target_progress", new Dictionary<string, object?>
        {
            ["p_from"] = from!.Value.ToString("yyyy-MM-dd"),
            ["p_to"] = to!.Value.ToString("yyyy-MM-dd"),
        }, ct);
        return Ok(rows ?? []);
    }

    /// <summary>A readable reason the period is not allowed, or null when it is.</summary>
    public static string? CheckPeriod(DateOnly? from, DateOnly? to)
    {
        if (from is null || to is null) return "Give the period as from and to dates (YYYY-MM-DD).";
        if (to < from) return "The period ends before it starts.";
        if (to.Value.DayNumber - from.Value.DayNumber > MaxDays) return "Choose a period of at most a year.";
        return null;
    }
}
