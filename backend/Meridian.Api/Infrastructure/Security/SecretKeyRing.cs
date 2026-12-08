using System.Security.Cryptography;
using System.Text;
using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.AuthenticatedEncryption.ConfigurationModel;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.Repositories;

namespace Meridian.Api.Infrastructure.Security;

/// <summary>
/// Data Protection normally keeps its keys in a folder. Hosts without a permanent disk
/// (Vercel) lose that folder whenever the API goes idle, which would make saved email app
/// passwords unreadable. Setting <c>DataProtection:Secret</c> derives one fixed key from
/// that secret instead, so every instance can read what another one encrypted.
/// </summary>
public sealed class SecretKeyRing : IXmlRepository
{
    public const int MinimumLength = 32;
    private readonly string _key;

    public SecretKeyRing(string secret)
    {
        secret = secret.Trim();
        if (secret.Length < MinimumLength)
            throw new InvalidOperationException($"DataProtection:Secret must be a random value of at least {MinimumLength} characters.");

        var input = Encoding.UTF8.GetBytes(secret);
        var master = HKDF.DeriveKey(HashAlgorithmName.SHA512, input, 64, info: "Meridian.DataProtection.master.v1"u8.ToArray());
        var id = new Guid(HKDF.DeriveKey(HashAlgorithmName.SHA512, input, 16, info: "Meridian.DataProtection.id.v1"u8.ToArray()));
        _key = new XElement("key",
            new XAttribute("id", id),
            new XAttribute("version", 1),
            new XElement("creationDate", "2026-01-01T00:00:00Z"),
            new XElement("activationDate", "2026-01-01T00:00:00Z"),
            new XElement("expirationDate", "2100-01-01T00:00:00Z"),
            new XElement("descriptor",
                new XAttribute("deserializerType", typeof(AuthenticatedEncryptorDescriptorDeserializer).AssemblyQualifiedName!),
                new XElement("descriptor",
                    new XElement("encryption", new XAttribute("algorithm", "AES_256_CBC")),
                    new XElement("validation", new XAttribute("algorithm", "HMACSHA256")),
                    new XElement("masterKey", new XElement("value", Convert.ToBase64String(master)))))).ToString();
    }

    public IReadOnlyCollection<XElement> GetAllElements() => [XElement.Parse(_key)];

    public void StoreElement(XElement element, string friendlyName) =>
        throw new NotSupportedException("Keys come from DataProtection:Secret.");

    public void Configure(KeyManagementOptions options)
    {
        options.XmlRepository = this;
        options.AutoGenerateKeys = false;
    }
}
