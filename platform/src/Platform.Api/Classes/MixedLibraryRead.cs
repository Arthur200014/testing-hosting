using System.Globalization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Primitives;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

// Newest mixed catalog: independently bounded material and task queries.
// The order is exact UTC timestamp descending, materials before tasks at
// identical timestamps, then ID ascending. The cursor is only a position;
// both sources reapply their existing authorization on every request.
internal sealed record MixedLibraryRead(MaterialReadPage Page,string? AfterKind)
{
    internal static bool TryParse(StringValues sizes,StringValues cursors,out MixedLibraryRead read)
    {
        read=null!;
        if(cursors.Count==0)
        {
            if(!MaterialReadPage.TryParse(sizes,cursors,out var first))return false;
            read=new(first,null);return true;
        }
        if(cursors.Count!=1||cursors[0] is not { } cursor||cursor.Length<3)return false;
        var kind=cursor[^2..];
        if(kind is not (".m" or ".t"))return false;
        if(!MaterialReadPage.TryParse(sizes,new StringValues(cursor[..^2]),out var page))return false;
        read=new(page,kind);return true;
    }

    internal async Task<MixedLibraryResult> ReadAsync(ClaimsPrincipal p,PlatformDbContext db,
        TeacherMaterialService materials,bool restricted,CancellationToken ct)
    {
        var workspace=Guid.Parse(p.FindFirstValue("workspace_id")!);
        // Keep one lookahead item per source, even if the other source fills the page.
        var materialPage=Page with {Size=Page.Size+1,AfterId=AfterKind==".t"?null:Page.AfterId};
        var filter=new MaterialCatalogFilter("","all");
        var materialResult=restricted
            ? await TeacherScopedMaterialReads.Catalog(p,db,materialPage,filter,ct)
            : await materials.CatalogAsync(workspace,materialPage,filter,ct);
        var taskQuery=restricted?new TeacherEducationalScope(p,db).NativeTasks()
            :db.NativeHomeworkTasks.AsNoTracking().Where(t=>t.WorkspaceId==workspace);
        var taskCount=await taskQuery.CountAsync(ct);
        if(Page.AfterAt is { } at)
        {
            if(AfterKind==".m")taskQuery=taskQuery.Where(t=>t.CreatedAt<=at);
            else if(Page.AfterId is { } id)taskQuery=taskQuery.Where(t=>t.CreatedAt<at||(t.CreatedAt==at&&t.Id.CompareTo(id)>0));
        }
        var taskRows=await taskQuery.OrderByDescending(t=>t.CreatedAt).ThenBy(t=>t.Id)
            .Take(Page.Size+1).Select(t=>new NativeTaskView(t.Id,t.ProgramId,t.Title,t.Prompt,t.CreatedAt)).ToListAsync(ct);
        var merged=materialResult.Items.Select(m=>new Entry(m.CreatedAt,m.Id,".m",m,null))
            .Concat(taskRows.Select(t=>new Entry(t.CreatedAt,t.Id,".t",null,t)))
            .OrderByDescending(x=>x.At).ThenBy(x=>x.Kind,StringComparer.Ordinal).ThenBy(x=>x.Id)
            .Take(Page.Size+1).ToArray();
        var rows=merged.Take(Page.Size).ToArray();
        var last=rows.LastOrDefault();
        var cursor=merged.Length>Page.Size&&last!=null?
            last.At.UtcTicks.ToString(CultureInfo.InvariantCulture)+"."+last.Id.ToString("N")+last.Kind:null;
        return new(1,rows.Where(x=>x.Material!=null).Select(x=>x.Material!).ToArray(),
            rows.Where(x=>x.Task!=null).Select(x=>x.Task!).ToArray(),
            rows.Select(x=>(x.Kind==".m"?"material:":"task:")+x.Id.ToString("D")).ToArray(),
            cursor,materialResult.Totals,taskCount);
    }
    private sealed record Entry(DateTimeOffset At,Guid Id,string Kind,TeacherMaterialView? Material,NativeTaskView? Task);
}
internal sealed record MixedLibraryResult(int MixedVersion,TeacherMaterialView[] Items,NativeTaskView[] Tasks,
    string[] Order,string? NextCursor,List<MaterialFolderTotal> Totals,int TaskCount);
