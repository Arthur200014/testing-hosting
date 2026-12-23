const moscowDate = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit'
});
const moscowDay = value => {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = Object.fromEntries(moscowDate.formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const average = values => values.length
  ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

// Legacy catalog and TAS-native tasks are independent assignments. Only identical
// records repeated within the same source can be collapsed; matching titles/dates
// across sources are not a reliable identity and must not silently remove work.
function collectHomework(data, includes) {
  // Match before creating view rows; source/ID deduplication already includes membership.
  const selected = rows => includes ? rows.filter(includes) : rows;
  const seen = new Set();
  const rows = [
    ...selected(data.assignments || []).map(item => ({
      ...item, source: 'catalog', isSubmitted: Boolean(item.submittedAt) ||
        ['submitted', 'completed'].includes(String(item.status).toLowerCase()) ||
        Number.isFinite(item.scorePercent)
    })),
    ...selected(data.nativeAssignments || []).map(item => ({
      ...item, source: 'native', name: item.title, isSubmitted: Boolean(item.submittedAt)
    }))
  ];
  return rows.filter(item => {
    if (!item.membershipId) return false;
    if (item.id == null || item.id === '') return true;
    const key = `${item.source}\u0000${item.membershipId}\u0000${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function collectTeacherHomework(data) {
  return collectHomework(data);
}

export function buildTeacherReport(data, membershipId, asOf = new Date()) {
  const lessons = (data.lessons || [])
    .filter(lesson => new Date(lesson.lessonAt) <= asOf &&
      lesson.participants?.some(item => item.membershipId === membershipId))
    .sort((a, b) => new Date(b.lessonAt) - new Date(a.lessonAt) || String(b.id).localeCompare(String(a.id)))
    .slice(0, 8)
    .map(lesson => ({ ...lesson, participation: lesson.participants.find(item => item.membershipId === membershipId) }));
  const from = lessons.length ? moscowDay(lessons.at(-1).lessonAt) : null;
  const through = moscowDay(asOf);
  const inPeriod = value => {
    const day = moscowDay(value);
    return from && day && day >= from && day <= through;
  };
  const homework = collectHomework(data, item => item.membershipId === membershipId)
    .filter(item => inPeriod(item.assignedAt))
    .sort((a, b) => new Date(b.assignedAt) - new Date(a.assignedAt));
  const submittedCount = homework.filter(item => item.isSubmitted).length;
  const homeworkAveragePercent = average(homework
    .filter(item => Number.isFinite(item.scorePercent))
    .map(item => item.scorePercent));

  const attempts = [
    ...(data.tests || []).filter(item => item.membershipId === membershipId && inPeriod(item.testDate))
      .map(item => ({ testId: item.testId, topic: item.topicName, taskNumber: item.taskNumber,
        percent: item.scorePercent, at: item.testDate })),
    ...(data.liveTests || []).filter(item => item.membershipId === membershipId && inPeriod(item.completedAt))
      .map(item => ({ testId: item.testId, topic: item.topic, taskNumber: item.taskNumber,
        percent: item.percent, at: item.completedAt }))
  ].filter(item => Number.isFinite(item.percent));
  const bestByTest = new Map();
  for (const item of attempts) {
    const key = `${item.testId}\u0000${item.taskNumber}`;
    if (!bestByTest.has(key) || bestByTest.get(key).percent < item.percent)
      bestByTest.set(key, item);
  }
  const tests = [...bestByTest.values()].sort((a, b) => b.at.localeCompare(a.at));
  const testAveragePercent = average(tests.map(item => item.percent));
  const progressPercent = homeworkAveragePercent == null || testAveragePercent == null
    ? null : Math.round(homeworkAveragePercent * 0.8 + testAveragePercent * 0.2);
  const mocks = (data.mocks || [])
    .filter(item => item.membershipId === membershipId && inPeriod(item.mockDate))
    .sort((a, b) => b.mockDate.localeCompare(a.mockDate));

  return {
    from, through: from ? through : null, lessons, homework, submittedCount,
    presentCount: lessons.filter(item => item.participation.attendanceStatus === 'Present').length,
    absentCount: lessons.filter(item => item.participation.attendanceStatus === 'Absent').length,
    homeworkAveragePercent, tests, testAveragePercent, progressPercent, mocks
  };
}

const text=v=>String(v??'');
const percent=v=>v==null?'—':text(v)+'%';
export function teacherReportModel(data,membershipId,{date,deadline,restricted=false,asOf=new Date()}){
 const students=data.students||[],student=students.find(x=>x.membershipId===membershipId);
 if(!student)return null;
 const r=buildTeacherReport(restricted?{...data,tests:[],liveTests:[],mocks:[]}:data,membershipId,asOf);
 const item=(title,details,pill,warn=false,feedback='')=>({title:text(title),details:details.map(text),pill:text(pill),warn,feedback:text(feedback)});
 const panel=(title,empty,items)=>({title,empty,items});
 const metric=(label,value,note,numericValue,suffix='')=>({label,value:text(value),note,numericValue,suffix});
 return {membershipId:text(membershipId),students:students.map(s=>({id:text(s.membershipId),label:text(s.studentName)+' · '+text(s.programName)})),name:text(student.studentName),program:text(student.programName),hasLessons:Boolean(r.from),restricted,period:r.from?'Период: '+r.from+' — '+r.through+' · последние '+r.lessons.length+' '+(r.lessons.length===1?'занятие':'занятий'):'',
 metrics:[metric('Посещение',r.presentCount+'/'+r.lessons.length,'пропущено: '+r.absentCount+'; неизвестные статусы не считаются посещением',r.presentCount,'/'+r.lessons.length),metric('ДЗ сданы',r.submittedCount+'/'+r.homework.length,'средний балл оценённых: '+percent(r.homeworkAveragePercent),r.submittedCount,'/'+r.homework.length),metric('Тесты',restricted?'—':r.tests.length,'среднее лучших попыток: '+percent(r.testAveragePercent),restricted?null:r.tests.length),metric('Итог 80% ДЗ / 20% тесты',percent(r.progressPercent),r.progressPercent==null?'Для расчёта нужны оценённые ДЗ и тесты':'Только по результатам с известным баллом',r.progressPercent,'%')],
 panels:[panel('Занятия','Нет занятий.',r.lessons.map(x=>item(date(x.lessonAt),[text(x.participation.topicComment||x.participation.taskNumbers||'Тема не указана')+' · '+text(x.participation.durationMinutes)+' мин'],x.participation.attendanceStatus==='Present'?'Был':x.participation.attendanceStatus==='Absent'?'Пропуск':x.participation.attendanceStatus,x.participation.attendanceStatus==='Absent'))),
 panel('Домашние задания','В выбранном периоде ДЗ нет.',r.homework.map(x=>item(x.name||'Домашняя работа',[(x.source==='native'?'Встроенное ДЗ':'Из каталога')+' · назначено '+date(x.assignedAt)+' · до '+date(x.deadlineAt),...(x.source==='native'?[deadline(x).label]:[])],x.scorePercent==null?(x.isSubmitted?'Сдано · без балла':'Не сдано'):percent(x.scorePercent),!x.isSubmitted,x.source==='native'&&x.teacherFeedback?'Комментарий: '+x.teacherFeedback:''))),
 panel('Лучшие попытки тестов',restricted?'Глобальные тесты недоступны.':'В выбранном периоде тестов нет.',r.tests.map(x=>item(x.topic||x.testId,[text(x.at)+' · задание '+text(x.taskNumber)],percent(x.percent)))),
 panel('Пробники',restricted?'Глобальные пробники недоступны.':'В выбранном периоде пробников нет.',r.mocks.map(x=>item(x.variantName,[text(x.mockDate)+' · первичные '+text(x.primaryScore)+'/'+text(x.maxPrimaryScore)],percent(x.scorePercent))))]};
}
export function renderTeacherReport(m,safe){
 if(!m)return '<div class="empty">Добавьте ученика, чтобы посмотреть отчёт.</div>';
 const header='<div class="row spread" data-report-header style="margin-bottom:18px"><label id="reportStudentLabel" style="min-width:min(100%,350px)"><span>Ученик</span><select id="reportStudent">'+m.students.map(x=>'<option value="'+safe(x.id)+'" '+(x.id===m.membershipId?'selected':'')+'>'+safe(x.label)+'</option>').join('')+'</select></label><button id="printReport" class="secondary" type="button" '+(m.hasLessons?'':'disabled')+'>Печать / PDF</button></div>'+(m.restricted?'<p class="muted" data-restricted-pupil-report>Отчёт только по назначенным классам. Глобальные тесты и пробники недоступны; итог 80/20 не рассчитывается.</p>':'');
 if(!m.hasLessons)return header+'<div class="card stack" data-report-intro><h2>'+safe(m.name)+'</h2><p class="muted">Занятий пока нет. Отчёт за последние восемь занятий появится после первой записи.</p></div>';
 return header+'<div class="card stack" data-report-intro style="margin-bottom:18px"><div><p class="eyebrow">'+safe(m.program)+'</p><h2>'+safe(m.name)+'</h2></div><p class="muted">'+safe(m.period)+'</p></div><div class="grid four" data-report-metrics style="margin-bottom:18px">'+m.metrics.map(x=>'<div class="card"><span class="muted">'+safe(x.label)+'</span><div class="metric">'+safe(x.value)+'</div><div class="metric-note">'+safe(x.note)+'</div></div>').join('')+'</div><div class="grid two" data-report-panels>'+m.panels.map(p=>'<div class="card stack"><h2>'+safe(p.title)+'</h2>'+(p.items.length?'<div class="list">'+p.items.map(x=>'<div class="item"><div><strong>'+safe(x.title)+'</strong>'+x.details.map(s=>'<small>'+safe(s)+'</small>').join('')+(x.feedback?'<small style="white-space:pre-wrap">'+safe(x.feedback)+'</small>':'')+'</div><span class="pill'+(x.warn?' warn':'')+'">'+safe(x.pill)+'</span></div>').join('')+'</div>':'<div class="empty">'+safe(p.empty)+'</div>')+'</div>').join('')+'</div>';
}
