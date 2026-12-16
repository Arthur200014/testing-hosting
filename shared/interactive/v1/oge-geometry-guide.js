import {createStandaloneLesson,captureWorksheetJpeg} from './interactive-lesson-ui.js';
import {createFuelRace} from './oge-fuel-race.js';
import {createFormulaMatch} from './oge-formula-match.js';
import {chooseTopicQuestCards,createQuestRouteLink,readQuestRoute,withoutRepeatedQuestClaims} from './oge-quest-route.js';
import {createLocalInkStream,createSvgInkLayer,smoothInkPath} from './drawing-transport.js';

const $=(id,root=document)=>root.querySelector(id);
const svgNS='http://www.w3.org/2000/svg', mathNS='http://www.w3.org/1998/Math/MathML';
const firebaseConfig={apiKey:'AIzaSyBkY5utRlEfGIT_wEW6Dq7TSLr3RqBWJxo',authDomain:'ega-mathematica.firebaseapp.com',databaseURL:'https://ega-mathematica-default-rtdb.europe-west1.firebasedatabase.app',projectId:'ega-mathematica',appId:'1:177632223541:web:fbc532216359e34665ec7c'};
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
const uuid=()=>crypto.randomUUID();
const okId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]+$/.test(s);
const allowedSvg=new Set('svg g path line polyline polygon rect circle ellipse text tspan title desc defs pattern marker clipPath use'.split(' '));
const svgAttrs=new Set('viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-opacity fill-opacity opacity transform text-anchor dominant-baseline font-size font-weight font-style font-family color vector-effect preserveAspectRatio id patternUnits patternContentUnits markerWidth markerHeight markerUnits refX refY orient marker-start marker-mid marker-end clip-path href xlink:href paint-order'.split(' '));
const symbols={angle:'∠',triangle:'△',perp:'⟂',parallel:'∥',cdot:'·',times:'×',div:'÷',le:'≤',leq:'≤',ge:'≥',geq:'≥',neq:'≠',ne:'≠',theta:'θ',varphi:'φ',approx:'≈',pi:'π',sin:'sin',cos:'cos',tan:'tan',tg:'tg',cot:'cot',circ:'°',in:'∈',sim:'∼',Rightarrow:'⇒',pm:'±',alpha:'α',beta:'β',gamma:'γ',degree:'°',square:'□',longrightarrow:'⟶',left:'',right:''};
function create(tag,txt){const el=document.createElement(tag);if(txt!=null)el.textContent=txt;return el;}
function keyAnswer(s,statements=false){
  const v=String(s).trim().replace(/−/g,'-');
  if(statements)return /^[1-3]{1,2}$/.test(v)&&new Set(v).size===v.length?[...v].sort().join(''):'';
  const n=v.replace(',','.');
  if(/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(n)&&Number.isFinite(Number(n)))return String(Number(n));
  if(/^-?\d+\/\d+$/.test(n)){const [p,q]=n.split('/').map(Number);if(q&&Number.isFinite(p/q))return String(p/q);}
  return '';
}
export function geometryAnswerMatches(input,answers,statements=false){
  const key=keyAnswer(input,statements);
  return !!key&&answers.some(a=>keyAnswer(a,statements)===key);
}
function math(tex){
 const m=document.createElementNS(mathNS,'math');let i=0;
 const node=(name,text)=>{const a=document.createElementNS(mathNS,name);if(text)a.textContent=text;return a;};
 function token(single=false){
   while(/\s/.test(tex[i]||'x'))i++;
   const c=tex[i++];if(!c)return node('mrow');
   if(c==='{')return group('}');
   if(c==='\\'){
     const cmd=/^[A-Za-z]+/.exec(tex.slice(i))?.[0]||tex[i++]||'';if(/^[A-Za-z]+$/.test(cmd))i+=cmd.length;
     if(['dfrac','tfrac','frac'].includes(cmd)){const f=node('mfrac');f.append(token(true),token(true));return f;}
     if(cmd==='sqrt'){const r=node('msqrt');r.append(token(true));return r;}
     if(cmd==='boxed'||cmd==='phantom'){
       const r=node(cmd==='phantom'?'mphantom':'menclose');if(cmd==='boxed')r.setAttribute('notation','box');
       r.append(token(true));return r;
     }
     if(['text','operatorname','mathrm','mathbf'].includes(cmd)&&tex[i]==='{'){
       i++;const begin=i;let depth=1;
       while(i<tex.length&&depth){if(tex[i]==='{')depth++;if(tex[i]==='}')depth--;i++;}
       const r=node(cmd==='operatorname'?'mi':'mtext',tex.slice(begin,depth?i:i-1));
       r.setAttribute('mathvariant',cmd==='mathbf'?'bold':'normal');return r;
     }
     if(cmd===','||cmd===';'||cmd==='quad'){const r=node('mspace');r.setAttribute('width','.25em');return r;}
     const value=symbols[cmd]??cmd;
     return node(/^(?:sin|cos|tan|tg|cot)$/.test(value)?'mi':'mo',value);
   }
   if(/[0-9]/.test(c)){const rest=single?'':/^[\d.,]*/.exec(tex.slice(i))[0];i+=rest.length;return node('mn',c+rest);}
   if(/[a-zа-яα-ω]/i.test(c))return node('mi',c);
   return node('mo',c);
 }
 function group(end=''){
   const r=node('mrow');
   while(i<tex.length){
     if(end&&tex[i]===end){i++;break;}
     const t=token(), s=tex[i];
     if(s==='^'||s==='_'){i++;const a=node(s==='^'?'msup':'msub');a.append(t,token(true));r.append(a);}
     else r.append(t);
   }
   return r;
 }
 m.append(group());return m;
}
function rich(node,value){
 node.replaceChildren();
 const text=String(value??'').replace(/\\\(([^]*?)\\\)/g,(_,s)=>'$'+s+'$');
 const chunks=text.split(/(\*\*[^*]+\*\*)/);
 for(const chunk of chunks){
  const bold=chunk.startsWith('**')&&chunk.endsWith('**');
  const target=bold?create('strong'):node;
  const parts=(bold?chunk.slice(2,-2):chunk).split(/(\$[^$\n]+\$[.,;:!?»…)\]]*)/);
  for(let i=0;i<parts.length;i++){
   const part=parts[i];if(!part)continue;
   if(i%2===0){target.append(document.createTextNode(part));continue;}
   const end=part.lastIndexOf('$'),formula=math(part.slice(1,end)),punct=part.slice(end+1);
   if(!punct){target.append(formula);continue;}
   // Keep literal punctuation with its MathML box without consuming the next space.
   const pair=create('span');pair.className='oge-math-punct';pair.append(formula,punct);target.append(pair);
  }
  if(bold)node.append(target);
 }
}
function diagram(svg,token){
 if(!svg)return null;
 const parsed=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
 if(parsed.localName!=='svg')return null;
 const idMap=new Map([...parsed.querySelectorAll('[id]')].map(e=>[e.id,token+'-'+e.id]));
 function copy(node){
  if(node.nodeType===3)return document.createTextNode(node.data);
  if(node.nodeType!==1||!allowedSvg.has(node.localName))return null;
  const out=document.createElementNS(svgNS,node.localName);
  for(const a of node.attributes){
   if(!svgAttrs.has(a.name)||/[<>]/.test(a.value))continue;
   let v=a.value;
   if(a.name==='id')v=idMap.get(v)||token+'-'+v;
   if(a.name==='href'||a.name==='xlink:href'){if(!v.startsWith('#')||!idMap.has(v.slice(1)))continue;out.setAttribute('href','#'+idMap.get(v.slice(1)));continue;}
   if(/url\(/i.test(v)){const m=/^url\(#([A-Za-z0-9_.:-]+)\)$/.exec(v);if(!m||!idMap.has(m[1]))continue;v='url(#'+idMap.get(m[1])+')';}
   out.setAttribute(a.name,v);
  }
  for(const child of node.childNodes){const c=copy(child);if(c)out.append(c);}
  return out;
 }
 const label=parsed.getAttribute('aria-label');
 const result=copy(parsed);result.removeAttribute('width');result.removeAttribute('height');
 result.setAttribute('role','img');result.setAttribute('aria-label',label||'Чертёж к задаче');return result;
}
export async function bootGeometryGuide(config){
 const all=config.tasks;
 if(!Array.isArray(all)||!all.length)throw Error('Нет проверенных заданий');
 const byId=new Map(all.map(t=>[t.id,t])),groups=new Map();
 for(const t of all){if(!groups.has(t.prototypeId))groups.set(t.prototypeId,[]);groups.get(t.prototypeId).push(t);}
 const pages=[...groups.keys()], prefix=config.appId+':slideshow-v2';
 const validSet=(value)=>Array.isArray(value)?new Set(value.filter(id=>byId.has(id))):new Set();
 let own=validSet(read(prefix+':solved',[])), solved=own, localDraft=read(prefix+':drafts',{}), drafts=localDraft;
 if(!drafts||typeof drafts!=='object')localDraft=drafts={};
 let current=byId.get(read(prefix+':page',''))||all[0],localCurrent=current;
 let role='',seat='',scope='',rid='',transport,remote,room,connection,presence,unsubs=[],runtime,authData,run=0,member='',epoch='',net=false;
 let roomOwner='', seatOwners={}, roomMembers={}, profileKey='', lastCanvas=0, tool='cursor',brush='#a32b3c',thickness=4,rendered='',feedbackTimer,dialogFocus,loading=false;
 const memberSlots=new Set(['A','B']),joined=()=>!!role,teacher=()=>role==='teacher',writing=()=>role!=='observer';
 const input=$('#ogeInput'), dialog=$('#ogeDialog'), dlgBody=$('#ogeDialogBody'), result=$('#ogeResult');
 const questButton=create('button'), questError=create('p');
 questButton.id='ogeQuest';questButton.type='button';questButton.dataset.action='quest';
 questButton.setAttribute('aria-haspopup','dialog');questButton.setAttribute('aria-label','Квест на 5–10 минут');
 questButton.append(create('span','Квест'),create('small','5–10 мин'));
 $('.oge-room').before(questButton);
 questError.id='ogeQuestError';questError.className='sr-only';
 questError.setAttribute('role','status');questError.setAttribute('aria-live','polite');questError.setAttribute('aria-atomic','true');
 const questHeader=questButton.parentElement;
 questHeader.classList.add('oge-quest-notice-host');
 questHeader.append(questError);
 const clearQuestError=()=>{if(questError.textContent)questError.textContent='';};
 const linkedQuest=readQuestRoute(location.href,config.exam,id=>byId.has(id));
 const linkedRouteUnavailable=!linkedQuest&&new URLSearchParams(location.search).has('quest');
 if(linkedQuest){
  questButton.dataset.route='linked';
  questButton.setAttribute('aria-label','Открыть квест по ссылке');
  questButton.title='Маршрут по ссылке';
 }


 // Pages may briefly serve cached guide markup while shared modules update.
 const former=$('#ogePuzzle');
 if(former&&!$('#ogeDrive')){
  former.id='ogeDrive';former.dataset.action='drive';former.removeAttribute('aria-label');
  former.setAttribute('aria-haspopup','dialog');former.textContent='Заезд';
 }
 if(!$('#ogeFormulas')){
  const button=create('button','Формулы');button.id='ogeFormulas';button.type='button';
  button.dataset.action='formulas';button.setAttribute('aria-haspopup','dialog');$('.oge-tools').append(button);
 }

 const layers=[$('#ogeInk'),$('#ogePadInk')].map(svg=>createSvgInkLayer({svg}));
 const prefixSurface=(id,zone,view)=>id+'__'+zone+'__'+view;
 const sec=()=>seat||'A';
 const panelKey=(slot=sec())=>teacher()?(seatOwners[slot]||'empty-'+slot):role==='student'?member:'observer-'+member;
 const readSurface=i=>prefixSurface(current.id,i?'pad':'figure',joined()?panelKey():'solo');
 const storage={getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)};
 const feed=(r,f)=>{
  layers.forEach(l=>l.apply(r,f));
  for(let i=0;i<2;i++){
   const id=readSurface(i);
   const other=prefixSurface(current.id,i?'pad':'figure','shared');
   const showShared=joined()&&r.surface===other;
   if(showShared)layers[i].apply({...r,id:'shared-'+r.id,surface:id},f);
  }
 };
 const local=createLocalInkStream({scope:'solo',storage,storageKey:prefix+':ink',onChange:feed});
 const active=()=>remote||local;
 const proxy=Object.fromEntries(['startStroke','append','finish','erase','getRecords','flush'].map(m=>[m,(...args)=>active()[m](...args)]));
 const getAuthor=()=>role?member:'solo';
 const visible=(records,id,zone,view)=>{
  const panel=panelKey(view);
  return records.filter(r=>!r.deleted&&(joined()?(r.surface===prefixSurface(id,zone,panel)||r.surface===prefixSurface(id,zone,'shared')):r.surface===prefixSurface(id,zone,'solo')));
 };
 let pointer=Array.from(document.querySelectorAll('#ogeInk,#ogePadInk')).map((svg,i)=>null);
 function syncInk(reset=false){
  const records=active().getRecords();
  layers.forEach((layer,i)=>{
   if(reset)layer.clear();
   const s=readSurface(i);layer.setSurface(s);
   for(const r of visible(records,current.id,i?'pad':'figure')){
    layer.apply(r.surface===s?r:{...r,id:'shared-'+r.id,surface:s},{history:true});
   }
  });
 }
 function authorizedSurface(i){
  return prefixSurface(current.id,i?'pad':'figure',teacher()?'shared':joined()?panelKey():'solo');
 }
 function resizePane(focus,rememberCanvas=true){
  document.body.dataset.focus=focus;if(rememberCanvas)lastCanvas=focus==='ink'?1:0;
  $('#ogePad span').textContent=focus==='ink'?'Задача':'Поле';
  $('#ogePad').setAttribute('aria-pressed',String(focus==='ink'));
 }
 function showFeedback(good,message){
  clearQuestError();
  clearTimeout(feedbackTimer);
  const el=$('#ogeFeedback');el.hidden=true;void el.offsetWidth;el.dataset.result=good?'good':'bad';el.hidden=false;
  el.textContent=good?'✓':'↻';feedbackTimer=setTimeout(()=>{el.hidden=true;},720);
  result.textContent=message;result.dataset.result=good?'good':'bad';
 }
 function progress(){
  const done=new Set([...solved].map(id=>byId.get(id)?.prototypeId).filter(Boolean));
  const bar=$('#ogeProgressBar');bar.max=pages.length;bar.value=done.size;
  $('#ogeProgressText').textContent=done.size+' / '+pages.length+' освоено';
  $('#ogeSlideCount').textContent=(pages.indexOf(current.prototypeId)+1)+' / '+pages.length;
 }
 function notify(text){clearQuestError();result.textContent=text;result.removeAttribute('data-result');}
 function roomUI(){
  document.body.dataset.role=role||'solo';
  lesson.ui.setSession({role:role==='observer'?'student':role,name:role==='teacher'?'Учитель':role==='observer'?'Наблюдатель':room?.name,joined:joined(),visible:joined()});
  lesson.ui.showJoin(false);
  if(joined())lesson.ui.setStatus(net?'online':'offline');
  $('#ogeRoom').textContent=joined()?teacher()?'Урок · Учитель':role==='observer'?'Урок · Просмотр':'Урок · '+seat:'Совместный урок';
  $('#ogeView').hidden=!teacher();
  const roster=$('#ogeRoster');if(roster){const people=Object.values(roomMembers).filter(x=>x?.online);roster.hidden=!joined();roster.textContent=joined()?(net?people.length+' онлайн':'Нет сети'):'';}
  for(const b of document.querySelectorAll('[data-oge-seat]'))b.setAttribute('aria-pressed',String(b.dataset.ogeSeat===seat));
 }
 function setTask(task,force=false){
  if(!task)return;
  pointer.forEach(p=>p?.flush());
  current=task;
  if(!joined()){localCurrent=task;save(prefix+':page',task.id);}
  if(rendered===task.id&&!force){progress();return;}
  rendered=task.id;
  resizePane('work',false);
  document.body.dataset.hasDiagram=task.svg&&config.exam!==19?'true':'false';
  $('#ogeIndex').value=task.prototypeId;
  $('#ogeSource').textContent='Банк MathStart · '+task.sourceId;
  $('#ogeChapter').textContent=task.prototypeLabel;
  $('#ogeFigureTitle').textContent='Задача '+task.sourceId;
  renderStatement(task);
  const f=$('#ogeFigure'),d=config.exam===19?null:diagram(task.svg,'live');
  const box=d?.viewBox?.baseVal;
  document.body.style.setProperty('--diagram-ratio',box?.height?String(box.width/box.height):'1.6667');
  f.replaceChildren(...(d?[d]:[]));
  if(!d)f.setAttribute('aria-hidden','true');else f.removeAttribute('aria-hidden');
  input.value=typeof drafts[task.id]==='string'?drafts[task.id]:'';
  $('#ogeChoices').hidden=config.exam!==19;
  $('#ogeHelp').disabled=!task.hint&&!task.explain;
  $('#ogeVariant').disabled=(groups.get(task.prototypeId)?.length||0)<2;
  for(const c of document.querySelectorAll('[data-oge-choice]'))c.setAttribute('aria-pressed',String(input.value.includes(c.dataset.ogeChoice)));
  notify(solved.has(task.id)?'Решено. Можно перейти дальше.':'');
  if(!teacher()&&joined()){$('#ogePrev').disabled=$('#ogeNext').disabled=$('#ogeVariant').disabled=$('#ogeIndex').disabled=true;}
  else {
   const ix=pages.indexOf(task.prototypeId);
   $('#ogePrev').disabled=ix<=0;$('#ogeNext').disabled=ix>=pages.length-1;$('#ogeIndex').disabled=false;
  }
  input.disabled=$('#ogeCheck').disabled=!writing();
  for(const c of document.querySelectorAll('[data-oge-choice]'))c.disabled=!writing();
  syncInk(true);progress();
 }
 function renderStatement(task){
  const host=$('#ogeStatement');
  if(config.exam!==19){rich(host,task.statement);return;}
  const parts=task.statement.split(/(?:^|\n)\s*([123])[).]\s*/);
  if(parts.length<7){rich(host,task.statement);return;}
  const intro=create('p');rich(intro,parts[0].trim());intro.className='oge-statement-intro';
  const tabs=create('div');tabs.className='oge-claim-tabs';tabs.setAttribute('aria-label','Переключить утверждение');
  const list=create('ol');list.className='oge-claims';
  const controls=[],cards=[];
  function selected(ix){controls.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===ix)));cards.forEach((c,j)=>c.dataset.active=String(j===ix));}
  for(let i=1;i<parts.length;i+=2){
   const b=create('button',parts[i]);b.type='button';b.setAttribute('aria-label','Утверждение '+parts[i]);
   const ix=controls.length;b.onclick=()=>selected(ix);controls.push(b);tabs.append(b);
   const item=create('li');item.value=Number(parts[i]);rich(item,parts[i+1].trim());cards.push(item);list.append(item);
  }
  const guide=create('p',task.answers[0]?.length===2?'Запишите два номера подряд, без пробелов и запятых.':'Запишите номер верного утверждения.');
  guide.className='oge-claim-note';
  selected(0);host.replaceChildren(intro,tabs,list,guide);
 }
 function step(delta){const ix=pages.indexOf(current.prototypeId)+delta;if(pages[ix])void choose(groups.get(pages[ix])[0]);}
 async function choose(task){
  if(!task||joined()&&!teacher())return;
  if(!teacher()||!transport){setTask(task);return;}
  const wanted=epoch;
  try{
   const committed=await transport.transaction('meta',m=>m?.epoch===wanted&&m.active&&m.owner===roomOwner?{...m,id:task.id}:undefined,{applyLocally:false});
   if(!committed.committed)throw Error('Смена страницы отклонена');
   if(wanted===epoch)setTask(task);
  }catch{notify('Не удалось переключить общий лист. Проверьте соединение.');}
 }
 function variant(){
  const cards=groups.get(current.prototypeId),i=cards.findIndex(x=>x.id===current.id);
  if(cards.length>1)void choose(cards[(i+1)%cards.length]);
 }
 function remember(){
  drafts[current.id]=input.value.slice(0,40);
  if(config.exam===19)for(const choice of document.querySelectorAll('[data-oge-choice]'))choice.setAttribute('aria-pressed',String(input.value.includes(choice.dataset.ogeChoice)));
  if(!joined())save(prefix+':drafts',drafts);else if(profileKey)save(profileKey+':drafts',drafts);
 }
 function answer(e){
  e.preventDefault();if(!writing())return;
  remember();
  if(!input.value.trim()){input.focus();notify('Введите ответ.');return;}
  if(!keyAnswer(input.value,config.exam===19)){notify(config.exam===19?'Выберите нужные номера без пробелов.':'Введите число или дробь.');return;}
  const good=geometryAnswerMatches(input.value,current.answers,config.exam===19);
  if(good){solved.add(current.id);if(!joined())save(prefix+':solved',[...own]);else if(profileKey)save(profileKey+':solved',[...solved]);progress();}
  showFeedback(good,good?'Верно!':'Пока неверно. Попробуйте ещё или откройте подсказку.');
 }
 function openDialog(heading,build){
  dialogFocus=document.activeElement;$('#ogeDialogTitle').textContent=heading;dlgBody.replaceChildren();build(dlgBody);
  if(!dialog.open)dialog.showModal();(dlgBody.querySelector('button')||$('#ogeDialogClose')).focus();
 }
 function guideHint(task){
  if(config.exam===15&&['OGE-15.14','OGE-15.15'].includes(task.prototypeId))
   return 'В равностороннем треугольнике медиана, биссектриса и высота из одной вершины совпадают. В каком прямоугольном треугольнике можно применить теорему Пифагора?';
  return task.hint;
 }
 function help(){
  openDialog('Разбор '+current.sourceId,body=>{
   const hint=create('p');rich(hint,guideHint(current)||'Сопоставьте данные условия и нужное свойство.');body.append(hint);
   if(current.explain){
    const show=create('button','Показать решение');show.className='oge-primary';
    show.onclick=()=>{
     const parts=current.explain.split(/\n(?=[123]\))/);
     if(config.exam!==19||parts.length!==3){
      const p=create('p');rich(p,current.explain);show.replaceWith(p);return;
     }
     const tabs=create('div'),page=create('p');tabs.className='oge-options';tabs.setAttribute('aria-label','Перейти к разбору утверждения');
     function pick(i){
      for(const [j,tab] of Array.from(tabs.children).entries())tab.setAttribute('aria-pressed',String(i===j));
      if(i<3)rich(page,parts[i]);else{
       const d=diagram(current.svg,'hint');if(d)d.classList.add('oge-hint-diagram');page.replaceChildren(...(d?[d]:[]));
      }
     }
     for(const [i,name] of ['1','2','3',...(current.svg?['Чертёж']:[])].entries()){
      const tab=create('button',name);tab.type='button';tab.onclick=()=>pick(i);tabs.append(tab);
     }
     show.replaceWith(tabs,page);pick(0);tabs.children[0].focus();
    };body.append(show);
   }
  });
 }
 // Practice activities never write into the shared lesson or contribute to
 // its saved answers or progress.
 const activity=create('dialog'),activityHost=create('div');
 let activityController,activityReturn;
 activity.className='oge-activity';activityHost.className='oge-activity-host';
 activity.append(activityHost);document.body.append(activity);
 function closeActivity(){if(activity.open)activity.close();}
 function disposeActivity(){
  activityController?.destroy();activityController=null;activityHost.replaceChildren();
 }
 activity.addEventListener('close',()=>{
  if(activity.open)return;
  disposeActivity();
  if(activityReturn?.isConnected)activityReturn.focus({preventScroll:true});
  activityReturn=null;
 });
 function startActivity(kind,title,trigger,setup){
  if(activity.open)return;
  disposeActivity();
  activityReturn=trigger;
  activity.dataset.kind=kind;
  activity.setAttribute('aria-label',title);
  activity.showModal();
  try{activityController=setup();}catch(error){
   closeActivity();notify('Не удалось открыть «'+title+'».');console.error(error);
  }
 }
 function formulas(){
  startActivity('formulas','Формулы',$('#ogeFormulas'),()=>{
   const close=create('button','×');
   close.className='oge-activity-close';close.type='button';
   close.setAttribute('aria-label','Закрыть формулы');close.onclick=closeActivity;
   const panel=create('div');panel.className='oge-formula-host';activityHost.append(close,panel);
   const match=createFormulaMatch({host:panel,task:config.exam,renderMath:rich});
   close.focus({preventScroll:true});
   return match;
  });
 }
 function renderFuelQuestion(container,task){
  const card=create('article');card.className='oge-fuel-question';card.dataset.bankId=task.id;
  const source=create('p','Банк MathStart · '+task.sourceId);
  source.className='oge-fuel-source';card.append(source);
  const statement=create('div');statement.className='ogr-question-text';card.append(statement);
  const claims=config.exam===19?task.statement.split(/(?:^|\n)\s*([123])[).]\s*/):[];
  if(claims.length===7){
   const intro=create('p');rich(intro,claims[0].trim());statement.append(intro);
   const list=create('ol');
   for(let i=1;i<claims.length;i+=2){
    const item=create('li');item.value=Number(claims[i]);rich(item,claims[i+1].trim());list.append(item);
   }
   const instruction=create('p',task.answers[0]?.length===2?'Запишите два номера подряд, без пробелов.':'Запишите номер верного утверждения.');
   statement.append(list,instruction);
  }else rich(statement,task.statement);
  const figure=config.exam===19?null:diagram(task.svg,'fuel');
  if(figure){const frame=create('figure');frame.className='ogr-question-diagram';frame.append(figure);card.append(frame);}
  container.append(card);
 }
 const postcards={
  15:{
   asset:'madagascar',alt:'Аллея баобабов возле Морондавы, Мадагаскар',
   source:'https://commons.wikimedia.org/wiki/File:All%C3%A9e_des_Baobabs_near_Morondava,_Madagascar.jpg',
   creator:'Frank Vassen',license:'CC BY 2.0',licenseUrl:'https://creativecommons.org/licenses/by/2.0/',
   connection:'Если ствол вертикален, а земля горизонтальна, верхушка, основание ствола и конец тени образуют треугольник. Где у него прямой угол?'
  },
  16:{
   asset:'lighthouse',alt:'Маяк Лингвиг на песчаных дюнах в Дании',
   source:'https://commons.wikimedia.org/wiki/File:Lyngvig_Fyr_lighthouse_in_dunes,_Denmark,_2009_(22772).jpg',
   creator:'Kim Kummerow',license:'CC0 1.0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',
   connection:'На схеме считаем, что дальность маяка одинакова во все стороны. Что на этой схеме будет центром окружности, а что радиусом?'
  },
  17:{
   asset:'glider',alt:'Планер в повороте над французскими Альпами',
   source:'https://commons.wikimedia.org/wiki/File:Glider_(sailplane).jpg',
   creator:'L293D',license:'CC0 1.0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',
   connection:'Можно ли по одному такому снимку доказать, что кромки крыла параллельны? Что нужно измерить или увидеть на чертеже?'
  },
  18:{
   asset:'grid',alt:'Сельскохозяйственные поля в Калифорнии с высоты',
   source:'https://commons.wikimedia.org/wiki/File:Aerial_view_of_fields_in_California_(July_2022).jpg_-_2.jpg',
   creator:'Benoît Prieur',license:'CC0 1.0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',
   connection:'Границы полей образуют квадраты и прямоугольники. Как оценить площадь участка, если поверх снимка нанести сетку?'
  },
  19:{
   asset:'tiles',alt:'Прямоугольные плитки на полу, снятые в перспективе',
   source:'https://commons.wikimedia.org/wiki/File:Tile_floor_example.jpg',
   creator:'SubscribeTransport',license:'CC0 1.0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',
   connection:'На снимке одни плитки кажутся меньше других. Достаточно ли фотографии, чтобы это доказать? Предложи способ проверки.'
  }
 };
 let questLoading=false,questRetry=0,labRetry=0;
 const questLoadError='Квест не открылся. Повторите.';
 async function loadQuest(){
  // Browsers remember rejected modules. Bypass that entry only on a manual retry.
  const src='./oge-quest.js'+(questRetry?'?retry='+questRetry:'');
  try{return await import(src);}
  catch(error){questRetry++;throw error;}
 }
 async function loadLab(){
  // A failed dynamic import can stay cached for the rest of the lesson.
  // Only an explicit retry after a load error needs a fresh module URL.
  const src='./oge-geometry-lab.js'+(labRetry?'?retry='+labRetry:'');
  try{return (await import(src)).createGeometryLab;}
  catch(error){labRetry++;throw error;}
 }
 async function quest(){
  if(questLoading||document.querySelector('dialog[open]'))return;
  const start=current,group=groups.get(start.prototypeId);
  questLoading=true;questButton.setAttribute('aria-busy','true');
  try{
   const [{createGeometryQuest},claims]=await Promise.all([
    loadQuest(),
    config.exam===19?import('./oge-quest-claims.js').catch(()=>null):null
   ]);
   if(document.querySelector('dialog[open]'))return;
   clearQuestError();
   const topicCount=new Set(group.map(task=>task.id)).size;
   const prepare=task=>({...task,claimHints:claims?.questClaimHints(task.statement),hint:config.exam===19
    ? 'Проверяй утверждения по одному. Чтобы опровергнуть общее правило, достаточно контрпримера. Чтобы подтвердить его, назови свойство, а не только подходящий рисунок.'
    : guideHint(task)});
   function questions(mode='mixed',previousIds=[]){
    if(mode==='linked'&&linkedQuest)return linkedQuest.map(id=>prepare(byId.get(id)));
    if(mode==='topic'){
     const selected=chooseTopicQuestCards(group,start.id,previousIds,Math.random,config.exam===19);
     if(!selected)throw new RangeError('Тематическому маршруту нужны три разных задания.');
     return selected.map(prepare);
    }
    const previous=new Set(previousIds);
    function pick(cards){
     const unseen=cards.filter(task=>!previous.has(task.id)),pool=unseen.length?unseen:cards;
     return pool[Math.floor(Math.random()*pool.length)];
    }
    const route=[pick(group.filter(t=>t!==start))||start];
    while(route.length<3){
     const distinct=all.filter(t=>!route.some(chosen=>chosen.prototypeId===t.prototypeId));
     const remaining=distinct.length?distinct:all.filter(t=>!route.includes(t));
     if(!remaining.length)break;
     route.push(pick(config.exam===19?withoutRepeatedQuestClaims(remaining,route):remaining));
    }
    return route.map(prepare);
   }
   const data=postcards[config.exam];
   const postcard=data&&{...data,url:new URL('./oge-quest-media/'+data.asset+'.webp',import.meta.url).href};
   startActivity('quest','Геометрический квест',questButton,()=>createGeometryQuest({
    host:activityHost,exam:config.exam,questions,postcard,
    topicAvailable:topicCount>=3,linkedRoute:!!linkedQuest,linkedRouteUnavailable,
    topicLabel:config.exam===19?'По формату листа':'По теме листа',
    shareRoute:ids=>createQuestRouteLink(location.href,ids,config.exam),
    loadLab,renderQuestion:renderFuelQuestion,renderMath:rich,
    checkAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers,config.exam===19),
    onClose:closeActivity
   }));
  }catch(error){questError.textContent=questLoadError;console.error(error);}
  finally{questLoading=false;questButton.removeAttribute('aria-busy');}
 }
 questButton.onclick=()=>void quest();
 function drive(){
  // A launch snapshots a route of distinct bank cards. Start with the
  // current concept, then mix in others (№19 has only two prototypes).
  const start=current;
  let route=[];
  function makeRoute(){
   const previous=new Set(route.map(t=>t.id)),seen=new Set(),prototypes=new Set();
   route=[];
   function add(t){if(!t||seen.has(t.id)||route.length>=3)return;seen.add(t.id);prototypes.add(t.prototypeId);route.push(t);}
   const sample=items=>{
    const fresh=items.filter(t=>!previous.has(t.id)),choices=fresh.length?fresh:items;
    return choices[Math.floor(Math.random()*choices.length)];
   };
   const alternatives=groups.get(start.prototypeId).filter(t=>t.id!==start.id);
   add(sample(alternatives)||start);
   while(route.length<3){
    const others=all.filter(t=>!prototypes.has(t.prototypeId));
    const candidates=others.length?others:all.filter(t=>!seen.has(t.id));
    if(!candidates.length)break;
    add(sample(candidates));
   }
  }
  makeRoute();
  startActivity('race','Георалли',$('#ogeDrive'),()=>createFuelRace({
   host:activityHost,getQuestion:index=>route[index],onRestart:makeRoute,
   renderQuestion:renderFuelQuestion,
   isAnswerFormatValid:raw=>!!keyAnswer(raw,config.exam===19),
   checkAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers,config.exam===19),
   onClose:closeActivity,theme:config.theme,exam:config.exam
  }));
 }
 function caption(target,t){const p=create('p');rich(p,t);target.append(p);}
 function imageStroke(records){
  const svg=document.createElementNS(svgNS,'svg');svg.setAttribute('viewBox','0 0 1000 1000');svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('style','position:absolute;inset:0;width:100%;height:100%;overflow:hidden');
  for(const r of records){
   const path=document.createElementNS(svgNS,'path');
   path.setAttribute('d',smoothInkPath(r.points));path.setAttribute('fill','none');path.setAttribute('stroke',/^#[0-9a-f]{6}$/i.test(r.color)?r.color:'#a32b3c');
   path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-width',String(Math.min(24,Math.max(1,Number(r.width)||3))));
   path.setAttribute('vector-effect','non-scaling-stroke');svg.append(path);
  }
  return svg;
 }
 function snapshot(mode){
  pointer.forEach(p=>p?.flush());
  const records=mode==='notes'?active().getRecords():[], ret=[];
  const participants=Object.entries(roomMembers).filter(([id,m])=>okId(id)&&m?.role==='student'&&memberSlots.has(m.seat))
    .sort((a,b)=>a[1].seat.localeCompare(b[1].seat)||(a[1].joinedAt||0)-(b[1].joinedAt||0));
  for(const task of all){
   const typed=mode==='notes'&&typeof drafts[task.id]==='string'?drafts[task.id].trim():'';
   const page={task,figure:visible(records,task.id,'figure'),pad:visible(records,task.id,'pad'),typed};
   if(teacher()&&mode==='notes'){
    const filter=(zone,id)=>records.filter(r=>!r.deleted&&r.surface===prefixSurface(task.id,zone,id));
    const figureShared=filter('figure','shared'),padShared=filter('pad','shared');
    let count=0;
    for(const [id,p] of participants){
     const f=filter('figure',id), d=filter('pad',id);
     if(!f.length&&!d.length)continue;
     ret.push({task,view:p.seat,figure:[...f,...figureShared],pad:[...d,...padShared],typed:count?'':typed,hasInk:true});
     count++;
    }
    if(!count)ret.push({task,figure:figureShared,pad:padShared,typed,hasInk:!!(figureShared.length||padShared.length||typed)});
   }else ret.push({...page,hasInk:!!(page.figure.length||page.pad.length||typed)});
  }
  return ret;
 }
 function capture(page,{includeInk}){
  const p=create('div');p.style.cssText='width:1150px;height:790px;background:#fffbf2;color:#272723;font:21px/1.35 Arial,sans-serif;padding:38px;box-sizing:border-box';
  p.append(create('h1',config.title+' · '+page.task.sourceId+(page.view?' · '+page.view:'')));
  caption(p,page.task.statement);
  const panels=create('div');panels.style.cssText='display:flex;gap:20px;margin-top:18px';p.append(panels);
  for(const [zone,list] of [['figure',page.figure],['pad',page.pad]]){
   const box=create('div');box.style.cssText='position:relative;width:49%;height:377px;background-color:#fffdf6;border:1px solid #ddd7c8;overflow:hidden';
   if(zone==='figure'&&config.exam!==19){
    const f=diagram(page.task.svg,'pdf');
    if(f){
      const v=f.viewBox.baseVal,ratio=v.height?v.width/v.height:1.6667,w=Math.min(520,360*ratio),h=w/ratio;
      const frame=create('div');frame.style.cssText='position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:'+w+'px;height:'+h+'px';
      f.style.cssText='width:100%;height:100%';frame.append(f);
      if(includeInk&&list.length)frame.append(imageStroke(list));box.append(frame);
    }else if(includeInk&&list.length)box.append(imageStroke(list));
   }else box.style.backgroundImage='radial-gradient(#d3cdc0 1px, transparent 1px)';
   box.style.backgroundSize='16px 16px';
   if((zone!=='figure'||config.exam===19)&&includeInk&&list.length)box.append(imageStroke(list));panels.append(box);
  }
  if(includeInk&&page.typed)caption(p,'Записанный ответ: '+page.typed);
  return captureWorksheetJpeg({node:p,width:1150,height:790,scale:1.35,quality:.88,background:'#fffbf2',css:'p{white-space:pre-line;margin:.45em 0} h1{font-size:29px;margin:0 0 15px}'});
 }
 async function exportPdf(mode){
  if(!lesson.pdf.canExport(mode))return;
  if(lesson.pdf.busy){notify('PDF уже собирается.');return;}
  closeDialog();
  try{const b=await lesson.pdf.download(mode);notify(b?'PDF готов.':'На листах пока нет записей.');}
  catch{notify('Не удалось собрать PDF. Проверьте, что урок не сменился, и попробуйте ещё раз.');}
 }
 function closeDialog(){if(dialog.open)dialog.close();}
 dialog.addEventListener('close',()=>{if(dialogFocus?.isConnected)dialogFocus.focus({preventScroll:true});});
 // The learner subscribes to the teacher’s layer and their own layer only.
 // The existing Firebase database policy stays unchanged; the app never
 // downloads classmates’ ink merely to hide it in the DOM.
 function connectRoomInk(){
  const streams=new Map(),listener=feed;let closed=false;
  function open(id,canWrite=false){
   if(closed)return null;
   if(streams.has(id))return streams.get(id);
   const stream=runtime.realtime.createDrawing({mode:'live-v2',
    path:id==='shared'?'slideSharedInk':'slidePupilInk/'+id,scope,
    ...(canWrite?{storage,storageKey:prefix+':ink:'+scope+':'+member+':'+id}:{}),
    onChange:listener,onError:()=>notify('Связь прервана. Записи пока хранятся на устройстве.')});
   streams.set(id,stream);return stream;
  }
  const shared=open('shared',teacher());
  const writer=teacher()?shared:role==='student'?open(member,true):null;
  return {
   members(list){
    if(teacher())for(const [id,p] of Object.entries(list))if(okId(id)&&p?.role==='student'&&memberSlots.has(p.seat))open(id);
   },
   getRecords(surface){return Array.from(streams.values()).flatMap(s=>s.getRecords(surface));},
   startStroke:(...params)=>writer?.startStroke(...params),
   append:(...params)=>writer?.append(...params),finish:(...params)=>writer?.finish(...params),
   erase:(...params)=>writer?.erase(...params),flush:()=>writer?.flush(),
   dispose(){if(closed)return;closed=true;for(const s of streams.values())s.dispose();streams.clear();}
  };
 }
 function remoteDisconnect(){
  const stopped=unsubs;unsubs=[];for(const off of stopped)off();
  const old=remote;remote=null;old?.dispose();
  const p=presence;presence=null;void p?.stop();
 }
 async function leave(){
  ++run;
  pointer.forEach(p=>p?.flush());
  const was=role, oldMember=member, oldEpoch=epoch, rt=transport;
  remoteDisconnect();room=null;role='';epoch='';seat='';member='';scope='';net=false;roomOwner='';seatOwners={};roomMembers={};profileKey='';solved=own;drafts=localDraft;
  if(was==='student'&&rt)void rt.transaction('seats',v=>{
   if(v==null)return null;
   if(v.epoch!==oldEpoch)return;
   const next={...v};for(const s of ['A','B'])if(next[s]===oldMember)delete next[s];return next;
  },{applyLocally:false}).catch(()=>{});
  if(lesson){roomUI();setTask(localCurrent||all[0],true);}
 }
 function check(meta){return !!meta?.active&&okId(meta.epoch)&&okId(meta.owner)&&byId.has(meta.id);}
 async function acquire(meta,name,type,ticket,profile=''){
  if(!check(meta)||ticket!==run)throw Error('Урок не найден. Попросите учителя начать занятие.');
  const key=meta.epoch, identity=type==='teacher'?'teacher':profile;
  const sessionKey=identity?prefix+':member:'+key+':'+identity:'';
  let id=uuid();if(sessionKey)try{const prior=sessionStorage.getItem(sessionKey);if(okId(prior))id=prior;else sessionStorage.setItem(sessionKey,id);}catch{}
  let assigned='A',as=type;
  const releaseSeat=()=>transport.transaction('seats',v=>{if(v==null)return null;if(v.epoch!==key)return;const next={...v};for(const pos of ['A','B'])if(next[pos]===id)delete next[pos];return next;},{applyLocally:false}).catch(()=>{});
  if(type==='student'){
   const previous=(await transport.get('epochs/'+key+'/members')).val()||{};
   await transport.get('seats');
   const res=await transport.transaction('seats',v=>{
    if(v?.epoch&&v.epoch!==key)return;
    const c={epoch:key,...v};
    for(const s of ['A','B'])if(previous[c[s]]?.online===false)delete c[s];
    if(c.A===id||c.B===id)return c;
    if(!c.A)c.A=id;else if(!c.B)c.B=id;else return;
    return c;
   },{applyLocally:false});
   if(ticket!==run){
    if(res.committed)void releaseSeat();
    return;
   }
   const v=res.snapshot.val();
   if(v?.A===id)assigned='A';else if(v?.B===id)assigned='B';else{as='observer';assigned='A';}
  }
  const path='epochs/'+key+'/members/'+id;
  let disconnect, registered=false;
  async function rollback(){
   try{await disconnect?.cancel?.();}catch{}
   if(registered)try{await transport.update(path,{online:false});}catch{}
   if(as==='student')void releaseSeat();
  }
  try{
   if(ticket!==run){await rollback();return;}
   const live=(await transport.get('meta')).val();
   if(ticket!==run){await rollback();return;}
   if(!check(live)||live.epoch!==key||live.owner!==meta.owner)throw Error('Урок изменился. Подключитесь снова.');
   await transport.set(path,{name,role:as,online:true,seat:as==='student'?assigned:'',joinedAt:Date.now()});
   registered=true;
   if(ticket!==run){await rollback();return;}
   // New slide sessions use a versioned path. Legacy rooms and ink are not reset.
   disconnect=transport.onDisconnect(path);
   await disconnect.update({online:false});
   if(ticket!==run){await rollback();return;}
   role=as;member=id;seat=assigned;epoch=key;scope=key;roomOwner=live.owner;room={name};
   profileKey=profile&&as==='student'?prefix+':work:'+epoch+':'+profile:'';
   drafts=profileKey?read(profileKey+':drafts',{}):{};solved=profileKey?validSet(read(profileKey+':solved',[])):new Set();
   presence={async stop(){try{await disconnect.cancel();}catch{}try{await transport.update(path,{online:false});}catch{}}};
   remote=connectRoomInk();
   unsubs.push(transport.subscribe('meta',snap=>{
    const v=snap.val();if(!joined())return;
    if(!check(v)||v.epoch!==epoch||v.owner!==roomOwner){void leave();notify('Учитель открыл другой урок. Подключитесь снова.');return;}
    setTask(byId.get(v.id));
   },()=>notify('Нет связи с листом урока.')));
   unsubs.push(transport.subscribe('epochs/'+epoch+'/members',snap=>{roomMembers=snap.val()||{};remote?.members(roomMembers);lesson.ui.setMembers(roomMembers);const r=$('#ogeRoster');if(r&&net)r.textContent=Object.values(roomMembers).filter(x=>x?.online).length+' онлайн';}));
   function hasSeat(v){return role!=='student'||v?.epoch===epoch&&v[seat]===member;}
   function displaced(){void leave();notify('Ваше место перешло другому участнику. Войдите в урок снова.');}
   unsubs.push(transport.subscribe('seats',snap=>{
    const v=snap.val();if(v?.epoch!==epoch)return;
    if(!hasSeat(v)){displaced();return;}
    seatOwners=v;if(teacher())syncInk(true);
   }));
   unsubs.push(transport.subscribeConnection(snap=>{
    if(!joined()||epoch!==key)return;
    net=snap.val()===true;lesson.ui.setStatus(net?'online':'offline');
    const badge=$('#ogeRoster');if(badge)badge.textContent=net?Object.values(roomMembers).filter(x=>x?.online).length+' онлайн':'Нет сети';
    if(net)void (async()=>{
     try{
      const latest=role==='student'?(await transport.get('seats')).val():null;
      if(epoch!==key||member!==id||!net)return;
      if(!hasSeat(latest)){displaced();return;}
      await disconnect.update({online:false});
      if(epoch===key&&member===id&&net)await transport.update(path,{online:true});
     }catch{}
    })();
   }));
   lesson.ui.closeModal();roomUI();setTask(byId.get(live.id),true);
  }catch(error){if(member===id)await leave();else await rollback();throw error;}
 }
 async function initRuntime(){if(!runtime){runtime=await lesson.loadRuntime();transport=runtime.realtime.transport;}return runtime;}
 async function startTeacher(isNew){
  if((role&&!teacher())||loading)return;
  loading=true;
  if(joined())await leave();
  const ticket=++run;
  try{
   await initRuntime();
   let meta=(await transport.get('meta')).val();
   if(!isNew&&!check(meta)){lesson.ui.message('Нет открытого урока. Нажмите «Начать новое занятие».',true);return;}
   if(ticket!==run)return;
   if(isNew){
    const key=uuid();meta={active:true,epoch:key,owner:uuid(),id:current.id};
    await transport.update('',{meta,seats:{epoch:key}});
   }
   await acquire(meta,'Учитель','teacher',ticket);
  }catch(e){if(ticket===run)lesson.ui.message(e.message||'Урок недоступен.',true);}
  finally{loading=false;}
 }
 let teacherVerified=false;
 async function onTeacher(code){
  const ticket=++run;
  try{
   authData??=await lesson.loadResults(false);
   if(!code||!await authData.data.verifyTeacher(code)){lesson.ui.message('Неверный код учителя.',true);return;}
   if(ticket!==run)return;teacherVerified=true;lesson.ui.showTeacherActions();
  }catch{if(ticket===run)lesson.ui.message('Не удалось проверить код учителя.',true);}
 }
 async function onStudent(code){
  const ticket=++run;
  try{
   authData??=await lesson.loadResults(false);
   const p=await authData.data.validateStudentCode(code.trim().toUpperCase());
   if(ticket!==run)return;
   if(!p?.name){lesson.ui.message('Код ученика не найден.',true);return;}
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(p.studentId||p.id||code.trim().toUpperCase())));
   const profile=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
   await initRuntime();const meta=(await transport.get('meta')).val();
   if(ticket===run)await acquire(meta,String(p.name).slice(0,45),'student',ticket,profile);
  }catch(e){if(ticket===run)lesson.ui.message(/код|урок/i.test(e.message)?e.message:'Не удалось подключиться к уроку.',true);}
 }
 const lesson=await createStandaloneLesson({
  realtime:{config:firebaseConfig,namespace:'sharedGuides',appId:config.appId,sessionId:'slideSessionV2'},
  data:{studentAuth:false},
  ui:{storageKey:prefix+':toolbar',studentLimit:null,color:brush,width:thickness,maskStudentCode:true,theme:config.theme,
   callbacks:{onTeacherCode:onTeacher,onStudentCode:onStudent,onNewLesson:()=>teacherVerified&&startTeacher(true),onRestoreLesson:()=>teacherVerified&&startTeacher(false),
    onDismiss:()=>{++run;},onLeave:()=>{teacherVerified=false;void leave();},
    onSwitchStudent:async()=>{await leave();lesson.ui.showStudentCode();},
    onTool:t=>{tool=t;pointer.forEach(p=>p.setTool(t));},
    onColor:c=>{brush=c;pointer.forEach(p=>p.setColor(c));},
    onWidth:w=>{thickness=w;pointer.forEach(p=>p.setWidth(w));},
    onUndo:()=>{if(activity.open)return;const other=1-lastCanvas,svg=other?$('#ogePadInk'):$('#ogeInk');if(!pointer[lastCanvas].undo()&&svg.getClientRects().length)pointer[other].undo();},
    onClear:()=>{const i=lastCanvas,s=authorizedSurface(i);if(joined()&&!teacher())return;for(const r of active().getRecords(s))active().erase(r.id);}
   }},
  pdf:{getRole:()=>role,getSessionKey:()=>[epoch,member,seat].join(':'),getPages:snapshot,capture,
   filename:mode=>'ОГЭ-'+config.exam+'-'+(mode==='all'?'все-листы':'записи')+'.pdf',
   onProgress:(i,n)=>notify('Собираем PDF: '+i+' / '+n)}
 });
 pointer=Array.from(document.querySelectorAll('#ogeInk,#ogePadInk')).map((svg,i)=>lesson.createInkPointerController({
  svg,stream:proxy,getSurface:()=>authorizedSurface(i),getAuthor,canDraw:writing,canErase:r=>r.author===getAuthor(),
  keyboardTarget:null,initialTool:tool,color:brush,width:thickness
 }));
 $('#ogeInk').addEventListener('pointerdown',()=>lastCanvas=0);
 $('#ogePadInk').addEventListener('pointerdown',()=>lastCanvas=1);
 for(const [id,fn] of Object.entries({
  ogePrev:()=>step(-1),ogeNext:()=>step(1),ogeVariant:variant,ogeHelp:help,ogeDrive:drive,ogeFormulas:formulas,ogePad:()=>resizePane(document.body.dataset.focus==='ink'?'work':'ink'),
  ogePdf:()=>openDialog('PDF по уроку',body=>{
   const notes=create('button','Листы с записями');notes.onclick=()=>void exportPdf('notes');body.append(notes);
   if(lesson.pdf.canExport('all')){const all=create('button','Все чистые листы');all.onclick=()=>void exportPdf('all');body.append(all);}
  }),ogeDialogClose:closeDialog
 }))$('#'+id).onclick=fn;
 // Header status remains a useful control after entering the room.
 $('#ogeRoom').onclick=()=>joined()?openDialog('Совместный урок',body=>{
  body.append(create('p',teacher()?'Вы ведёте совместный урок.':'Вы вместе с учителем.'));
  const roster=create('ul');for(const r of Object.values(roomMembers))if(r?.online)roster.append(create('li',r.name+(r.seat?' · '+r.seat:'')));body.append(roster);
  const exit=create('button','Выйти из урока');exit.onclick=()=>{teacherVerified=false;void leave();closeDialog();};body.append(exit);
  if(teacher()){
   const fresh=create('button','Начать новый урок');fresh.onclick=()=>{closeDialog();lesson.ui.showTeacherActions();};body.append(fresh);
  }else{
   const change=create('button','Сменить ученика');change.onclick=async()=>{closeDialog();await leave();lesson.ui.showStudentCode();};body.append(change);
  }
 }):(teacherVerified=false,lesson.ui.showRoles());
 $('#ogeAnswer').onsubmit=answer;input.oninput=remember;
 for(const c of document.querySelectorAll('[data-oge-choice]'))c.onclick=()=>{
  const s=new Set(input.value.replace(/[^1-3]/g,'')), k=c.dataset.ogeChoice;
  if(s.has(k))s.delete(k);else s.add(k);input.value=[...s].sort().join('');remember();
  for(const b of document.querySelectorAll('[data-oge-choice]'))b.setAttribute('aria-pressed',String(s.has(b.dataset.ogeChoice)));
 };
 for(const b of document.querySelectorAll('[data-oge-seat]'))b.onclick=()=>{if(!teacher()||!memberSlots.has(b.dataset.ogeSeat))return;seat=b.dataset.ogeSeat;roomUI();syncInk(true);};
 const select=$('#ogeIndex');
 for(const id of pages){
  const t=groups.get(id)[0],o=create('option',t.sourceId+' · '+t.prototypeLabel);o.value=id;select.append(o);
 }
 select.onchange=()=>void choose(groups.get(select.value)?.[0]);
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||document.querySelector('dialog[open]')||e.target?.closest?.('input,textarea,select,button,summary,[contenteditable=true]'))return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1);}
 });
 addEventListener('pagehide',()=>{closeActivity();disposeActivity();pointer.forEach(p=>p.flush());if(joined())void leave();});
 roomUI();setTask(current,true);
 return lesson;
}

const mount=document.querySelector('#ogeData');
if(mount)try{await bootGeometryGuide(JSON.parse(mount.textContent));}
catch(error){console.error(error);document.querySelector('#ogeResult').textContent='Не удалось загрузить гайд. Обновите страницу.';}
