using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Npgsql;

namespace TestingHosting.Platform.Configuration;

// Timeweb private PostgreSQL endpoints may have an unresolvable certificate
// DNS name. Only an explicitly configured endpoint can use this trust
// policy. Production may pin only the separate call-store datasource. The configured SHA-256 pin must be obtained out of band.
internal sealed class StagingDatabaseTls(string host, int port, string serverName, X509Certificate2 certificate)
    : IDisposable
{
    internal static async Task<StagingDatabaseTls?> ReadAsync(IHostEnvironment environment, IConfiguration config)
    {
        var section = config.GetSection("StagingDatabaseTls");
        if (!section.Exists()) return null;
        if (!environment.IsStaging())
            throw new InvalidOperationException("Staging database TLS configuration is not allowed outside Staging.");

        return await ReadPinnedEndpointAsync(StartupConfiguration.GetConnectionString(config), section);
    }

    // Never use the staging pin for the primary application database in production.
    internal static async Task<StagingDatabaseTls?> ReadProductionCallStoreAsync(
        IHostEnvironment environment, IConfiguration config, string storeConnectionString)
    {
        if (!environment.IsProduction())
            throw new InvalidOperationException("Production call-store TLS requires Production.");
        var section = config.GetSection("VideoCallPreview:StoreTls");
        if (!section.Exists()) return null;
        return await ReadPinnedEndpointAsync(storeConnectionString, section);
    }

    // Internal explicit call-store/material-worker callers must supply their own connection and pin section.
    internal static async Task<StagingDatabaseTls> ReadPinnedEndpointAsync(string connectionString, IConfigurationSection section)
    {
        var connection = new NpgsqlConnectionStringBuilder(connectionString);
        var host = section["Host"];
        var name = section["ServerName"];
        var pin = section["CertificateSha256"];
        if (host is null || !IsPrivateIpv4(host) || host != connection.Host ||
            connection.SslMode != SslMode.VerifyFull || !string.IsNullOrEmpty(connection.RootCertificate) ||
            name is null || Uri.CheckHostName(name) != UriHostNameType.Dns ||
            name.Contains('*') || pin is not { Length: 64 })
            throw new InvalidOperationException("Invalid staging TLS endpoint or certificate settings.");
        byte[] expected;
        try { expected = Convert.FromHexString(pin); }
        catch (FormatException) { throw new InvalidOperationException("Invalid staging TLS certificate pin."); }

        // PostgreSQL SSLRequest, without any startup message or database
        // credentials. Never obtain a trust anchor from an unpinned peer.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        using var tcp = new TcpClient(AddressFamily.InterNetwork);
        await tcp.ConnectAsync(IPAddress.Parse(host), connection.Port, timeout.Token);
        var stream = tcp.GetStream();
        await stream.WriteAsync(new byte[] { 0, 0, 0, 8, 4, 210, 22, 47 }, timeout.Token);
        var response = new byte[1];
        await stream.ReadExactlyAsync(response, timeout.Token);
        if (response[0] != (byte)'S') throw new InvalidOperationException("Staging database refused TLS.");

        using var tls = new SslStream(stream, false);
        await tls.AuthenticateAsClientAsync(new SslClientAuthenticationOptions
        {
            TargetHost = name,
            RemoteCertificateValidationCallback = (_, peer, _, errors) => IsPinnedPeer(peer, errors, expected),
        }, timeout.Token);
        var trusted = X509CertificateLoader.LoadCertificate(tls.RemoteCertificate!.GetRawCertData());
        return new(host, connection.Port, name, trusted);
    }

    internal static bool IsPinnedPeer(X509Certificate? peer, SslPolicyErrors errors, byte[] expected)
    {
        // The only permitted policy error at trust-anchor collection is a
        // chain error due to the self-signed leaf. Name mismatch is never allowed.
        if (peer is null || (errors & ~SslPolicyErrors.RemoteCertificateChainErrors) != 0 ||
            expected.Length != 32 ||
            !CryptographicOperations.FixedTimeEquals(SHA256.HashData(peer.GetRawCertData()), expected))
            return false;
        using var leaf = X509CertificateLoader.LoadCertificate(peer.GetRawCertData());
        var now = DateTime.UtcNow;
        return leaf.SubjectName.RawData.AsSpan().SequenceEqual(leaf.IssuerName.RawData) &&
            now >= leaf.NotBefore.ToUniversalTime() && now <= leaf.NotAfter.ToUniversalTime();
    }

    internal static bool IsPrivateIpv4(string host)
    {
        if (!IPAddress.TryParse(host, out var address) || address.AddressFamily != AddressFamily.InterNetwork ||
            address.ToString() != host) return false;
        var b = address.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
            (b[0] == 192 && b[1] == 168);
    }

    internal Action<SslClientAuthenticationOptions> For(string connectionString)
    {
        var parsed = new NpgsqlConnectionStringBuilder(connectionString);
        if (parsed.Host != host || parsed.Port != port || parsed.SslMode != SslMode.VerifyFull ||
            !string.IsNullOrEmpty(parsed.RootCertificate))
            throw new InvalidOperationException("Staging certificate trust is bound to the private VerifyFull endpoint.");

        return options =>
        {
            options.TargetHost = serverName;
            options.CertificateChainPolicy = new X509ChainPolicy
            {
                TrustMode = X509ChainTrustMode.CustomRootTrust,
                RevocationMode = X509RevocationMode.NoCheck,
                CustomTrustStore = { certificate }
            };
            // Keep Npgsql's normal VerifyFull validation callback unchanged.
        };
    }

    internal NpgsqlDataSource CreateDataSource(string connectionString) =>
        new NpgsqlDataSourceBuilder(connectionString)
            .UseSslClientAuthenticationOptionsCallback(For(connectionString))
            .Build();

    public void Dispose() => certificate.Dispose();
}
