using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

// Public shape only; the answers themselves remain in PracticeTaskAnswers.
internal sealed record PracticeOrderedTableSpec(int Columns,int MaxRows,int? RequiredRows=null);

internal static class PracticeOrderedTable
{
    internal const string Kind="ordered-table";
    internal const int MaxColumns=8,MaxRows=50,MaxCellLength=128,MaxCharacters=8000,MaxAlternatives=16;

    internal static bool ValidSpec(PracticeOrderedTableSpec? spec) => spec is not null &&
        spec.Columns is >=1 and <=MaxColumns && spec.MaxRows is >=1 and <=MaxRows &&
        (spec.RequiredRows is null || spec.RequiredRows is >=1 && spec.RequiredRows<=spec.MaxRows);

    private static bool ValidCell(string? value)
    {
        if(value is null||value.Length>MaxCellLength)return false;
        for(var i=0;i<value.Length;i++)
        {
            var c=value[i];
            if(char.IsControl(c)||c=='\uFFFD')return false;
            if(char.IsHighSurrogate(c))
            {
                if(i+1>=value.Length||!char.IsLowSurrogate(value[i+1]))return false;
                i++;
            }
            else if(char.IsLowSurrogate(c))return false;
        }
        return true;
    }

    private static string Normalize(string value)=>value.Trim().Replace('−','-').Normalize(NormalizationForm.FormC);

    // Every raw row is rectangular, even rows later discarded as empty. Only
    // complete wholly-empty trailing rows may be omitted. Accepted source tables
    // never contain empty rows (allowTrailingEmptyRows=false).
    internal static bool TryNormalize(PracticeOrderedTableSpec? spec,string?[][]? rows,bool allowTrailingEmptyRows,
        out string[][] normalized)
    {
        normalized=[];
        if(!ValidSpec(spec)||rows is null||rows.Length<1||rows.Length>spec!.MaxRows)return false;
        int total=0;
        var values=new List<string[]>();
        bool seenEmpty=false;
        foreach(var row in rows)
        {
            if(row is null||row.Length!=spec.Columns)return false;
            var cells=new string[spec.Columns];
            for(var i=0;i<cells.Length;i++)
            {
                var cell=row[i];
                if(!ValidCell(cell))return false;
                total+=cell!.Length;
                if(total>MaxCharacters)return false;
                cells[i]=Normalize(cell);
            }
            if(cells.All(string.IsNullOrEmpty))
            {
                if(!allowTrailingEmptyRows)return false;
                seenEmpty=true;
                continue;
            }
            if(seenEmpty||cells.Any(string.IsNullOrEmpty))return false;
            values.Add(cells);
        }
        if(values.Count==0||(spec.RequiredRows.HasValue&&values.Count!=spec.RequiredRows.Value))return false;
        normalized=values.ToArray();
        return true;
    }
    internal static bool ValidAccepted(PracticeOrderedTableSpec? spec,string[][][]? accepted)
    {
        if(!ValidSpec(spec)||accepted is not {Length:>=1 and <=MaxAlternatives})return false;
        var seen=new HashSet<string>(StringComparer.Ordinal);
        foreach(var table in accepted)
        {
            if(!TryNormalize(spec,table,false,out var canonical)||!seen.Add(JsonSerializer.Serialize(canonical)))return false;
        }
        return true;
    }
    internal static bool Matches(PracticeOrderedTableSpec spec,string[][][] accepted,string[][] normalized)
    {
        foreach(var table in accepted)
            if(TryNormalize(spec,table,false,out var candidate)&&candidate.Length==normalized.Length&&
                candidate.Zip(normalized).All(pair=>pair.First.SequenceEqual(pair.Second,StringComparer.Ordinal)))return true;
        return false;
    }

    // Parse the user-facing check JSON without coercing numbers/objects to strings.
    internal static bool TryReadRows(JsonElement value,out string[][] rows)
    {
        rows=[];
        if(value.ValueKind!=JsonValueKind.Array||value.GetArrayLength() is <1 or >MaxRows)return false;
        var result=new List<string[]>();
        int total=0;
        foreach(var row in value.EnumerateArray())
        {
            if(row.ValueKind!=JsonValueKind.Array||row.GetArrayLength() is <1 or >MaxColumns)return false;
            var cells=new List<string>();
            foreach(var cell in row.EnumerateArray())
            {
                if(cell.ValueKind!=JsonValueKind.String)return false;
                string? text;
                try{text=cell.GetString();}
                catch(InvalidOperationException){return false;}
                catch(JsonException){return false;}
                if(!ValidCell(text))return false;
                total+=text!.Length;
                if(total>MaxCharacters)return false;
                cells.Add(text);
            }
            result.Add(cells.ToArray());
        }
        rows=result.ToArray();
        return true;
    }
}
