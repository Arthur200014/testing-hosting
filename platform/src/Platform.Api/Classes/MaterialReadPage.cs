using System.Globalization;
using Microsoft.Extensions.Primitives;

namespace TestingHosting.Platform.Classes;

// A position, not an authorization credential. Each request reapplies tenant,
// deletion and current class/ownership/share predicates before paging.
internal sealed record MaterialReadPage(int Size, DateTimeOffset? AfterAt, Guid? AfterId)
{
    internal static bool TryParse(StringValues sizes,StringValues cursors,out MaterialReadPage page)
    {
        page=null!;
        if(sizes.Count!=1 || !int.TryParse(sizes[0],NumberStyles.None,CultureInfo.InvariantCulture,out var size) || size is <1 or >100 || cursors.Count>1)
            return false;
        if(cursors.Count==0){page=new(size,null,null);return true;}
        var token=cursors[0];
        if(token is null || token.Length>56) return false;
        var parts=token.Split('.');
        if(parts.Length!=2 || !long.TryParse(parts[0],NumberStyles.None,CultureInfo.InvariantCulture,out var ticks)
            || ticks<DateTimeOffset.MinValue.Ticks || ticks>DateTimeOffset.MaxValue.Ticks
            || !Guid.TryParseExact(parts[1],"N",out var id) || id==Guid.Empty) return false;
        page=new(size,new DateTimeOffset(ticks,TimeSpan.Zero),id);return true;
    }

    internal IQueryable<TeacherMaterial> Apply(IQueryable<TeacherMaterial> rows)
    {
        if(AfterAt is { } at)
        {
            if(AfterId is { } id)
                rows=rows.Where(x=>x.CreatedAt<at || (x.CreatedAt==at && x.Id.CompareTo(id)>0));
            else rows=rows.Where(x=>x.CreatedAt<at);
        }
        return rows.OrderByDescending(x=>x.CreatedAt).ThenBy(x=>x.Id).Take(Size+1);
    }

    internal MaterialPageResult Result(List<TeacherMaterialView> rows)
    {
        var items=rows.Take(Size).ToArray();
        var last=items.LastOrDefault();
        var next=rows.Count>Size && last!=null ? last.CreatedAt.UtcTicks.ToString(CultureInfo.InvariantCulture)+"."+last.Id.ToString("N") : null;
        return new(items,next);
    }
}
internal sealed record MaterialPageResult(TeacherMaterialView[] Items,string? NextCursor);
