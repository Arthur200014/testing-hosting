using System.Security.Cryptography;
using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using System.Text;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

public sealed class TeacherLibraryFolder
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public required string Title { get; set; }
    public int Revision { get; set; } = 1;
    public DateTimeOffset CreatedAt { get; set; }
}
public sealed class TeacherLibraryFolderOperation
{
    public Guid WorkspaceId { get; set; }
    public Guid RequestId { get; set; }
    public required string Kind { get; set; }
    public Guid FolderId { get; set; }
    public required string PayloadHash { get; set; }
    public int ResultRevision { get; set; }
}
public sealed record CreateLibraryFolderRequest(Guid RequestId, string? Title);
public sealed record RenameLibraryFolderRequest(Guid RequestId, int ExpectedRevision, string? Title);
public sealed record MoveMaterialRequest(Guid RequestId, int ExpectedRevision, Guid? FolderId);
public sealed class TeacherLibraryFolderService(PlatformDbContext db, TimeProvider clock)
{
    public Task<List<TeacherLibraryFolder>> ListAsync(Guid workspace, CancellationToken ct) =>
        db.TeacherLibraryFolders.AsNoTracking().Where(x=>x.WorkspaceId==workspace).OrderBy(x=>x.Title).ThenBy(x=>x.Id).ToListAsync(ct);

    public Task<(int Status,object? Value)> WriteAsync(Guid workspace,Guid? id,Guid requestId,int expectedRevision,string? rawTitle,CancellationToken ct)=>
        WriteCoreAsync(workspace,id,requestId,expectedRevision,rawTitle,null,ct);
    internal Task<(int Status,object? Value)> WriteOwnedAsync(ClaimsPrincipal p,Guid? id,Guid requestId,int expectedRevision,string? rawTitle,CancellationToken ct)=>
        WriteCoreAsync(TeacherOperationalMutations.Workspace(p),id,requestId,expectedRevision,rawTitle,p,ct);
    private async Task<(int Status,object? Value)> WriteCoreAsync(Guid workspace,Guid? id,Guid requestId,int expectedRevision,string? rawTitle,
        ClaimsPrincipal? principal,CancellationToken ct)
    {
        var title=rawTitle?.Trim() ?? "";
        if(requestId==Guid.Empty || title.Length is <1 or >100 || (id.HasValue && expectedRevision<1)) return (400,"Укажите название папки длиной 1–100 символов и актуальную версию.");
        var kind=id.HasValue?"rename":"create";
        var hash=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(id+":"+expectedRevision+":"+title)));
        await using var tx=db.Database.CurrentTransaction is null?await db.Database.BeginTransactionAsync(ct):null;
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        var prior=await db.TeacherLibraryFolderOperations.AsNoTracking().SingleOrDefaultAsync(x=>x.WorkspaceId==workspace && x.RequestId==requestId && x.Kind==kind,ct);
        if(principal is not null)
        {
            var owned=TeacherLibraryOwnership.Folders(principal,db);
            if(id is Guid target&&!await owned.AnyAsync(o=>o.ResourceId==target,ct))return (404,null);
            if(prior is not null&&!await owned.AnyAsync(o=>o.ResourceId==prior.FolderId,ct))return (404,null);
        }
        if(prior is not null) return prior.PayloadHash==hash ? (200,new{Id=prior.FolderId,Revision=prior.ResultRevision}) : (409,"Запрос уже использован для другого изменения.");
        TeacherLibraryFolder folder;
        if(id is {} folderId) {
            var current=await db.TeacherLibraryFolders.SingleOrDefaultAsync(x=>x.WorkspaceId==workspace && x.Id==folderId,ct);
            if(current is null) return (404,null);
            if(current.Revision!=expectedRevision) return (409,"Папка изменилась. Обновите библиотеку.");
            folder=current;folder.Title=title;folder.Revision++;
        } else {
            folder=new(){Id=Guid.NewGuid(),WorkspaceId=workspace,Title=title,CreatedAt=clock.GetUtcNow()};
            db.TeacherLibraryFolders.Add(folder);
        }
        db.TeacherLibraryFolderOperations.Add(new(){WorkspaceId=workspace,RequestId=requestId,Kind=kind,FolderId=folder.Id,PayloadHash=hash,ResultRevision=folder.Revision});
        await db.SaveChangesAsync(ct);
        if(principal is not null&&id is null)await TeacherLibraryOwnership.AddFolder(principal,db,folder.Id,folder.CreatedAt,ct);
        if(tx is not null)await tx.CommitAsync(ct);
        return (200,new{folder.Id,folder.Revision});
    }
}
