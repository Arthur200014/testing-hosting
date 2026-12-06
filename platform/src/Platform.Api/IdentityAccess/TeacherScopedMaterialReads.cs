using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Same response contracts as existing routes; authorization happens in SQL.
// Material sharing allows reading the asset, never reveals unrelated links.
internal static class TeacherScopedMaterialReads
{
    internal static Task<List<TeacherMaterialView>> Library(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct,MaterialReadPage? page=null,MaterialCatalogFilter? filter=null)
    {
        var folders=TeacherLibraryOwnership.Folders(p,db);
        var owned=TeacherLibraryOwnership.Materials(p,db);
        var shared=db.Database.SqlQueryRaw<TeacherLibraryOwnership.Key>("""
            SELECT workspace_id AS "WorkspaceId",material_id AS "ResourceId"
            FROM platform."TeacherMaterialShares" WHERE revoked_at IS NULL
            """);
        var query=new TeacherEducationalScope(p,db).Materials();
        if(filter is not null)
        {
            if(filter.Folder=="unfiled")
                query=query.Where(m=>m.FolderId==null||!folders.Any(f=>f.WorkspaceId==m.WorkspaceId&&f.ResourceId==m.FolderId));
            else if(Guid.TryParse(filter.Folder,out var id))
                query=query.Where(m=>m.FolderId==id&&folders.Any(f=>f.WorkspaceId==m.WorkspaceId&&f.ResourceId==id));
            query=filter.ApplyKind(query);
        }
        var ordered=page is null?query.OrderByDescending(m=>m.CreatedAt).ThenBy(m=>m.Id):page.Apply(query);
        return ordered.Select(m=>new TeacherMaterialView(m.Id,m.Title,m.Url,m.CreatedAt,m.FileAssetId,
                m.FileAsset==null?null:m.FileAsset.FileName,m.FileAsset==null?null:(long?)m.FileAsset.SizeBytes,
                m.FileAsset==null?null:m.FileAsset.ContentType,m.Revision,
                folders.Any(f=>f.WorkspaceId==m.WorkspaceId&&f.ResourceId==m.FolderId)?m.FolderId:null,
                owned.Any(o=>o.WorkspaceId==m.WorkspaceId&&o.ResourceId==m.Id),
                owned.Any(o=>o.WorkspaceId==m.WorkspaceId&&o.ResourceId==m.Id)||shared.Any(o=>o.WorkspaceId==m.WorkspaceId&&o.ResourceId==m.Id))).ToListAsync(ct);
    }
    internal static async Task<MaterialCatalogResult> Catalog(ClaimsPrincipal p,PlatformDbContext db,MaterialReadPage page,MaterialCatalogFilter filter,CancellationToken ct)
    {
        var rows=await Library(p,db,ct,page,filter);
        var totals=await MaterialCatalogFilter.TotalsAsync(new TeacherEducationalScope(p,db).Materials(),ct);
        var visible=(await Folders(p,db,ct)).Select(f=>f.Id).ToHashSet();
        // Raw folder IDs never leave the server for a restricted teacher without folder ownership.
        totals=totals.GroupBy(t=>new{FolderId=t.FolderId is Guid id&&visible.Contains(id)?t.FolderId:null,t.IsFile})
            .Select(g=>new MaterialFolderTotal(g.Key.FolderId,g.Key.IsFile,g.Sum(t=>t.Count),g.Sum(t=>t.UsedBytes))).ToList();
        return MaterialCatalogFilter.Result(page,rows,totals);
    }
    internal static Task<List<TeacherLibraryFolder>> Folders(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var folders=TeacherLibraryOwnership.Folders(p,db);
        return db.TeacherLibraryFolders.AsNoTracking().Where(f=>folders.Any(o=>o.WorkspaceId==f.WorkspaceId&&o.ResourceId==f.Id))
            .OrderBy(f=>f.Title).ThenBy(f=>f.Id).ToListAsync(ct);
    }
    internal static Task<List<TeacherClassTopicView>> Topics(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
        new TeacherEducationalScope(p,db).Topics().OrderBy(t=>t.SortOrder).ThenBy(t=>t.CreatedAt).ThenBy(t=>t.Id)
            .Select(t=>new TeacherClassTopicView(t.Id,t.IndividualClassId,t.GroupClassId,t.Title,t.Plan,
                t.SortOrder,t.CreatedAt,t.CompletedAt,t.CompletionRevision)).ToListAsync(ct);

    internal static Task<List<TeacherLessonTopicSet>> LessonTopics(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        var topics=scope.Topics();
        return scope.Lessons().Where(l=>!db.TeacherLessonTopicLinks.Any(link=>link.WorkspaceId==l.WorkspaceId&&
            link.LessonId==l.Id&&!topics.Any(t=>t.Id==link.TopicId&&t.WorkspaceId==link.WorkspaceId&&
                t.IndividualClassId==l.IndividualClassId&&t.GroupClassId==l.GroupClassId)))
            .OrderBy(l=>l.Id).Select(l=>new TeacherLessonTopicSet(l.Id,l.TopicRevision,
                db.TeacherLessonTopicLinks.Where(link=>link.WorkspaceId==l.WorkspaceId&&link.LessonId==l.Id)
                    .OrderBy(link=>link.TopicId).Select(link=>link.TopicId).ToArray())).ToListAsync(ct);
    }
    internal static Task<List<TeacherClassMaterialView>> ClassLinks(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        return (from l in scope.ClassMaterialLinks()
            join m in scope.Materials() on new{l.WorkspaceId,l.MaterialId} equals new{m.WorkspaceId,MaterialId=m.Id}
            orderby l.CreatedAt descending,l.Id
            select new TeacherClassMaterialView(l.Id,m.Id,l.IndividualClassId,l.GroupClassId,m.Title,m.Url,l.CreatedAt,
                m.FileAssetId,m.FileAsset==null?null:m.FileAsset.FileName,m.FileAsset==null?null:(long?)m.FileAsset.SizeBytes,
                m.FileAsset==null?null:m.FileAsset.ContentType)).ToListAsync(ct);
    }
    internal static Task<List<TeacherLessonMaterialView>> LessonLinks(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        return (from l in scope.LessonMaterialLinks()
            join m in scope.Materials() on new{l.WorkspaceId,l.MaterialId} equals new{m.WorkspaceId,MaterialId=m.Id}
            orderby l.CreatedAt descending,l.Id
            select new TeacherLessonMaterialView(l.Id,l.LessonId,m.Id,m.Title,m.Url,l.CreatedAt,
                m.FileAssetId,m.FileAsset==null?null:m.FileAsset.FileName,m.FileAsset==null?null:(long?)m.FileAsset.SizeBytes,
                m.FileAsset==null?null:m.FileAsset.ContentType)).ToListAsync(ct);
    }
    internal static Task<List<TeacherTopicMaterialView>> TopicLinks(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        return (from l in scope.TopicMaterialLinks()
            join m in scope.Materials() on new{l.WorkspaceId,l.MaterialId} equals new{m.WorkspaceId,MaterialId=m.Id}
            orderby l.CreatedAt descending,l.Id
            select new TeacherTopicMaterialView(l.Id,l.TopicId,m.Id,m.Title,m.Url,l.CreatedAt,
                m.FileAssetId,m.FileAsset==null?null:m.FileAsset.FileName,m.FileAsset==null?null:(long?)m.FileAsset.SizeBytes,
                m.FileAsset==null?null:m.FileAsset.ContentType)).ToListAsync(ct);
    }
    internal static Task<List<TeacherTopicTaskView>> TopicTasks(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var topics=new TeacherEducationalScope(p,db).Topics();
        return (from l in db.TeacherTopicTaskLinks.AsNoTracking()
            join t in db.NativeHomeworkTasks.AsNoTracking()
                on new{l.WorkspaceId,l.TaskId,l.ProgramId} equals new{t.WorkspaceId,TaskId=t.Id,t.ProgramId}
            where topics.Any(x=>x.WorkspaceId==l.WorkspaceId&&x.Id==l.TopicId)
            orderby l.CreatedAt,l.Id
            select new TeacherTopicTaskView(l.Id,l.TopicId,l.TaskId,l.ProgramId,t.Title,t.Prompt,l.CreatedAt)).ToListAsync(ct);
    }
    internal static Task<FileDownload?> Download(ClaimsPrincipal p,PlatformDbContext db,Guid id,CancellationToken ct)
    {
        var materials=new TeacherEducationalScope(p,db).Materials();
        return (from f in db.TeacherFileAssets.AsNoTracking()
            join c in db.TeacherFileContents.AsNoTracking() on new{f.WorkspaceId,FileId=f.Id} equals new{c.WorkspaceId,c.FileId}
            where f.Id==id&&f.DeletedAt==null&&materials.Any(m=>m.WorkspaceId==f.WorkspaceId&&m.FileAssetId==f.Id)
            select new FileDownload(c.Bytes,f.ContentType,f.FileName)).SingleOrDefaultAsync(ct);
    }
    internal static Task<List<TeacherRecordingView>> Recordings(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        return (from r in scope.Recordings()
            join l in scope.Lessons() on new{r.WorkspaceId,r.LessonId} equals new{l.WorkspaceId,LessonId=l.Id}
            orderby l.LessonAt descending,r.CreatedAt descending,r.Id
            select new TeacherRecordingView(r.Id,r.LessonId,r.Title,r.SourceUrl,r.Revision,r.IsAvailable,r.AccessUntil,
                r.CreatedAt,l.LessonAt,l.Title,l.IndividualClassId,l.GroupClassId)).ToListAsync(ct);
    }
    internal static Task<string?> RecordingSource(ClaimsPrincipal p,PlatformDbContext db,Guid id,CancellationToken ct)=>
        new TeacherEducationalScope(p,db).Recordings().Where(r=>r.Id==id).Select(r=>r.SourceUrl).SingleOrDefaultAsync(ct);
}
