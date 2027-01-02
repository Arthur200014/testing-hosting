using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Billing;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Subscriptions;

namespace TestingHosting.Platform.Telegram;

// Telegram is a transport adapter, not an alternative implementation of TAS.
// Every mutation calls the existing domain writer and joins the inbox transaction.
internal sealed class TelegramTeacherHandler(
    PlatformDbContext db, TelegramAccountLinks links, IAuthorizationService authorization,
    ITelegramOutbox outbox, TelegramTeacherFlow flows, TelegramNotificationPreferences preferences,
    TeacherClassService classes, TeacherGroupService groups, TeacherHistoryReader history,
    TeacherStudentDirectory directory, TeacherLessonCorrectionService lessons, NativeHomeworkService homework, StudentInvitations invitations,
    TelegramOptions options, TimeProvider clock,TelegramCabinetRevisionWriter sync) : ITelegramUpdateHandler
{
    private static readonly CultureInfo Ru = CultureInfo.GetCultureInfo("ru-RU");
    private const int PageSize = 8;
    private Guid sessionId;
    private static Guid Work(ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue("workspace_id")!);

    public async Task<bool> HandleAsync(TelegramUpdate u, CancellationToken ct)
    {
        if (u.ChatId != u.UserId || u.UserId <= 0 ||
            u.CallbackData is { } foreign && !foreign.StartsWith("t:", StringComparison.Ordinal)) return false;
        // Team/grant revoke takes this lock before identity rows. Match order,
        // including the account link resolver, rather than holding a stale scope.
        if(u.CallbackData?.StartsWith("t:ok:",StringComparison.Ordinal)==true)
            await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        else await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        var p = await links.ResolvePrincipalAsync(u.UserId, ct, u.ReceivedAt);
        if (p?.FindFirstValue("role") != "teacher" ||
            !(await authorization.AuthorizeAsync(p, null, "teacher")).Succeeded)
            return false;
        sessionId = Guid.Parse(p.FindFirstValue("jti")!);
        var restricted = await db.IsRestrictedTeacherAsync(p, ct);
        var text = u.Text?.Trim() ?? "";
        var command = text.Split(' ', 2)[0].Split('@')[0];
        var callback = u.CallbackData;
        var selected = await flows.ReadAsync(u.UserId, p, ct);
        if (callback is null && command is not ("/teacher" or "/start" or "/menu" or "/cancel" or "/schedule" or "/classes" or "/homework" or "/finance" or "/results")
            && (selected is null || text.Length == 0 || text.StartsWith('/'))) return false;
        var settings=await preferences.ReadAsync(u.UserId, ct);
        var zone = Zone(settings?.Timezone);
        if (callback is "t:home" || callback is null && command is "/teacher" or "/start" or "/menu" or "/cancel")
        {
            await flows.ClearAsync(u.UserId, ct);
            await Reply(u, "Кабинет преподавателя TAS", TeacherMenu(), ct);
            return true;
        }

        if (callback is "t:today" or "t:tomorrow" || callback is null && command == "/schedule")
        {
            await flows.ClearAsync(u.UserId, ct);
            await Schedule(u, p, restricted, zone, callback == "t:tomorrow" ? 1 : 0, settings is null, ct);
        }
        else if (callback is "t:classes" || callback?.StartsWith("t:cp:") == true || callback is null && command == "/classes")
        {
            await flows.ClearAsync(u.UserId, ct);
            await ClassList(u, p, restricted, ParsePage(callback), false, ct);
        }
        else if (callback is "t:hw" || callback?.StartsWith("t:hp:",StringComparison.Ordinal)==true || callback is null && command == "/homework")
        {
            await flows.ClearAsync(u.UserId, ct);
            await HomeworkMenu(u, p, restricted, ParsePage(callback),ct);
        }
        else if (callback is "t:choose" || callback?.StartsWith("t:ap:") == true)
        {
            await flows.ClearAsync(u.UserId, ct);
            await ClassList(u, p, restricted, ParsePage(callback), true, ct);
        }
        else if (callback is "t:finance" || callback?.StartsWith("t:fp:",StringComparison.Ordinal)==true || callback is null && command == "/finance")
        {
            await flows.ClearAsync(u.UserId, ct);
            await Finance(u, p, ParsePage(callback),ct);
        }
        else if(callback is "t:subs" || callback?.StartsWith("t:sp:",StringComparison.Ordinal)==true)
        {
            await flows.ClearAsync(u.UserId,ct);
            await Subscriptions(u,p,restricted,ParsePage(callback),zone,ct);
        }
        else if (callback is "t:results" || callback is null && command == "/results")
        {
            await flows.ClearAsync(u.UserId, ct);
            await ResultsSummary(u, p, restricted, zone, ct);
        }
        else if (callback is "t:new")
        {
            await flows.ClearAsync(u.UserId, ct);
            if (restricted) await Reply(u, "Создание классов сейчас недоступно для вашей роли.", Back(), ct);
            else await Reply(u, "Какой класс создать?", Keyboard([Button("Индивидуальный","t:new:i")], [Button("Групповой","t:new:g")], [Home()]), ct);
        }
        else if (callback is "t:new:i" or "t:new:g")
        {
            if (restricted) await Reply(u, "Создание классов сейчас недоступно для вашей роли.", Back(), ct);
            else await Begin(u,p,TelegramTeacherDialog.Start(callback.EndsWith(":i")?"create-i":"create-g"),
                "Введите название нового класса (до 50 символов). Ученик регистрируется по приглашению, вручную не создаётся.",ct);
        }
        else if (Resource(callback,"t:ci:",out var individual))
            await ClassDetails(u,p,restricted,"individual",individual,ct);
        else if (Resource(callback,"t:cg:",out var group))
            await ClassDetails(u,p,restricted,"group",group,ct);
        else if (Resource(callback,"t:ai:",out individual))
            await AssignmentTasks(u,p,restricted,"individual",individual,ct);
        else if (Resource(callback,"t:ag:",out group))
            await AssignmentTasks(u,p,restricted,"group",group,ct);
        else if (Resource(callback,"t:ii:",out individual))
            await BeginInvite(u,p,restricted,"individual",individual,ct);
        else if (Resource(callback,"t:ig:",out group))
            await BeginInvite(u,p,restricted,"group",group,ct);
        else if (callback?.StartsWith("t:program:",StringComparison.Ordinal)==true)
            await SelectInviteProgram(u,p,restricted,selected,callback,ct);
        else if (Resource(callback,"t:l:",out var lesson))
            await LessonDetails(u,p,restricted,lesson,zone,ct);
        else if (Resource(callback,"t:move:",out lesson))
            await BeginLesson(u,p,restricted,lesson,zone,false,ct);
        else if (Resource(callback,"t:cancel:",out lesson))
            await BeginLesson(u,p,restricted,lesson,zone,true,ct);
        else if (Resource(callback,"t:review:",out var assignment))
            await Review(u,p,restricted,assignment,ct);
        else if (Resource(callback,"t:score:",out assignment))
            await BeginReview(u,p,restricted,assignment,ct);
        else if (Resource(callback,"t:invoice:",out var invoice))
            await InvoiceDetails(u,p,invoice,ct);
        else if (Resource(callback,"t:pay:",out invoice))
            await BeginPayment(u,p,invoice,zone,ct);
        else if (callback?.StartsWith("t:tp:",StringComparison.Ordinal)==true)
        {
            var bits=callback.Split(':');
            if(selected is not null&&selected.Flow=="assign-select"&&bits.Length==4&&TryShortGuid(bits[2],out var n)&&
                selected.Nonce==n&&int.TryParse(bits[3],NumberStyles.None,CultureInfo.InvariantCulture,out var page))
                await AssignmentTaskPage(u,p,restricted,selected,Math.Clamp(page,0,500),ct);
            else await Missing(u,ct);
        }
        else if (callback?.StartsWith("t:task:") == true)
            await SelectTask(u,p,restricted,selected,callback,ct);
        else if (callback?.StartsWith("t:deadline:") == true)
            await SelectDeadline(u,p,restricted,selected,callback,ct);
        else if (Resource(callback,"t:ok:",out var nonce))
        {
            if (selected is null || selected.Nonce != nonce)
                await Reply(u,"Эта форма уже закрыта. Начните действие заново.",Back(),ct);
            else await Confirm(u,p,restricted,selected,zone,ct);
        }
        else if (callback is null && selected is not null)
            await Input(u,p,restricted,selected,text,zone,ct);
        else await Reply(u,"Эта кнопка устарела. Откройте меню заново.",Back(),ct);
        return true;
    }

    private TelegramInlineKeyboard TeacherMenu() => WithLink("home", "Открыть TAS",
        [Button("Расписание","t:today"),Button("Мои классы","t:classes")],
        [Button("Домашние задания","t:hw"),Button("Результаты","t:results")],
        [Button("Оплата и абонементы","t:finance")],
        [Button("Уведомления и часовой пояс","ns-pref:menu")]);
    private static TelegramInlineButton Button(string title,string data) => new(title,CallbackData:data);
    private static TelegramInlineButton Home() => Button("Меню","t:home");
    private static TelegramInlineKeyboard Back() => Keyboard([Home()]);
    private static TelegramInlineKeyboard Keyboard(params TelegramInlineButton[][] rows) => new(rows);
    private TelegramInlineKeyboard WithLink(string view,string title,params TelegramInlineButton[][] rows)
    {
        var url=Site(view);
        return url is null ? new(rows) : new([..rows,[new TelegramInlineButton(title,Url:url)]]);
    }
    private string? Site(string view,Guid? classId=null,string? kind=null,Guid? lessonId=null,string? tab=null)
    {
        // Only these known React addresses; never accept a URL supplied by chat.
        if (view is not ("home" or "overview" or "lessons" or "homework" or "results" or "invoices" or "subscriptions" or "library" or "profile")) return null;
        if(!Uri.TryCreate(options.PublicBaseUrl,UriKind.Absolute,out var origin)||origin.Scheme!=Uri.UriSchemeHttps||
            origin.UserInfo.Length!=0||origin.Query.Length!=0||origin.Fragment.Length!=0||origin.AbsolutePath!="/")return null;
        var query="tas-view="+view;
        if (classId.HasValue && view=="overview" && kind is "individual" or "group")
        { query+="&tas-class="+classId.Value.ToString("D")+"&tas-kind="+kind;
          if(tab is "summary" or "homework" or "payment")query+="&tas-class-tab="+tab; }
        else if (lessonId.HasValue && view=="overview") query+="&tas-lesson="+lessonId.Value.ToString("D");
        return new Uri(origin,"/board-pilot/cabinet/teacher.html?"+query).AbsoluteUri;
    }
    private TelegramInlineKeyboard ResourceLink(string title,string? url, params TelegramInlineButton[][] rows) =>
        url is null ? new(rows) : new([..rows,[new(title,Url:url)]]);
    private Task Reply(TelegramUpdate u,string text,TelegramInlineKeyboard keyboard,CancellationToken ct) =>
        outbox.EnqueueAsync(u.ChatId,text,"teacher:"+sessionId.ToString("N")+":"+u.UpdateId.ToString(CultureInfo.InvariantCulture),keyboard,ct);
    private async Task Begin(TelegramUpdate u,ClaimsPrincipal p,TelegramTeacherDialog dialog,string text,CancellationToken ct)
    {
        await flows.PutAsync(u.UserId,p,dialog,ct);
        await Reply(u,text,Keyboard([Button("Отменить ввод","t:home")]),ct);
    }
    private async Task AskConfirmation(TelegramUpdate u,ClaimsPrincipal p,TelegramTeacherDialog dialog,string text,CancellationToken ct)
    {
        await flows.PutAsync(u.UserId,p,dialog,ct);
        await Reply(u,text,Keyboard([Button("Подтвердить","t:ok:"+dialog.Nonce.ToString("N"))],[Button("Отмена","t:home")]),ct);
    }
    internal static string Clean(string? text,int max=100)
    {
        var normalized=string.Join(' ',(text??"").Split((char[]?)null,StringSplitOptions.RemoveEmptyEntries));
        var b=new StringBuilder();
        foreach(var rune in normalized.EnumerateRunes())
        {
            if (Rune.IsControl(rune))continue;
            if (b.Length+rune.Utf16SequenceLength>max)break;
            b.Append(rune.ToString());
        }
        return b.Length==0?"—":b.ToString();
    }
    private static bool Resource(string? input,string prefix,out Guid id)
    {
        id=Guid.Empty;
        return input?.StartsWith(prefix,StringComparison.Ordinal)==true &&
            Guid.TryParseExact(input[prefix.Length..],"N",out id)&&id!=Guid.Empty;
    }
    private static int ParsePage(string? value) =>
        value?.Split(':') is {Length:3} parts && int.TryParse(parts[2],NumberStyles.None,CultureInfo.InvariantCulture,out var page)
            ? Math.Clamp(page,0,500) : 0;
    internal static TimeZoneInfo Zone(string? name)
    {
        if(name is {Length:>0 and <=100})try{return TimeZoneInfo.FindSystemTimeZoneById(name);}catch(TimeZoneNotFoundException){}catch(InvalidTimeZoneException){}
        return TimeZoneInfo.Utc;
    }
    private static string Time(DateTimeOffset value,TimeZoneInfo zone) =>
        TimeZoneInfo.ConvertTime(value,zone).ToString("dd.MM HH:mm",Ru);
    internal static bool LocalInstant(string input,TimeZoneInfo zone,out DateTimeOffset value)
    {
        value=default;
        if(!DateTime.TryParseExact(input,"yyyy-MM-dd HH:mm",CultureInfo.InvariantCulture,DateTimeStyles.None,out var local))return false;
        local=DateTime.SpecifyKind(local,DateTimeKind.Unspecified);
        if(zone.IsInvalidTime(local)||zone.IsAmbiguousTime(local))return false;
        try{value=new DateTimeOffset(local,zone.GetUtcOffset(local)).ToUniversalTime();return true;}catch(ArgumentException){return false;}
    }
    private static DateTimeOffset DayStart(DateTime date,TimeZoneInfo zone)
    {
        var local=DateTime.SpecifyKind(date.Date,DateTimeKind.Unspecified);
        // Rare IANA transitions at midnight: the first valid clock minute.
        for(int i=0;i<180&&zone.IsInvalidTime(local);i++)local=local.AddMinutes(1);
        var offset=zone.IsAmbiguousTime(local)?zone.GetAmbiguousTimeOffsets(local).Max():zone.GetUtcOffset(local);
        return new DateTimeOffset(local,offset).ToUniversalTime();
    }
    private static bool Upcoming(TeacherLessonView x,DateTimeOffset now) =>
        x.CompletedAt is null&&x.LessonAt>now&&x.Participants.Count>0&&x.Participants.All(p=>p.AttendanceStatus=="Unknown");
    private async Task<List<TeacherLessonView>> ReadLessons(ClaimsPrincipal p,bool restricted,DateTimeOffset from,DateTimeOffset to,CancellationToken ct)=>
        restricted ? await TeacherOperationalReads.Lessons(p,db,ct,from,to) : await history.ListLessonsAsync(Work(p),ct,from:from,to:to);
    private async Task<TeacherLessonView?> ReadLesson(ClaimsPrincipal p,bool restricted,Guid id,CancellationToken ct)
    {
        // One exact resource, never all history; use existing scope/revision projection.
        var query=restricted?new TeacherEducationalScope(p,db).Lessons():db.Lessons.AsNoTracking().Where(l=>l.WorkspaceId==Work(p));
        var row=await query.Where(l=>l.Id==id).Include(l=>l.Participants).SingleOrDefaultAsync(ct);
        return row is null?null:TeacherLessonRevision.FromEntity(row);
    }
    private async Task Schedule(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TimeZoneInfo zone,int day,bool timezoneUnset,CancellationToken ct)
    {
        var date=TimeZoneInfo.ConvertTime(clock.GetUtcNow(),zone).Date.AddDays(day);
        var rows=(await ReadLessons(p,restricted,DayStart(date,zone),DayStart(date.AddDays(1),zone),ct))
            .OrderBy(x=>x.LessonAt).ThenBy(x=>x.Id).ToArray();
        var roster=(await Roster(p,restricted,ct)).ToDictionary(x=>x.MembershipId,x=>x.StudentName);
        var buttons=rows.Take(PageSize).Select(x=>new[]{Button(Clean(Time(x.LessonAt,zone)+" · "+LessonLabel(x,roster),60),"t:l:"+x.Id.ToString("N"))}).ToList();
        buttons.Add([Button("Сегодня","t:today"),Button("Завтра","t:tomorrow")]);buttons.Add([Home()]);
        var text=(day==0?"Сегодня, ":"Завтра, ")+date.ToString("d MMMM",Ru)+"\n";
        text+=rows.Length==0?"Запланированных занятий нет.":string.Join("\n",rows.Take(PageSize).Select(x=>
            Time(x.LessonAt,zone)+" — "+LessonLabel(x,roster)+" · "+LessonStatus(x)));
        if(rows.Length>PageSize)text+="\nЕщё занятий: "+(rows.Length-PageSize)+". Полное расписание на сайте.";
        if(timezoneUnset)text+="\nВремя пока в UTC. Выберите часовой пояс в настройках уведомлений.";
        await Reply(u,text,WithLink("lessons","Открыть расписание",buttons.ToArray()),ct);
    }
    private static string LessonLabel(TeacherLessonView v,IReadOnlyDictionary<Guid,string> roster)
    {
        if(!string.IsNullOrWhiteSpace(v.Title))return Clean(v.Title,80);
        var names=v.Participants.Take(3).Select(x=>roster.GetValueOrDefault(x.MembershipId,"Ученик"));
        return Clean(string.Join(", ",names)+(v.Participants.Count>3?"…":""),80);
    }
    private static string LessonStatus(TeacherLessonView v)=>v.Participants.Count>0&&v.Participants.All(p=>p.AttendanceStatus=="Canceled")?"отменено":
        v.Participants.Count>0&&v.Participants.All(p=>p.AttendanceStatus=="Rescheduled")?"перенесено":
        v.CompletedAt.HasValue?"завершено":"запланировано";
    private Task<List<TeacherStudentView>> Roster(ClaimsPrincipal p,bool restricted,CancellationToken ct)=>
        restricted?TeacherOperationalReads.Pupils(p,db,ct):directory.ListAsync(Work(p),ct);
    private async Task LessonDetails(TelegramUpdate u,ClaimsPrincipal p,bool restricted,Guid id,TimeZoneInfo zone,CancellationToken ct)
    {
        await flows.ClearAsync(u.UserId,ct);
        var lesson=await ReadLesson(p,restricted,id,ct);
        if(lesson is null){await Missing(u,ct);return;}
        var roster=(await Roster(p,restricted,ct)).ToDictionary(x=>x.MembershipId,x=>x.StudentName);
        var rows=new List<TelegramInlineButton[]>();
        if(Upcoming(lesson,clock.GetUtcNow()))
            rows.Add([Button("Перенести","t:move:"+id.ToString("N")),Button("Отменить урок","t:cancel:"+id.ToString("N"))]);
        rows.Add([Button("Расписание","t:today"),Home()]);
        await Reply(u,LessonLabel(lesson,roster)+"\n"+Time(lesson.LessonAt,zone)+" · "+LessonStatus(lesson)+
            "\nУченики: "+lesson.Participants.Count,ResourceLink("Открыть занятие",Site("overview",lessonId:id),rows.ToArray()),ct);
    }
    private async Task BeginLesson(TelegramUpdate u,ClaimsPrincipal p,bool restricted,Guid id,TimeZoneInfo zone,bool cancel,CancellationToken ct)
    {
        var lesson=await ReadLesson(p,restricted,id,ct);
        if(lesson is null||!Upcoming(lesson,clock.GetUtcNow())){await Missing(u,ct);return;}
        var dialog=TelegramTeacherDialog.Start(cancel?"cancel-confirm":"move",id,revision:lesson.Revision);
        if(cancel)await AskConfirmation(u,p,dialog,"Отменить занятие "+Time(lesson.LessonAt,zone)+"? Это изменит расписание учеников.",ct);
        else await Begin(u,p,dialog,"Текущее время: "+Time(lesson.LessonAt,zone)+". Введите новую дату и время по настройкам вашего часового пояса: ГГГГ-ММ-ДД ЧЧ:ММ.",ct);
    }
    private sealed record ClassChoice(Guid Id,string Kind,string Title,int Revision,Guid[] Members);
    private async Task<List<ClassChoice>> ReadClasses(ClaimsPrincipal p,bool restricted,CancellationToken ct)
    {
        var i=restricted?await TeacherOperationalReads.Classes(p,db,ct):await classes.ListAsync(Work(p),ct);
        var g=restricted?await TeacherOperationalReads.Groups(p,db,ct):await groups.ListAsync(Work(p),ct);
        return i.Where(x=>!x.IsArchived).Select(x=>new ClassChoice(x.Id,"individual",x.Title,x.Revision,x.StudentMembershipId is Guid m?[m]:[]))
            .Concat(g.Where(x=>!x.IsArchived).Select(x=>new ClassChoice(x.Id,"group",x.Title,x.Revision,x.Members.Where(m=>m.IsApproved).Select(m=>m.MembershipId).ToArray())))
            .OrderBy(x=>x.Title,StringComparer.Create(Ru,true)).ThenBy(x=>x.Id).ToList();
    }
    private async Task<ClassChoice?> ReadClass(ClaimsPrincipal p,bool restricted,string? kind,Guid? id,CancellationToken ct)=>
        (await ReadClasses(p,restricted,ct)).SingleOrDefault(x=>x.Id==id&&x.Kind==kind);
    private async Task ClassList(TelegramUpdate u,ClaimsPrincipal p,bool restricted,int page,bool assign,CancellationToken ct)
    {
        var all=await ReadClasses(p,restricted,ct);
        if(assign)all=all.Where(x=>x.Members.Length>0).ToList();
        page=Math.Clamp(page,0,Math.Max(0,(all.Count-1)/PageSize));
        var rows=all.Skip(page*PageSize).Take(PageSize).Select(x=>new[]{
            Button(Clean(x.Title,55),(assign?"t:a":"t:c")+(x.Kind=="group"?"g:":"i:")+x.Id.ToString("N"))}).ToList();
        var pager=new List<TelegramInlineButton>();
        if(page>0)pager.Add(Button("Назад",(assign?"t:ap:":"t:cp:")+(page-1)));
        if((page+1)*PageSize<all.Count)pager.Add(Button("Дальше",(assign?"t:ap:":"t:cp:")+(page+1)));
        if(pager.Count>0)rows.Add(pager.ToArray());
        if(!assign&&!restricted)rows.Add([Button("Создать класс","t:new")]);
        rows.Add([Home()]);
        await Reply(u,(assign?"Выберите класс для назначения домашней работы.":"Мои классы")+"\nВсего: "+all.Count,
            WithLink("overview","Открыть классы",rows.ToArray()),ct);
    }
    private async Task ClassDetails(TelegramUpdate u,ClaimsPrincipal p,bool restricted,string kind,Guid id,CancellationToken ct)
    {
        await flows.ClearAsync(u.UserId,ct);
        var item=await ReadClass(p,restricted,kind,id,ct);
        if(item is null){await Missing(u,ct);return;}
        var label=kind=="group"?"Групповой":"Индивидуальный";
        var rows=new List<TelegramInlineButton[]>();
        if(item.Members.Length!=0)rows.Add([Button("Назначить ДЗ","t:a"+(kind=="group"?"g:":"i:")+id.ToString("N"))]);
        // Only a deliberate teacher action issues a grant. Never send it to a pupil.
        if(!restricted)rows.Add([Button("Создать приглашение","t:i"+(kind=="group"?"g:":"i:")+id.ToString("N"))]);
        rows.Add([Button("Мои классы","t:classes"),Home()]);
        await Reply(u,Clean(item.Title)+" · "+label+"\nУченики: "+item.Members.Length,
            ResourceLink("Открыть класс",Site("overview",id,kind,tab:"summary"),rows.ToArray()),ct);
    }
    private async Task BeginInvite(TelegramUpdate u,ClaimsPrincipal p,bool restricted,string kind,Guid id,CancellationToken ct)
    {
        if(restricted){await Missing(u,ct);return;}
        var item=await ReadClass(p,restricted,kind,id,ct);
        if(item is null){await Missing(u,ct);return;}
        var d=TelegramTeacherDialog.Start("invite-select",id,kind,item.Revision.ToString(CultureInfo.InvariantCulture));
        if(kind=="individual"&&item.Members.Length>0)
        {
            await AskConfirmation(u,p,d with{Flow="invite-confirm"},
                "Создать новую ссылку-приглашение в «"+Clean(item.Title)+"»? Старая ссылка перестанет действовать. Ссылка будет отправлена только вам.",ct);
            return;
        }
        var programs=await db.Programs.AsNoTracking().Where(x=>x.WorkspaceId==Work(p)&&x.IsActive)
            .OrderBy(x=>x.DisplayName).ThenBy(x=>x.Id).Select(x=>new{x.Id,x.DisplayName}).Take(PageSize+1).ToListAsync(ct);
        if(programs.Count==0)
        {await Reply(u,"Нет доступных программ. Проверьте настройки класса.",WithLink("overview","Открыть классы",[Home()]),ct);return;}
        await flows.PutAsync(u.UserId,p,d,ct);
        var rows=programs.Take(PageSize).Select(x=>new[]{Button(Clean(x.DisplayName,60),"t:program:"+ShortGuid(d.Nonce)+":"+ShortGuid(x.Id))}).ToList();
        rows.Add([Home()]);
        await Reply(u,"Выберите программу для приглашения."+(programs.Count>PageSize?" Остальные программы доступны на сайте.":""),
            ResourceLink("Открыть класс",Site("overview",id,kind,tab:"summary"),rows.ToArray()),ct);
    }
    private async Task SelectInviteProgram(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TelegramTeacherDialog? d,string callback,CancellationToken ct)
    {
        var bits=callback.Split(':');
        if(restricted||d is null||d.Flow!="invite-select"||bits.Length!=4||!TryShortGuid(bits[2],out var nonce)||nonce!=d.Nonce||
            !TryShortGuid(bits[3],out var program)){await Missing(u,ct);return;}
        var item=await ReadClass(p,restricted,d.Kind,d.ResourceId,ct);
        if(item is null||item.Revision.ToString(CultureInfo.InvariantCulture)!=d.Revision||
            item.Kind=="individual"&&item.Members.Length!=0){await Missing(u,ct);return;}
        var name=await db.Programs.AsNoTracking().Where(x=>x.WorkspaceId==Work(p)&&x.IsActive&&x.Id==program).Select(x=>x.DisplayName).SingleOrDefaultAsync(ct);
        if(name is null){await Missing(u,ct);return;}
        await AskConfirmation(u,p,d with{Flow="invite-confirm",Nonce=Guid.NewGuid(),OptionId=program},
            "Создать новую ссылку в «"+Clean(item.Title)+"» · "+Clean(name)+"? Старая ссылка перестанет действовать. Ссылка будет отправлена только вам.",ct);
    }
    private Task<List<NativeAssignmentView>> ReadAssignments(ClaimsPrincipal p,bool restricted,CancellationToken ct)=>
        restricted?TeacherOperationalReads.NativeAssignments(p,db,ct):homework.TeacherAssignmentsAsync(Work(p),ct,structuredPrincipal:p);
    private async Task<NativeAssignmentView?> ReadAssignment(ClaimsPrincipal p,bool restricted,Guid id,CancellationToken ct)
    {
        var scope=restricted?new TeacherEducationalScope(p,db).NativeHomework():
            StructuredHomeworkVisibility.TeacherAssignments(db,db.NativeHomeworkAssignments.AsNoTracking().Where(x=>x.WorkspaceId==Work(p)),p);
        return await scope.Where(a=>a.Id==id).Select(a=>new NativeAssignmentView(a.Id,a.TaskId,a.MembershipId,a.ProgramId,
            db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId).Select(t=>t.Title).First(),
            db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId).Select(t=>t.Prompt).First(),
            a.AssignedAt,a.DeadlineAt,a.Answer,a.SubmittedAt,a.ScorePercent,a.TeacherFeedback,a.GradedAt,
            a.GroupClassId,a.IndividualClassId,a.LessonId,a.GroupClassId!=null?a.RequestId:null,
            db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.StructuredSpec!=null))).SingleOrDefaultAsync(ct);
    }
    private async Task HomeworkMenu(TelegramUpdate u,ClaimsPrincipal p,bool restricted,int page,CancellationToken ct)
    {
        var pending=(await ReadAssignments(p,restricted,ct)).Where(x=>x.SubmittedAt!=null&&x.GradedAt==null).OrderBy(x=>x.SubmittedAt).ToArray();
        var roster=(await Roster(p,restricted,ct)).ToDictionary(x=>x.MembershipId,x=>x.StudentName);
        var rows=new List<TelegramInlineButton[]> { new[]{Button("Назначить ДЗ","t:choose")} };
        page=Math.Clamp(page,0,Math.Max(0,(pending.Length-1)/PageSize));
        rows.AddRange(pending.Skip(page*PageSize).Take(PageSize).Select(x=>new[]{Button(Clean(roster.GetValueOrDefault(x.MembershipId,"Ученик")+" · "+x.Title,60),"t:review:"+x.Id.ToString("N"))}));
        var pager=new List<TelegramInlineButton>();
        if(page>0)pager.Add(Button("Назад","t:hp:"+(page-1)));
        if((page+1)*PageSize<pending.Length)pager.Add(Button("Дальше","t:hp:"+(page+1)));
        if(pager.Count>0)rows.Add(pager.ToArray());
        rows.Add([Home()]);
        await Reply(u,"Домашние задания\nНа проверку (последние 300 назначений): "+pending.Length,
            WithLink("homework","Открыть домашние задания",rows.ToArray()),ct);
    }
    private Task<List<NativeTaskView>> ReadTasks(ClaimsPrincipal p,bool restricted,CancellationToken ct)=>
        restricted?TeacherOperationalReads.Tasks(p,db,ct):homework.TasksAsync(Work(p),ct,p);
    private async Task AssignmentTasks(TelegramUpdate u,ClaimsPrincipal p,bool restricted,string kind,Guid id,CancellationToken ct)
    {
        var item=await ReadClass(p,restricted,kind,id,ct);
        if(item is null||item.Members.Length==0){await Missing(u,ct);return;}
        var dialog=TelegramTeacherDialog.Start("assign-select",id,kind,item.Revision.ToString(CultureInfo.InvariantCulture));
        await flows.PutAsync(u.UserId,p,dialog,ct);
        await AssignmentTaskPage(u,p,restricted,dialog,0,ct);
    }
    private async Task AssignmentTaskPage(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TelegramTeacherDialog dialog,int page,CancellationToken ct)
    {
        var item=await ReadClass(p,restricted,dialog.Kind,dialog.ResourceId,ct);
        if(item is null||item.Revision.ToString(CultureInfo.InvariantCulture)!=dialog.Revision){await Missing(u,ct);return;}
        var programIds=(await Roster(p,restricted,ct)).Where(m=>item.Members.Contains(m.MembershipId)).Select(m=>m.ProgramId).ToHashSet();
        var available=(await ReadTasks(p,restricted,ct)).Where(x=>!x.Structured&&x.IsCurrent&&programIds.Contains(x.ProgramId)).ToArray();
        if(available.Length==0){await Reply(u,"Нет подходящих обычных шаблонов. Сложные работы назначаются в кабинете.",WithLink("homework","Открыть задания",[Home()]),ct);return;}
        page=Math.Clamp(page,0,Math.Max(0,(available.Length-1)/PageSize));
        var n=ShortGuid(dialog.Nonce);
        var rows=available.Skip(page*PageSize).Take(PageSize).Select(x=>new[]{Button(Clean(x.Title,60),"t:task:"+n+":"+ShortGuid(x.Id))}).ToList();
        var pager=new List<TelegramInlineButton>();
        if(page>0)pager.Add(Button("Назад","t:tp:"+n+":"+(page-1)));
        if((page+1)*PageSize<available.Length)pager.Add(Button("Дальше","t:tp:"+n+":"+(page+1)));
        if(pager.Count>0)rows.Add(pager.ToArray());
        rows.Add([Home()]);
        await Reply(u,"Выберите задание для класса «"+Clean(item.Title)+"». Шаблонов: "+available.Length+".",
            WithLink("homework","Все шаблоны и задания банка",rows.ToArray()),ct);
    }
    private async Task SelectTask(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TelegramTeacherDialog? d,string callback,CancellationToken ct)
    {
        var bits=callback.Split(':');
        if(d is null||d.Flow!="assign-select"||bits.Length!=4||!TryShortGuid(bits[2],out var nonce)||nonce!=d.Nonce||!TryShortGuid(bits[3],out var taskId)){await Missing(u,ct);return;}
        var item=await ReadClass(p,restricted,d.Kind,d.ResourceId,ct);
        var task=(await ReadTasks(p,restricted,ct)).SingleOrDefault(x=>x.Id==taskId&&!x.Structured&&x.IsCurrent);
        if(item is null||task is null||item.Revision.ToString(CultureInfo.InvariantCulture)!=d.Revision){await Missing(u,ct);return;}
        var members=(await Roster(p,restricted,ct)).Where(m=>item.Members.Contains(m.MembershipId)&&m.ProgramId==task.ProgramId).Select(m=>m.MembershipId).Order().ToArray();
        if(members.Length==0){await Missing(u,ct);return;}
        var next=d with {Flow="assign-deadline",Nonce=Guid.NewGuid(),OptionId=taskId,ValueText=string.Join(",",members)};
        await flows.PutAsync(u.UserId,p,next,ct);
        await Reply(u,"«"+Clean(task.Title)+"» · получателей: "+members.Length+"\nВыберите срок сдачи.",
            Keyboard([Button("24 ч","t:deadline:"+ShortGuid(next.Nonce)+":24"),Button("48 ч","t:deadline:"+ShortGuid(next.Nonce)+":48"),Button("72 ч","t:deadline:"+ShortGuid(next.Nonce)+":72")],[Home()]),ct);
    }
    private async Task SelectDeadline(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TelegramTeacherDialog? d,string callback,CancellationToken ct)
    {
        var bits=callback.Split(':');
        if(d is null||d.Flow!="assign-deadline"||bits.Length!=4||!TryShortGuid(bits[2],out var n)||n!=d.Nonce||
            !int.TryParse(bits[3],out var hours)||hours is not (24 or 48 or 72)){await Missing(u,ct);return;}
        var item=await ReadClass(p,restricted,d.Kind,d.ResourceId,ct);
        var task=(await ReadTasks(p,restricted,ct)).SingleOrDefault(x=>x.Id==d.OptionId&&!x.Structured&&x.IsCurrent);
        if(item is null||task is null||item.Revision.ToString(CultureInfo.InvariantCulture)!=d.Revision){await Missing(u,ct);return;}
        await AskConfirmation(u,p,d with {Flow="assign-confirm",Nonce=Guid.NewGuid(),ValueInt=hours},"Назначить «"+Clean(task.Title)+"» классу «"+Clean(item.Title)+
            "» (получателей: "+(d.ValueText?.Split(',').Length??0)+") на "+hours+" ч?",ct);
    }
    private async Task<bool> IsTextGradeable(ClaimsPrincipal p,NativeAssignmentView a,CancellationToken ct)
    {
        if(a.Structured||a.GradedAt!=null||a.SubmittedAt is null||string.IsNullOrWhiteSpace(a.Answer)||
            a.Answer.Length>1200||a.Prompt.Length>1200)return false;
        // Never allow a score based on a truncated answer or missing uploaded work.
        return await db.NativeHomeworkAssignments.AsNoTracking().AnyAsync(x=>x.WorkspaceId==Work(p)&&x.Id==a.Id&&
            x.SubmissionAttachmentId==null&&x.SubmissionAttachmentSha256==null&&x.SubmittedAt!=null&&x.GradedAt==null,ct);
    }
    private static string Plain(string text) => new(text.Where(c=>!char.IsControl(c)||c is '\n' or '\r' or '\t').ToArray());
    private async Task Review(TelegramUpdate u,ClaimsPrincipal p,bool restricted,Guid id,CancellationToken ct)
    {
        await flows.ClearAsync(u.UserId,ct);
        var a=await ReadAssignment(p,restricted,id,ct);
        if(a is null||a.SubmittedAt is null){await Missing(u,ct);return;}
        var buttons=new List<TelegramInlineButton[]>();
        var simple=await IsTextGradeable(p,a,ct);
        if(simple)buttons.Add([Button("Оценить","t:score:"+id.ToString("N"))]);
        buttons.Add([Button("Работы","t:hw"),Home()]);
        await Reply(u,Clean(a.Title)+"\n"+(a.GradedAt!=null?"Оценка: "+a.ScorePercent+"%":simple?
            "Условие:\n"+Plain(a.Prompt)+"\n\nОтвет ученика:\n"+Plain(a.Answer!):"Сдано.")+
            (simple?"":"\nПодробный разбор, длинные ответы, вложения и структурированные задания открываются в кабинете."),WithLink("homework","Открыть работу в TAS",buttons.ToArray()),ct);
    }
    private async Task BeginReview(TelegramUpdate u,ClaimsPrincipal p,bool restricted,Guid id,CancellationToken ct)
    {
        var a=await ReadAssignment(p,restricted,id,ct);
        if(a is null||!await IsTextGradeable(p,a,ct)||a.SubmittedAt is null){await Missing(u,ct);return;}
        await Begin(u,p,TelegramTeacherDialog.Start("grade",id,revision:a.SubmittedAt.Value.UtcTicks.ToString(CultureInfo.InvariantCulture)),
            "Введите оценку от 0 до 100 и при желании комментарий через |.\nПример: 80 | Проверьте вычисления.",ct);
    }
    private async Task ResultsSummary(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TimeZoneInfo zone,CancellationToken ct)
    {
        var graded=(await ReadAssignments(p,restricted,ct)).Where(a=>a.GradedAt!=null&&a.ScorePercent.HasValue).OrderByDescending(a=>a.GradedAt).Take(PageSize).ToArray();
        var roster=(await Roster(p,restricted,ct)).ToDictionary(x=>x.MembershipId,x=>x.StudentName);
        await Reply(u,"Последние проверенные ДЗ\n"+(graded.Length==0?"Работ пока нет.":string.Join("\n",graded.Select(a=>Time(a.GradedAt!.Value,zone)+" · "+Clean(roster.GetValueOrDefault(a.MembershipId,"Ученик"),35)+" · "+Clean(a.Title,45)+" · "+a.ScorePercent+"%"))),
            WithLink("results","Все результаты и прогресс",[Home()]),ct);
    }
    private async Task<bool> FinanceAllowed(ClaimsPrincipal p,bool write,CancellationToken ct)
    {
        // Finance is separate from educational access. Owner has it; scoped
        // teachers must carry a live, explicit finance grant even if legacy.
        return await TeacherFinanceShadowEndpoints.Allowed(p,db,write,ct);
    }
    private async Task Finance(TelegramUpdate u,ClaimsPrincipal p,int page,CancellationToken ct)
    {
        if(!await FinanceAllowed(p,false,ct)){await Reply(u,"Данные оплаты недоступны для вашей роли.",Back(),ct);return;}
        var ws=Work(p); var summary=await SubscriptionDashboard.ReadAsync(db,p,ws,clock.GetUtcNow(),ct);
        var query=TuitionLedgerEndpoints.Invoices(db,ws).Where(i=>i.CancelledAt==null&&i.Amount>i.Paid);
        var total=await query.CountAsync(ct);
        page=Math.Clamp(page,0,Math.Max(0,(total-1)/PageSize));
        var invoices=await query.OrderBy(i=>i.DueOn).ThenBy(i=>i.CreatedAt).ThenBy(i=>i.Id)
            .Skip(page*PageSize).Take(PageSize).ToArrayAsync(ct);
        var rows=invoices.Select(i=>new[]{Button(Clean(i.StudentName+" · остаток "+Money(i.Amount-i.Paid),60),"t:invoice:"+i.Id.ToString("N"))}).ToList();
        var pager=new List<TelegramInlineButton>();
        if(page>0)pager.Add(Button("Назад","t:fp:"+(page-1)));
        if((page+1)*PageSize<total)pager.Add(Button("Дальше","t:fp:"+(page+1)));
        if(pager.Count>0)rows.Add(pager.ToArray());
        rows.Add([Button("Мои абонементы","t:subs"),Home()]);
        var text="Оплата и абонементы\nЗакончились или осталось 1 занятие: "+summary.Total;
        if(summary.Unknown!=0)text+="\nНет точного остатка: "+summary.Unknown;
        if(summary.Items.Length>0)text+="\n"+string.Join("\n",summary.Items.Select(x=>Clean(x.Name,60)+": "+x.Remaining+" зан."));
        text+="\nОткрытые счета: "+total;
        if(invoices.Length==0)text+=" — нет.";
        var invoiceUrl=Site("invoices");var subUrl=Site("subscriptions");
        if(invoiceUrl!=null)rows.Add([new("Все счета",Url:invoiceUrl)]);
        if(subUrl!=null)rows.Add([new("Настроить абонементы",Url:subUrl)]);
        await Reply(u,text,new(rows.ToArray()),ct);
    }
    private async Task Subscriptions(TelegramUpdate u,ClaimsPrincipal p,bool restricted,int page,TimeZoneInfo zone,CancellationToken ct)
    {
        if(!await FinanceAllowed(p,false,ct)){await Missing(u,ct);return;}
        var roster=(await Roster(p,restricted,ct)).ToDictionary(x=>x.MembershipId,x=>x.StudentName);
        var subscriptions=(await history.ListSubscriptionsAsync(Work(p),ct)).Where(x=>roster.ContainsKey(x.MembershipId))
            .OrderBy(x=>roster[x.MembershipId],StringComparer.Create(Ru,true)).ThenBy(x=>x.MembershipId).ToArray();
        page=Math.Clamp(page,0,Math.Max(0,(subscriptions.Length-1)/PageSize));
        var rows=new List<TelegramInlineButton[]>();
        var pager=new List<TelegramInlineButton>();
        if(page>0)pager.Add(Button("Назад","t:sp:"+(page-1)));
        if((page+1)*PageSize<subscriptions.Length)pager.Add(Button("Дальше","t:sp:"+(page+1)));
        if(pager.Count>0)rows.Add(pager.ToArray());
        rows.Add([Button("Оплата","t:finance"),Home()]);
        // A package size is not a remaining balance; only the existing
        // SubscriptionDashboard can attest the ending/unknown counts.
        var text="Абонементы доступных учеников: "+subscriptions.Length+"\n"+string.Join("\n",subscriptions.Skip(page*PageSize).Take(PageSize)
            .Select(x=>Clean(roster[x.MembershipId],60)+" — пакет "+x.PackageSize+" зан."+(x.ResetAt.HasValue?" с "+Time(x.ResetAt.Value,zone):"")));
        await Reply(u,text,WithLink("subscriptions","Остатки и настройки абонементов",rows.ToArray()),ct);
    }
    private Task<TuitionLedgerEndpoints.Invoice?> ReadInvoice(ClaimsPrincipal p,Guid id,CancellationToken ct)=>
        TuitionLedgerEndpoints.Invoices(db,Work(p)).Where(x=>x.Id==id).SingleOrDefaultAsync(ct);
    private static string Money(decimal value)=>value.ToString("0.00",Ru)+" ₽";
    private static string InvoiceRevision(TuitionLedgerEndpoints.Invoice x)=>x.Amount.ToString(CultureInfo.InvariantCulture)+":"+x.Paid.ToString(CultureInfo.InvariantCulture);
    private async Task InvoiceDetails(TelegramUpdate u,ClaimsPrincipal p,Guid id,CancellationToken ct)
    {
        await flows.ClearAsync(u.UserId,ct);
        if(!await FinanceAllowed(p,false,ct)){await Missing(u,ct);return;}
        var invoice=await ReadInvoice(p,id,ct);
        if(invoice==null){await Missing(u,ct);return;}
        var rows=new List<TelegramInlineButton[]>();
        if(invoice.CancelledAt==null&&invoice.Paid<invoice.Amount&&await FinanceAllowed(p,true,ct))
            rows.Add([Button("Записать полученную оплату","t:pay:"+id.ToString("N"))]);
        rows.Add([Button("Оплата","t:finance"),Home()]);
        await Reply(u,Clean(invoice.StudentName)+" · "+Clean(invoice.Description)+"\nСумма: "+Money(invoice.Amount)+"\nПолучено: "+Money(invoice.Paid)+
            (invoice.CancelledAt!=null?"\nСчёт отменён":"\nОстаток: "+Money(invoice.Amount-invoice.Paid)),WithLink("invoices","Открыть счета",rows.ToArray()),ct);
    }
    private async Task BeginPayment(TelegramUpdate u,ClaimsPrincipal p,Guid id,TimeZoneInfo zone,CancellationToken ct)
    {
        if(!await FinanceAllowed(p,true,ct)){await Missing(u,ct);return;}
        var invoice=await ReadInvoice(p,id,ct);
        if(invoice==null||invoice.CancelledAt!=null||invoice.Paid>=invoice.Amount){await Missing(u,ct);return;}
        await Begin(u,p,TelegramTeacherDialog.Start("payment",id,revision:InvoiceRevision(invoice)),
            "Введите уже полученную сумму (не более "+Money(invoice.Amount-invoice.Paid)+") и дату через |.\nПример: 1000 | "+
            TimeZoneInfo.ConvertTime(clock.GetUtcNow(),zone).ToString("yyyy-MM-dd",CultureInfo.InvariantCulture)+
            "\nЭто запись поступления, не банковский перевод.",ct);
    }
    private async Task Input(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TelegramTeacherDialog d,string text,TimeZoneInfo zone,CancellationToken ct)
    {
        if(d.Flow is "create-i" or "create-g")
        {
            if(restricted||text.Length is <1 or >50||text.Any(char.IsControl)){await Reply(u,"Введите название до 50 символов без переносов.",Back(),ct);return;}
            await AskConfirmation(u,p,d with{Flow="create-confirm",Nonce=Guid.NewGuid(),Kind=d.Flow=="create-g"?"group":"individual",ValueText=text},
                "Создать "+(d.Flow=="create-g"?"групповой":"индивидуальный")+" класс «"+Clean(text)+"»?",ct);
        }
        else if(d.Flow=="move")
        {
            if(!LocalInstant(text,zone,out var at)||at<=clock.GetUtcNow()||at>clock.GetUtcNow().AddDays(365))
            {await Reply(u,"Введите будущую однозначную дату в формате ГГГГ-ММ-ДД ЧЧ:ММ (не более года вперёд).",Back(),ct);return;}
            await AskConfirmation(u,p,d with{Flow="move-confirm",Nonce=Guid.NewGuid(),ValueText=at.ToString("O",CultureInfo.InvariantCulture)},
                "Перенести занятие на "+Time(at,zone)+"?",ct);
        }
        else if(d.Flow=="grade")
        {
            var bits=text.Split('|',2,StringSplitOptions.TrimEntries);var feedback=bits.Length==2?bits[1]:null;
            if(!int.TryParse(bits[0],NumberStyles.None,CultureInfo.InvariantCulture,out var score)||score is <0 or >100||feedback?.Length>2000)
            {await Reply(u,"Введите целую оценку 0–100 и комментарий до 2000 символов.",Back(),ct);return;}
            await AskConfirmation(u,p,d with{Flow="grade-confirm",Nonce=Guid.NewGuid(),ValueInt=score,ValueText=feedback},
                "Сохранить оценку "+score+"%"+(string.IsNullOrEmpty(feedback)?"?":" и комментарий «"+Clean(feedback,300)+"»?"),ct);
        }
        else if(d.Flow=="payment")
        {
            var bits=text.Split('|',2,StringSplitOptions.TrimEntries);
            if(bits.Length!=2||!TryAmount(bits[0],out var amount)||!DateOnly.TryParseExact(bits[1],"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out var date))
            {await Reply(u,"Введите сумму и дату. Пример: 1000 | 2027-01-02.",Back(),ct);return;}
            if(!await FinanceAllowed(p,true,ct)){await Missing(u,ct);return;}
            var invoice=d.ResourceId is Guid id?await ReadInvoice(p,id,ct):null;
            if(invoice==null||invoice.CancelledAt!=null||amount>invoice.Amount-invoice.Paid||d.Revision!=InvoiceRevision(invoice))
            {await Missing(u,ct);return;}
            await AskConfirmation(u,p,d with{Flow="payment-confirm",Nonce=Guid.NewGuid(),ValueText=amount.ToString(CultureInfo.InvariantCulture)+"|"+date.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture)},
                "Записать оплату «"+Clean(invoice.StudentName)+"» — "+Money(amount)+", "+date.ToString("dd.MM.yyyy",Ru)+"? Не выполняется денежный перевод.",ct);
        }
        else await Reply(u,"Завершите действие кнопкой либо вернитесь в меню.",Back(),ct);
    }
    internal static bool TryAmount(string input,out decimal amount)
    {
        amount=0;
        var raw=input.Trim().Replace(',','.');
        return raw.Length<=13&&decimal.TryParse(raw,NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out amount)&&
            amount is >0 and <=9_999_999_999.99m&&decimal.Round(amount,2)==amount;
    }
    private async Task Confirm(TelegramUpdate u,ClaimsPrincipal p,bool restricted,TelegramTeacherDialog d,TimeZoneInfo zone,CancellationToken ct)
    {
        // When core retries a failed transaction, this nonce remains unchanged.
        // Shared services use it as an idempotency key and the inbox/outbox
        // commits atomically. Stale callbacks after success see no active dialog.
        var ws=Work(p);
        if(d.Flow=="create-confirm")
        {
            if(restricted||string.IsNullOrWhiteSpace(d.ValueText)){await Missing(u,ct);return;}
            Guid? created=null; bool fresh=false;
            if(d.Kind=="individual")
            {var r=await classes.CreateAsync(ws,new(d.Nonce,null,d.ValueText),ct);if(r.Status is TeacherCreateClassStatus.Created or TeacherCreateClassStatus.Duplicate)created=r.Response?.Id;fresh=r.Status==TeacherCreateClassStatus.Created;}
            else if(d.Kind=="group")
            {var r=await groups.CreateAsync(ws,new(d.Nonce,d.ValueText),ct);if(r.Status is TeacherGroupStatus.Created or TeacherGroupStatus.Unchanged)created=r.Response?.Id;fresh=r.Status==TeacherGroupStatus.Created;}
            if(fresh&&created.HasValue)await sync.ChangedAsync(ws,[],ct,actor:Guid.Parse(p.FindFirstValue("membership_id")!));
            await flows.ClearAsync(u.UserId,ct);
            await Reply(u,created.HasValue?"Класс создан.":"Не удалось создать класс.",
                ResourceLink("Открыть класс",created.HasValue?Site("overview",created,d.Kind,tab:"summary"):null,
                    created.HasValue?[Button("Создать приглашение","t:i"+(d.Kind=="group"?"g:":"i:")+created.Value.ToString("N"))]:[Button("Мои классы","t:classes")],
                    [Button("Мои классы","t:classes"),Home()]),ct);
        }
        else if(d.Flow=="invite-confirm")
        {
            if(restricted||d.ResourceId is not Guid id||!int.TryParse(d.Revision,NumberStyles.None,CultureInfo.InvariantCulture,out var revision)||
                Site("home") is null){await Missing(u,ct);return;}
            var item=await ReadClass(p,restricted,d.Kind,id,ct);
            if(item is null||item.Revision!=revision){await Missing(u,ct);return;}
            var request=new TeacherInvitationRequest(revision,true,d.OptionId);
            var result=await invitations.IssueFromTelegramAsync(p,id,item.Kind=="group",request,ct);
            await flows.ClearAsync(u.UserId,ct);
            if(result is IValueHttpResult {Value:ClassInviteIssueResponse invite}&&invite.Code.Length==64&&invite.Code.All(Uri.IsHexDigit)&&invite.ExpiresAt>clock.GetUtcNow())
            {
                // Return the teacher the same explicit shareable invitation as
                // the website. Never send it externally or use it to create a
                // learner on their behalf. The outbox erases terminal bodies.
                await sync.ChangedAsync(ws,[],ct,actor:Guid.Parse(p.FindFirstValue("membership_id")!));
                var address=new Uri(new Uri(options.PublicBaseUrl!),"/board-pilot/cabinet/student.html#invite="+invite.Code).AbsoluteUri;
                await Reply(u,"Ссылка-приглашение в класс «"+Clean(item.Title)+"» создана. Действует до "+Time(invite.ExpiresAt,zone)+
                    ".\nОтправьте её нужному ученику самостоятельно:\n"+address,Keyboard([Button("Мои классы","t:classes"),Home()]),ct);
            }
            else await Reply(u,"Не удалось создать приглашение. Проверьте текущий класс и программу.",ResourceLink("Открыть класс",Site("overview",id,item.Kind),[Home()]),ct);
        }
        else if(d.Flow is "move-confirm" or "cancel-confirm")
        {
            if(d.ResourceId is not Guid id){await Missing(u,ct);return;}
            if(restricted&&!await TeacherOperationalMutations.ExistingLesson(p,db,id,ct)){await Missing(u,ct);return;}
            var row=await ReadLesson(p,restricted,id,ct);
            if(row==null||!Upcoming(row,clock.GetUtcNow())||row.Revision!=d.Revision){await Missing(u,ct);return;}
            var cancel=d.Flow=="cancel-confirm"; var at=row.LessonAt;
            if(!cancel&&(!DateTimeOffset.TryParseExact(d.ValueText,"O",CultureInfo.InvariantCulture,DateTimeStyles.None,out at)||at<=clock.GetUtcNow()))
            {await Missing(u,ct);return;}
            var req=new TeacherLessonCorrectionRequest(row.Revision,at,row.Participants.Select(x=>new TeacherLessonParticipantRequest(
                x.MembershipId,x.DurationMinutes,x.TaskNumbers,x.TopicComment,cancel?"Canceled":x.AttendanceStatus)).ToList());
            var result=await lessons.CorrectAsync(ws,id,req,ct);
            if(result.Status==TeacherLessonCorrectionStatus.Updated)await sync.ChangedAsync(ws,row.Participants.Select(x=>x.MembershipId).ToArray(),ct,lesson:id,actor:Guid.Parse(p.FindFirstValue("membership_id")!));
            await flows.ClearAsync(u.UserId,ct);
            await Reply(u,result.Status is TeacherLessonCorrectionStatus.Updated or TeacherLessonCorrectionStatus.Unchanged?
                cancel?"Занятие отменено.":"Новое время занятия: "+Time(at,zone)+".":"Не удалось изменить занятие. Обновите расписание.",
                Keyboard([Button("Расписание","t:today"),Home()]),ct);
        }
        else if(d.Flow=="assign-confirm")
        {
            var item=await ReadClass(p,restricted,d.Kind,d.ResourceId,ct);
            var task=(await ReadTasks(p,restricted,ct)).SingleOrDefault(x=>x.Id==d.OptionId&&!x.Structured&&x.IsCurrent);
            if(item==null||task==null||item.Revision.ToString(CultureInfo.InvariantCulture)!=d.Revision||d.ValueInt is not (24 or 48 or 72))
            {await Missing(u,ct);return;}
            var members=(await Roster(p,restricted,ct)).Where(m=>item.Members.Contains(m.MembershipId)&&m.ProgramId==task.ProgramId)
                .Select(m=>m.MembershipId).Order().ToArray();
            if(members.Length==0||string.Join(",",members)!=d.ValueText){await Missing(u,ct);return;}
            var req=new AssignNativeTaskRequest(d.Nonce,task.Id,members,d.ValueInt.Value,
                item.Kind=="group"?item.Id:null,item.Kind=="individual"?item.Id:null);
            if(restricted&&!await TeacherOperationalMutations.Assignment(p,db,req,ct)){await Missing(u,ct);return;}
            var result=await homework.AssignAsync(ws,req,ct);
            if(result.Status==201)await sync.ChangedAsync(ws,members,ct,assignmentRequest:d.Nonce,actor:Guid.Parse(p.FindFirstValue("membership_id")!));
            await flows.ClearAsync(u.UserId,ct);
            await Reply(u,result.Status is 200 or 201?"Домашняя работа назначена. Получателей: "+members.Length+".":"Не удалось назначить работу. Откройте кабинет.",
                WithLink("homework","Открыть домашние задания",[Button("Работы","t:hw"),Home()]),ct);
        }
        else if(d.Flow=="grade-confirm")
        {
            if(d.ResourceId is not Guid id||d.ValueInt is not (>=0 and <=100)){await Missing(u,ct);return;}
            var a=await ReadAssignment(p,restricted,id,ct);
            if(a==null||!await IsTextGradeable(p,a,ct)||a.SubmittedAt is null||
                a.SubmittedAt.Value.UtcTicks.ToString(CultureInfo.InvariantCulture)!=d.Revision){await Missing(u,ct);return;}
            var req=new GradeNativeAnswerRequest(d.Nonce,id,d.ValueInt.Value,d.ValueText);
            var result=restricted?await homework.GradeAssignedAsync(p,req,authorization,ct):await homework.GradeAsync(ws,req,ct);
            if(result.Status==201)await sync.ChangedAsync(ws,[a.MembershipId],ct,assignment:id,actor:Guid.Parse(p.FindFirstValue("membership_id")!));
            await flows.ClearAsync(u.UserId,ct);
            await Reply(u,result.Status is 200 or 201?"Оценка и комментарий сохранены.":"Работа изменилась или оценка недоступна.",
                Keyboard([Button("Работы","t:hw"),Home()]),ct);
        }
        else if(d.Flow=="payment-confirm")
        {
            if(!await FinanceAllowed(p,true,ct)||d.ResourceId is not Guid id){await Missing(u,ct);return;}
            var invoice=await TuitionLedgerEndpoints.LockAsync(db,ws,id,ct);
            var bits=d.ValueText?.Split('|');
            if(invoice==null||invoice.CancelledAt!=null||d.Revision!=InvoiceRevision(invoice)||bits is not {Length:2}||
               !TryAmount(bits[0],out var amount)||!DateOnly.TryParseExact(bits[1],"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out var date))
            {await Missing(u,ct);return;}
            var result=await TuitionLedgerEndpoints.RecordAsync(id,new(d.Nonce,amount,date,null),p,db,clock,ct);
            if(result is IStatusCodeHttpResult {StatusCode:201})await sync.ChangedAsync(ws,[invoice.MembershipId],ct,finance:true,actor:Guid.Parse(p.FindFirstValue("membership_id")!));
            await flows.ClearAsync(u.UserId,ct);
            await Reply(u,result is IStatusCodeHttpResult status&&status.StatusCode is >=200 and <300?
                "Полученная оплата записана.":"Не удалось записать оплату. Проверьте дату и остаток.",Keyboard([Button("Оплата","t:finance"),Home()]),ct);
        }
        else await Missing(u,ct);
    }
    private async Task Missing(TelegramUpdate u,CancellationToken ct)
    {
        await flows.ClearAsync(u.UserId,ct);
        await Reply(u,"Запись недоступна или изменилась. Откройте меню заново.",Back(),ct);
    }
    internal static string ShortGuid(Guid id)=>Convert.ToBase64String(id.ToByteArray()).TrimEnd('=').Replace('+','-').Replace('/','_');
    internal static bool TryShortGuid(string input,out Guid id)
    {
        id=Guid.Empty;
        if(input.Length!=22)return false;
        try{id=new Guid(Convert.FromBase64String(input.Replace('-','+').Replace('_','/')+"=="));return id!=Guid.Empty&&ShortGuid(id)==input;}
        catch(FormatException){return false;}
    }
}
