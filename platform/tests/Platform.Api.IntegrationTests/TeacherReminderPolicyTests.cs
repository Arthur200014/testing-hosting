using TestingHosting.Platform.IdentityAccess;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TeacherReminderPolicyTests
{
    [Fact]
    public void Identity_changes_for_reschedule_recipient_workspace_and_class_not_timezone_format()
    {
        var w=Guid.NewGuid();var recipient=Guid.NewGuid();var lesson=Guid.NewGuid();var cls=Guid.NewGuid();
        var time=new DateTimeOffset(2026,12,24,12,30,0,TimeSpan.Zero);
        string Id(Guid workspace,Guid member,DateTimeOffset at,Guid classId)=>
            TeacherReminderPolicy.Id(workspace,member,TeacherReminderPolicy.Lesson,lesson,at,null,classId);
        var original=Id(w,recipient,time,cls);
        Assert.True(TeacherReminderPolicy.ValidId(original));
        Assert.False(TeacherReminderPolicy.ValidId(original.ToUpperInvariant()));
        Assert.Equal(original,Id(w,recipient,time.ToOffset(TimeSpan.FromHours(3)),cls));
        Assert.NotEqual(original,Id(w,recipient,time.AddMinutes(1),cls));
        Assert.NotEqual(original,Id(w,Guid.NewGuid(),time,cls));
        Assert.NotEqual(original,Id(Guid.NewGuid(),recipient,time,cls));
        Assert.NotEqual(original,Id(w,recipient,time,Guid.NewGuid()));
    }
    [Fact]
    public void Invoice_due_date_and_moscow_day_boundary_are_stable()
    {
        var day=new DateOnly(2026,12,24);var workspace=Guid.NewGuid();var member=Guid.NewGuid();var invoice=Guid.NewGuid();
        string Id(DateOnly due)=>TeacherReminderPolicy.Id(workspace,member,TeacherReminderPolicy.OverdueInvoice,invoice,null,due);
        Assert.NotEqual(Id(day),Id(day.AddDays(1)));
        Assert.Equal(day,TeacherReminderPolicy.MoscowDay(new DateTimeOffset(2026,12,23,21,0,0,TimeSpan.Zero)));
        Assert.Equal(day.AddDays(-1),TeacherReminderPolicy.MoscowDay(new DateTimeOffset(2026,12,23,20,59,59,TimeSpan.Zero)));
        Assert.Throws<ArgumentException>(()=>TeacherReminderPolicy.Id(workspace,member,"arbitrary",invoice,null,day));
        Assert.Throws<ArgumentException>(()=>TeacherReminderPolicy.Id(workspace,member,TeacherReminderPolicy.Lesson,invoice,null,day));
    }
}
