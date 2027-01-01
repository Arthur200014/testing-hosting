using TestingHosting.Platform.Practice;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TestingHosting.Platform.Homework;

public sealed record StructuredHomeworkPin(Guid TaskId, int Revision, int MaxPoints = 1,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]Guid? PlacementId=null);
public sealed record StructuredHomeworkPolicy(int? TimerMinutes = null, bool AllowLate = true,
    bool AllowResubmission = false, string Reveal = "afterSubmission");
internal sealed record StructuredHomeworkSpec(StructuredHomeworkPin[] Items, StructuredHomeworkPolicy Policy)
{
    internal static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal static StructuredHomeworkSpec? Read(string? value) =>
        value is null ? null : JsonSerializer.Deserialize<StructuredHomeworkSpec>(value,Wire);
    internal static bool ValidPolicy(StructuredHomeworkPolicy p) =>
        (p.TimerMinutes is null or (>= 1 and <= 1440)) &&
        p.Reveal is "afterSubmission" or "afterDeadline" or "afterGrading" or "never";
    internal static string Digest<T>(T value) => Convert.ToHexStringLower(
        SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(value,Wire))));
}
public sealed record StructuredHomeworkStart(Guid OperationId);
public sealed record StructuredHomeworkDraft(Guid OperationId, int Version, Guid ItemId,
    string? Answer = null, JsonElement? Rows = null, JsonElement? Drawing = null);
public sealed record StructuredHomeworkSubmit(Guid SubmissionId, int Version, Guid[]? AttachmentIds = null);
public sealed record StructuredHomeworkReview(Guid OperationId, int Version, Guid ItemId, bool Correct, string? Feedback, JsonElement? TeacherDrawing = null, decimal? Points = null);
internal sealed record StructuredHomeworkAnswer(string? Answer, JsonElement? Rows, JsonElement? Drawing)
{
    internal bool HasEvidence => !string.IsNullOrWhiteSpace(Answer) || Rows.HasValue && Rows.Value.EnumerateArray().Any(row=>row.EnumerateArray().Any(cell=>!string.IsNullOrWhiteSpace(cell.GetString()))) ||
        Drawing.HasValue && (Drawing.Value.GetProperty("strokes").GetArrayLength()>0 ||
            Drawing.Value.TryGetProperty("pages",out var p)&&p.EnumerateArray().Any(page=>page.GetProperty("strokes").GetArrayLength()>0));
}
internal sealed record StructuredHomeworkItemResult(bool? Correct, string Kind, string? Feedback = null, JsonElement? TeacherDrawing = null, decimal? Points = null, int MaxPoints = 1);
internal sealed record StructuredHomeworkReceipt(string Digest, int Version);
internal sealed class StructuredHomeworkState
{
    public Guid Id { get; set; }
    public int Version { get; set; }
    public Guid? StartOperation { get; set; }
    public Guid? ReopenOperation { get; set; }
    public DateTimeOffset? StartedAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public DateTimeOffset? SubmittedAt { get; set; }
    public Guid? SubmissionId { get; set; }
    public string? SubmissionDigest { get; set; }
    public Dictionary<Guid, StructuredHomeworkAnswer> Drafts { get; set; } = [];
    public Dictionary<Guid, StructuredHomeworkItemResult> Results { get; set; } = [];
    public Dictionary<Guid, StructuredHomeworkReceipt> Operations { get; set; } = [];
    public List<StructuredHomeworkHistory> History { get; set; } = [];
    public List<StructuredHomeworkReviewAudit> Reviews { get; set; } = [];
    internal static StructuredHomeworkState Read(NativeHomeworkAssignment assignment) =>
        assignment.StructuredState is null ? new() { Id=assignment.Id } :
            JsonSerializer.Deserialize<StructuredHomeworkState>(assignment.StructuredState,StructuredHomeworkSpec.Wire)
            ?? throw new InvalidOperationException("Structured assignment state is unavailable.");
    internal bool Save(NativeHomeworkAssignment assignment)
    {
        var serialized=JsonSerializer.Serialize(this,StructuredHomeworkSpec.Wire);
        if(Encoding.UTF8.GetByteCount(serialized)>4*1024*1024)return false;
        assignment.StructuredState=serialized;return true;
    }
}
internal sealed record StructuredHomeworkHistory(Guid Id, Guid SubmissionId, DateTimeOffset SubmittedAt,
    Dictionary<Guid,StructuredHomeworkAnswer> Drafts, Dictionary<Guid,StructuredHomeworkItemResult> Results, int? ScorePercent, Guid? StartOperation, Guid? ReopenOperation, List<StructuredHomeworkReviewAudit> Reviews);
internal sealed record StructuredHomeworkReviewAudit(Guid OperationId, Guid TeacherMembershipId, Guid ItemId, DateTimeOffset At, StructuredHomeworkItemResult Before, StructuredHomeworkItemResult After);
internal static class StructuredHomeworkDraftRows
{
    // An explicit empty grid clears an ordered-table answer. Other shapes
    // retain the existing bounded parser, never accept a scalar as rows.
    internal static bool Valid(JsonElement rows) => rows.ValueKind==JsonValueKind.Array&&
        (rows.GetArrayLength()==0||PracticeOrderedTable.TryReadRows(rows,out _));
}
internal static class StructuredHomeworkDrawing
{
    internal static bool Valid(JsonElement? drawing)
    {
        if(drawing is null)return true;
        var d=drawing.Value;
        if(d.ValueKind!=JsonValueKind.Object||d.EnumerateObject().Any(x=>x.Name is not ("strokes" or "pages"))||
            d.EnumerateObject().Select(x=>x.Name).Distinct().Count()!=d.EnumerateObject().Count()||
            !d.TryGetProperty("strokes",out var strokes))return false;
        int total=0;
        if(!ValidateStrokes(strokes,ref total))return false;
        if(d.TryGetProperty("pages",out var pages))
        {
            if(pages.ValueKind!=JsonValueKind.Array||pages.GetArrayLength()>7)return false;
            foreach(var page in pages.EnumerateArray())
                if(page.ValueKind!=JsonValueKind.Object||page.EnumerateObject().Count()!=1||
                    !page.TryGetProperty("strokes",out var pageStrokes)||!ValidateStrokes(pageStrokes,ref total))return false;
        }
        return true;
    }
    private static bool ValidateStrokes(JsonElement strokes,ref int total)
    {
        if(strokes.ValueKind!=JsonValueKind.Array||strokes.GetArrayLength()>128)return false;
        foreach(var stroke in strokes.EnumerateArray())
        {
            if(stroke.ValueKind!=JsonValueKind.Object||stroke.EnumerateObject().Count()!=3||
                !stroke.TryGetProperty("color",out var color)||color.ValueKind!=JsonValueKind.String||
                color.GetString() is not ("#222222" or "#B91C1C" or "#2563EB" or "#15803D")||
                !stroke.TryGetProperty("width",out var width)||width.ValueKind!=JsonValueKind.Number||
                !width.TryGetDouble(out var w)||!double.IsFinite(w)||w is <1 or >12||
                !stroke.TryGetProperty("points",out var pts)||pts.ValueKind!=JsonValueKind.Array||
                pts.GetArrayLength() is <1 or >4096)return false;
            total+=pts.GetArrayLength(); if(total>4096)return false;
            foreach(var point in pts.EnumerateArray())
            {
                if(point.ValueKind!=JsonValueKind.Object||point.EnumerateObject().Count()!=2||
                    !point.TryGetProperty("x",out var x)||!point.TryGetProperty("y",out var y)||
                    x.ValueKind!=JsonValueKind.Number||y.ValueKind!=JsonValueKind.Number||
                    !x.TryGetDouble(out var xx)||!y.TryGetDouble(out var yy)||!double.IsFinite(xx)||!double.IsFinite(yy)||
                    xx is <0 or >1||yy is <0 or >1)return false;
            }
        }
        return true;
    }
}
