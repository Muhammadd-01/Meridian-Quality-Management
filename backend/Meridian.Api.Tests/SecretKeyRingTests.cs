using System.Security.Cryptography;
using Meridian.Api.Infrastructure.Security;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.Extensions.DependencyInjection;

namespace Meridian.Api.Tests;

public class SecretKeyRingTests
{
    private static IDataProtector Protector(string secret)
    {
        var services = new ServiceCollection();
        services.AddDataProtection().SetApplicationName("Meridian.Api");
        services.Configure<KeyManagementOptions>(new SecretKeyRing(secret).Configure);
        return services.BuildServiceProvider().GetRequiredService<IDataProtectionProvider>().CreateProtector("test");
    }

    [Fact]
    public void Same_secret_reads_across_instances_and_another_secret_does_not()
    {
        var first = new string('a', 40);
        var value = Protector(first).Protect("app password");
        Assert.Equal("app password", Protector(first).Unprotect(value));
        Assert.Throws<CryptographicException>(() => Protector(new string('b', 40)).Unprotect(value));
    }

    [Fact]
    public void Short_secrets_are_refused() => Assert.Throws<InvalidOperationException>(() => new SecretKeyRing("too short"));
}
