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
 return types.flatMap(([key,kind,source,title,when,score,detail])=>(d[key]||[]).filter(match).map(x=>({kind,source,title:title(x)||'Без названия',when:when(x),score:finitePercent(score(x)),detail:detail(x),membershipId:x.membershipId,taskNumber:x.taskNumber}))).sort((a,b)=>timestamp(b.when)-timestamp(a.when));
}
const fmt=v=>timestamp(v)?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'short',year:'numeric'}).format(new Date(v)):'Дата не указана';
export function renderResultJournal(d,filters,safe,pages={}){
 const all=journalRows(d,filters.student),rows=all.filter(x=>filters.kind==='all'||filters.kind===x.kind),students=d.students||[],tests=all.filter(x=>x.kind==='test'),mocks=all.filter(x=>x.kind==='mock'),scored=tests.filter(x=>x.score!=null),latest=scored[0];
 const page=collectionPage(rows,pages,'results',10);
 const best=new Map();for(const x of scored){if(x.taskNumber==null||x.taskNumber==='')continue;const key=String(x.taskNumber);if(!best.has(key)||best.get(key).score<x.score)best.set(key,x);}
 const monthly=new Map();for(const x of scored){const key=String(x.when||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(key)||!timestamp(x.when))continue;const group=monthly.get(key)||[];group.push(x.score);monthly.set(key,group);}
 const months=[...monthly.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-6).map(([key,scores])=>({label:new Intl.DateTimeFormat('ru-RU',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T12:00:00Z')),average:Math.round(scores.reduce((sum,n)=>sum+n,0)/scores.length),count:scores.length}));
 const topics=[...best.entries()].sort((a,b)=>a[1].score-b[1].score||a[0].localeCompare(b[0],'ru',{numeric:true})).slice(0,8);
 const loaded=['tests','liveTests','mocks','mockSessions'].every(k=>Array.isArray(d[k]));
 const counts=(label,value,cls)=>'<article class="work-result-metric '+cls+'"><span>'+label+'</span><strong>'+safe(value)+'</strong></article>';
 return `<section class="work-results stack"><header class="work-heading"><div><h1>Результаты</h1><p>Единый журнал тестов и пробников.</p></div>${filters.student?`<button type="button" class="primary" data-report="${safe(filters.student)}">Отчёт ученика ↗</button>`:''}</header>
 <div class="work-filter-row"><label>Ученик<select id="resultStudent"><option value="">Все ученики</option>${students.map(x=>`<option value="${safe(x.membershipId)}" ${filters.student===x.membershipId?'selected':''}>${safe(x.studentName)} · ${safe(x.programName)}</option>`).join('')}</select></label><label>Тип результата<select id="workResultKind">${[['all','Все записи'],['test','Тесты'],['mock','Пробники'],['session','Сессии']].map(([k,l])=>`<option value="${k}" ${filters.kind===k?'selected':''}>${l}</option>`).join('')}</select></label></div>
 ${!loaded?'<p role="status" class="work-note">История загружена не полностью. Итоги могут быть недоступны.</p>':''}
 <div class="work-result-metrics">${counts('Попыток тестов',loaded?tests.length:'—','lavender')}${counts('Результатов пробников',loaded?mocks.length:'—','pink')}${counts(filters.student?'Последний оценённый тест':'Записей в журнале',loaded?(filters.student?(latest?latest.score+'%':'—'):all.length):'—','lime')}</div>
 ${filters.student&&topics.length?`<section class="work-topic-panel"><h2>Темы для повторения</h2><p>Лучшие доступные результаты по номерам заданий, от меньших к большим. Это не итоговый прогресс 80/20.</p><div class="work-topic-list">${topics.map(([k,x])=>`<div><span>№ ${safe(k)} · ${safe(x.title)}</span><meter min="0" max="100" value="${x.score}" aria-label="Лучший результат задания ${safe(k)}">${x.score}%</meter><strong>${safe(x.score)}%</strong></div>`).join('')}</div></section>`:''}
 ${filters.student&&loaded&&months.length?`<section class="work-topic-panel"><h2>Динамика тестов</h2><p>Средний процент оценённых попыток по месяцу. Только месяцы с данными, до шести последних.</p><div class="work-months">${months.map(x=>`<div class="work-month-row"><span>${safe(x.label)} · ${x.count} зап.</span><div class="work-month-track" role="img" aria-label="Средний результат ${x.average}%"><i style="width:${x.average}%"></i></div><strong>${x.average}%</strong></div>`).join('')}</div></section>`:''}
 <section class="work-journal"><h2>История <span class="work-count">${rows.length}</span></h2>${rows.length?`<div class="work-journal-rows">${page.items.map(x=>`<article class="work-journal-row"><div class="work-journal-title"><span class="work-tag">${safe(x.source)}</span><h3>${safe(x.title)}</h3><p>${safe(students.find(s=>s.membershipId===x.membershipId)?.studentName||'Ученик')}${x.taskNumber!=null?' · № '+safe(x.taskNumber):''}</p></div><div class="work-journal-date"><span>${safe(fmt(x.when))}</span><small>${safe(x.detail)}</small></div><strong class="work-score ${x.score===null?'unknown':x.score>=80?'good':x.score<50?'low':''}">${x.score===null?'Без оценки':safe(x.score)+'%'}</strong></article>`).join('')}</div>${collectionPager(page)}`:'<div class="work-empty"><p>'+ (loaded?'Нет записей по выбранным условиям.':'Данные ещё не получены.')+'</p></div>'}</section></section>`;
}
