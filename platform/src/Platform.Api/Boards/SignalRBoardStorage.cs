using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

internal sealed class SignalRBoardStorage(
    IConfiguration config, IWebHostEnvironment environment, NpgsqlDataSource? pinnedAppSource = null)
{
    internal NpgsqlConnection CreateConnection()
    {
        if (!environment.IsStaging())
            return new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));

        // A missing staging trust policy must not fall through to a raw connection.
        return (pinnedAppSource ?? throw new InvalidOperationException("Staging board storage requires the pinned app data source."))
            .CreateConnection();
    }
}
