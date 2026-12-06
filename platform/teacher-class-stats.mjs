import {collectTeacherHomework} from './teacher-report.mjs';

const monthFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'});
const monthOf = value => {
  const date=new Date(value); if(!value||!Number.isFinite(date.getTime()))return '';
  return monthFormat.format(date);
};
const pct=(count,total)=>total?Math.round(100*count/total):null;
const emptyMember=(id,name)=>({id,name,marked:0,present:0,absent:0,tasks:0,submitted:0,overdue:0});
const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);
const monthTitle=month=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'));

export function buildClassStats(classes,data,filters,now=new Date()){
  const month=filters.month;
  const students=new Map((data.students||[]).map(x=>[x.membershipId,x.studentName]));
  const owners=new Map(),byId=new Map();
  for(const item of classes){
    const group=item.kind==='group', members=new Map();
    const known=group?(item.members||[]).filter(m=>m.isApproved!==false):[{membershipId:item.studentMembershipId,studentName:item.student?.studentName}];
    for(const m of known)if(m.membershipId)members.set(m.membershipId,emptyMember(m.membershipId,m.studentName||students.get(m.membershipId)||'Ученик'));
    const row={id:item.id,title:item.title,group,persistent:item.persistent!==false,members,knownCount:members.size,lessons:0,lessonIds:new Set()};
    byId.set(item.id,row);
    if(!group&&item.studentMembershipId){const ids=owners.get(item.studentMembershipId)||[];ids.push(item.id);owners.set(item.studentMembershipId,ids);}
  }
  const rowFor=(record,memberId)=>{
    if(record.groupClassId||record.individualClassId)return byId.get(record.groupClassId||record.individualClassId);
    const candidates=owners.get(memberId)||[];
    return candidates.length===1?byId.get(candidates[0]):null;
  };
  const memberFor=(row,id)=>{
    if(!row||!id)return;
    if(!row.members.has(id))row.members.set(id,emptyMember(id,students.get(id)||'Участник'));
    return row.members.get(id);
  };
  for(const lesson of data.lessons||[]){
    if(monthOf(lesson.lessonAt)!==month||new Date(lesson.lessonAt)>now)continue;
    const counted=new Set();
    for(const p of lesson.participants||[]){
      if(!['Present','Absent'].includes(p.attendanceStatus))continue;
      const row=rowFor(lesson,p.membershipId),m=memberFor(row,p.membershipId);if(!m)continue;
      m.marked++; if(p.attendanceStatus==='Present')m.present++;else m.absent++;
      if(!counted.has(row.id)){row.lessons++;row.lessonIds.add(lesson.id||lesson.lessonAt);counted.add(row.id);}
    }
  }
  const tasksLoaded=Array.isArray(data.assignments)&&Array.isArray(data.nativeAssignments);
  const limited=(rows)=>Array.isArray(rows)&&rows.length>=300&&month<=rows.map(x=>monthOf(x.assignedAt)).filter(Boolean).sort()[0];
  const partial=tasksLoaded&&limited(data.nativeAssignments);
  if(tasksLoaded)for(const task of collectTeacherHomework(data)){
    if(monthOf(task.assignedAt)!==month)continue;
    const row=rowFor(task,task.membershipId),m=memberFor(row,task.membershipId);if(!m)continue;
    m.tasks++;
    if(task.isSubmitted)m.submitted++;
    else if(task.deadlineAt&&Number.isFinite(Date.parse(task.deadlineAt))&&new Date(task.deadlineAt)<now)m.overdue++;
  }
  const query=String(filters.query||'').trim().toLocaleLowerCase('ru');
  let rows=[...byId.values()].map(row=>{
    const members=[...row.members.values()].map(m=>({...m,canOpen:students.has(m.id)})).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
    const totals=Object.fromEntries(['marked','present','absent','tasks','submitted','overdue'].map(k=>[k,sum(members,k)]));
    return {...row,...totals,members,attendance:pct(totals.present,totals.marked),homework:tasksLoaded&&!partial?pct(totals.submitted,totals.tasks):null,attention:totals.absent>0||totals.overdue>0};
  }).filter(r=>(filters.type==='all'||(filters.type==='group'?r.group:!r.group))&&(!query||[r.title,...r.members.map(m=>m.name)].join(' ').toLocaleLowerCase('ru').includes(query)));
  if(filters.attention)rows=rows.filter(r=>r.attention);
  rows.sort((a,b)=>(filters.sort==='attention'?Number(b.attention)-Number(a.attention)||b.overdue-a.overdue||b.absent-a.absent:0)||a.title.localeCompare(b.title,'ru'));
  const marked=sum(rows,'marked'),present=sum(rows,'present'),tasks=sum(rows,'tasks'),submitted=sum(rows,'submitted');
  return {rows,month,monthLabel:monthTitle(month),currentMonth:monthOf(now),tasksLoaded,partial,summary:{classes:rows.length,lessons:new Set(rows.flatMap(r=>[...r.lessonIds])).size,marked,present,attendance:pct(present,marked),tasks,submitted,homework:tasksLoaded&&!partial?pct(submitted,tasks):null,attention:rows.filter(r=>r.attention).length}};
}
const percent=v=>v===null?'—':v+'%';
const countText=(a,b)=>b?a+' из '+b:'Нет данных';
const caption=(a,b)=>b?a+' из '+b:'Нет отметок';
const meterModel=(v,tone,label)=>({value:percent(v),width:v??0,tone,label});
const pagerModel=(page,pages,total,size)=>({page,pages,text:total?((page-1)*size+1)+'–'+Math.min(page*size,total)+' из '+total:'0'});
export function classStatsViewModel(model,ui){
 const {rows,summary:s,tasksLoaded,partial}=model,size=6,pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(pages,Math.max(1,ui.page||1));
 const visible=rows.slice((page-1)*size,page*size),selected=visible.find(r=>r.id===ui.selected)||visible[0]||null,memberSize=3,memberPages=Math.max(1,Math.ceil((selected?.members.length||0)/memberSize)),memberPage=Math.min(memberPages,Math.max(1,ui.memberPage||1));
 const hwLabel=r=>!tasksLoaded||partial?'Нет полных данных':countText(r.submitted,r.tasks);
 const kpi=(label,value,detail,tone)=>({label,value:String(value),detail,tone});
 return {page,selectedId:selected?.id||'',memberPage,mobile:ui.mobile||'summary',monthLabel:model.monthLabel,nextDisabled:model.month>=model.currentMonth,total:rows.length,type:ui.type,sort:ui.sort,attention:Boolean(ui.attention),
 kpis:[kpi('Классы',s.classes,s.lessons+' занятий с отметками','violet'),kpi('Посещаемость',percent(s.attendance),caption(s.present,s.marked),'mint'),kpi('ДЗ сдано',percent(s.homework),!tasksLoaded?'ДЗ пока недоступны':partial?'История ДЗ неполная':'Назначено '+s.tasks,'sky'),kpi('Требуют внимания',s.attention,'Пропуски или просрочки','rose')],
 rows:visible.map(r=>({id:String(r.id),title:String(r.title),avatar:r.title.trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase(),group:r.group,active:selected?.id===r.id,subtitle:(r.group?'Группа · '+r.knownCount+' уч.':'Индивидуальное')+(r.attention?' · Есть пропуски или просрочки':''),attendance:meterModel(r.attendance,'mint',caption(r.present,r.marked)),homework:meterModel(r.homework,'violet',hwLabel(r))})),pager:pagerModel(page,pages,rows.length,size),
 detail:selected?{id:String(selected.id),title:String(selected.title),subtitle:selected.group?'Групповое обучение · '+selected.knownCount+' уч.':'Индивидуальное обучение',attendance:meterModel(selected.attendance,'mint',''),attendanceNote:caption(selected.present,selected.marked),homework:meterModel(selected.homework,'violet',''),homeworkNote:hwLabel(selected),lessonNote:selected.lessons+' зан. с отметками',insight:'Пропуски: '+selected.absent+' · '+(tasksLoaded&&!partial?'Просроченные ДЗ: '+selected.overdue:'ДЗ: нет полных данных'),members:selected.members.slice((memberPage-1)*memberSize,memberPage*memberSize).map(m=>({id:String(m.id),name:String(m.name),canOpen:m.canOpen,subtitle:'Посещение '+percent(pct(m.present,m.marked))+' · ДЗ '+percent(tasksLoaded&&!partial?pct(m.submitted,m.tasks):null)})),pager:memberPages>1?pagerModel(memberPage,memberPages,selected.members.length,memberSize):null}:null,
 caption:'Сводка по выбранным классам. Посещаемость — доля присутствий среди отмеченных посещений; ДЗ — доля сданных назначений месяца. Групповые показатели суммируются по участникам. История без привязки учитывается только у однозначного индивидуального класса. Прочерк означает отсутствие данных, не ноль. '+(partial?'История ДЗ ограничена доступной выдачей; процент не рассчитан.':'')};
}
function meter(m,safe){return '<div class="stat-meter '+m.tone+'"><strong>'+safe(m.value)+'</strong><span class="stat-track" aria-hidden="true"><i style="width:'+m.width+'%"></i></span><span class="stat-sr">'+safe(m.label)+'</span></div>';}
function pager(m,attr,label,safe){return '<nav class="stat-pagination" aria-label="'+label+'"><span>'+safe(m.text)+'</span><div><button type="button" '+attr+'="'+(m.page-1)+'" aria-label="Предыдущая страница" '+(m.page<=1?'disabled':'')+'>‹</button><strong>'+m.page+' / '+m.pages+'</strong><button type="button" '+attr+'="'+(m.page+1)+'" aria-label="Следующая страница" '+(m.page>=m.pages?'disabled':'')+'>›</button></div></nav>';}
export function renderClassStats(model,ui,safe){
 const m=classStatsViewModel(model,ui),d=m.detail;
 const rows=m.rows.map(r=>'<button type="button" class="stat-row" data-stat-expand="'+safe(r.id)+'" aria-pressed="'+r.active+'"><span class="stat-class"><span class="stat-avatar '+(r.group?'sky':'violet')+'">'+safe(r.avatar)+'</span><span class="stat-class-text"><strong>'+safe(r.title)+'</strong><small>'+safe(r.subtitle)+'</small></span></span>'+meter(r.attendance,safe)+meter(r.homework,safe)+'<span class="stat-chevron" aria-hidden="true">›</span></button>').join('');
 const detail=d?'<section class="stat-detail" data-stat-detail="'+safe(d.id)+'" aria-label="Статистика выбранного класса" tabindex="-1"><div class="stat-detail-head"><div><span class="stat-kicker">Выбранный класс</span><h3>'+safe(d.title)+'</h3><p>'+safe(d.subtitle)+'</p></div></div><div class="stat-detail-metrics"><div><span>Посещение</span>'+meter(d.attendance,safe)+'<small>'+safe(d.attendanceNote)+'</small></div><div><span>Сдано ДЗ</span>'+meter(d.homework,safe)+'<small>'+safe(d.homeworkNote)+'</small></div></div><div class="stat-insight"><strong>'+safe(d.lessonNote)+'</strong><span>'+safe(d.insight)+'</span></div><div class="stat-members"><h4>Ученики</h4>'+d.members.map(x=>(x.canOpen?'<button type="button" class="stat-member" data-open-student="'+safe(x.id)+'" data-student-origin-class="'+safe(d.id)+'">':'<div class="stat-member">')+'<span><strong>'+safe(x.name)+'</strong><small>'+safe(x.subtitle)+'</small></span>'+(x.canOpen?'<span aria-hidden="true">↗</span></button>':'</div>')).join('')+(d.pager?pager(d.pager,'data-stat-member-page','Страницы учеников',safe):'')+'</div><button class="primary stat-open-class" type="button" data-open-class="'+safe(d.id)+'">Открыть класс ↗</button><button type="button" class="secondary stat-back-list" data-stat-back-list>К списку классов ↑</button></section>':'';
 const html='<section class="class-statistics stat-dashboard" data-stat-mobile="'+safe(m.mobile)+'" aria-label="Статистика классов"><header class="stat-top"><div><span class="stat-kicker">Месячная сводка</span><h2>Как идут занятия</h2><p>Выберите класс, чтобы увидеть детали по ученикам.</p></div><div class="stat-month"><button type="button" data-stats-month="-1" aria-label="Предыдущий месяц">‹</button><strong>'+safe(m.monthLabel)+'</strong><button type="button" data-stats-month="1" aria-label="Следующий месяц" '+(m.nextDisabled?'disabled':'')+'>›</button></div></header><div class="stat-mobile-tabs" role="group" aria-label="Вид статистики"><button type="button" data-stat-mobile-view="summary" aria-pressed="'+(m.mobile==='summary')+'">Сводка</button><button type="button" data-stat-mobile-view="classes" aria-pressed="'+(m.mobile!=='summary')+'">Классы · '+m.total+'</button></div><div class="stat-kpis">'+m.kpis.map(x=>'<article class="stat-kpi '+x.tone+'"><span>'+safe(x.label)+'</span><strong>'+safe(x.value)+'</strong><small>'+safe(x.detail)+'</small></article>').join('')+'</div><div class="stat-tools"><label>Тип класса<select id="classStatsType">'+[['all','Все классы'],['individual','Индивидуальные'],['group','Групповые']].map(([id,label])=>'<option value="'+id+'" '+(m.type===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Сортировка<select id="classStatsSort"><option value="attention" '+(m.sort==='attention'?'selected':'')+'>Сначала требуют внимания</option><option value="name" '+(m.sort==='name'?'selected':'')+'>По названию</option></select></label><button class="secondary stat-attention-toggle" type="button" data-stat-attention aria-pressed="'+m.attention+'">Только с пропусками или просрочками</button></div><div class="stat-layout"><section class="stat-list" aria-label="Классы" id="statClassList"><div class="stat-list-title"><h3>Классы</h3><span>'+m.total+'</span></div><div class="stat-list-head"><span>Название</span><span>Посещение</span><span>ДЗ</span><span></span></div>'+(rows||'<div class="stat-empty"><h3>Классы не найдены</h3><p>Измените поиск или фильтры.</p><button class="secondary" type="button" data-stat-reset>Сбросить фильтры</button></div>')+pager(m.pager,'data-stat-page','Страницы классов',safe)+'</section>'+detail+'</div><p class="stat-caption">'+safe(m.caption)+'</p></section>';
 return {html,page:m.page,selectedId:m.selectedId,memberPage:m.memberPage,view:m};
}
export function archiveCardModel(item,{initials,avatarColor,formatDate}){
 return {id:String(item.id),title:String(item.title??''),cover:String(item.coverStyle||'lavender'),avatar:avatarColor(item.id),initials:initials(item.student.studentName),student:String(item.student.studentName??'')+' · '+String(item.student.programName??''),created:item.createdAt?'Класс создан: '+formatDate(item.createdAt):'Дата завершения не сохранена'};
}
export function renderArchiveCard(m,safe){
 return '<article class="class-card class-archived-card"><div class="class-card-head cover-'+safe(m.cover)+'"><span class="class-avatar" style="--avatar:'+safe(m.avatar)+'">'+safe(m.initials)+'</span><div class="class-card-title"><strong>'+safe(m.title)+'</strong><small>'+safe(m.student)+'</small></div></div><div class="class-archived-body"><div class="class-archive-label"><span>Завершено</span><small>'+safe(m.created)+'</small></div><button type="button" class="class-open" data-open-class="'+safe(m.id)+'" aria-label="Открыть: '+safe(m.title)+'">Открыть</button><button type="button" class="secondary small-button" data-restore-class="'+safe(m.id)+'" aria-label="Восстановить: '+safe(m.title)+'">Восстановить</button></div></article>';
}
