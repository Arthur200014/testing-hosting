using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Subscriptions;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private sealed class NotificationClock(DateTimeOffset now):TimeProvider
    {
        public override DateTimeOffset GetUtcNow()=>now;
    }
    private sealed class CapturedNotificationOutbox:ITelegramOutbox
    {
        internal readonly Dictionary<string,long> Keys=new();
        public Task EnqueueAsync(long chatId,string text,string dedupeKey,TelegramInlineKeyboard? keyboard=null,CancellationToken ct=default)
        {
            Assert.NotNull(keyboard);Assert.DoesNotContain("Synthetic private pupil",text);Keys.TryAdd(dedupeKey,chatId);return Task.CompletedTask;
        }
    }
    [Fact]
    public async Task TelegramNotificationOptInAndCurrentOccurrenceRecheckedBeforeDelivery()
    {
        RequireHttpWriteTestDatabase();
        await using(var migrate=factory.Services.CreateAsyncScope())
            await migrate.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync();
        var tag="telegram-notification-"+Guid.NewGuid().ToString("N")[..10];
        var owner=await SeedAsync(factory,tag,tag+"@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic private pupil",true);
        var now=new DateTimeOffset(2027,1,2,12,0,0,TimeSpan.Zero);
        var clock=new NotificationClock(now);
        var outcome=new CapturedNotificationOutbox();
        var ownerTelegram=Random.Shared.NextInt64(1000000000,9000000000);
        var pupilTelegram=ownerTelegram+10000000000;
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var student=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
        var cls=Guid.NewGuid();var lessonId=Guid.NewGuid();
        db.TeacherClasses.Add(new TeacherClass{Id=cls,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
            StudentMembershipId=pupil,StudentId=student.StudentId,Title="Synthetic private pupil"});
        await db.SaveChangesAsync();
        var lesson=new Lesson{Id=lessonId,WorkspaceId=owner.WorkspaceId,LegacyLessonId=tag,IndividualClassId=cls,
            LessonAt=now.AddMinutes(15),CreatedAt=now};
        lesson.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,
            MembershipId=pupil,StudentId=student.StudentId,ProgramId=student.ProgramId,DurationMinutes=60,AttendanceStatus="Unknown",CreatedAt=now});
        db.Lessons.Add(lesson);await db.SaveChangesAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TelegramAccountLinks"(telegram_user_id,oidc_subject,role,account_id,workspace_id,membership_id,created_at,teacher_membership_id,student_membership_id)
            VALUES({ownerTelegram},{tag+"-owner"},'teacher',{owner.TeacherId},{owner.WorkspaceId},{owner.MembershipId},{now},{owner.MembershipId},NULL),
                ({pupilTelegram},{tag+"-student"},'student',{student.StudentId},{owner.WorkspaceId},{pupil},{now},NULL,{pupil})
            """);
        var preferences=new TelegramNotificationPreferences(db,clock);
        var options=new TelegramOptions{Enabled=true,BotToken="synthetic",WebhookSecret="synthetic",PublicBaseUrl="https://tests.invalid"};
        var planner=new TelegramNotificationPlanner(db,preferences,outcome,options,clock);
        var optIn=TelegramNotificationSettings.Default with{Enabled=true,Lessons=true,QuietStartMinute=0,QuietEndMinute=0};
        Assert.False(await preferences.SaveAsync((await preferences.LinkAsync(ownerTelegram,default))!,optIn,default));
        await planner.ReconcileAsync(ownerTelegram,default);Assert.Empty(outcome.Keys);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TelegramAccountLinks" SET bot_session_id={Guid.NewGuid()} WHERE telegram_user_id IN ({ownerTelegram},{pupilTelegram})
            """);
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(ownerTelegram,default))!,optIn,default));
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(pupilTelegram,default))!,optIn,default));
        await planner.ReconcileAsync(ownerTelegram,default);await planner.ReconcileAsync(pupilTelegram,default);
        Assert.Equal(2,outcome.Keys.Count);
        var teacherKey=outcome.Keys.Single(x=>x.Value==ownerTelegram).Key;
        var studentKey=outcome.Keys.Single(x=>x.Value==pupilTelegram).Key;
        Assert.True(await planner.CanSendAsync(ownerTelegram,teacherKey,default));
        Assert.True(await planner.CanSendAsync(pupilTelegram,studentKey,default));
        Assert.False(await planner.CanSendAsync(pupilTelegram,teacherKey,default));
        // Reschedule within the same horizon: old queue row must never send,
        // a new occurrence has a separate durable key.
        var corrections=new TeacherLessonCorrectionService(db,clock,new TelegramLessonChangeRecorder(db,options,clock));
        async Task Correct(DateTimeOffset at,string status)
        {
            var result=await corrections.CorrectAsync(owner.WorkspaceId,lessonId,new(TeacherLessonRevision.FromEntity(lesson).Revision,at,
                [new TeacherLessonParticipantRequest(pupil,60,null,null,status)]),default);
            Assert.Equal(TeacherLessonCorrectionStatus.Updated,result.Status);
        }
        await Correct(now.AddMinutes(22),"Unknown");
        Assert.False(await planner.CanSendAsync(ownerTelegram,teacherKey,default));
        Assert.False(await planner.CanSendAsync(pupilTelegram,studentKey,default));
        await planner.ReconcileAsync(ownerTelegram,default);await planner.ReconcileAsync(pupilTelegram,default);
        Assert.Equal(5,outcome.Keys.Count);
        var change=outcome.Keys.Single(x=>x.Value==pupilTelegram&&x.Key.Contains(":lesson-rescheduled:",StringComparison.Ordinal)).Key;
        Assert.True(await planner.CanSendAsync(pupilTelegram,change,default));
        var rescheduled=outcome.Keys.Single(x=>x.Value==ownerTelegram&&x.Key!=teacherKey).Key;
        Assert.True(await planner.CanSendAsync(ownerTelegram,rescheduled,default));
        // Quiet hours and opt-out are also checked immediately before delivery.
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(ownerTelegram,default))!,optIn with{QuietStartMinute=600,QuietEndMinute=780},default));
        Assert.False(await planner.CanSendAsync(ownerTelegram,rescheduled,default));
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(ownerTelegram,default))!,optIn with{Enabled=false},default));
        Assert.False(await planner.CanSendAsync(ownerTelegram,rescheduled,default));
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(ownerTelegram,default))!,optIn,default));
        await Correct(now.AddMinutes(22),"Canceled");
        Assert.False(await planner.CanSendAsync(ownerTelegram,rescheduled,default));
        Assert.False(await planner.CanSendAsync(pupilTelegram,change,default));
        await planner.ReconcileAsync(pupilTelegram,default);
        Assert.Equal(6,outcome.Keys.Count);
        var canceled=outcome.Keys.Single(x=>x.Value==pupilTelegram&&x.Key.Contains(":lesson-canceled:",StringComparison.Ordinal)).Key;
        Assert.True(await planner.CanSendAsync(pupilTelegram,canceled,default));
        var all=optIn with{Homework=true,Finance=true,DailySummary=true,SummaryMinute=720};
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(ownerTelegram,default))!,all,default));
        Assert.True(await preferences.SaveAsync((await preferences.LinkAsync(pupilTelegram,default))!,all,default));
        var task=new NativeHomeworkTask{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,ProgramId=student.ProgramId,
            RequestId=Guid.NewGuid(),Title="Synthetic homework",Prompt="1+1",CreatedAt=now};
        db.NativeHomeworkTasks.Add(task);await db.SaveChangesAsync();
        var assignment=new NativeHomeworkAssignment{Id=Guid.NewGuid(),TaskId=task.Id,WorkspaceId=owner.WorkspaceId,ProgramId=student.ProgramId,
            MembershipId=pupil,StudentId=student.StudentId,RequestId=Guid.NewGuid(),IndividualClassId=cls,AssignedAt=now,DeadlineAt=now.AddMinutes(90)};
        db.NativeHomeworkAssignments.Add(assignment);await db.SaveChangesAsync();
        var invoice=Guid.NewGuid();var secondInvoice=Guid.NewGuid();var due=TeacherReminderPolicy.MoscowDay(now).AddDays(-1);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TuitionInvoices"("Id","WorkspaceId","MembershipId","RequestId","Description","Amount","DueOn","CreatedAt")
            VALUES({invoice},{owner.WorkspaceId},{pupil},{Guid.NewGuid()},'Synthetic invoice',100,{due},{now}),
                ({secondInvoice},{owner.WorkspaceId},{pupil},{Guid.NewGuid()},'Synthetic invoice 2',100,{due},{now})
            """);
        var package=new SubscriptionSnapshot{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,MembershipId=pupil,StudentId=student.StudentId,
            ProgramId=student.ProgramId,PackageSize=1,BaseLessonCount=0,ResetAt=now.AddDays(-1),UpdatedAt=now};
        db.SubscriptionSnapshots.Add(package);await db.SaveChangesAsync();
        await planner.ReconcileAsync(ownerTelegram,default);await planner.ReconcileAsync(pupilTelegram,default);
        string Key(long telegram,string kind)=>outcome.Keys.Single(x=>x.Value==telegram&&x.Key.Contains(":"+kind+":",StringComparison.Ordinal)).Key;
        var newHomework=Key(pupilTelegram,"native-new");var dueHomework=Key(pupilTelegram,"native-due");
        var teacherInvoice=Key(ownerTelegram,"invoice");var studentInvoice=Key(pupilTelegram,"invoice");
        Assert.True(await planner.CanSendAsync(pupilTelegram,newHomework,default));
        Assert.True(await planner.CanSendAsync(pupilTelegram,dueHomework,default));
        Assert.True(await planner.CanSendAsync(ownerTelegram,teacherInvoice,default));
        Assert.True(await planner.CanSendAsync(pupilTelegram,studentInvoice,default));
        var teacherPackage=Key(ownerTelegram,"subscription");var studentPackage=Key(pupilTelegram,"subscription");
        Assert.True(await planner.CanSendAsync(ownerTelegram,teacherPackage,default));
        Assert.True(await planner.CanSendAsync(pupilTelegram,studentPackage,default));
        package.PackageSize=5;await db.SaveChangesAsync();
        Assert.False(await planner.CanSendAsync(ownerTelegram,teacherPackage,default));
        Assert.False(await planner.CanSendAsync(pupilTelegram,studentPackage,default));
        Assert.True(await planner.CanSendAsync(ownerTelegram,Key(ownerTelegram,"summary"),default));
        Assert.True(await planner.CanSendAsync(pupilTelegram,Key(pupilTelegram,"summary"),default));
        assignment.SubmittedAt=now;assignment.SubmissionId=Guid.NewGuid();assignment.Answer="2";await db.SaveChangesAsync();
        Assert.False(await planner.CanSendAsync(pupilTelegram,newHomework,default));
        Assert.False(await planner.CanSendAsync(pupilTelegram,dueHomework,default));
        await planner.ReconcileAsync(ownerTelegram,default);
        var submitted=Key(ownerTelegram,"native-submitted");Assert.True(await planner.CanSendAsync(ownerTelegram,submitted,default));
        assignment.GradedAt=now;assignment.GradeRequestId=Guid.NewGuid();assignment.ScorePercent=100;assignment.TeacherFeedback="Correct";
        await db.SaveChangesAsync();Assert.False(await planner.CanSendAsync(ownerTelegram,submitted,default));
        await planner.ReconcileAsync(pupilTelegram,default);Assert.True(await planner.CanSendAsync(pupilTelegram,Key(pupilTelegram,"native-graded"),default));
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TuitionPayments"("Id","InvoiceId","RequestId","Amount","ReceivedOn","RecordedBy","RecordedAt")
            VALUES({Guid.NewGuid()},{invoice},{Guid.NewGuid()},100,{due},{owner.TeacherId},{now});
            UPDATE platform."TuitionInvoices" SET "CancelledAt"={now} WHERE "Id"={secondInvoice};
            """);
        Assert.False(await planner.CanSendAsync(ownerTelegram,teacherInvoice,default));Assert.False(await planner.CanSendAsync(pupilTelegram,studentInvoice,default));
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramAccountLinks\" WHERE telegram_user_id IN ({ownerTelegram},{pupilTelegram})");
        Assert.Null(await preferences.ReadAsync(ownerTelegram,default));
        Assert.False(await planner.CanSendAsync(ownerTelegram,rescheduled,default));
    }
}
