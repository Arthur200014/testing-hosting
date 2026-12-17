using TestingHosting.Platform.Lessons;

namespace TestingHosting.Platform.VideoConferencing;

public enum CallClassKind
{
    Individual = 1,
    Group = 2
}

// An immutable identity, not authorization. Build it only after resolving
// the lesson and its class under the actor's current access policy.
public sealed record CallLessonScope
{
    public CallLessonScope(Guid workspaceId, CallClassKind classKind, Guid classId, Guid lessonId)
    {
        if (workspaceId == Guid.Empty || classId == Guid.Empty || lessonId == Guid.Empty ||
            classKind is not (CallClassKind.Individual or CallClassKind.Group))
        {
            throw new ArgumentException("A linked lesson needs a workspace, lesson, and typed class.");
        }

        WorkspaceId = workspaceId;
        ClassKind = classKind;
        ClassId = classId;
        LessonId = lessonId;
    }

    public Guid WorkspaceId { get; }
    public CallClassKind ClassKind { get; }
    public Guid ClassId { get; }
    public Guid LessonId { get; }

    // Same identity as BoardPrototypeEndpoints' normal lesson room.
    // This string grants no board permission and is independent of video generation.
    public string LessonBoardRoomKey => $"lesson-{LessonId:N}";

    // Raw imported lessons can be unlinked; an ambiguous or malformed row
    // must not be resolved by guessing a class or substituting an empty ID.
    public static CallLessonScope? FromLesson(Lesson lesson, Guid expectedWorkspaceId)
    {
        ArgumentNullException.ThrowIfNull(lesson);
        if (expectedWorkspaceId == Guid.Empty || lesson.Id == Guid.Empty || lesson.WorkspaceId != expectedWorkspaceId)
        {
            return null;
        }

        return (lesson.IndividualClassId, lesson.GroupClassId) switch
        {
            (Guid id, null) when id != Guid.Empty =>
                new CallLessonScope(expectedWorkspaceId, CallClassKind.Individual, id, lesson.Id),
            (null, Guid id) when id != Guid.Empty =>
                new CallLessonScope(expectedWorkspaceId, CallClassKind.Group, id, lesson.Id),
            _ => null
        };
    }
}
