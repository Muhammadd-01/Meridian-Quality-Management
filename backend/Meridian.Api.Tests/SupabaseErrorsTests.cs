using System.Net;
using Meridian.Api.Infrastructure.Supabase;

namespace Meridian.Api.Tests;

public class SupabaseErrorsTests
{
    [Fact]
    public async Task A_name_that_is_taken_is_a_conflict_with_a_readable_reason()
    {
        using var response = new HttpResponseMessage(HttpStatusCode.BadRequest)
        {
            Content = new StringContent("""{"code":"MR001","message":"Another user already has this name.","details":null,"hint":null}"""),
        };

        var error = await SupabaseErrors.FromResponseAsync(response, CancellationToken.None);

        Assert.Equal(HttpStatusCode.Conflict, error.StatusCode);
        Assert.StartsWith("Another user already has this name.", error.Message);
    }
}
