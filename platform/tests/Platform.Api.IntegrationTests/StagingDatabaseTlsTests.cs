using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using TestingHosting.Platform.Configuration;
using Xunit;

namespace Platform.Api.IntegrationTests;

public sealed class StagingDatabaseTlsTests
{
    [Fact]
    public void AnchorCollectionRejectsWrongPinNameAndExpiredCertificate()
    {
        using var key = RSA.Create(2048);
        var req = new CertificateRequest("CN=private-test", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
        using var expired = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-2), DateTimeOffset.UtcNow.AddDays(-1));
        var pin = SHA256.HashData(cert.RawData);
        Assert.True(StagingDatabaseTls.IsPinnedPeer(cert, SslPolicyErrors.RemoteCertificateChainErrors, pin));
        Assert.False(StagingDatabaseTls.IsPinnedPeer(cert, SslPolicyErrors.RemoteCertificateChainErrors, new byte[32]));
        Assert.False(StagingDatabaseTls.IsPinnedPeer(cert, SslPolicyErrors.RemoteCertificateNameMismatch, pin));
        Assert.False(StagingDatabaseTls.IsPinnedPeer(expired, SslPolicyErrors.RemoteCertificateChainErrors, SHA256.HashData(expired.RawData)));
        Assert.False(StagingDatabaseTls.IsPinnedPeer(null, SslPolicyErrors.RemoteCertificateNotAvailable, pin));
    }

    [Fact]
    public void FullVerificationRemainsEnabledAndTrustIsBoundToOneEndpoint()
    {
        using var key = RSA.Create(2048);
        var req = new CertificateRequest("CN=private-test", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
        using var trust = new StagingDatabaseTls("192.168.100.5", 5432, "private-test", cert);
        var options = new SslClientAuthenticationOptions();
        RemoteCertificateValidationCallback normal = (_, _, _, errors) => errors == SslPolicyErrors.None;
        options.RemoteCertificateValidationCallback = normal;
        trust.For("Host=192.168.100.5;SSL Mode=VerifyFull")(options);
        Assert.Equal("private-test", options.TargetHost);
        Assert.Same(normal, options.RemoteCertificateValidationCallback);
        Assert.Equal(X509ChainTrustMode.CustomRootTrust, options.CertificateChainPolicy!.TrustMode);
        Assert.Equal(cert.Thumbprint, options.CertificateChainPolicy.CustomTrustStore[0].Thumbprint);
        Assert.Throws<InvalidOperationException>(() => trust.For("Host=192.168.100.6;SSL Mode=VerifyFull"));
        Assert.Throws<InvalidOperationException>(() => trust.For("Host=192.168.100.5;SSL Mode=Require"));
        Assert.Throws<InvalidOperationException>(() => trust.For("Host=192.168.100.5;Port=5433;SSL Mode=VerifyFull"));
        Assert.False(StagingDatabaseTls.IsPrivateIpv4("8.8.8.8"));
        Assert.False(StagingDatabaseTls.IsPrivateIpv4("127.0.0.1"));
        Assert.True(StagingDatabaseTls.IsPrivateIpv4("192.168.100.5"));
    }
}
