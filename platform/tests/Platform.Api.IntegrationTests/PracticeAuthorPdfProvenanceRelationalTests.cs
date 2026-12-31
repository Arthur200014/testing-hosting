using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using A=TestingHosting.Platform.Practice.PracticeAuthorPdfProvenance;
namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    private sealed class AuthorPdfFixture(Guid w):IPracticeAssetStore
    {
        private readonly Dictionary<string,byte[]> saved=new(StringComparer.Ordinal);
        public bool WritesTo(Guid workspace)=>workspace==w;
        public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef r,byte[] b,CancellationToken ct){if(r.WorkspaceId!=w||!r.Matches(b))return Task.FromResult(PracticeAssetWrite.Integrity);saved[r.Id]=b;return Task.FromResult(PracticeAssetWrite.Verified);}
        public Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef r,CancellationToken ct)=>Task.FromResult(r.WorkspaceId==w&&saved.TryGetValue(r.Id,out var b)&&r.Matches(b)?b:null);
        internal int Count=>saved.Count;
    }
    [PracticeQaLoopbackFact] public async Task PracticeQaRegisteredAuthorPdfPackageAtomicInsert()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");var path=Environment.GetEnvironmentVariable("TAS_AUTHOR_PDF_LOCAL_PACKAGE");if(string.IsNullOrEmpty(path))return;using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-author-pdf","qa-author-pdf@example.invalid","owner");var w=north.WorkspaceId;await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=new AuthorPdfFixture(w);var dir=Directory.CreateTempSubdirectory("qa-author-pdf-relational-");try{
            var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path,ct),dir.FullName,ct);var data=loaded.Content;var pinned=A.Scopes.Single();
            await A.RequireFreshAsync(db,w,data,ct);Assert.Equal(0,store.Count);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'qa-unrelated',{pinned.BankTitle})""",ct);
            Assert.Equal("PRACTICE_AUTHOR_PDF_BANK_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ApplyAsync(db,store,w,data,100000,ct))).Message);Assert.Equal(0,store.Count);await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeBanks" WHERE workspace_id={w} AND bank_id='qa-unrelated'""",ct);
            var r=await PracticeImport.ApplyAsync(db,store,w,data,100000,ct);Assert.Equal(15,r.Tasks);Assert.Equal(4,store.Count);Assert.False(r.AlreadyCommitted);Assert.True((await PracticeImport.ApplyAsync(db,store,w,data,100000,ct)).AlreadyCommitted);
            Assert.Equal(15,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND bank_id={pinned.BankId} AND source_ref LIKE 'MathStart | PDF SHA-256 %'""").SingleAsync(ct));
            Assert.Equal(15,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={A.ReceiptProvider}""").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND bank_id='bank-zadach-fipi'""").SingleAsync(ct));
            foreach(var g in data.Manifest.Tasks.GroupBy(t=>t.StimulusId)){var ids=await db.Database.SqlQuery<Guid>($"""SELECT task_id AS "Value" FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND stimulus_id={g.Key} ORDER BY stimulus_position""").ToArrayAsync(ct);Assert.Equal(g.OrderBy(t=>t.Number).Select(t=>PracticeImport.StableId(w,pinned.Provider,"task",t.SourceId)),ids);}
            Assert.Equal("PRACTICE_AUTHOR_PDF_DUPLICATE_CONDITION",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>A.RequireFreshAsync(db,w,data,ct))).Message);
        }finally{dir.Delete(true);}
    }
}
