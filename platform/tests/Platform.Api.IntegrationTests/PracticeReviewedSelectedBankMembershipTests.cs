using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
using M=TestingHosting.Platform.Practice.PracticeReviewedSelectedBankMembership;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeReviewedSelectedBankMembershipTests
{
    [Fact] public async Task UnknownReviewArchiveCannotAuthorizeMembership()
    {
        var zip=PracticeOfficialFipiMembershipTests.Zip(("review-only-evidence.json",[1,2,3]));
        Assert.Equal("PRACTICE_SELECTED_BANK_UNREGISTERED_PROOF",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.TryLoadAsync(zip,CancellationToken.None))).Message);
        Assert.Null(await M.TryLoadAsync(PracticeOfficialFipiMembershipTests.Zip(("manifest.json",[1])),CancellationToken.None));
    }
    [Fact] public void ReceiptRequiresExactSelectedBankOrdinalAndLiteralBadge()
    {
        const string url="https://bank-zadach.ru/tasks/ba6a0453-3ccb-47f7-b8ad-0831d984c816?bank=Real-EGE",href="https://bank-zadach.ru/task/qa-test-slug";
        var row=JsonSerializer.SerializeToElement(new{ordinal=1,href,badges=new[]{"ФИПИ","ЕГЭ 2026 (резерв)"}});var receipt=JsonSerializer.SerializeToElement(new{rows=new[]{row},sourceCount=1,number=4,selectedBank="ЕГЭ прошлых лет",sourceUrl=url,pdfSha256=new string('a',64)});
        Assert.True(M.ValidBank("bank-zadach-past-ege","ЕГЭ прошлых лет",url,["ЕГЭ 2026 (резерв)"]));Assert.False(M.ValidBank("bank-zadach-past-ege","ЕГЭ прошлых лет",url,["ФИПИ"]));Assert.False(M.ValidBank("bank-zadach-profimatika","Профиматика",url,["Профиматика"]));
        Assert.True(M.MatchesReceipt(receipt,row,1,4,"ЕГЭ прошлых лет",url,new string('a',64),href));Assert.False(M.MatchesReceipt(receipt,row,2,4,"ЕГЭ прошлых лет",url,new string('a',64),href));Assert.False(M.MatchesReceipt(receipt,row,1,6,"ЕГЭ прошлых лет",url,new string('a',64),href));Assert.False(M.MatchesReceipt(receipt,row,1,4,"ЕГЭ прошлых лет",url,new string('b',64),href));
    }
    [Fact] public async Task RegisteredExactPortableArchiveOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_REVIEWED_SELECTED_BANK_LOCAL_ARCHIVE");if(string.IsNullOrEmpty(path))return;
        var loaded=Assert.IsType<M.Loaded>(await M.TryLoadAsync(await File.ReadAllBytesAsync(path),CancellationToken.None));Assert.Equal(9,loaded.Entries.Length);Assert.Equal(6,loaded.Entries.Count(e=>e.BankId=="bank-zadach-past-ege"));Assert.Equal(3,loaded.Entries.Count(e=>e.BankId=="bank-zadach-profimatika"));Assert.All(loaded.Entries,e=>Assert.DoesNotContain(e.Existing,b=>b.BankId==e.BankId));
    }
}
