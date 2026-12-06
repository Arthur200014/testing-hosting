using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Primitives;

namespace TestingHosting.Platform.Classes;

internal sealed record MaterialCatalogFilter(string Folder,string Kind)
{
    internal static bool TryParse(StringValues folder,StringValues kind,out MaterialCatalogFilter filter)
    {
        filter=null!;
        if(folder.Count>1||kind.Count>1)return false;
        var f=folder.Count==0?"":folder[0]??"";
        var k=kind.Count==0?"all":kind[0]??"";
        if(f!=""&&f!="unfiled"&&(!Guid.TryParseExact(f,"D",out var id)||id==Guid.Empty))return false;
        if(k is not ("all" or "file" or "material"))return false;
        filter=new(f,k);return true;
    }
    internal IQueryable<TeacherMaterial> ApplyKind(IQueryable<TeacherMaterial> query)=>Kind switch
    {
        "file"=>query.Where(m=>m.FileAssetId!=null),
        "material"=>query.Where(m=>m.FileAssetId==null),
        _=>query
    };
    internal IQueryable<TeacherMaterial> ApplyOwner(IQueryable<TeacherMaterial> query)
    {
        if(Folder=="unfiled")query=query.Where(m=>m.FolderId==null);
        else if(Guid.TryParse(Folder,out var id))query=query.Where(m=>m.FolderId==id);
        return ApplyKind(query);
    }
    internal static Task<List<MaterialFolderTotal>> TotalsAsync(IQueryable<TeacherMaterial> query,CancellationToken ct)=>
        query.GroupBy(m=>new{m.FolderId,IsFile=m.FileAssetId!=null})
            .Select(g=>new MaterialFolderTotal(g.Key.FolderId,g.Key.IsFile,g.Count(),
                g.Sum(m=>m.FileAsset==null?0L:(long)m.FileAsset.SizeBytes))).ToListAsync(ct);
    internal static MaterialCatalogResult Result(MaterialReadPage page,List<TeacherMaterialView> rows,
        List<MaterialFolderTotal> totals)
    {
        var result=page.Result(rows);
        return new(result.Items,result.NextCursor,totals);
    }
}
internal sealed record MaterialFolderTotal(Guid? FolderId,bool IsFile,int Count,long UsedBytes);
internal sealed record MaterialCatalogResult(TeacherMaterialView[] Items,string? NextCursor,List<MaterialFolderTotal> Totals);
