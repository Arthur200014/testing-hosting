import {materialActionModel,renderMaterialActionModel,fileSize} from './material-file.mjs';
import {studentRecordingRowsModel,renderStudentRecordingRows} from './lesson-recordings.mjs';
const text=v=>String(v??'');
export function studentWorksModel(items,{date,deadline,now=Date.now(),historyOpen=true}){
 const pending=items.filter(x=>!x.submittedAt).sort((a,b)=>Date.parse(a.deadlineAt)-Date.parse(b.deadlineAt)),submitted=items.filter(x=>x.submittedAt).sort((a,b)=>Date.parse(b.submittedAt)-Date.parse(a.submittedAt));
 const nearest=pending.find(x=>Date.parse(x.deadlineAt)>=now),overdue=pending.filter(x=>Date.parse(x.deadlineAt)<now),graded=submitted.filter(x=>x.gradedAt||x.scorePercent!=null),priority=overdue[0]||nearest;
 const card=x=>({id:text(x.id),title:text(x.title),deadline:date(x.deadlineAt),status:text(deadline(x).label),prompt:text(x.prompt).split(/(https?:\/\/[^\s<>]+)/gi).map((part,i)=>({text:part,link:Boolean(i%2)})),submitted:Boolean(x.submittedAt),submittedLabel:x.submittedAt?'Сдано '+date(x.submittedAt)+' · '+(x.scorePercent==null?'без оценки':text(x.scorePercent)+'%'):'',answer:text(x.answer),feedback:x.teacherFeedback?'Комментарий преподавателя: '+text(x.teacherFeedback):'',graded:x.gradedAt?'Проверено: '+date(x.gradedAt):''});
 return {pending:pending.map(card),submitted:submitted.map(card),overdue:overdue.length,graded:graded.length,priority:priority?{id:text(priority.id),title:text(priority.title),label:overdue.length?'Требует внимания':'Следующее задание'}:null,nearest:nearest?{date:date(nearest.deadlineAt),title:text(nearest.title)}:null,historyOpen};
}
export function renderStudentWorks(m,safe){
 const cards=rows=>rows.map(x=>'<article class="card" id="student-work-'+safe(x.id)+'" data-work-card="'+safe(x.id)+'" tabindex="-1"><h2>'+safe(x.title)+'</h2><p class="muted">Срок: '+safe(x.deadline)+' · <strong>'+safe(x.status)+'</strong></p><p class="prompt">'+x.prompt.map(p=>p.link?'<a href="'+safe(p.text)+'" target="_blank" rel="noopener noreferrer">'+safe(p.text)+'</a>':safe(p.text)).join('')+'</p>'+(x.submitted?'<p class="muted">'+safe(x.submittedLabel)+'</p><p class="answer">'+safe(x.answer)+'</p>'+(x.feedback?'<p class="answer">'+safe(x.feedback)+'</p>':'')+(x.graded?'<p class="muted">'+safe(x.graded)+'</p>':''):'<form data-assignment="'+safe(x.id)+'"><label>Ваш ответ<textarea name="answer" maxlength="10000" required></textarea></label><button type="submit">Отправить ответ</button></form>')+'</article>').join('');
 return '<section class="student-work-summary" aria-label="Сводка заданий"><header><h2>Мои задания</h2><p>Ваши работы и ближайшие сроки</p></header><div class="student-work-metrics"><div><span>К сдаче</span><strong>'+m.pending.length+'</strong></div><div><span>Просрочено</span><strong>'+m.overdue+'</strong></div><div><span>Проверено</span><strong>'+m.graded+'</strong></div></div>'+(m.priority?'<a class="student-work-next" href="#student-work-'+safe(m.priority.id)+'"><span><small>'+safe(m.priority.label)+'</small><strong>'+safe(m.priority.title)+'</strong></span><span>Открыть ↗</span></a>':'<p class="student-work-clear">Нет заданий к сдаче.</p>')+'</section><section data-student-collection="student-pending" aria-label="Текущие задания"><h2>Текущие задания · '+m.pending.length+'</h2>'+(m.nearest?'<p class="student-deadline">Ближайший срок: <strong>'+safe(m.nearest.date)+'</strong> · '+safe(m.nearest.title)+'</p>':'')+(m.pending.length?cards(m.pending):'<p class="card muted">Нет заданий для сдачи.</p>')+'</section><details class="student-work-history" id="submittedWorks" data-student-collection="student-submitted" '+(m.historyOpen?'open':'')+'><summary>Сданные и проверенные задания · '+m.submitted.length+'</summary>'+(m.submitted.length?cards(m.submitted):'<p class="muted">Сданных работ пока нет.</p>')+'</details>';
}
export function representativeLessonsModel(lessons,date){
 const labels={Unknown:'Не отмечено',Present:'Присутствовал',Absent:'Пропустил',Canceled:'Отменено',Rescheduled:'Перенесено'};
 return {rows:(lessons||[]).map(x=>({title:text(x.title||'Занятие'),date:date(x.lessonAt),attendance:labels[x.attendance]||'Не отмечено'}))};
}
export function renderRepresentativeLessons(m,safe){
 return '<h3>Последние занятия</h3>'+(m.rows.length?m.rows.map(x=>'<article class="card"><strong>'+safe(x.title)+'</strong> · '+safe(x.date)+'<p>'+safe(x.attendance)+'</p></article>').join(''):'<p>Занятий пока нет.</p>');
}

export function studentAssetsModel(kind,rows,{date}){
 if(kind==='files')return {kind,rows:rows.map(x=>({id:text(x.fileId||x.id),title:text(x.title),caption:text(x.fileName)+' · '+fileSize(x.sizeBytes),action:materialActionModel(x)}))};
 if(kind==='recordings')return {kind,rows:studentRecordingRowsModel(rows)};
 if(kind==='announcements')return {kind,rows:rows.map(x=>({id:text(x.id),title:text(x.title),caption:text(x.classTitle)+' · '+date(x.publishedAt),body:text(x.body)}))};
 return {kind:'boards',rows:rows.map(x=>({id:text(x.kind)+'/'+text(x.id),title:text(x.title)}))};
}
export function renderStudentAssets(m,safe){
 if(m.kind==='recordings')return renderStudentRecordingRows(m.rows,safe);
 if(m.kind==='files')return m.rows.length?m.rows.map(x=>'<div class="card"><strong>'+safe(x.title)+'</strong><p>'+safe(x.caption)+'</p>'+renderMaterialActionModel(x.action,safe)+'</div>').join(''):'<p class="muted">Доступных файлов пока нет.</p>';
 if(m.kind==='announcements')return m.rows.length?m.rows.map(x=>'<article class="card"><h3>'+safe(x.title)+'</h3><small>'+safe(x.caption)+'</small><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+safe(x.body)+'</p></article>').join(''):'<p>Объявлений пока нет.</p>';
 return m.rows.length?m.rows.map(x=>'<p><strong>'+safe(x.title)+'</strong> <button type="button" data-open-class-board="'+safe(x.id)+'">Перейти на доску</button></p>').join(''):'<p class="muted">Доски ваших классов появятся здесь.</p>';
}
