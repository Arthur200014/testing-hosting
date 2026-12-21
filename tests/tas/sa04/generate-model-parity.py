#!/usr/bin/env python3
"""Generate a test-only copy of the pre-refactor mapping from an exact Git commit."""
import pathlib
import subprocess
baseline = "e6fa92a66a46b7637428cba455d160ea24db3dcc"
source = subprocess.check_output(["git", "show", baseline + ":platform/src/Platform.Api/Persistence/PlatformDbContext.cs"], text=True)
start = source.index("public sealed class PlatformDbContext(")
sets = source.index("    public DbSet<Workspace> Workspaces", start)
old = source[:start] + "public sealed class Sa04BaselineContext(DbContextOptions<Sa04BaselineContext> options) : DbContext(options)\n{\n" + source[sets:]
# SA-09 deliberately adds one nullable, bounded column after the refactor.
# The historical mapping is generated against current entity classes, so it
# discovers this field automatically as unbounded text without this exact overlay.
asset_title = "entity.Property(x=>x.Sha256).HasMaxLength(64);entity.Property(x=>x.UploadTitle).HasMaxLength(250);"
if old.count(asset_title) != 1:
    raise RuntimeError("The historic SA-04 file metadata mapping changed")
old = old.replace(asset_title, asset_title + "\n            entity.Property(x=>x.PrimaryObjectKey).HasMaxLength(96);", 1)
test_dir = pathlib.Path("platform/tests/Platform.Api.IntegrationTests")
(test_dir / "Sa04BaselineContext.generated.cs").write_text(old)
(test_dir / "Sa04ModelParity.generated.cs").write_text("""using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa04ModelParity
{
    [Fact]
    public void RelationalCreateSqlExactlyMatchesPreRefactorModel()
    {
        // GenerateCreateScript does not connect to any database.
        const string cs = "Host=localhost;Database=platform_tests;Username=platform_tests;Password=unused";
        using var old = new Sa04BaselineContext(new DbContextOptionsBuilder<Sa04BaselineContext>().UseNpgsql(cs).Options);
        using var next = new PlatformDbContext(new DbContextOptionsBuilder<PlatformDbContext>().UseNpgsql(cs).Options);
        Assert.Equal(old.Database.GenerateCreateScript(), next.Database.GenerateCreateScript());
    }
}
""")
