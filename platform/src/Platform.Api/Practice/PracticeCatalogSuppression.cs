using System.Data;
using System.Diagnostics.CodeAnalysis;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;
// Deliberately limited to the independently reviewed nine old/official pairs.
internal static class PracticeCatalogSuppression
{
 internal const string Schema="tas-exact-profile-duplicate-suppression-v1", Migration="20270101000000_PracticeCatalogSuppression";
 internal const string FipiSource="https://ege.fipi.ru/bank/index.php?proj=AC437B34557F88EA4115D2F374B0A07B";
 internal const string ArchiveSha="4ed4e12c902527ef01a3f2a1ef32dc55beb9145f6963bfdb2eff1075cecf5ff1";
 internal sealed record Proof(string OldSource,string OldDigest,string NewSource,string NewDigest,string EvidenceSha);
 internal static readonly Proof[] Reviewed=[
  new("9cd45824-0b3e-4c62-b4c4-dcd25c6060df","a2c650388569358bad5cd1888053b965b52dce64af89b64a8ff055b36da8299f","fipi:6B5C41","b5a6db0fb4e1a5d47930b30eef1017905410e251a90e87261e7f0f46a07a5ad6","1c9bb5a81de2b78853d3d81989eae5c02ab926a835ac750eb53d9aaba54e1aae"),
  new("pdf:481d49e0be8f58b3b7e2c73af639d24b7373405e6173ebd6a511f3f799739a12:1","0b0bfab2718d0d3455b51132841d20afc6b17740d2344bc74e681edab0e68fb5","fipi:78A6C2","2bad01d4da0d82806452e6f3bbf3dd26c2d988a41bb571f08a9035a5713c20cf","a9f429e8191c20dae52ff65e60b814ac3bd0b8a1c0e523ea8bc132ca7b793d18"),
  new("pdf:eb37df936d27c5fc3c62e7f21492a927dfdeba09c7025bc94e2e3f2606a6a9cd:1","7ef79b6e9320ff8120ea75ab7267f2286cfa1262cef9687c069649fe165f04ea","fipi:D888F6","ec75be3ede2b40b4c4815eb08560a55533a52f486ed8a522182d0c54162a307c","ff4773e94b36be03c57508ded249584a13aad4e9dc6bd6bc4b2c0abe6d9bd3cb"),
  new("pdf:d75eecfdcb83bfcb4c42eb6db1e5ff0fe19e85380e4698b232343f1816267e7e:1","942ba2f40c61d79d1890185d363dc3667a246e8f7a697fe43d3601ee1b3992d4","fipi:369392","76df6cf733a73bbd14508b76be9020ae88706dd1248fb4aa4c7e571f9a6927e8","b68c91bf48c97227bce03a6e29a691bfc0b6d4c0008aa0a81340d9c432815412"),
  new("pdf:d75eecfdcb83bfcb4c42eb6db1e5ff0fe19e85380e4698b232343f1816267e7e:2","a0eb7386b1981fc2ffc878db0a95c314a0afc9d1961d942d2fb3d534f6aff1fd","fipi:8476CC","5365c00bed037455b74408ec943d024a40bed758833a1868521f837e1e996062","6eb1359d9eb88d99431bcbb4c18c9f8f0bbbd96e7aa7b543f156855a126fa90c"),
  new("logarifmicheskie-neravenstva-s-peremennym-osnovaniem-reshite-neravenstvo-log49x-4-2","3e9c3ffe16f683d17abf957dca526207835ad00fb1563d5d2b695d7cb9bdd6bc","fipi:BFE0D0","aa43fc4740db5a0c6b6e670bbd1fdd2ae98f0ddfd68aa2aec40671c24f526029","1f2f4e52caf7c4035582afc87237f98fc2c96476f5b5eeab7c0511898c73e2a3"),
  new("pdf:b5bc4d913fc940cfd367fa8947eeb12f1fbf549aea1a3ab7e41ee597ff641284:3","e64e818ff64b64a45d89c44767e46bc94b6b18dd9b6c0f9703af6ead62a5a0cc","fipi:0B62CD","d181a710f70e98b37fa64307a079a7306aae0ea68ad82ddfa53d3b41d484e2bd","67cd244df1c33bd0d0a7a23b699b179033b812e557e6d3dcbab23b26a43d87a2"),
  new("pdf:5dc593d5f3acf6acc572c36f9677c6dd70ea5a121f0eacc1fd9706e817f84f47:5","6503f401ca102523f197bd0f70895148b39b610f973aea200537b70bcdc367a0","fipi:4B165E","a7f453186bf1dde7c1af3a1882d945b69693df55eafe1cdc62e7f8e5e8b1d7dd","270c63432faf8d0d90005dde637ce68f002cc65fd1bccb54351887384391793b"),
  new("pdf:5dc593d5f3acf6acc572c36f9677c6dd70ea5a121f0eacc1fd9706e817f84f47:6","335e075096002bcc1b08f5f74d77a1d9aa62c981c26c782e3065bed3aed3ffec","fipi:8F4718","b8ebf28d29ffec82e219544106babcb5c7c43d437d0d48b5c7a504da8d58031c","10af7d22f6d5b5b46319e834e648bbd6ff67d1f3dd806e55b480c55ea7fca957"),
 ];
 internal sealed record Entry(string OfficialSourceId,int ExpectedCanonicalRevision,string ExpectedCanonicalDigest,int ExpectedDuplicateRevision,string ExpectedDuplicateDigest);
 internal sealed record Request(string Schema,string Action,Entry[] Entries);
 internal sealed record Submission(Request Request,string Plan);
 internal sealed record Current(Guid Id,int Revision,string Digest,string Exam,string Subject,int Number,string? FamilyId,string? StimulusId,string Provider,string SourceId);
 internal sealed record Bank(string BankId,string SourceRef,int? Year);
 internal sealed record Pins(int Variants,int Skills,int HomeworkTasks,int HomeworkAssignments,int StudioAssessments,int ReviewedKnowledge);
 internal sealed record Ledger(Guid CanonicalId,int DuplicateRevision,int CanonicalRevision,string ArchiveRequest,string ArchiveSnapshot,string? RestoreRequest,string? RestoreSnapshot,DateTimeOffset? RestoredAt);
 internal sealed record Change(Entry Entry,Proof Proof,Current Canonical,Current Duplicate,Bank[] CanonicalBanks,Bank[] DuplicateBanks,Bank[] AddedBanks,Pins CanonicalPins,Pins DuplicatePins,int NextCanonicalRevision,string NextCanonicalDigest);
 static string Hash(object x)=>PracticeReviewedClassification.Hash(x);
 static void Need([DoesNotReturnIf(false)] bool condition,string code){if(!condition)throw new PracticeImportRejected("PRACTICE_DUPLICATE_"+code);}
 internal static bool Valid(Request? r)=>r is not null&&r.Schema==Schema&&r.Action is "archive" or "restore"&&r.Entries is {Length:>0 and <=9}&&r.Entries.All(e=>e is not null&&Reviewed.Any(p=>p.NewSource==e.OfficialSourceId)&&e.ExpectedCanonicalRevision is >0 and <int.MaxValue&&e.ExpectedDuplicateRevision is >0 and <int.MaxValue&&PracticeAssetRef.ValidDigest(e.ExpectedCanonicalDigest??"")&&PracticeAssetRef.ValidDigest(e.ExpectedDuplicateDigest??""))&&r.Entries.Select(e=>e.OfficialSourceId).Distinct().Count()==r.Entries.Length;
 // Fresh selections must not resolve archived identities. Existing pinned reads remain physical.
 internal static async Task<bool> IsSelectable(PlatformDbContext db,Guid workspace,IEnumerable<Guid> ids,CancellationToken ct,bool fenceWrite=false)
 {
  var requested=ids.Distinct().ToArray();if(requested.Length==0)return true;
  if(fenceWrite){if(db.Database.CurrentTransaction is null)throw new InvalidOperationException("Fresh selection requires a transaction.");var key=$"tas-practice:catalog:{workspace:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({key},0))",ct);}
  return requested.Length==await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeCatalogTasks" WHERE workspace_id={workspace} AND id=ANY({requested})""").SingleAsync(ct);
 }
 static Guid Id(Guid w,string provider,string source)=>PracticeImport.StableId(w,provider,"task",source);
 static Task<Current?> Read(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)=>db.Database.SqlQuery<Current>($"""
 SELECT t.id AS "Id",r.revision AS "Revision",r.content_digest AS "Digest",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.family_id AS "FamilyId",r.stimulus_id AS "StimulusId",t.provider AS "Provider",t.source_id AS "SourceId"
 FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} AND t.id={id}
 """).SingleOrDefaultAsync(ct);
 static Task<Bank[]> Banks(PlatformDbContext db,Guid w,Current c,CancellationToken ct)=>db.Database.SqlQuery<Bank>($"""
 SELECT bank_id AS "BankId",source_ref AS "SourceRef",year AS "Year" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id={c.Id} AND revision={c.Revision} ORDER BY bank_id,source_ref,year
 """).ToArrayAsync(ct);
 static Task<Pins> ReadPins(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)=>db.Database.SqlQuery<Pins>($"""
 SELECT (SELECT count(*)::int FROM platform."PracticeVariantTasks" WHERE workspace_id={w} AND task_id={id}) AS "Variants",
 (SELECT count(*)::int FROM platform."PracticeSkillTasks" WHERE workspace_id={w} AND task_id={id}) AS "Skills",
 (SELECT count(*)::int FROM platform."NativeHomeworkTaskPracticePins" WHERE workspace_id={w} AND practice_task_id={id}) AS "HomeworkTasks",
 (SELECT count(*)::int FROM platform."NativeHomeworkAssignmentPracticePins" WHERE workspace_id={w} AND practice_task_id={id}) AS "HomeworkAssignments",
 (SELECT count(*)::int FROM platform."StudioBankAssessmentItems" WHERE workspace_id={w} AND task_id={id}) AS "StudioAssessments",
 (SELECT count(*)::int FROM platform."StudioReviewedKnowledgeEvidence" WHERE workspace_id={w} AND task_id={id}) AS "ReviewedKnowledge"
 """).SingleAsync(ct);
 static Task<Ledger?> State(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)=>db.Database.SqlQuery<Ledger>($"""
 SELECT canonical_id AS "CanonicalId",duplicate_revision AS "DuplicateRevision",canonical_revision AS "CanonicalRevision",archive_request AS "ArchiveRequest",archive_snapshot AS "ArchiveSnapshot",restore_request AS "RestoreRequest",restore_snapshot AS "RestoreSnapshot",restored_at AS "RestoredAt" FROM platform."PracticeCatalogSuppressions" WHERE workspace_id={w} AND duplicate_id={id}
 """).SingleOrDefaultAsync(ct);
 internal static async Task<Change[]> Prepare(PlatformDbContext db,Guid w,Request r,CancellationToken ct)
 {
  Need(Valid(r),"REQUEST");var changes=new List<Change>();
  foreach(var e in r.Entries.OrderBy(e=>e.OfficialSourceId,StringComparer.Ordinal)){
   var p=Reviewed.Single(p=>p.NewSource==e.OfficialSourceId);var old=await Read(db,w,Id(w,"bank-zadach-pdf",p.OldSource),ct);var dup=await Read(db,w,Id(w,"fipi-official",p.NewSource),ct);Need(old is not null&&dup is not null,"STALE");
   Need(old!.Provider=="bank-zadach-pdf"&&old.SourceId==p.OldSource&&dup!.Provider=="fipi-official"&&dup.SourceId==p.NewSource,"IDENTITY");
   Need(old.Revision==e.ExpectedCanonicalRevision&&old.Digest==e.ExpectedCanonicalDigest&&dup!.Revision==e.ExpectedDuplicateRevision&&dup.Digest==e.ExpectedDuplicateDigest,"STALE");
   if(r.Action=="archive")Need(old.Exam=="ЕГЭ (профильный уровень)"&&old.Subject=="Математика"&&old.Exam==dup.Exam&&old.Subject==dup.Subject&&old.Number==dup.Number&&old.FamilyId is null&&dup.FamilyId is null&&old.StimulusId is null&&dup.StimulusId is null,"SCOPE");
   var state=await State(db,w,dup.Id,ct);var ob=await Banks(db,w,old,ct);var nb=await Banks(db,w,dup,ct);Bank[] added=[];
   if(r.Action=="archive"){
    Need(!await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE workspace_id={w} AND task_id={dup.Id}) AS "Value" """).SingleAsync(ct),"PLACEMENT_PIN_PROTECTED");
    Need(state is null&&old.Revision==2&&old.Digest==p.OldDigest&&dup.Revision==1&&dup.Digest==p.NewDigest,"PROOF_OR_STATE");
    Need(nb.Length>0&&nb.All(b=>b.BankId=="bank-zadach-fipi"&&b.SourceRef==FipiSource+" | ID "+p.NewSource[5..]&&b.Year is null)&&ob.Length>0,"BANK_SCOPE");
    // Copy only genuinely absent bank identity; preserve duplicate source row and independent refs in ledger.
    added=nb.Where(b=>!ob.Any(x=>x.BankId==b.BankId)).ToArray();
   }else Need(state is not null&&state.RestoredAt is null&&state.CanonicalId==old.Id&&state.DuplicateRevision<=dup.Revision,"STATE");
   var next=old.Revision+(added.Length>0?1:0);var digest=added.Length==0?old.Digest:Hash(new{kind=Schema,old.Id,old.Revision,old.Digest,duplicate=dup.Id,duplicateDigest=dup.Digest,proof=p.EvidenceSha,next,added});
   changes.Add(new(e,p,old,dup,ob,nb,added,await ReadPins(db,w,old.Id,ct),await ReadPins(db,w,dup.Id,ct),next,digest));
  }
  return changes.ToArray();
 }
 internal static async Task Commit(PlatformDbContext db,Guid w,Guid member,Request r,Change[] changes,string request,string snapshot,DateTimeOffset now,CancellationToken ct)
 {
  foreach(var c in changes){var id=c.Canonical.Id;var rev=c.Canonical.Revision;var next=c.NextCanonicalRevision;var duplicate=c.Duplicate.Id;var dr=c.Duplicate.Revision;
   if(r.Action=="restore"){
    Need(await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeCatalogSuppressions" SET restored_at={now},restored_by={member},restore_request={request},restore_snapshot={snapshot} WHERE workspace_id={w} AND duplicate_id={duplicate} AND canonical_id={id} AND restored_at IS NULL""",ct)==1,"STALE");continue;
   }
   if(next!=rev){
    Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
     INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
     SELECT workspace_id,task_id,{next},source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{c.NextCanonicalDigest} FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision={rev} AND content_digest={c.Canonical.Digest}
     """,ct)==1,"STALE");
    Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) SELECT workspace_id,task_id,{next},answer,solutions FROM platform."PracticeTaskAnswers" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct)==1,"ANSWER");
    await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) SELECT workspace_id,task_id,{next},asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) SELECT workspace_id,task_id,{next},exam,subject,number,topic,subtopic FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) SELECT workspace_id,task_id,{next},bank_id,source_ref,year FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct);
    foreach(var b in c.AddedBanks)await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{id},{next},{b.BankId},{b.SourceRef},{b.Year})""",ct);
    Need(await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET latest_revision={next} WHERE workspace_id={w} AND id={id} AND latest_revision={rev}""",ct)==1,"STALE");
   }
   await db.Database.ExecuteSqlInterpolatedAsync($"""
    INSERT INTO platform."PracticeCatalogSuppressions"(workspace_id,duplicate_id,canonical_id,duplicate_revision,canonical_previous_revision,canonical_revision,proof_sha256,archive_request,archive_snapshot,archived_by,archived_at)
    VALUES({w},{duplicate},{id},{dr},{rev},{next},{c.Proof.EvidenceSha},{request},{snapshot},{member},{now})
    """,ct);
  }
 }
 internal static void Map(RouteGroupBuilder owner){owner.MapPost("/duplicate-suppression/plan",Plan).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(65536));owner.MapPost("/duplicate-suppression/apply",Apply).RequireRateLimiting("file-uploads").WithMetadata(new RequestSizeLimitAttribute(65536));}
 static Task<IResult> Plan(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService auth,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(h,p,db,cfg,env,auth,clock,signer,false,ct);
 static Task<IResult> Apply(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService auth,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(h,p,db,cfg,env,auth,clock,signer,true,ct);
 static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
 static async Task<IResult> Run(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService auth,TimeProvider clock,PracticeImportPlanSigner signer,bool apply,CancellationToken ct){
  if(!PracticeOwnerBankMetadataEndpoints.Actor(p,out var w,out var member)||!PracticeOwnerBankMetadataEndpoints.ExactOrigin(h.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
  if(!h.Request.HasJsonContentType()||h.Request.ContentLength>65536)return Error(400,"PRACTICE_DUPLICATE_REQUEST");
  try{using var ms=new MemoryStream();await PracticeOwnerImportEndpoints.CopyBounded(h.Request.Body,ms,65536,ct);var bytes=ms.ToArray();var submit=apply?JsonSerializer.Deserialize<Submission>(bytes,PracticeReviewedClassification.Json):null;var r=apply?submit?.Request:JsonSerializer.Deserialize<Request>(bytes,PracticeReviewedClassification.Json);if(!Valid(r))return Error(400,"PRACTICE_DUPLICATE_REQUEST");
   var request=Hash(new{kind=Schema,request=r});var now=clock.GetUtcNow();if(apply&&!signer.Verify(submit?.Plan,w,member,request,now,out _))return Error(409,"PRACTICE_DUPLICATE_PLAN_MISMATCH");
   await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);if(!await HttpWriteAuthorization.TeacherAsync(p,db,auth,ct,clock,"workspace-owner"))return Results.Forbid();
   if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return Error(409,"PRACTICE_DUPLICATE_MIGRATION");
   var receipt=await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={Schema} AND snapshot_id={request}").SingleOrDefaultAsync(ct);
   if(receipt is not null){foreach(var e in r!.Entries){var state=await State(db,w,Id(w,"fipi-official",e.OfficialSourceId),ct);Need(state is not null&&(r.Action=="archive"?state.ArchiveRequest==request&&state.ArchiveSnapshot==receipt:state.RestoreRequest==request&&state.RestoreSnapshot==receipt),"RECEIPT");}if(apply&&(!signer.Verify(submit!.Plan,w,member,request,clock.GetUtcNow(),out var prior)||prior!=receipt))return Error(409,"PRACTICE_DUPLICATE_PLAN_MISMATCH");return Results.Ok(new{alreadyCommitted=true,snapshotDigest=receipt});}
   var changes=await Prepare(db,w,r!,ct);var snapshot=Hash(new{kind=Schema,workspace=w,request,changes});if(!apply)return Results.Ok(new{schema=Schema,archiveSha256=ArchiveSha,requestDigest=request,snapshotDigest=snapshot,changes,plan=signer.Create(w,member,request,snapshot,now),expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
   if(!signer.Verify(submit!.Plan,w,member,request,clock.GetUtcNow(),out var expected)||expected!=snapshot)return Error(409,"PRACTICE_DUPLICATE_PLAN_MISMATCH");await Commit(db,w,member,r!,changes,request,snapshot,now,ct);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{Schema},{request},{snapshot},{now})""",ct);await tx.CommitAsync(ct);return Results.Ok(new{alreadyCommitted=false,requestDigest=request,snapshotDigest=snapshot,changes});
  }catch(JsonException){return Error(400,"PRACTICE_DUPLICATE_REQUEST");}catch(IOException) when(!ct.IsCancellationRequested){return Error(400,"PRACTICE_DUPLICATE_REQUEST");}catch(PracticeImportRejected e){return Error(409,e.Message);}
 }
 internal static async Task GuardImports(PlatformDbContext db,Guid w,string provider,PracticeImportTask[] tasks,CancellationToken ct){if(tasks.Length==0)return;var ids=tasks.Select(t=>Id(w,provider,t.SourceId)).ToArray();Need(!await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCatalogSuppressions" WHERE workspace_id={w} AND (duplicate_id=ANY({ids}) OR canonical_id=ANY({ids}))) AS "Value" """).SingleAsync(ct),"REVIEWED_IMPORT");}
}
