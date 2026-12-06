import {collectionPage,collectionPager} from './tas-collection.mjs';

const finitePercent=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=100?Number(v):null;
const timestamp=v=>Number.isFinite(Date.parse(v))?Date.parse(v):0;
export function journalRows(d,student=''){
 const match=x=>!student||x.membershipId===student;
 const types=[
 ['liveTests','test','Тест на платформе',x=>x.topic,x=>x.completedAt,x=>x.percent,x=>x.correct!=null&&x.total!=null?x.correct+'/'+x.total:''],
 ['tests','test','Тест из истории',x=>x.topicName,x=>x.testDate,x=>x.scorePercent,x=>''],
 ['mocks','mock','Пробник',x=>x.variantName,x=>x.mockDate,x=>x.scorePercent,x=>x.primaryScore!=null&&x.maxPrimaryScore!=null?x.primaryScore+'/'+x.maxPrimaryScore+' первичных':''],
 ['mockSessions','session','Сессия пробника',x=>x.mockId,x=>x.startedAt,x=>x.scorePercent,x=>x.status||'']
 ];
 const legacy=types.flatMap(([key,kind,source,title,when,score,detail])=>(d[key]||[]).filter(match).map(x=>({kind,source,title:title(x)||'Без названия',when:when(x),score:finitePercent(score(x)),detail:detail(x),membershipId:x.membershipId,taskNumber:x.taskNumber})));
 const unique=new Map();for(const x of (d.practiceResults?.rows||[]).filter(match)){const key=[x.sessionId,x.roundId,x.membershipId].join(':');if(unique.has(key))continue;unique.set(key,{kind:'practice',source:'Интерактивная практика',title:'Кухня формул · планиметрия',when:x.sessionCreatedAt,datePrefix:'Начало сессии: ',score:finitePercent(x.percent),answeredCount:x.answeredCount,correctCount:x.correctCount,detail:'С первого раза '+x.correctCount+'/'+x.answeredCount+' · освоено '+x.completedCount+' · ответов '+x.attemptCount,membershipId:x.membershipId,taskNumber:17});}
 return [...legacy,...unique.values()].sort((a,b)=>timestamp(b.when)-timestamp(a.when));
}
const fmt=v=>timestamp(v)?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'short',year:'numeric'}).format(new Date(v)):'Дата не указана';
export function resultJournalModel(d,filters,pages={}){
 const all=journalRows(d,filters.student),rows=all.filter(x=>filters.kind==='all'||filters.kind===x.kind),students=d.students||[],tests=all.filter(x=>x.kind==='test'),mocks=all.filter(x=>x.kind==='mock'),scored=tests.filter(x=>x.score!=null),latest=scored[0];
 const practice=all.filter(x=>x.kind==='practice'),practiceReady=d.practiceResults?.enabled===true,practiceAnswered=practice.reduce((sum,x)=>sum+x.answeredCount,0),practiceCorrect=practice.reduce((sum,x)=>sum+x.correctCount,0);
 const page=collectionPage(rows,pages,'results',10);
 const best=new Map();for(const x of scored){if(x.taskNumber==null||x.taskNumber==='')continue;const key=String(x.taskNumber);if(!best.has(key)||best.get(key).score<x.score)best.set(key,x);}
 const monthly=new Map();for(const x of scored){const key=String(x.when||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(key)||!timestamp(x.when))continue;const group=monthly.get(key)||[];group.push(x.score);monthly.set(key,group);}
 const months=[...monthly.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-6).map(([key,scores])=>({label:new Intl.DateTimeFormat('ru-RU',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T12:00:00Z')),average:Math.round(scores.reduce((sum,n)=>sum+n,0)/scores.length),count:scores.length}));
 const topics=[...best.entries()].sort((a,b)=>a[1].score-b[1].score||a[0].localeCompare(b[0],'ru',{numeric:true})).slice(0,8);
 const loaded=['tests','liveTests','mocks','mockSessions'].every(k=>Array.isArray(d[k]));
 const metric=(label,value,cls)=>({label,value:String(value),cls});
 const metrics=filters.kind==='practice'?[metric('Завершённых раундов',practiceReady?practice.length:'—','lavender'),metric('Карточек с ответом',practiceReady?practiceAnswered:'—','pink'),metric('Верно с первого раза',practiceReady&&practiceAnswered?Math.round(100*practiceCorrect/practiceAnswered)+'%':'—','lime')]:[metric('Попыток тестов',loaded?tests.length:'—','lavender')];
 metrics.push(metric('Результатов пробников',loaded?mocks.length:'—','pink'),metric(filters.student?'Последний оценённый тест':'Записей в журнале',loaded?(filters.student?(latest?latest.score+'%':'—'):(d.practiceResults?all.length:'—')):'—','lime'));
 const notes=[];
 if(!loaded)notes.push({status:true,text:'История загружена не полностью. Итоги могут быть недоступны.'});
 if(!d.practiceResults)notes.push({status:true,text:'История интерактивов пока недоступна.'});
 else if(d.practiceResults.enabled)notes.push({status:false,text:'Интерактивная практика: процент правильных ответов с первой попытки. В отчёт 80/20 не входит.'+(d.practiceResults.truncated?' Показаны результаты 50 последних сессий с завершёнными раундами.':'')});
 else if(filters.kind==='practice')notes.push({status:false,text:'Интерактивные уроки не включены.'});
 return {student:String(filters.student||''),kind:String(filters.kind||'all'),students:students.map(x=>({id:String(x.membershipId),label:String(x.studentName)+' · '+String(x.programName)})),kinds:[['all','Все записи'],['test','Тесты'],['mock','Пробники'],['session','Сессии'],['practice','Интерактивы']].map(([id,label])=>({id,label})),notes,metrics,
 topics:filters.kind!=='practice'&&filters.student?topics.map(([k,x])=>({id:k,title:String(x.title),score:x.score})):[],months:filters.kind!=='practice'&&filters.student&&loaded?months:[],
 page:{key:page.key,total:page.total,pages:page.pages,page:page.page,start:page.start,size:page.size},rows:page.items.map(x=>({source:String(x.source),title:String(x.title),student:String(students.find(s=>s.membershipId===x.membershipId)?.studentName||'Ученик')+(x.taskNumber!=null?' · № '+x.taskNumber:''),date:(x.datePrefix||'')+fmt(x.when),detail:String(x.detail??''),score:x.score})),
 empty:filters.kind==='practice'&&!practiceReady?'Данные практики недоступны.':loaded?'Нет записей по выбранным условиям.':'Данные ещё не получены.'};
}
export function renderResultJournal(d,filters,safe,pages={},capture=null){
 const m=resultJournalModel(d,filters,pages);if(capture)capture(m);
 const options=(rows,selected)=>rows.map(x=>`<option value="${safe(x.id)}" ${selected===x.id?'selected':''}>${safe(x.label)}</option>`).join('');
 return `<section class="work-results stack"><header class="work-heading"><div><h1>Результаты</h1><p>Единый журнал тестов, пробников и интерактивной практики.</p></div>${m.student?`<button type="button" class="primary" data-report="${safe(m.student)}">Отчёт ученика ↗</button>`:''}</header>
 <div class="work-filter-row"><label>Ученик<select id="resultStudent"><option value="">Все ученики</option>${options(m.students,m.student)}</select></label><label>Тип результата<select id="workResultKind">${options(m.kinds,m.kind)}</select></label></div>
 ${m.notes.map(n=>`<p ${n.status?'role="status"':''} class="work-note">${safe(n.text)}</p>`).join('')}
 <div class="work-result-metrics">${m.metrics.map(x=>`<article class="work-result-metric ${x.cls}"><span>${safe(x.label)}</span><strong>${safe(x.value)}</strong></article>`).join('')}</div>
 ${m.topics.length?`<section class="work-topic-panel"><h2>Темы для повторения</h2><p>Лучшие доступные результаты по номерам заданий, от меньших к большим. Это не итоговый прогресс 80/20.</p><div class="work-topic-list">${m.topics.map(x=>`<div><span>№ ${safe(x.id)} · ${safe(x.title)}</span><meter min="0" max="100" value="${x.score}" aria-label="Лучший результат задания ${safe(x.id)}">${x.score}%</meter><strong>${x.score}%</strong></div>`).join('')}</div></section>`:''}
 ${m.months.length?`<section class="work-topic-panel"><h2>Динамика тестов</h2><p>Средний процент оценённых попыток по месяцу. Только месяцы с данными, до шести последних.</p><div class="work-months">${m.months.map(x=>`<div class="work-month-row"><span>${safe(x.label)} · ${x.count} зап.</span><div class="work-month-track" role="img" aria-label="Средний результат ${x.average}%"><i style="width:${x.average}%"></i></div><strong>${x.average}%</strong></div>`).join('')}</div></section>`:''}
 <section class="work-journal"><h2>История <span class="work-count">${m.page.total}</span></h2>${m.rows.length?`<div class="work-journal-rows">${m.rows.map(x=>`<article class="work-journal-row"><div class="work-journal-title"><span class="work-tag">${safe(x.source)}</span><h3>${safe(x.title)}</h3><p>${safe(x.student)}</p></div><div class="work-journal-date"><span>${safe(x.date)}</span><small>${safe(x.detail)}</small></div><strong class="work-score ${x.score===null?'unknown':x.score>=80?'good':x.score<50?'low':''}">${x.score===null?'Без оценки':x.score+'%'}</strong></article>`).join('')}</div>${collectionPager(m.page)}`:`<div class="work-empty"><p>${safe(m.empty)}</p></div>`}</section></section>`;
}
