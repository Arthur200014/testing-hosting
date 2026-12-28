using System.Text.Json.Serialization;

namespace TestingHosting.Platform.Homework;

public sealed class NativeHomeworkTask
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid ProgramId { get; set; }
    public Guid RequestId { get; set; }
    public required string Title { get; set; }
    public required string Prompt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public string? StructuredSpec { get; set; }
    public Guid? SupersedesTaskId { get; set; }
}

public sealed class NativeHomeworkAssignment
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid? GroupClassId { get; set; }
    public Guid? IndividualClassId { get; set; }
    public Guid? LessonId { get; set; }
    public Guid TaskId { get; set; }
    public Guid ProgramId { get; set; }
    public Guid MembershipId { get; set; }
    public Guid StudentId { get; set; }
    public Guid RequestId { get; set; }
    public DateTimeOffset AssignedAt { get; set; }
    public DateTimeOffset DeadlineAt { get; set; }
    public string? Answer { get; set; }
    public Guid? SubmissionId { get; set; }
    public Guid? SubmissionAttachmentId { get; set; }
    public string? SubmissionAttachmentSha256 { get; set; }
    public DateTimeOffset? SubmittedAt { get; set; }
    public int? ScorePercent { get; set; }
    public Guid? GradeRequestId { get; set; }
    public DateTimeOffset? GradedAt { get; set; }
    public string? TeacherFeedback { get; set; }
    public string? StructuredState { get; set; }
    public string? StructuredVariant { get; set; }
}

public sealed record CreateNativeTaskRequest(Guid RequestId, Guid ProgramId, string? Title, string? Prompt, StructuredHomeworkPin[]? Items = null, StructuredHomeworkPolicy? Policy = null, Guid? SupersedesTaskId = null);
public sealed record AssignNativeTaskRequest(Guid RequestId, Guid TaskId, Guid[]? MembershipIds, int DeadlineHours, Guid? GroupClassId = null, Guid? IndividualClassId = null, Guid? LessonId = null, int? RubricVersion = null, DateTimeOffset? DeadlineAt = null, string VariantMode = "same");
public sealed record SubmitNativeAnswerRequest(Guid SubmissionId, Guid AssignmentId, string? Answer, Guid[]? AttachmentIds = null);
public sealed record GradeNativeAnswerRequest(Guid RequestId, Guid AssignmentId, int ScorePercent, string? Feedback, Guid? EvaluationId = null, string? Decision = null);
[method:JsonConstructor]
public sealed record NativeTaskView(Guid Id, Guid ProgramId, string Title, string Prompt, DateTimeOffset CreatedAt,
    bool Structured = false, StructuredHomeworkPin[]? Items = null, StructuredHomeworkPolicy? Policy = null,
    Guid? SupersedesTaskId = null, bool IsCurrent = true, bool CanEdit = false)
{
    internal NativeTaskView(Guid id,Guid programId,string title,string prompt,DateTimeOffset createdAt,string? spec,
        Guid? supersedesTaskId = null, bool isCurrent = true, bool canEdit = false)
        : this(id,programId,title,prompt,createdAt,spec is not null,StructuredHomeworkSpec.Read(spec)?.Items,
            StructuredHomeworkSpec.Read(spec)?.Policy,supersedesTaskId,isCurrent,canEdit) {}
}
public sealed record StudentHomeworkPage(IReadOnlyList<NativeAssignmentView> Items, int Total, int Page, int PageSize);
public sealed record NativeAssignmentView(Guid Id, Guid TaskId, Guid MembershipId, Guid ProgramId,
    string Title, string Prompt, DateTimeOffset AssignedAt, DateTimeOffset DeadlineAt,
    string? Answer, DateTimeOffset? SubmittedAt, int? ScorePercent, string? TeacherFeedback, DateTimeOffset? GradedAt, Guid? GroupClassId = null, Guid? IndividualClassId = null, Guid? LessonId = null, Guid? AssignmentBatchId = null, bool Structured = false);
