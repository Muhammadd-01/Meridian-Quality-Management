using System.Text.Json;
using Meridian.Api.Features.Records;
using Meridian.Api.Infrastructure.Supabase;

namespace Meridian.Api.Tests;

public class EmployeeTargetTests
{
    [Fact]
    public void A_month_quarter_or_year_is_a_valid_period()
    {
        Assert.Null(TargetProgressController.CheckPeriod(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 31)));
        Assert.Null(TargetProgressController.CheckPeriod(new DateOnly(2026, 10, 1), new DateOnly(2026, 12, 31)));
        Assert.Null(TargetProgressController.CheckPeriod(new DateOnly(2024, 1, 1), new DateOnly(2024, 12, 31)));
    }

    [Fact]
    public void Missing_backwards_or_over_a_year_periods_are_refused()
    {
        Assert.NotNull(TargetProgressController.CheckPeriod(null, new DateOnly(2026, 12, 31)));
        Assert.NotNull(TargetProgressController.CheckPeriod(new DateOnly(2026, 12, 1), null));
        Assert.NotNull(TargetProgressController.CheckPeriod(new DateOnly(2026, 12, 31), new DateOnly(2026, 12, 1)));
        Assert.NotNull(TargetProgressController.CheckPeriod(new DateOnly(2025, 1, 1), new DateOnly(2026, 12, 31)));
    }

    [Fact]
    public void Progress_rows_are_read_from_the_function_result()
    {
        const string json = """
            [{"user_id":"5b1e0c3e-8a3e-4a57-9c39-3f0c2a1b9d10","full_name":"Ali Khan","app_role":"Employee",
              "is_active":true,"revenue":32000.50,"deals_won":3,"new_deals":7,"follow_ups":12}]
            """;
        var rows = JsonSerializer.Deserialize<List<TargetProgress>>(json, SupabaseJson.Options)!;
        var row = Assert.Single(rows);
        Assert.Equal("Ali Khan", row.FullName);
        Assert.Equal(32000.50m, row.Revenue);
        Assert.Equal(3, row.DealsWon);
        Assert.Equal(7, row.NewDeals);
        Assert.Equal(12, row.FollowUps);
    }
}
