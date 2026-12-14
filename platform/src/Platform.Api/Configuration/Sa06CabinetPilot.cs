namespace TestingHosting.Platform.Configuration;

// A renderer capability only. Never use it to authorize API data or actions.
internal static class Sa06CabinetPilot
{
    public static bool Allows(IConfiguration configuration, string role, Guid workspaceId, Guid membershipId)
    {
        if (!bool.TryParse(configuration["Sa06Pilot:Enabled"], out var enabled) || !enabled)
            return false;
        var cohort = configuration["Sa06Pilot:Cohort"];
        if (string.IsNullOrEmpty(cohort) || cohort.Length > 2400)
            return false;

        // The entire configuration is fail-closed, even if a valid matching row precedes a bad row.
        var entries = cohort.Split(';');
        if (entries.Length > 24) return false;
        var allowed = new HashSet<(string Role, Guid Workspace, Guid Membership)>();
        foreach (var entry in entries)
        {
            var parts = entry.Split('|');
            if (parts.Length != 3 || parts[0] is not ("teacher" or "student") ||
                !Guid.TryParseExact(parts[1], "D", out var workspace) || workspace == Guid.Empty ||
                !Guid.TryParseExact(parts[2], "D", out var membership) || membership == Guid.Empty ||
                !allowed.Add((parts[0], workspace, membership)))
                return false;
        }
        return allowed.Contains((role, workspaceId, membershipId));
    }
}
