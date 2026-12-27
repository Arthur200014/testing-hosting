using Npgsql;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

// Explicit opt-in; never runs a reset in general CI or with another database.
internal sealed class PracticeQaLoopbackFactAttribute : FactAttribute
{
    internal static bool IsAllowed()
    {
        if(Environment.GetEnvironmentVariable("TAS_PRACTICE_QA_LOCAL") != "1")return false;
        try
        {
            var c=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
            return c.Host=="127.0.0.1" && c.Port==15432 && c.Database=="platform_tests" &&
                c.Username=="platform_tests" && c.Multiplexing==false;
        }
        catch(ArgumentException){return false;}
    }
    public PracticeQaLoopbackFactAttribute()
    {
        if(!IsAllowed())Skip="Requires explicit TAS_PRACTICE_QA_LOCAL=1 and the disposable practice loopback database.";
    }
}
