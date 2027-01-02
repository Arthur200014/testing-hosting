using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.Telegram;

// Student actions use the same validated, session-bound principal and domain
// services as the cabinet. No answer keys or unrelated membership data are read.
internal sealed class TelegramStudentHandler(PlatformDbContext db, TelegramAccountLinks links,
    TelegramNotificationPreferences preferences, ITelegramOutbox outbox, TelegramOptions options,
    IAuthorizationService authorization, NativeHomeworkService homework, StudentProgressReader progress,
    TimeProvider clock,TelegramCabinetRevisionWriter sync) : ITelegramUpdateHandler
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    private static readonly CultureInfo Russian = CultureInfo.GetCultureInfo("ru-RU");
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<ITelegramUpdateHandler,TelegramStudentHandler>();
        TelegramStudentMediaWorker.Register(services);
    }

    private sealed record Dialog(string Action,Guid Target, int Version,long SelectedUpdate);
    private sealed record Actor(ClaimsPrincipal Principal,StudentCabinetReadIdentity Identity,Guid Session,TimeZoneInfo Zone);
    private sealed record Track(string Exam,string Subject,string Key,int[] Numbers);

    private static TelegramInlineButton Btn(string text,string data) => new(text,CallbackData:data);
    private TelegramInlineButton Open(string text,string hash="") => new(text,Url:options.PublicBaseUrl+"/board-pilot/cabinet/student.html"+hash);
    private TelegramInlineButton[] Back()=>[Btn("‹ Главное меню","s:menu")];
    private TelegramInlineKeyboard Menu()=>new([Btn("📅 Расписание","s:schedule"),Btn("📚 Домашние задания","s:homework")],
        [Btn("📝 Самостоятельная практика","s:practice"),Btn("📊 Результаты","s:results")],
        [Btn("Уведомления","ns-pref:menu"),Open("Открыть TAS")]);
    private Task Reply(TelegramUpdate u,Actor a,string text,CancellationToken ct,TelegramInlineKeyboard? keyboard=null) =>
        outbox.EnqueueAsync(u.ChatId,text,$"student:{a.Session:N}:{u.UpdateId}",keyboard,ct);
    private static string Clip(string? value,int n)=>string.IsNullOrEmpty(value)?"":value.Length<=n?value:value[..(n-1)]+"…";
    private static string Line(string? value,int n)=>Clip(new string((value??"").Where(c=>!char.IsControl(c)).ToArray()),n);
    private static string Date(DateTimeOffset t,Actor a)=>TimeZoneInfo.ConvertTime(t,a.Zone).ToString("ddd dd.MM, HH:mm",Russian);
    private static bool Good(IResult result)=>result is IStatusCodeHttpResult {StatusCode:>=200 and <300};
    private static JsonElement Json(IResult result)=>result is IValueHttpResult {Value:{} value}?JsonSerializer.SerializeToElement(value,Wire):default;
    private static JsonElement Prop(JsonElement e,string key)=>e.ValueKind==JsonValueKind.Object&&e.TryGetProperty(key,out var v)?v:default;
    private static string? Str(JsonElement e,string key)=>Prop(e,key) is {ValueKind:JsonValueKind.String} s?s.GetString():null;
    private static int Int(JsonElement e,string key)=>Prop(e,key) is {ValueKind:JsonValueKind.Number} v&&v.TryGetInt32(out var n)?n:0;
    private static Guid? Id(JsonElement e,string key)=>Guid.TryParse(Str(e,key),out var id)&&id!=Guid.Empty?id:null;
    private static JsonElement[] Array(JsonElement e,string key)=>Prop(e,key) is {ValueKind:JsonValueKind.Array} v?v.EnumerateArray().ToArray():[];
    internal static string TrackKey(string exam,string subject)=>Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(exam+"\0"+subject)))[..16];
    internal static Guid OperationId(Guid member,long update,string kind)=>new(SHA256.HashData(Encoding.UTF8.GetBytes($"tas-telegram:{member:N}:{update}:{kind}"))[..16]);
    internal static string AnswerCode(Guid member,long update)=>OperationId(member,update,"answer-code").ToString("N")[..10];
    internal static string? VerifiedAnswer(string? input,Guid member,long selectedUpdate)
    {
        if(input is null)return null;var space=input.IndexOf(' ');
        if(space<=0||input[..space]!=AnswerCode(member,selectedUpdate))return null;
        var answer=input[(space+1)..].Trim();return string.IsNullOrWhiteSpace(answer)?null:answer;
    }

    // Only explicit commands are domain mutation intent. A plain chat message,
    // attachment or unsupported type is never silently submitted for a student.
    internal static (string Command,string? Argument) Parse(string? text)
    {
        if(string.IsNullOrWhiteSpace(text))return ("",null);
        var trimmed=text.Trim();
        if(!trimmed.StartsWith('/'))return ("",null);
        var i=trimmed.IndexOfAny([' ','\t','\n','\r']);
        var name=i<0?trimmed:trimmed[..i];
        return (name,i<0?null:trimmed[(i+1)..].Trim());
    }

    public async Task<bool> HandleAsync(TelegramUpdate u,CancellationToken ct)
    {
        var (command,arg)=Parse(u.Text);
        bool callback=u.CallbackData?.StartsWith("s:",StringComparison.Ordinal)==true;
        if(u.CallbackData is not null&&!callback)return false;
        if(!callback&&command is not ("/start" or "/menu" or "/schedule" or "/homework" or "/practice" or "/results" or "/answer" or "/cancel")&&command.Length>0)return false;
        // Binding service locks the authenticated active link and issues/reuses
        // the real student session, including revocation/credential check.
        var principal=await links.ResolvePrincipalAsync(u.UserId,ct,u.ReceivedAt);
        if(principal is null||!StudentCabinetReadIdentity.TryCreate(principal,out var identity)||
            !Guid.TryParse(principal.FindFirstValue("jti"),out var session)||
            !(await authorization.AuthorizeAsync(principal,"student")).Succeeded)return false;
        if(!options.IsOperational)return false;
        var pref=await preferences.ReadAsync(u.UserId,ct);
        TimeZoneInfo zone=TimeZoneInfo.Utc;
        if(pref?.Timezone is {Length:>0} tz){try{zone=TimeZoneInfo.FindSystemTimeZoneById(tz);}catch(TimeZoneNotFoundException){}catch(InvalidTimeZoneException){}}
        var a=new Actor(principal,identity,session,zone);
        var action=callback?u.CallbackData:command switch{"/start" or "/menu"=>"s:menu","/schedule"=>"s:schedule","/homework"=>"s:homework","/practice"=>"s:practice","/results"=>"s:results","/cancel"=>"s:cancel","/answer"=>"s:answer",_=>""};
        if(action is "s:menu" or "s:cancel")
        {
            await Clear(u,a,ct);
            await Reply(u,a,action=="s:cancel"?"Действие отменено. Выберите раздел.":"Ваш кабинет TAS. Выберите раздел.",ct,Menu());
        }
        else if(action=="s:schedule")await Schedule(u,a,ct);
        else if(action=="s:homework")await HomeworkList(u,a,ct);
        else if(action=="s:practice")await PracticeMenu(u,a,ct);
        else if(action=="s:results")await Results(u,a,ct);
        else if(action?.StartsWith("s:h:",StringComparison.Ordinal)==true&&Guid.TryParseExact(action[4..],"N",out var assignment))await SelectHomework(u,a,assignment,ct);
        else if(action?.StartsWith("s:t:",StringComparison.Ordinal)==true)await PracticeNumbers(u,a,action[4..],ct);
        else if(action?.StartsWith("s:n:",StringComparison.Ordinal)==true&&action.Split(':') is ["s","n",var key,var num]&&int.TryParse(num,NumberStyles.None,CultureInfo.InvariantCulture,out var number))await SelectPractice(u,a,key,number,ct);
        else if(action=="s:answer")await Answer(u,a,arg,ct);
        else if(callback)await Reply(u,a,"Эта кнопка больше недоступна.",ct,Menu());
        else
        {
            // File-only answers require explicit assignment selection and a
            // matching caption code. Queue metadata, never download in inbox.
            var message=Prop(u.Raw,"message");
            if(Prop(message,"photo").ValueKind==JsonValueKind.Array||Prop(message,"document").ValueKind==JsonValueKind.Object)
                await Media(u,a,message,ct);
            else if(await Read(u,a,ct) is {} selected)
                await Reply(u,a,$"Чтобы подтвердить отправку, напишите /answer {AnswerCode(a.Identity.MembershipId,selected.SelectedUpdate)} и ваш ответ через пробел.",ct,new([Btn("Отмена","s:cancel")]));
            else await Reply(u,a,"Выберите раздел TAS.",ct,Menu());
        }
        return true;
    }

    private Task Clear(TelegramUpdate u,Actor a,CancellationToken ct)=>db.Database.ExecuteSqlInterpolatedAsync($"""
        DELETE FROM platform."TelegramStudentDialogs" WHERE telegram_user_id={u.UserId}
          AND session_id={a.Session} AND selected_update_id<{u.UpdateId}
        """,ct);
    private Task<Dialog?> Read(TelegramUpdate u,Actor a,CancellationToken ct)=>db.Database.SqlQuery<Dialog>($"""
        SELECT action AS "Action",target_id AS "Target",version AS "Version",selected_update_id AS "SelectedUpdate" FROM platform."TelegramStudentDialogs"
        WHERE telegram_user_id={u.UserId} AND workspace_id={a.Identity.WorkspaceId} AND membership_id={a.Identity.MembershipId}
          AND student_id={a.Identity.StudentId} AND session_id={a.Session} AND selected_update_id<{u.UpdateId} AND expires_at>{clock.GetUtcNow()}
        """).SingleOrDefaultAsync(ct);
    private async Task<bool> Set(TelegramUpdate u,Actor a,string action,Guid target,int version,CancellationToken ct)=>
        await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO platform."TelegramStudentDialogs" AS d(telegram_user_id,workspace_id,membership_id,student_id,session_id,selected_update_id,action,target_id,version,expires_at)
        VALUES({u.UserId},{a.Identity.WorkspaceId},{a.Identity.MembershipId},{a.Identity.StudentId},{a.Session},{u.UpdateId},{action},{target},{version},{clock.GetUtcNow().AddMinutes(30)})
        ON CONFLICT(telegram_user_id) DO UPDATE SET workspace_id=excluded.workspace_id,membership_id=excluded.membership_id,
          student_id=excluded.student_id,session_id=excluded.session_id,selected_update_id=excluded.selected_update_id,
          action=excluded.action,target_id=excluded.target_id,version=excluded.version,expires_at=excluded.expires_at
        WHERE d.session_id<>excluded.session_id OR d.expires_at<={clock.GetUtcNow()} OR d.selected_update_id<excluded.selected_update_id
        """,ct)==1;

    private async Task Schedule(TelegramUpdate u,Actor a,CancellationToken ct)
    {
        await Clear(u,a,ct);
        var now=clock.GetUtcNow();var rows=await StudentUpcomingLessonReader.ReadAsync(db,a.Principal,a.Identity,now,now.AddDays(7),now,ct);
        if(rows.Items.Count==0){await Reply(u,a,"На ближайшие семь дней нет запланированных занятий.",ct,new(Back()));return;}
        var next=rows.Items.Take(6).ToArray();
        var text="Ближайшие занятия\n"+(a.Zone==TimeZoneInfo.Utc?"Время UTC; изменить: /timezone\n":"")+string.Join('\n',next.Select(x=>$"• {Date(x.LessonAt,a)} · {Line(x.ClassTitle,100)} · {x.DurationMinutes} мин"));
        var buttons=next.Select(x=>new[]{Open(Clip($"Открыть {Date(x.LessonAt,a)}",64),"#lesson-call="+x.LessonId.ToString("D"))}).Append(Back()).ToArray();
        await Reply(u,a,text+(rows.Items.Count>next.Length||rows.HasMore?"\nОстальные занятия — в кабинете.":""),ct,new(buttons));
    }

    private async Task<List<NativeAssignmentView>?> Assignments(Actor a,CancellationToken ct)=>await homework.StudentAssignmentsCore(a.Principal,ct,true);
    private async Task HomeworkList(TelegramUpdate u,Actor a,CancellationToken ct)
    {
        await Clear(u,a,ct);
        var items=await Assignments(a,ct);if(items is null){await Reply(u,a,"Данные недоступны. Откройте кабинет TAS.",ct,new([Open("Открыть TAS")],Back()));return;}
        var pending=items.Where(x=>x.SubmittedAt is null).OrderBy(x=>x.DeadlineAt).Take(7).ToArray();
        var text=pending.Length==0?"Нет заданий к сдаче.":"Домашние задания к сдаче\n"+string.Join('\n',pending.Select((x,i)=>$"{i+1}. {Line(x.Title,100)}\n    Срок: {Date(x.DeadlineAt,a)}"));
        var keyboard=pending.Select((x,i)=>new[]{Btn($"{i+1}. {Line(x.Title,54)}","s:h:"+x.Id.ToString("N"))}).Append([Open("Все задания и результаты","#assignments")]).Append(Back()).ToArray();
        await Reply(u,a,text,ct,new(keyboard));
    }
    private async Task SelectHomework(TelegramUpdate u,Actor a,Guid id,CancellationToken ct)
    {
        var item=(await Assignments(a,ct))?.SingleOrDefault(x=>x.Id==id);
        if(item is null){await Reply(u,a,"Задание недоступно.",ct,new(Back()));return;}
        if(item.SubmittedAt is not null){await Reply(u,a,"Это задание уже сдано.",ct,new([Open("Посмотреть в TAS","#assignments")],Back()));return;}
        if(item.Structured||string.IsNullOrWhiteSpace(item.Prompt)||item.Prompt.Length>2700||item.Prompt.Contains('<')||item.Prompt.Contains('>'))
        {await Reply(u,a,"Это задание удобнее выполнять в кабинете TAS. Там доступны все поля, формулы и вложения.",ct,new([Open("Открыть задание","#assignments")],Back()));return;}
        if(!await Set(u,a,"homework",id,1,ct)){await Reply(u,a,"Выбор устарел. Откройте задание снова.",ct,Menu());return;}
        await Reply(u,a,Line(item.Title,150)+"\n\n"+item.Prompt+$"\n\nДля сдачи текстового ответа напишите /answer {AnswerCode(a.Identity.MembershipId,u.UpdateId)} и ответ через пробел. Для сдачи одного фото или PDF (до 5 МБ) прикрепите файл с подписью /answer {AnswerCode(a.Identity.MembershipId,u.UpdateId)}.",ct,new([Open("Открыть задание и вложения","#assignments")],[Btn("Отмена","s:cancel")]));
    }

    private async Task<Track[]> Tracks(Actor a,CancellationToken ct)
    {
        var result=Json(await PracticeEndpoints.Catalog(null,null,a.Principal,db,ct));
        return Array(result,"topics").Select(x=>new{Exam=Str(x,"exam"),Subject=Str(x,"subject"),Number=Int(x,"number")})
            .Where(x=>!string.IsNullOrEmpty(x.Exam)&&!string.IsNullOrEmpty(x.Subject)&&x.Number>0)
            .GroupBy(x=>(x.Exam!,x.Subject!)).Select(g=>new Track(g.Key.Item1,g.Key.Item2,TrackKey(g.Key.Item1,g.Key.Item2),g.Select(x=>x.Number).Distinct().Order().ToArray())).ToArray();
    }
    private async Task PracticeMenu(TelegramUpdate u,Actor a,CancellationToken ct)
    {
        await Clear(u,a,ct);
        var tracks=await Tracks(a,ct);
        if(tracks.Length==0){await Reply(u,a,"В этой рабочей области нет заданий для самостоятельной практики.",ct,new(Back()));return;}
        await Reply(u,a,"Выберите предмет и экзамен. Здесь доступны короткие текстовые задания; задачи с рисунками и сложными формулами — в кабинете TAS.",ct,
            new(tracks.Take(16).Select(x=>new[]{Btn(Line(x.Exam+" · "+x.Subject,64),"s:t:"+x.Key)}).Append([Open("Открыть всю практику","#practice")]).Append(Back()).ToArray()));
    }
    private async Task PracticeNumbers(TelegramUpdate u,Actor a,string key,CancellationToken ct)
    {
        var track=(await Tracks(a,ct)).SingleOrDefault(x=>x.Key==key);
        if(track is null){await Reply(u,a,"Предмет недоступен.",ct,new(Back()));return;}
        var rows=track.Numbers.Take(50).Chunk(5).Select(ns=>ns.Select(n=>Btn("№ "+n,$"s:n:{key}:{n}")).ToArray())
            .Append([Btn("‹ Предметы","s:practice")]).Append([Open("Открыть всю практику","#practice")]).ToArray();
        await Reply(u,a,$"{track.Exam} · {track.Subject}\nВыберите номер задания.",ct,new(rows));
    }

    // Only faithfully printable plain text is served in Telegram, with scalar
    // exact-answer shape. Any math/figure/context dependency goes to the real UI.
    internal static string? PlainStatement(JsonElement item)
    {
        if(Str(item,"answerKind")!="exact"||Str(item,"stimulusId")!=null||Prop(item,"sharedStatement").ValueKind==JsonValueKind.Array)return null;
        var blocks=Array(item,"statement");
        if(blocks.Length==0||blocks.Any(b=>Str(b,"type")!="text"||string.IsNullOrWhiteSpace(Str(b,"text"))))return null;
        var value=string.Join('\n',blocks.Select(b=>Str(b,"text")));
        return value.Length<=2900&&!value.Contains('$')&&!value.Contains('\\')&&
            !value.Any(c=>char.IsControl(c)&&c is not ('\n' or '\r' or '\t'))?value:null;
    }
    private async Task SelectPractice(TelegramUpdate u,Actor a,string key,int number,CancellationToken ct)
    {
        var track=(await Tracks(a,ct)).SingleOrDefault(x=>x.Key==key&&x.Numbers.Contains(number));
        if(track is null){await Reply(u,a,"Номер задания недоступен.",ct,new(Back()));return;}
        var result=Json(await PracticeEndpoints.Tasks(track.Exam,track.Subject,number,null,null,null,null,null,null,0,100,null,null,false,a.Principal,db,ct));
        var candidates=Array(result,"items").Select(x=>new{Json=x,Text=PlainStatement(x)}).Where(x=>x.Text is not null).ToArray();
        var actor=PracticeActor.From(a.Principal)!.Value;
        var schema=await PracticeRevealGuard.LockStudy(db,actor.Workspace,actor.Membership,ct);
        foreach(var candidate in candidates.OrderBy(x=>OperationId(a.Identity.MembershipId,u.UpdateId,Str(x.Json,"id")??"")))
        {
            var id=Id(candidate.Json,"id");var rev=Int(candidate.Json,"revision");var placement=Id(candidate.Json,"placementId");
            if(id is not Guid taskId||rev<1||await PracticeRevealGuard.TaskProtected(db,actor,taskId,clock.GetUtcNow(),ct,schema))continue;
            var attempt=OperationId(a.Identity.MembershipId,u.UpdateId,"practice");
            var title=Line($"{track.Exam} · {track.Subject} · № {number}",256);
            var tx=db.Database.CurrentTransaction!;
            await tx.CreateSavepointAsync("telegram_select_practice",ct);
            var started=await PracticeAttemptEndpoints.StartCore(new(attempt,title,[new(taskId,rev,placement)]),a.Principal,db,clock,ct,true);
            int version=Int(Json(started),"version");
            if(!Good(started)||version<1||!await Set(u,a,"practice",attempt,version,ct))
            {await tx.RollbackToSavepointAsync("telegram_select_practice",ct);await tx.ReleaseSavepointAsync("telegram_select_practice",ct);continue;}
            await tx.ReleaseSavepointAsync("telegram_select_practice",ct);
            await sync.PrivatePracticeAsync(a.Identity.WorkspaceId,a.Identity.MembershipId,ct);
            await Reply(u,a,title+"\n\n"+candidate.Text+$"\n\nНапишите /answer {AnswerCode(a.Identity.MembershipId,u.UpdateId)} и ответ через пробел. Результат сохранится в истории TAS.",ct,new([Btn("Отмена","s:cancel")],[Open("Открыть практику в TAS","#practice")]));return;
        }
        await Reply(u,a,"Для этого номера сейчас нет подходящего текстового задания. В кабинете доступны остальные условия, формулы и рисунки.",ct,new([Open("Открыть практику","#practice")],[Btn("‹ Выбрать другой номер","s:t:"+key)]));
    }

    private async Task Media(TelegramUpdate u,Actor a,JsonElement message,CancellationToken ct)
    {
        var selected=await Read(u,a,ct);
        if(selected is not {Action:"homework"}){await Reply(u,a,"Сначала выберите обычное домашнее задание, потом прикрепите фото, PNG или PDF.",ct,new([Btn("Домашние задания","s:homework")],Back()));return;}
        var expected="/answer "+AnswerCode(a.Identity.MembershipId,selected.SelectedUpdate);
        if(Str(message,"caption")?.Trim()!=expected){await Reply(u,a,$"Файл не отправлен. Прикрепите его с подписью {expected} без дополнительного текста.",ct,new([Btn("Отмена","s:cancel")]));return;}
        var file=TelegramStudentFile.Read(message);
        if(file is null){await Reply(u,a,"Поддерживается один JPEG, PNG или PDF до 5 МБ. Проверьте формат и размер.",ct,new([Open("Открыть задание","#assignments")],Back()));return;}
        var row=(await Assignments(a,ct))?.SingleOrDefault(x=>x.Id==selected.Target);
        if(row is null||row.Structured||row.SubmittedAt is not null){await Clear(u,a,ct);await Reply(u,a,"Задание недоступно или уже сдано.",ct,new(Back()));return;}
        await NativeHomeworkRubricStore.LockNativeRequest(db,a.Identity.WorkspaceId,selected.Target,ct);
        if((await NativeHomeworkAttachmentStore.LockStudent(db,a.Principal,selected.Target,clock,ct)).Assignment is not {SubmissionId:null})
        {await Clear(u,a,ct);await Reply(u,a,"Задание недоступно или уже сдано.",ct,new(Back()));return;}
        var queued=await TelegramStudentMediaWorker.Queue(db,u,a.Identity,a.Session,selected.Target,file,clock,ct);
        await Clear(u,a,ct);
        await Reply(u,a,queued==1?"Файл принят в обработку. Сообщу отдельно, когда он сохранится и домашняя работа будет сдана.":"Для этого задания уже обрабатывается файл.",ct,new([Open("Домашние задания","#assignments")],Back()));
    }

    private async Task Answer(TelegramUpdate u,Actor a,string? answer,CancellationToken ct)
    {
        var dialog=await Read(u,a,ct);
        if(dialog is null){await Reply(u,a,"Сначала выберите задание.",ct,Menu());return;}
        answer=VerifiedAnswer(answer,a.Identity.MembershipId,dialog.SelectedUpdate);
        if(answer is null){await Reply(u,a,$"Ответ не отправлен. Напишите /answer {AnswerCode(a.Identity.MembershipId,dialog.SelectedUpdate)} и ваш ответ через пробел.",ct,new([Btn("Отмена","s:cancel")]));return;}
        if(dialog.Action=="homework")
        {
            var row=(await Assignments(a,ct))?.SingleOrDefault(x=>x.Id==dialog.Target);
            if(row is null||row.Structured||row.SubmittedAt is not null){await Clear(u,a,ct);await Reply(u,a,"Задание уже сдано или недоступно.",ct,new([Open("Домашние задания","#assignments")],Back()));return;}
            await NativeHomeworkRubricStore.LockNativeRequest(db,a.Identity.WorkspaceId,dialog.Target,ct);
            if((await NativeHomeworkAttachmentStore.LockStudent(db,a.Principal,dialog.Target,clock,ct)).Assignment is null)
            {await Clear(u,a,ct);await Reply(u,a,"Задание недоступно.",ct,new(Back()));return;}
            var saved=await homework.SubmitCore(a.Principal,new(OperationId(a.Identity.MembershipId,u.UpdateId,"homework"),dialog.Target,answer),ct,true);
            if(saved.Status is 200 or 201){if(saved.Status==201)await sync.ChangedAsync(a.Identity.WorkspaceId,[a.Identity.MembershipId],ct,assignment:dialog.Target);await Clear(u,a,ct);await Reply(u,a,"Домашнее задание сдано. Преподаватель увидит его в TAS.",ct,new([Btn("К домашним заданиям","s:homework")],Back()));}
            else await Reply(u,a,"Не удалось сдать ответ. Проверьте задание в кабинете; если есть вложение, отправьте его вместе с ответом.",ct,new([Open("Открыть задание","#assignments")],Back()));
            return;
        }
        if(dialog.Action!="practice"||answer.Length>1000){await Reply(u,a,"Введите короткий ответ (до 1000 символов).",ct,new([Btn("Отмена","s:cancel")]));return;}
        var tx=db.Database.CurrentTransaction!;
        await tx.CreateSavepointAsync("telegram_finish_practice",ct);
        var savedPractice=await PracticeAttemptEndpoints.SaveCore(dialog.Target,new(dialog.Version,0,0,JsonSerializer.SerializeToElement(answer),Check:true),a.Principal,db,clock,ct,true);
        var version=Int(Json(savedPractice),"version");
        IResult? finished=Good(savedPractice)&&version>0?await PracticeAttemptEndpoints.FinishCore(dialog.Target,new(version),a.Principal,db,clock,ct,true):null;
        var result=finished is null?default:Prop(Json(finished),"result");
        if(finished is null||!Good(finished)||Int(result,"total")!=1||Int(result,"correct")+Int(result,"incorrect")!=1)
        {
            await tx.RollbackToSavepointAsync("telegram_finish_practice",ct);
            await tx.ReleaseSavepointAsync("telegram_finish_practice",ct);
            await Clear(u,a,ct);
            await Reply(u,a,"Эта попытка изменилась или проверка недоступна. Продолжите в кабинете TAS.",ct,new([Open("Моя практика","#practice")],Back()));return;
        }
        await tx.ReleaseSavepointAsync("telegram_finish_practice",ct);await sync.PrivatePracticeAsync(a.Identity.WorkspaceId,a.Identity.MembershipId,ct);await Clear(u,a,ct);
        await Reply(u,a,(Int(result,"correct")==1?"Верно!":"Ответ неверный.")+" Попытка сохранена в TAS.",ct,new([Btn("Решить ещё задачу","s:practice")],[Open("История и решение в TAS","#practice")],Back()));
    }

    private async Task Results(TelegramUpdate u,Actor a,CancellationToken ct)
    {
        await Clear(u,a,ct);
        var today=DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var history=await progress.ReadAsync(a.Identity,today.AddDays(-30),today.AddDays(2),ct,true);
        if(history is null){await Reply(u,a,"Данные недоступны.",ct,new(Back()));return;}
        var text=new StringBuilder("Результаты за последние 30 дней\n");
        void Add(string heading,StudentProgressSource source){if(source.Items.Count==0)return;text.Append('\n').Append(heading).Append('\n');foreach(var x in source.Items.Take(4)){var score=x.ScorePercent is int percent?percent+"%":x.RawScore is int p&&x.MaxScore is int max?$"{p}/{max}":"без оценки";text.Append("• ").Append(Line(x.Title,75)).Append(" — ").Append(score).Append('\n');}}
        Add("Домашние работы",history.Homework);Add("Тесты",history.LiveTests);Add("Архив тестов",history.HistoricalTests);Add("Пробники",history.MockResults);Add("Сессии пробников",history.MockSessions);
        if(new[]{history.Homework,history.LiveTests,history.HistoricalTests,history.MockResults,history.MockSessions}.All(x=>x.Items.Count==0))text.Append("Пока нет проверенных работ.\n");
        var attempts=Array(Json(await PracticeAttemptEndpoints.ListCore(0,5,a.Principal,db,clock,ct,true)),"items");
        if(attempts.Length>0)
        {
            text.Append("\nПоследняя самостоятельная практика\n");
            foreach(var attempt in attempts)
            {
                var result=Prop(attempt,"result");int correct=Int(result,"correct"),total=Int(result,"total");
                text.Append("• ").Append(Line(Str(attempt,"title"),100)).Append(" — ").Append(Str(attempt,"status")=="completed"?$"верно {correct}/{total}":$"в процессе, решено {Int(result,"answered")}/{total}").Append('\n');
            }
        }
        await Reply(u,a,text.ToString(),ct,new([Open("Результаты в TAS","#assignments")],[Open("История самостоятельной практики","#practice")],Back()));
    }
}
