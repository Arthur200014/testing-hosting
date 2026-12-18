import {audioGestures,isAudioGesture,ogeEffectsEnabled,setOgeEffects,watchOgeEffects} from './oge-audio-preferences.js';
import {createStandaloneLesson,captureWorksheetJpeg} from './interactive-lesson-ui.js';
import {createFuelRace} from './oge-fuel-race.js?v=polish-1';
import {createFormulaMatch} from './oge-formula-match.js?v=polish-1';
import {chooseTopicQuestCards,createQuestRouteLink,readQuestRoute,withoutRepeatedQuestClaims} from './oge-quest-route.js';
import {createLocalInkStream,createSvgInkLayer,smoothInkPath} from './drawing-transport.js';
import {changeLessonScene,readCelebrationEvent,readLessonScene,writeLessonScene} from './oge-lesson-scene.js?v=polish-1';
import {createLessonCelebration} from './oge-lesson-celebration.js';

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
 let role='',seat='',scope='',rid='',transport,remote,room,roomMeta=null,connection,presence,unsubs=[],runtime,authData,run=0,member='',epoch='',net=false;
 let roomOwner='', seatOwners={}, roomMembers={}, profileKey='', tool='cursor',brush='#a32b3c',thickness=4,rendered='',feedbackTimer,dialogFocus,loading=false;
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

 // One pointer capture over the entire worksheet. The existing figure/pad
 // surfaces keep their coordinates. A stroke can continue past either edge.
 const main=$('.oge-main'), paper=document.createElementNS(svgNS,'svg');
 paper.id='ogePageInk';paper.setAttribute('aria-label','Записи на всём листе');main.append(paper);
 // A cached stylesheet must never leave the capture surface in grid flow.
 let inkStyleFallback;
 if(getComputedStyle(paper).position!=='absolute'){
  main.style.cssText+=';position:relative;overflow:clip;isolation:isolate';
  paper.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2';
  inkStyleFallback=create('style',`
   .oge-main button{position:relative;z-index:3}
   .oge-main :is(#ogeInk,#ogePadInk){overflow:visible;pointer-events:none}
   .oge-main .oge-board{z-index:1}
   .oge-main .oge-sheet-top button{padding-inline:6px;min-width:44px;font-size:12px}
   @media (max-width:700px),(max-height:660px){
    .oge-guide[data-exam="19"][data-focus="work"] #boardToolbar:not([hidden]){display:block}
    .oge-guide[data-exam="19"][data-focus="work"] .oge-main .oge-sheet{padding-left:calc(65px + var(--safe-l))}
    .oge-guide[data-exam="19"] .oge-main #ogeStatement{font-size:14px;line-height:1.2}
   }
   @media (max-height:565px),(min-width:671px) and (max-height:660px){
    .oge-guide[data-exam="19"][data-focus="work"] #boardToolbar:not([hidden]):not(.collapsed){display:grid}
    .oge-guide[data-exam="19"][data-focus="work"] .oge-main .oge-sheet{padding-left:calc(112px + var(--safe-l))}
   }
   @media (max-height:430px) and (orientation:landscape){
    .oge-guide[data-exam="19"][data-focus="work"] .oge-main .oge-sheet{padding:4px 10px 4px calc(160px + var(--safe-l));gap:2px}
    .oge-guide[data-exam="19"] .oge-main #ogeStatement{font-size:13px;line-height:1.18;gap:3px 6px}
    .oge-guide[data-exam="19"] .oge-main .oge-claim-note{display:none}
    .oge-guide[data-exam="19"] .oge-claim-tabs::before{display:none}
   }
  `);
  main.append(inkStyleFallback);
 }
 const zones=['figure','pad','page'],boards=[$('#ogeInk'),$('#ogePadInk'),paper];
 const layers=boards.map(svg=>createSvgInkLayer({svg}));
 const prefixSurface=(id,zone,view)=>id+'__'+zone+'__'+view;
 const sec=()=>seat||'A';
 const panelKey=(slot=sec())=>teacher()?(seatOwners[slot]||'empty-'+slot):role==='student'?member:'observer-'+member;
 const readSurface=i=>prefixSurface(current.id,zones[i],joined()?panelKey():'solo');
 // Only a new lesson explicitly makes participant writing visible to other
 // seated members. The original per-pupil stream and its notes stay private.
 const collaborative=()=>roomMeta?.collab===1;
 const worksheetRevision=m=>Number.isSafeInteger(m?.pageRev)&&m.pageRev>=0?m.pageRev:0;
 const roomPupilIds=()=>!joined()||seatOwners.epoch!==epoch?[]:[...memberSlots].map(s=>seatOwners[s])
  .filter(id=>okId(id)&&roomMembers[id]?.role==='student');
 const peerInkVisible=()=>collaborative()&&(confirmedTeacher()||confirmedPupil());

 const authorizedSurface=i=>prefixSurface(current.id,zones[i],teacher()?'shared':joined()?panelKey():'solo');
 const storage={getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)};
 const getAuthor=()=>role?member:'solo';
 // Save the starting layout, not device pixels. Reproject each point onto
 // the same part of a partner's sheet (or PDF), including letterboxed figures.
 const unit=[0,0,1000,1000],anchors=['figure','pad','claim1','claim2','claim3','text','left','right'];
 function box(el,parent){
  const r=el?.getBoundingClientRect();
  if(!r?.width||!r.height||!parent.width||!parent.height)return null;
  return [(r.left-parent.left)/parent.width,(r.top-parent.top)/parent.height,r.width/parent.width,r.height/parent.height].map(n=>n*1000);
 }
 function layout(){
  const p=main.getBoundingClientRect(),frames={page:unit};
  for(const [key,el] of Object.entries({figure:boards[0],pad:boards[1],text:$('#ogeStatement'),left:$('.oge-sheet'),right:$('.oge-side')})){
   const r=box(el,p);if(r)frames[key]=r;
  }
  for(const li of main.querySelectorAll('.oge-claims li')){
   const r=box(li,p);if(r)frames['claim'+li.value]=r;
  }
  return frames;
 }
 function contains(r,[x,y]){return r&&x>=r[0]&&y>=r[1]&&x<=r[0]+r[2]&&y<=r[1]+r[3];}
 function mapPoint([x,y],a,b){
  return [b[0]+(x-a[0])/a[2]*b[2],b[1]+(y-a[1])/a[3]*b[3]];
 }
 function project(record,zone,frames,target='page'){
  const source=record.meta?.worksheet;
  if(!source){
   if(!frames[zone])return [];
   return zone===target?record.points:record.points.map(p=>mapPoint(p,unit,frames[zone]));
  }
  const valid=r=>Array.isArray(r)&&r.length===4&&r.every(n=>Number.isFinite(n)&&Math.abs(n)<10000)&&r[2]>.01&&r[3]>.01;
  if(!valid(source[zone])||!valid(source.page))return [];
  const keys=anchors.filter(k=>valid(source[k]));
  const output=[],gap=[];
  let previous;
  // Across gutters between two anchors, interpolate the displacement
  // instead of snapping to a different PDF/screen layout at each edge.
  function bridge(next){
   if(previous&&next&&gap.length){
    const delta=gap.length+1;
    gap.forEach(({index,src},i)=>{
     const t=(i+1)/delta;
     output[index]=src.map((v,j)=>v+(1-t)*(previous.dst[j]-previous.src[j])+t*(next.dst[j]-next.src[j]));
    });
   }
   previous=next;gap.length=0;
  }
  for(const p of record.points){
   const q=mapPoint(p,unit,source[zone]);
   const key=keys.find(k=>contains(source[k],q))||'page';
   // A narrow screen displays either the task or the scratch pad. Don't
   // superimpose notes belonging to the hidden half or to another claim.
   if(!frames[key]){bridge(null);continue;}
   const dest=mapPoint(q,source[key],frames[key]);
   if(key==='left'||key==='right')gap.push({index:output.length,src:q});else bridge({src:q,dst:dest});
   output.push(dest);
  }
  return target==='page'?output:output.map(p=>mapPoint(p,frames[target],unit));
 }
 let frames=layout(),pointer,theoryInk;
 function feed(r,flags){
  theoryInk?.apply(r,flags);
  const peers=peerInkVisible()?roomPupilIds():[];
  const i=zones.findIndex((zone,j)=>r.surface===readSurface(j)||joined()&&r.surface===prefixSurface(current.id,zone,'shared')||
    peers.includes(r.author)&&r.surface===prefixSurface(current.id,zone,r.author));
  if(i<0)return;
  const layer=frames[zones[i]]?i:2;
  const id=r.surface===prefixSurface(current.id,zones[i],'shared')?'shared-'+r.id:r.id;
  // Keep the hidden panel intact while rendering any visible continuation
  // on the page. A size change must not look like a cleared worksheet.
  if(layer!==i)layers[i].apply({...r,id,surface:readSurface(i)},flags);
  const points=r.deleted?[]:project(r,zones[i],frames,zones[layer]);
  layers[layer].apply({...r,id,points,surface:readSurface(layer)},flags);
 }
 const local=createLocalInkStream({scope:'solo',storage,storageKey:prefix+':ink',onChange:feed});
 const active=()=>remote||local;
 function syncInk(){
  frames=layout();
  layers.forEach((layer,i)=>{layer.clear();layer.setSurface(readSurface(i));});
  for(const r of active().getRecords())feed(r,{history:true});
  theoryInk?.refresh();
 }
 // Hit-testing includes legacy strokes in worksheet coordinates. Pupils erase
 // their ink; a verified teacher can moderate the visible current board.
 const confirmedTeacher=()=>teacher()&&teacherVerified&&remote&&epoch===scope&&!!scope&&!!member;
 const confirmedPupil=()=>role==='student'&&remote&&epoch===scope&&!!scope&&seatOwners.epoch===epoch&&seatOwners[seat]===member;
 const canDriveWork=()=>!!(confirmedTeacher()||collaborative()&&confirmedPupil());
 const canWriteSheet=()=>!joined()||!!(confirmedTeacher()||confirmedPupil());

 const pupilOnBoard=()=>{
  const id=seatOwners[sec()];
  return confirmedTeacher()&&seatOwners.epoch===epoch&&okId(id)&&roomMembers[id]?.role==='student'?id:'';
 };
 function canEraseInk(r){
  if(!writing()||(r.scope!==(joined()?scope:'solo')))return false;
  const mine=r.author===getAuthor()&&zones.some((zone,i)=>r.surface===authorizedSurface(i));
  if(!teacher())return mine;
  if(!confirmedTeacher())return false;
  const pupil=pupilOnBoard();
  return mine||!!pupil&&r.author===pupil&&zones.some(zone=>r.surface===prefixSurface(current.id,zone,pupil));
 }
 function editableInk(){
  const pupil=pupilOnBoard();
  return zones.flatMap((zone,i)=>{
   const surfaces=pupil?[authorizedSurface(i),prefixSurface(current.id,zone,pupil)]:[authorizedSurface(i)];
   return surfaces.flatMap(surface=>active().getRecords(surface).filter(canEraseInk).map(r=>({...r,zone})));
  });
 }
 // Await acknowledgement for teacher moderation; a denied write must not
 // make a pupil's ink disappear locally or queue a retry.
 const moderating=new Map();
 function eraseInk(r,waitForReply=false){
  if(!r||!canEraseInk(r))return Promise.resolve(false);
  if(!teacher()&&(!joined()||!waitForReply)){active().erase(r.id);return Promise.resolve(true);}
  if(!net)return Promise.reject(Error('offline'));
  const key=[r.scope,r.surface,r.id].join('/');
  if(moderating.has(key))return moderating.get(key);
  const pending=remote.eraseConfirmed(r).finally(()=>moderating.delete(key));
  moderating.set(key,pending);
  return pending;
 }
 let origin,eraseTargets=new Map();
 const proxy={
  startStroke(_,options,point){
   frames=layout();
   const i=contains(frames.figure,point)?0:contains(frames.pad,point)?1:2;
   origin=frames[zones[i]];
   return active().startStroke(authorizedSurface(i),{...options,meta:{worksheet:frames}},mapPoint(point,origin,unit));
  },
  append:(id,points)=>active().append(id,points.map(p=>mapPoint(p,origin,unit))),
  finish:id=>active().finish(id),
  erase(id){
   const session=epoch;
   const notifyFailure=()=>{if(epoch===session)notify(net?'Не удалось стереть штрих. Попробуйте ещё раз.':'Для удаления пометок восстановите связь.');};
   void eraseInk(eraseTargets.get(id)).then(ok=>{if(!ok)notifyFailure();},notifyFailure);
  },
  flush:()=>active().flush(),
  getRecords(){
   const list=editableInk().map(r=>({...r,points:project(r,r.zone,frames)})).filter(r=>r.points.length);
   eraseTargets=new Map(list.map(r=>[r.id,r]));
   return list;
  }
 };
 const resizeInk=new ResizeObserver(()=>{if(JSON.stringify(layout())!==JSON.stringify(frames))syncInk();});
 for(const node of [main,boards[0],boards[1],$('#ogeStatement')])resizeInk.observe(node);
 function resizePane(focus){
  document.body.dataset.focus=focus;
  $('#ogePad span').textContent=focus==='ink'?'Задача':'Поле';
  $('#ogePad').setAttribute('aria-pressed',String(focus==='ink'));
 }
 function showFeedback(good,message){
  clearQuestError();
  clearTimeout(feedbackTimer);
  const el=$('#ogeFeedback');el.hidden=true;void el.offsetWidth;el.dataset.result=good?'good':'bad';el.hidden=false;
  el.textContent=good?'✓':'↻';feedbackTimer=setTimeout(()=>{el.hidden=true;},720);
  result.textContent=message;result.dataset.result=good?'good':'bad';
  if(good)sheetSurprise?.cancel();else sheetSurprise?.wrong(input.value);
  cueSheet(good?'good':'bad');
 }
 function progress(){
  const done=new Set([...solved].map(id=>byId.get(id)?.prototypeId).filter(Boolean));
  const bar=$('#ogeProgressBar');bar.max=pages.length;bar.value=done.size;
  $('#ogeProgressText').textContent=done.size+' / '+pages.length+' освоено';
  $('#ogeSlideCount').textContent=(pages.indexOf(current.prototypeId)+1)+' / '+pages.length;
 }
 function notify(text){clearQuestError();result.textContent=text;result.removeAttribute('data-result');}
 function syncPagingControls(){
  const blocked=joined()&&(!net||!canDriveWork()),ix=pages.indexOf(current.prototypeId);
  $('#ogeIndex').disabled=blocked;
  $('#ogePrev').disabled=blocked||ix<=0;
  $('#ogeNext').disabled=blocked||ix>=pages.length-1;
  $('#ogeVariant').disabled=blocked||(groups.get(current.prototypeId)?.length||0)<2;
 }
 // A collaborative lesson has one worksheet field. Entries stay under the
 // author's existing path and are ordered across authors for this exact turn.
 let roomDrafts={},draftTimer,stopDrafts,draftView='',visibleDraft=null,applyingRoomDraft=false;
 const validMathDraft=value=>typeof value==='string'&&value.length<=40&&
  /^[0-9eExX.,+/−\- *^|_()\[\]{}<>=≤≥∞∪∩∅±×÷⋅·;:]*$/u.test(value);
 const newerDraft=(a,b)=>!b||a.at>b.at||a.at===b.at&&a.id>b.id;
 function applyWorksheetValue(value){
  if(input.value===value)return;
  // The foundation display listens to input to update native choices and
  // matching controls. A remote update must not persist/echo or grade it.
  applyingRoomDraft=true;
  try{
   input.value=value;
   for(const option of document.querySelectorAll('[data-oge-choice]'))
    option.setAttribute('aria-pressed',String(value.includes(option.dataset.ogeChoice)));
   input.dispatchEvent(new Event('input',{bubbles:true}));
  }finally{applyingRoomDraft=false;}
 }
 function showWorksheetDraft(){
  if(!collaborative())return;
  const task=current.id,pageRev=worksheetRevision(roomMeta),view=epoch+':'+task+':'+pageRev;
  if(draftView!==view){
   draftView=view;visibleDraft=null;clearTimeout(draftTimer);draftTimer=null;
   applyWorksheetValue('');
  }
  if(!canDriveWork()||draftTimer)return;
  let candidate=visibleDraft;
  for(const [id,draft] of Object.entries(roomDrafts)){
   const sender=roomMembers[id];
   if(!sender?.online||!(sender.role==='teacher'||sender.role==='student'&&seatOwners.epoch===epoch&&seatOwners[sender.seat]===id)||
    draft?.task!==task||draft.pageRev!==pageRev||!okId(draft.id)||draft.id.length>64||
    !Number.isSafeInteger(draft.at)||draft.at<0||draft.at>Date.now()+serverClockOffset+10_000||
    !validMathDraft(draft.value)||!newerDraft(draft,candidate))continue;
   candidate=draft;
  }
  if(candidate!==visibleDraft){visibleDraft=candidate;applyWorksheetValue(candidate.value);}
 }
 function syncDraftsSubscription(){
  if(!collaborative()||!canDriveWork()||stopDrafts)return;
  const key=epoch,actor=member;
  stopDrafts=transport.subscribe('epochs/'+key+'/worksheetAnswers',snap=>{
   if(epoch!==key||member!==actor||!collaborative()||!canDriveWork())return;
   const data=snap.val();roomDrafts=data&&typeof data==='object'?data:{};
   // Ignore the old snapshot while an unsent local network edit is being
   // coalesced; local typing wins over older echoes without moving the caret.
   if(!draftTimer)showWorksheetDraft();
  },()=>notify('Не удалось синхронизировать поле ответа.'));
 }
 function sendMathDraft(){
  const key=epoch,actor=member,task=current.id,pageRev=worksheetRevision(roomMeta),value=input.value;
  if(!collaborative()||!canDriveWork()||!net||!validMathDraft(value))return;
  const next={task,pageRev,value,id:uuid(),at:Math.max(Math.round(Date.now()+serverClockOffset),(visibleDraft?.at??0)+1)};
  const rt=transport,path='epochs/'+key+'/worksheetAnswers/'+actor;
  const sameWorksheet=()=>epoch===key&&member===actor&&current.id===task&&worksheetRevision(roomMeta)===pageRev&&
   net&&collaborative()&&canDriveWork()&&transport===rt;
  clearTimeout(draftTimer);
  draftTimer=setTimeout(()=>{
   draftTimer=null;
   if(!sameWorksheet()||input.value!==value)return;
   if(visibleDraft?.value===value){showWorksheetDraft();return;}
   visibleDraft={...next,at:Math.max(next.at,(visibleDraft?.at??0)+1)};
   const published=visibleDraft;
   void rt.set(path,published).catch(()=>{
    if(sameWorksheet()&&visibleDraft===published){visibleDraft=null;notify('Не удалось синхронизировать поле ответа.');}
   });
  },55);
 }
 function roomUI(){
  document.body.dataset.role=role||'solo';
  lesson.ui.setSession({role:role==='observer'?'student':role,name:role==='teacher'?'Учитель':role==='observer'?'Наблюдатель':room?.name,joined:joined(),visible:joined()});
  const eraser=$('[data-board-tool="eraser"]'),clear=$('#boardClear');
  eraser.title=role==='student'?'Ластик · только мои пометки':teacher()&&collaborative()?'Ластик · выбранная доска и общие пометки учителя':'Ластик · пометки на этом листе';
  clear.title=role==='student'?'Стереть все свои пометки на текущем листе':'Стереть всё на текущем листе';clear.setAttribute('aria-label',clear.title);
  lesson.ui.showJoin(false);
  if(joined())lesson.ui.setStatus(net?'online':'offline');
  $('#ogeRoom').textContent=joined()?teacher()?'Урок · Учитель':role==='observer'?'Урок · Просмотр':'Урок · '+seat:'Совместный урок';
  $('#ogeView').hidden=!teacher();
  if(collaborative()&&canDriveWork())$('#ogeRoom').title='Листы, рукописные пометки и учебные ответы видны участникам этого урока';
  else $('#ogeRoom').removeAttribute('title');
  syncPagingControls();showWorksheetDraft();
  const roster=$('#ogeRoster');if(roster){const people=Object.values(roomMembers).filter(x=>x?.online);roster.hidden=!joined();roster.textContent=joined()?(net?people.length+' онлайн':'Нет сети'):'';}
  for(const b of document.querySelectorAll('[data-oge-seat]'))b.setAttribute('aria-pressed',String(b.dataset.ogeSeat===seat));
 }
 function setTask(task,force=false){
  if(!task)return;
  pointer?.flush();
  current=task;
  if(!joined()){localCurrent=task;save(prefix+':page',task.id);}
  if(rendered===task.id&&!force){progress();showWorksheetDraft();return;}
  const changed=!!rendered&&rendered!==task.id;
  rendered=task.id;
  resizePane('work');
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
  if(!collaborative())input.value=typeof drafts[task.id]==='string'?drafts[task.id]:'';
  $('#ogeChoices').hidden=config.exam!==19;
  $('#ogeHelp').disabled=!task.hint&&!task.explain;
  for(const c of document.querySelectorAll('[data-oge-choice]'))c.setAttribute('aria-pressed',String(input.value.includes(c.dataset.ogeChoice)));
  notify(solved.has(task.id)?'Решено. Можно перейти дальше.':'');
  syncPagingControls();
  input.disabled=$('#ogeCheck').disabled=!canWriteSheet();
  for(const c of document.querySelectorAll('[data-oge-choice]'))c.disabled=!canWriteSheet();
  showWorksheetDraft();
  syncInk();progress();
  if(changed){
   celebration.cancel();
   if(sceneView&&localSceneTask!==task.id){
    closeSynced(reference);closeSynced(activity);
    if(sceneView.kind==='help')closeSynced(dialog);
    sceneView=null;
   }
   if(joined())queueMicrotask(()=>void followScene());
   sheetSurprise?.cancel();
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    for(const node of [$('#ogeStatement'),f]){
     node.getAnimations?.().forEach(animation=>animation.cancel());
     node.animate?.([{opacity:.55},{opacity:1}],{duration:160,easing:'ease-out'});
    }
   }
  }
 }
 function renderStatement(task){
  claimController=null;
  const host=$('#ogeStatement');
  if(config.exam!==19){rich(host,task.statement);return;}
  const parts=task.statement.split(/(?:^|\n)\s*([123])[).]\s*/);
  if(parts.length<7){rich(host,task.statement);return;}
  const intro=create('p');rich(intro,parts[0].trim());intro.className='oge-statement-intro';
  const tabs=create('div');tabs.className='oge-claim-tabs';tabs.setAttribute('aria-label','Переключить утверждение');
  const list=create('ol');list.className='oge-claims';
  const controls=[],cards=[];
  function selected(ix){controls.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===ix)));cards.forEach((c,j)=>c.dataset.active=String(j===ix));}
  claimController=ix=>{if(Number.isInteger(ix)&&ix>=0&&ix<controls.length){selected(ix);syncInk();}};
  for(let i=1;i<parts.length;i+=2){
   const b=create('button',parts[i]);b.type='button';b.setAttribute('aria-label','Утверждение '+parts[i]);
   const ix=controls.length;b.onclick=()=>{claimController(ix);sceneEvent({type:'sheet',id:sceneView?.id??uuid(),value:{claim:ix}});};controls.push(b);tabs.append(b);
   const item=create('li');item.value=Number(parts[i]);rich(item,parts[i+1].trim());cards.push(item);list.append(item);
  }
  const guide=create('p',task.answers[0]?.length===2?'Запишите два номера подряд, без пробелов и запятых.':'Запишите номер верного утверждения.');
  guide.className='oge-claim-note';
  selected(0);host.replaceChildren(intro,tabs,list,guide);
 }
 function step(delta){const ix=pages.indexOf(current.prototypeId)+delta;if(pages[ix])void choose(groups.get(pages[ix])[0]);}
 async function choose(task){
  if(!task)return false;
  const switched=task.id!==current.id;
  if(!joined()){setTask(task);if(switched)cueSheet('turn');return true;}
  if(!net||!canDriveWork())return false;
  const wanted=epoch, owner=roomOwner,actor=member;
  const mayTurn=()=>epoch===wanted&&roomOwner===owner&&member===actor&&canDriveWork()&&net;
  try{
   if(role==='student'){
    const seats=(await transport.get('seats')).val();
    if(!mayTurn()||seats?.epoch!==wanted||seats[seat]!==actor)return false;
   }
   const result=await transport.transaction('meta',m=>{
    if(!mayTurn()||m?.epoch!==wanted||!m.active||m.owner!==owner||!teacher()&&m.collab!==1)return;
    if(m.id===task.id)return m;
    return m.collab===1?{...m,id:task.id,pageRev:worksheetRevision(m)+1}:{...m,id:task.id};
   },{applyLocally:false});
   if(!result.committed&&mayTurn())throw Error('Смена страницы отклонена');
   // The meta subscription applies the sheet silently on remote clients.
   if(result.committed&&switched&&mayTurn())cueSheet('turn');
   return result.committed;
  }catch{if(epoch===wanted&&member===actor)notify('Не удалось переключить общий лист. Проверьте соединение.');return false;}
 }
 function variant(){
  const cards=groups.get(current.prototypeId),i=cards.findIndex(x=>x.id===current.id);
  if(cards.length>1)void choose(cards[(i+1)%cards.length]);
 }
 function remember(){
  if(applyingRoomDraft)return;
  drafts[current.id]=input.value.slice(0,40);
  if(config.exam===19)for(const choice of document.querySelectorAll('[data-oge-choice]'))choice.setAttribute('aria-pressed',String(input.value.includes(choice.dataset.ogeChoice)));
  if(!joined())save(prefix+':drafts',drafts);else if(profileKey)save(profileKey+':drafts',drafts);
  sendMathDraft();
 }
 function answer(e){
  e.preventDefault();if(!canWriteSheet())return;
  remember();
  if(!input.value.trim()){input.focus();notify('Введите ответ.');return;}
  if(!keyAnswer(input.value,config.exam===19)){notify(config.exam===19?'Выберите нужные номера без пробелов.':'Введите число или дробь.');return;}
  const good=geometryAnswerMatches(input.value,current.answers,config.exam===19);
  if(good){solved.add(current.id);if(!joined())save(prefix+':solved',[...own]);else if(profileKey)save(profileKey+':solved',[...solved]);progress();}
  showFeedback(good,good?'Верно!':'Пока неверно. Попробуйте ещё или откройте подсказку.');
  if(good)signalCelebration();else signalWorksheetCue(false);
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
 function help(remote){
  if(remote?.v!==1)remote=null;
  const id=sceneId('help',remote);
  let revealed=false, claimTab;
  helpController=null;
  const emit=(update=true)=>{if(update)syncPane(id)({revealed,tab:claimTab??0});};
  openDialog('Разбор '+current.sourceId,body=>{
   const hint=create('p');rich(hint,guideHint(current)||'Сопоставьте данные условия и нужное свойство.');body.append(hint);
   if(current.explain){
    const show=create('button','Показать решение');show.className='oge-primary';
    function reveal(update=true){
     if(revealed)return;
     revealed=true;
     const parts=current.explain.split(/\n(?=[123]\))/);
     if(config.exam!==19||parts.length!==3){
      const p=create('p');rich(p,current.explain);show.replaceWith(p);emit(update);return;
     }
     const tabs=create('div'),page=create('p');tabs.className='oge-options';tabs.setAttribute('aria-label','Перейти к разбору утверждения');
     function pick(i,update=true){
      claimTab=i;
      for(const [j,tab] of Array.from(tabs.children).entries())tab.setAttribute('aria-pressed',String(i===j));
      if(i<3)rich(page,parts[i]);else{
       const d=diagram(current.svg,'hint');if(d)d.classList.add('oge-hint-diagram');page.replaceChildren(...(d?[d]:[]));
      }
      emit(update);
     }
     for(const [i,name] of ['1','2','3',...(current.svg?['Чертёж']:[])].entries()){
      const tab=create('button',name);tab.type='button';tab.onclick=()=>pick(i);tabs.append(tab);
     }
     show.replaceWith(tabs,page);pick(0,update);if(update)tabs.children[0].focus();
     helpController=value=>{if(Number.isInteger(value?.tab)&&value.tab>=0&&value.tab<tabs.children.length)pick(value.tab,false);};
    }
    show.onclick=()=>reveal();body.append(show);
    helpController=value=>{if(value?.revealed){reveal(false);if(Number.isInteger(value.tab)&&value.tab>0&&config.exam===19&&current.explain.split(/\n(?=[123]\))/).length===3)helpController?.(value);}};
   }
  });
  if(!remote)announceScene('help',id,{revealed:false,tab:0});
 }
 // Practice activities mirror their scene in a joint lesson, but never
 // contribute to the worksheet's saved answers or progress.
 const activity=create('dialog'),activityHost=create('div');
 let activityController,activityReturn;
 const sceneClient=uuid();
 let sceneRaw,sceneRev=0,sceneView,scenePending=false,sceneClosed=new WeakSet();
 let referenceController,helpController,claimController,localSceneTask;
 const liveSceneAllowed=()=>joined()&&role!=='observer'&&canDriveWork()&&roomMeta?.collab===1;
 const scenePath=()=>`epochs/${epoch}/scene`;
 const celebration=createLessonCelebration();
 let stopCelebrations,stopWrongAnswers,serverClockOffset=0;
 const effectScope=()=>({epoch,page:current.id,turn:worksheetRevision(roomMeta),
  scene:activity.open&&sceneView?.kind===activity.dataset.kind?sceneView.id:''});
 const effectHost=()=>reference.open?reference:activity.open?
  activity.querySelector('dialog[data-kind="lab"][open]')||activity:dialog.open?dialog:document.body;
 function signalCelebration(){celebration.play(effectHost());signalWorksheetCue(true);}
 function signalWorksheetCue(good){
  if(!liveSceneAllowed()||!net||!transport)return;
  // Retain the successful-salute wire format and path for an already open
  // guide. Wrong feedback must never look like a success to an older client.
  const path=good?'celebration':'worksheetWrong';
  void transport.set('epochs/'+epoch+'/'+path,{...effectScope(),id:uuid(),client:sceneClient,member,
   at:Date.now()+serverClockOffset}).catch(()=>{});
 }
 function listenWorksheetCue(path,good){
  const roomEpoch=epoch,roomMember=member,seen=new Set();
  let first=true;
  return transport.subscribe('epochs/'+roomEpoch+'/'+path,snap=>{
   const initial=first;first=false;
   const event=snap.val();
   if(initial||epoch!==roomEpoch||member!==roomMember||!liveSceneAllowed()||!net||document.hidden)return;
   const update=readCelebrationEvent(event,effectScope(),Date.now()+serverClockOffset);
   const sender=update&&roomMembers[update.member];
   if(!sender?.online||update.client===sceneClient||seen.has(update.id)||
     !(sender.role==='teacher'||sender.role==='student'&&seatOwners.epoch===epoch&&seatOwners[sender.seat]===update.member))return;
   seen.add(update.id);
   if(seen.size>32)seen.delete(seen.values().next().value);
   if(!event.scene)cueSheet(good?'good':'bad');
   if(good)celebration.play(effectHost());
  });
 }
 function listenCelebrations(){
  if(!liveSceneAllowed()||!net)return;
  if(!stopCelebrations)stopCelebrations=listenWorksheetCue('celebration',true);
  if(!stopWrongAnswers)stopWrongAnswers=listenWorksheetCue('worksheetWrong',false);
 }
 function stopCelebrationFeed(){
  stopCelebrations?.();stopCelebrations=null;
  stopWrongAnswers?.();stopWrongAnswers=null;
  celebration.cancel();
 }

 const getSceneScope=()=>({epoch,page:current.id,turn:roomMeta?.pageRev??0,client:sceneClient,member});
 let sceneWriting=false,sceneInFlight;
 const sceneWrites=[];
 async function flushSceneWrites(){
  if(sceneWriting)return;
  sceneWriting=true;
  try{
   while(sceneWrites.length){
    sceneInFlight=sceneWrites.shift();
    const {rt,path,valid,scope,change}=sceneInFlight;
    if(!valid())continue;
    try{await rt.transaction(path,prior=>{
     const next=valid()?changeLessonScene(prior,scope,change):undefined;
     return next?writeLessonScene(next):undefined;
    },{applyLocally:false});}
    catch{if(valid()&&change.type==='open')notify('Окно не синхронизировалось. Проверьте соединение.');}
   }
  }finally{sceneWriting=false;sceneInFlight=null;queueMicrotask(()=>void followScene());}
 }
 function sceneEvent(change){
  if(!liveSceneAllowed()||!net||!transport)return;
  const rt=transport,sceneScope=getSceneScope(),path=scenePath();
  const valid=()=>liveSceneAllowed()&&net&&transport===rt&&epoch===sceneScope.epoch&&member===sceneScope.member&&current.id===sceneScope.page&&(roomMeta?.pageRev??0)===sceneScope.turn;
  const tail=sceneWrites.at(-1);
  if(tail?.scope.epoch===epoch&&tail.scope.turn===sceneScope.turn&&tail.change.id===change.id&&tail.change.type==='state'&&change.type==='state'&&!tail.change.restart&&!change.restart){
   tail.change={...change,takeover:tail.change.takeover||change.takeover};
  }else if(sceneWrites.length<24)sceneWrites.push({rt,path,scope:sceneScope,valid,change});
  void flushSceneWrites();
 }
 function sceneId(kind,remote){
  if(remote)return remote.id;
  const id=uuid();sceneView={id,kind};localSceneTask=current.id;return id;
 }
 function announceScene(kind,id,state){sceneEvent({type:'open',kind,id,state});}
 function syncPane(id){return (state,{takeover=false,restart=false}={})=>{
  if(sceneView?.id===id)sceneEvent({type:'state',id,state,takeover,restart});
 };}
 const stillScene=(scene,kind=scene?.kind)=>!scene||liveSceneAllowed()&&epoch===scene.epoch&&current.id===scene.page&&
  (roomMeta?.pageRev??0)===scene.turn&&sceneRaw?.id===scene.id&&sceneRaw?.kind===kind;
 function closeSynced(el){
  if(!el.open)return;
  sceneClosed.add(el);el.close();
 }
 function sharedDialogClosed(el,kind){
  if(sceneClosed.delete(el))return;
  if(el.open)return;
  if(sceneView?.kind===kind&&localSceneTask===current.id){
   sceneEvent({type:'close',id:sceneView.id});
   sceneView=null;
  }
 }
 function knownSceneActor(scene){
  const p=roomMembers[scene.member];
  return p?.role==='teacher'||p?.role==='student'&&memberSlots.has(p.seat);
 }
 // Snapshot replay never dispatches a click, submits an answer or joins a room.
 // Deal with async imports in one queue so a late module cannot reopen a closed view.
 async function followScene(){
  if(scenePending||!liveSceneAllowed()||!net)return;
  const scene=readLessonScene(sceneRaw,getSceneScope());
  if(!scene||scene.rev<=sceneRev||!knownSceneActor(scene))return;
  if(scene.kind==='race'&&scene.driver!==sceneClient&&[sceneInFlight,...sceneWrites].some(event=>
   event?.change.type==='state'&&event.change.takeover&&event.change.id===scene.id&&event.valid()))return;
  // A race driver's action may be acknowledged after an in-flight frame
  // from the previous driver temporarily applied on this same device.
  if(scene.client===sceneClient){
   if(scene.kind==='race'&&scene.driver===sceneClient&&sceneView?.id===scene.id&&activity.open)
    activityController?.applySync?.(scene.state,{own:true});
   sceneRev=scene.rev;return;
  }
  if([...document.querySelectorAll('dialog[open]')].some(d=>d!==activity&&d!==reference&&!(d===dialog&&sceneView?.kind==='help')&&!activity.contains(d)))return;
  scenePending=true;
  try{
   const was=sceneView, matching=was?.id===scene.id&&was.kind===scene.kind;
   if(!matching){
    celebration.cancel();
    closeSynced(reference);closeSynced(activity);
    if(was?.kind==='help')closeSynced(dialog);
    sceneView={id:scene.id,kind:scene.kind};localSceneTask=current.id;
    if(scene.kind==='theory')await openTheory(false,scene);
    else if(scene.kind==='quest')await quest(scene);
    else if(scene.kind==='race')drive(scene);
    else if(scene.kind==='formulas')formulas(scene);
    else if(scene.kind==='help')help(scene);
   }
   if(!stillScene(scene))return;
   if(scene.kind!=='sheet'&&scene.kind!=='help'&&(!activity.open||!activityController))return;
   if(scene.kind==='help'){if(scene.state)helpController?.(scene.state);}
   else if(scene.state)activityController?.applySync?.(scene.state,{own:scene.driver===sceneClient});
   if(scene.sheet){
    const pane=scene.sheet.pane;
    if((pane==='ink'||pane==='work')&&document.body.dataset.focus!==pane)resizePane(pane);
    if(Number.isInteger(scene.sheet.claim))claimController?.(scene.sheet.claim);
   }
   if(scene.reference){
    if(!reference.open)await openReference(scene.kind==='theory'?activity.querySelector('[data-theory="reference"]'):refButton,scene);
    if(!reference.open)return;
    if(scene.reference.state)referenceController?.applySync?.(scene.reference.state);
   }else closeSynced(reference);
   sceneRev=scene.rev;
  }finally{
   scenePending=false;
   const next=readLessonScene(sceneRaw,getSceneScope());
   if(next?.rev>scene.rev)queueMicrotask(()=>void followScene());
  }
 }
 document.addEventListener('close',()=>queueMicrotask(()=>void followScene()),true);
 activity.className='oge-activity';activityHost.className='oge-activity-host';
 activity.append(activityHost);document.body.append(activity);
 function closeActivity(){if(activity.open)activity.close();}
 function disposeActivity(){
  activityController?.destroy();activityController=null;activityHost.replaceChildren();
 }
 activity.addEventListener('close',()=>{
  sharedDialogClosed(activity,activity.dataset.kind);
  if(activity.open)return;
  celebration.cancel();
  disposeActivity();
  if(activityReturn?.isConnected)activityReturn.focus({preventScroll:true});
  activityReturn=null;
 });
 function startActivity(kind,title,trigger,setup,remote){
  if(activity.open)return;
  celebration.cancel();
  disposeActivity();
  activityReturn=trigger;
  activity.dataset.kind=kind;
  activity.setAttribute('aria-label',title);
  activity.showModal();
  const id=sceneId(kind,remote);
  try{
   activityController=setup(syncPane(id));
   if(!remote)announceScene(kind,id,activityController?.getSync?.());
  }catch(error){
   closeActivity();notify('Не удалось открыть «'+title+'».');console.error(error);
  }
 }
 const theoryButton=create('button','Теория');
 theoryButton.id='ogeTheory';theoryButton.type='button';
 theoryButton.setAttribute('aria-haspopup','dialog');
 const sheetSound=create('button','♪');
 sheetSound.id='ogeSheetSound';sheetSound.type='button';
 sheetSound.setAttribute('aria-label','Звуки урока');sheetSound.setAttribute('aria-pressed',String(ogeEffectsEnabled()));
 sheetSound.title='Звуки урока';
 const sheetTop=$('.oge-sheet-top');
 const surpriseButton=create('button','✦');
 surpriseButton.id='ogeSurprise';surpriseButton.type='button';
 surpriseButton.setAttribute('aria-label','Сюрпризы: выключены');
 surpriseButton.setAttribute('aria-haspopup','dialog');surpriseButton.title='Сюрпризы: выключены';
 let sheetSurprise,sheetSurpriseLoading=false,sheetSurpriseRetry=0;
 async function openSurprise(){
  if(sheetSurpriseLoading)return;
  sheetSurpriseLoading=true;surpriseButton.setAttribute('aria-busy','true');
  try{
   const src='./oge-lesson-surprise.js?v=polish-1'+(sheetSurpriseRetry?'&retry='+sheetSurpriseRetry:'');
   const {createLessonSurprise}=await import(src).catch(error=>{sheetSurpriseRetry++;throw error;});
   if(document.querySelector('dialog[open]'))return;
   sheetSurprise=createLessonSurprise({host:document.body,trigger:surpriseButton});
   surpriseButton.removeEventListener('click',openSurprise);
   sheetSurprise.open();
  }catch{notify('Настройки сюрпризов не открылись. Попробуйте ещё раз.');}
  finally{sheetSurpriseLoading=false;surpriseButton.removeAttribute('aria-busy');}
 }
 surpriseButton.addEventListener('click',openSurprise);
 const compactLessonHeader=matchMedia('(max-height:365px) and (orientation:landscape)');
 function placeLessonTools(){
  const activeControl=document.activeElement;
  if(compactLessonHeader.matches)questButton.before(theoryButton,sheetSound,surpriseButton,refButton);
  else sheetTop.append(theoryButton,sheetSound,surpriseButton,refButton);
  if([theoryButton,sheetSound,surpriseButton,refButton].includes(activeControl))activeControl.focus({preventScroll:true});
 }
 const refButton=create('button');
 refButton.id='ogeReference';refButton.type='button';
 refButton.setAttribute('aria-label','Материалы');refButton.setAttribute('aria-haspopup','dialog');
 refButton.title='Справочные материалы';
 const refIcon=create('span','ⓘ'),refLabel=create('span','Материалы');
 refIcon.className='or-ref-icon';refIcon.setAttribute('aria-hidden','true');
 refLabel.className='or-ref-label';
 refButton.append(refIcon,refLabel);
 refButton.onclick=()=>void openReference(refButton);
 placeLessonTools();compactLessonHeader.addEventListener('change',placeLessonTools);
 const Audio=window.AudioContext||window.webkitAudioContext;
 let sheetAudio,sheetVolume,sheetUnlock,pendingSheetCue;
 const sheetCues={tap:[460],turn:[470,620],good:[520,660,784],bad:[370,294],surprise:[680,390]};
 function cueSheet(name){
  if(!ogeEffectsEnabled()||document.hidden)return;
  if(sheetAudio?.state!=='running'){if(sheetUnlock)pendingSheetCue=name;return;}
  const context=sheetAudio,begin=context.currentTime;
  sheetCues[name].forEach((frequency,i)=>{
   const at=begin+i*.073,osc=context.createOscillator(),gain=context.createGain();
   osc.type='sine';osc.frequency.value=frequency;
   gain.gain.setValueAtTime(.001,at);gain.gain.exponentialRampToValueAtTime(.18,at+.012);
   gain.gain.exponentialRampToValueAtTime(.001,at+.095);
   osc.connect(gain);gain.connect(sheetVolume);osc.onended=()=>{osc.disconnect();gain.disconnect();};
   osc.start(at);osc.stop(at+.1);
  });
 }
 function sheetSoundState(){
  sheetSound.setAttribute('aria-pressed',String(!!Audio&&ogeEffectsEnabled()));
  if(sheetVolume)sheetVolume.gain.value=document.hidden||!ogeEffectsEnabled()?0:.24;
  if(document.hidden||!ogeEffectsEnabled())pendingSheetCue=undefined;
 }
 watchOgeEffects(sheetSoundState);
 sheetSoundState();
 if(!Audio){sheetSound.disabled=true;sheetSound.title='Звук недоступен в этом браузере';}
 function unlockSheet(e){
  if(!Audio||!ogeEffectsEnabled()||!isAudioGesture(e)||sheetUnlock)return;
  try{
   if(!sheetAudio){sheetAudio=new Audio();sheetVolume=sheetAudio.createGain();sheetVolume.connect(sheetAudio.destination);sheetSoundState();}
   const context=sheetAudio;
   if(context.state!=='running')sheetUnlock=context.resume().then(()=>{
    if(sheetAudio!==context)return;
    const cue=pendingSheetCue;
    sheetUnlock=pendingSheetCue=undefined;
    if(cue)cueSheet(cue);
   }).catch(()=>{if(sheetAudio===context)sheetUnlock=pendingSheetCue=undefined;});
  }catch{sheetUnlock=pendingSheetCue=undefined;}
 }
 sheetSound.onclick=e=>{
  if(!Audio)return;
  setOgeEffects(!ogeEffectsEnabled());
  if(ogeEffectsEnabled()){unlockSheet(e);cueSheet('turn');}
 };
 for(const gesture of audioGestures)document.addEventListener(gesture,e=>{
  if(e.target?.closest?.('#ogeSheetSound,.oge-activity:is([data-kind="race"],[data-kind="quest"])'))return;
  if(e.target?.closest?.('#ogeApp,#boardToolbar,#ogeDialog,#lessonModal,#sessionPanel,.oge-activity'))unlockSheet(e);
 },true);
 document.addEventListener('click',e=>{
  const control=e.target?.closest?.('button,summary');
  if(!e.isTrusted||!control||control.disabled||control===sheetSound||control.id==='ogeCheck'||
    control.matches('#ogePrev,#ogeNext,#ogeVariant')||control.closest('.oge-activity:is([data-kind="race"],[data-kind="quest"])'))return;
  if(control.closest('#ogeApp,#boardToolbar,#ogeDialog,#lessonModal,#sessionPanel,.oge-activity'))
   cueSheet(control.matches('#ogeTheory,[data-theory="next"],[data-theory="prev"]')?'turn':'tap');
 },true);
 document.addEventListener('visibilitychange',sheetSoundState);
 addEventListener('pagehide',()=>{
  sheetSurprise?.cancel();
  if(sheetAudio&&sheetAudio.state!=='closed')void sheetAudio.close().catch(()=>{});
  sheetAudio=sheetVolume=sheetUnlock=pendingSheetCue=undefined;
 });
 const theorySeenKey=prefix+':theory-intro-v1';
 const styleIsReady=()=>getComputedStyle(document.body).getPropertyValue('--oge-polish-layout-ready').trim()==='1';
 // A cached worksheet can carry the old stylesheet beside a new module.
 // Fetch the coordinated CSS without changing any public worksheet link.
 const lessonStyle=styleIsReady()?Promise.resolve(true):new Promise(resolve=>{
  const link=create('link');link.rel='stylesheet';
  link.href=new URL('./oge-geometry-guide.css?v=polish-1',import.meta.url).href;
  const finish=()=>{
   clearTimeout(timer);
   const ready=styleIsReady();
   if(ready){
    const path=new URL(link.href).pathname;
    for(const old of document.querySelectorAll('link[rel="stylesheet"][href]'))
     if(old!==link&&new URL(old.href).pathname===path)old.disabled=true;
    inkStyleFallback?.remove();
   }
   resolve(ready);
  };
  const timer=setTimeout(finish,4200);
  link.addEventListener('load',finish,{once:true});link.addEventListener('error',finish,{once:true});
  document.head.append(link);
 });
 // Independent modal: closing reference must leave a live theory slide or
 // worksheet unchanged, including the input, ink and scroll positions.
 const reference=create('dialog');
 reference.className='oge-reference';
 reference.setAttribute('aria-label','Справочные материалы');
 document.body.append(reference);
 let referenceBusy=false,referenceReturn,referenceRetry=0;
 const refCssReady=()=>getComputedStyle(document.body).getPropertyValue('--oge-polish-layout-ready').trim()==='1';
 async function loadReferenceStyle(){
  // Don't race the matching import of this stylesheet. Some browsers defer
  // applying a newly loaded sheet until earlier styles have finished loading.
  if(refCssReady()||await lessonStyle||refCssReady())return;
  return new Promise((resolve,reject)=>{
   const link=create('link');link.rel='stylesheet';
   link.href=new URL('./oge-reference.css?v=polish-1',import.meta.url).href;
   const finish=()=>{
    clearTimeout(timer);
    if(refCssReady())resolve();
    else{link.remove();reject(new Error('Нет стилей справки'));}
   };
   const timer=setTimeout(finish,4200);
   link.addEventListener('load',finish,{once:true});link.addEventListener('error',finish,{once:true});
   document.head.append(link);
  });
 }
 reference.addEventListener('close',()=>{
  const quietly=sceneClosed.delete(reference);
  if(reference.open)return;
  if(!quietly)sceneEvent({type:'reference',id:sceneView?.id??uuid(),value:null});
  referenceController?.destroy?.();referenceController=null;
  reference.replaceChildren();
  if(referenceReturn?.isConnected)referenceReturn.focus({preventScroll:true});
  referenceReturn=null;
 });
 async function openReference(trigger,remote){
  if(!trigger?.isConnected)return;
  const origin=trigger.closest('dialog');
  const canOpen=()=>trigger.isConnected&&!reference.open&&
   (origin?origin===activity&&origin.open&&origin.dataset.kind==='theory':
    !document.querySelector('dialog[open]'));
  if(referenceBusy||!canOpen())return;
  referenceBusy=true;trigger.setAttribute('aria-busy','true');
  try{
   const src='./oge-reference.js?'+new URLSearchParams({v:'polish-1',...(referenceRetry?{retry:String(referenceRetry)}:{})});
   const [{createGeometryReference}]=await Promise.all([import(src),loadReferenceStyle()]);
   if(!canOpen()||!stillScene(remote)||remote&&!sceneRaw?.reference)return;
   referenceReturn=trigger;
   reference.showModal();
   const id=sceneView?.id??uuid();
   if(!sceneView){sceneView={id,kind:'sheet'};localSceneTask=current.id;}
   referenceController=createGeometryReference({host:reference,renderMath:rich,onClose:()=>reference.close(),
    onSync:state=>sceneEvent({type:'reference',id,value:{state}})});
   if(!remote)sceneEvent({type:'reference',id,value:{state:referenceController?.getSync?.()}});
  }catch(error){
   referenceRetry++;
   console.error(error);
   if(reference.open||canOpen()){
    if(!reference.open){referenceReturn=trigger;reference.showModal();}
    const message=create('p','Справка не загрузилась. Закройте окно и попробуйте ещё раз.');
    const close=create('button','Закрыть');close.type='button';close.onclick=()=>reference.close();
    const box=create('div');box.className='oge-dialog-body';box.append(message,close);
    reference.replaceChildren(box);close.focus({preventScroll:true});
   }
  }finally{referenceBusy=false;trigger.removeAttribute('aria-busy');}
 }
 function mountTheoryInk({root,stage,main:content,article,figure,footer,getPage}){
  const joinedAtMount=joined(),roomEpoch=epoch,actor=member,live=joinedAtMount&&collaborative();
  const stream=live?remote:local,author=live?actor:'solo';
  const surface=(view,page=getPage())=>['theory',config.exam,page,view].join('__');
  const writeSurface=()=>surface(live?(teacher()?'shared':author):'solo');
  const sameSession=()=>joined()===joinedAtMount&&(!joinedAtMount||epoch===roomEpoch&&member===actor&&(!live||remote===stream));
  const canWrite=()=>sameSession()&&(!joinedAtMount||canWriteSheet());
  const canErase=r=>canWrite()&&r.scope===(live?roomEpoch:'solo')&&(
   r.surface===writeSurface()&&r.author===author||
   live&&teacher()&&!!pupilOnBoard()&&r.author===pupilOnBoard()&&r.surface===surface(r.author));
  const readableSurfaces=()=>live?['shared',...roomPupilIds()].map(id=>surface(id)):[writeSurface()];
  const svg=document.createElementNS(svgNS,'svg');svg.id='ogeTheoryInk';
  svg.setAttribute('aria-label','Пометки на странице теории');svg.setAttribute('focusable','false');stage.append(svg);
  const layer=createSvgInkLayer({svg});
  const group=create('div');group.id='ogeTheoryInkTools';group.className='th-ink-tools';group.hidden=true;
  group.setAttribute('role','group');group.setAttribute('aria-label','Рисование на странице теории');
  const status=create('p');status.className='th-ink-status';status.setAttribute('role','status');group.append(status);
  function control(key,text,label){
   const el=create('button',text);el.type='button';el.dataset.theoryInk=key;
   el.title=label;el.setAttribute('aria-label',label);return el;
  }
  const toggle=control('tools','✎','Пометки в теории');
  toggle.setAttribute('aria-controls',group.id);toggle.setAttribute('aria-expanded','false');
  const modes=[['cursor','↖','Читать без рисования'],['pen','✎','Карандаш в теории'],['eraser','⌫','Ластик в теории']]
    .map(args=>control(...args));
  const undo=control('undo','↶','Отменить мой последний штрих в теории');
  const clear=control('clear','⌧','Стереть всё на текущей странице теории');
  const color=create('input');color.type='color';color.value=brush;color.title='Цвет карандаша';
  color.setAttribute('aria-label',color.title);color.dataset.theoryInk='color';
  const width=create('input');width.type='range';width.min='2';width.max='14';width.value=String(thickness);
  width.title='Толщина линии';width.setAttribute('aria-label',width.title);width.dataset.theoryInk='width';
  group.append(...modes,undo,clear,color,width);footer.insertBefore(toggle,footer.lastElementChild);
  footer.append(group);
  let frame=theoryLayout(),toolMode='cursor',targets=new Map(),disabled=false,shownPage=getPage(),viewVersion=0;
  function theoryLayout(){
   const p=stage.getBoundingClientRect(),frames={page:unit},diagram=figure.querySelector('svg[role=img]');
   const bounds=()=>diagram.getBoundingClientRect();
   const image=diagram?{getBoundingClientRect(){
    const r=bounds(),v=diagram.viewBox.baseVal;
    if(!r.width||!r.height||!v.width||!v.height)return r;
    const k=Math.min(r.width/v.width,r.height/v.height),w=v.width*k,h=v.height*k;
    return {left:r.left+(r.width-w)/2,top:r.top+(r.height-h)/2,width:w,height:h};
   }}:null;
   for(const [key,el] of Object.entries({text:article,figure:image,right:figure})){
    const r=box(el,p);if(r)frames[key]=r;
   }
   return frames;
  }
  function apply(r,flags){
   if(disabled||!sameSession()||r.scope!==(live?roomEpoch:'solo')||!readableSurfaces().includes(r.surface))return;
   const points=r.deleted?[]:project(r,'page',frame);
   layer.apply({...r,points,surface:'theory'},flags);
  }
  function refresh(){
   if(disabled)return;
   if(shownPage!==getPage()){shownPage=getPage();viewVersion++;status.textContent='';}
   frame=theoryLayout();
   layer.clear();layer.setSurface('theory');
   if(stream&&sameSession())for(const key of readableSurfaces())for(const r of stream.getRecords(key))apply(r,{history:true});
   const allowed=canWrite();
   toggle.hidden=!allowed;
   if(!allowed&&toolMode!=='cursor')setPalette(false);
  }
  async function erase(r,wait=false){
   if(!r||!canErase(r))return false;
   if(!live||!teacher()&&!wait){stream.erase(r.id);return true;}
   if(!net)throw Error('offline');
   const version=viewVersion,allowed=()=>!disabled&&viewVersion===version&&canErase(r);
   const id=[r.scope,r.surface,r.id].join('/');
   if(moderating.has(id))return moderating.get(id);
   const pending=stream.eraseConfirmed(r,allowed).finally(()=>moderating.delete(id));
   moderating.set(id,pending);
   return pending;
  }
  const theoryProxy={
   startStroke(key,options,point){
    frame=theoryLayout();
    return stream.startStroke(key,{...options,meta:{worksheet:frame}},point);
   },
   append:(id,points)=>stream.append(id,points),finish:id=>stream.finish(id),flush:()=>stream.flush(),
   getRecords(){
    const keys=live&&teacher()&&pupilOnBoard()?[writeSurface(),surface(pupilOnBoard())]:[writeSurface()];
    const candidates=keys.flatMap(key=>stream.getRecords(key)).filter(canErase);
    targets=new Map(candidates.map(r=>[r.id,r]));
    const hitFrame=theoryLayout();
    return candidates.map(r=>({...r,points:project(r,'page',hitFrame)})).filter(r=>r.points.length);
   },
   erase(id){
    const fail=()=>{if(!disabled)status.textContent=live&&!net?'Нет связи. Пометка не стёрта.':'Не удалось стереть пометку.';};
    void erase(targets.get(id)).then(ok=>{if(!ok)fail();},fail);
   }
  };
  const pointer=lesson.createInkPointerController({
   svg,stream:theoryProxy,getSurface:writeSurface,getAuthor:()=>author,keyboardTarget:root,
   canDraw:()=>!disabled&&canWrite(),canErase,color:brush,width:thickness
  });
  function inkTool(mode){
   toolMode=mode;pointer.setTool(mode);
   for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.theoryInk===mode));
  }
  function setPalette(open){
   group.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
   inkTool(open?'pen':'cursor');
  }
  toggle.onclick=()=>setPalette(group.hidden);
  for(const button of modes)button.onclick=()=>inkTool(button.dataset.theoryInk);
  undo.onclick=()=>pointer.undo();
  clear.onclick=async()=>{
   if(!canWrite()||clear.disabled)return;
   pointer.flush();
   const version=viewVersion,items=theoryProxy.getRecords();
   if(!items.length){status.textContent='На этой странице нет пометок.';return;}
   clear.disabled=true;let timer;
   try{
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),6500);});
    const result=await Promise.race([Promise.allSettled(items.map(r=>erase(targets.get(r.id),true))),timeout]);
    if(disabled||!sameSession()||viewVersion!==version)return;
    status.textContent=!result?'Удаление ещё не подтверждено.':result.every(x=>x.status==='fulfilled'&&x.value)?
     'Пометки удалены.':'Не все пометки удалось удалить.';
   }finally{clearTimeout(timer);clear.disabled=false;}
  };
  color.oninput=()=>pointer.setColor(color.value);
  width.oninput=()=>pointer.setWidth(width.valueAsNumber);
  const escape=e=>{
   if(e.key==='Escape'&&!group.hidden){e.preventDefault();e.stopPropagation();setPalette(false);toggle.focus({preventScroll:true});}
  };
  root.addEventListener('keydown',escape);
  content.addEventListener('scroll',refresh,{passive:true});
  const observer=new ResizeObserver(()=>{pointer.flush();refresh();});
  for(const el of [stage,article,figure])observer.observe(el);
  setPalette(false);refresh();
  const api={apply,refresh,flush:()=>pointer.flush(),destroy(){
   if(disabled)return;
   pointer.dispose();disabled=true;observer.disconnect();
   root.removeEventListener('keydown',escape);content.removeEventListener('scroll',refresh);layer.dispose();
   if(theoryInk===api)theoryInk=null;
  }};
  theoryInk=api;
  return api;
 }
 let theoryLoading=false,theoryRetry=0;
 async function openTheory(automatic=false,remote){
  if(theoryLoading||document.querySelector('dialog[open]'))return;
  theoryLoading=true;theoryButton.setAttribute('aria-busy','true');
  try{
   if(!(await lessonStyle)&&!styleIsReady()){if(!automatic)notify('Теория не открылась. Обновите страницу.');return;}
   const src='./oge-theory.js?'+new URLSearchParams({v:'polish-1',...(theoryRetry?{retry:String(theoryRetry)}:{})});
   const {createGeometryTheory}=await import(src).catch(error=>{theoryRetry++;throw error;});
   // A slow first load must not interrupt a lesson or steal focus from work.
   if(document.querySelector('dialog[open]')||!stillScene(remote)||automatic&&(joined()||document.activeElement!==document.body))return;
   startActivity('theory','Теория перед задачами',theoryButton,onSync=>createGeometryTheory({
    host:activityHost,exam:config.exam,groups,renderMath:rich,onSync,onClose:closeActivity,onReference:openReference,mountInk:mountTheoryInk,
    onPractice:()=>{save(theorySeenKey,true);closeActivity();}
   }),remote);
  }catch(error){if(!automatic)notify('Теория не открылась. Попробуйте ещё раз.');console.error(error);}
  finally{theoryLoading=false;theoryButton.removeAttribute('aria-busy');}
 }
 theoryButton.onclick=()=>void openTheory();
 function formulas(remote){
  if(remote?.v!==1)remote=null;
  startActivity('formulas','Формулы',$('#ogeFormulas'),onSync=>{
   const close=create('button','×');
   close.className='oge-activity-close';close.type='button';
   close.setAttribute('aria-label','Закрыть формулы');close.onclick=closeActivity;
   const panel=create('div');panel.className='oge-formula-host';activityHost.append(close,panel);
   const match=createFormulaMatch({host:panel,task:config.exam,renderMath:rich,onSync,onCorrect:signalCelebration});
   close.focus({preventScroll:true});
   return match;
  },remote);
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
  const src='./oge-quest.js?v=polish-1'+(questRetry?'&retry='+questRetry:'');
  try{return await import(src);}
  catch(error){questRetry++;throw error;}
 }
 async function loadLab(){
  // A failed dynamic import can stay cached for the rest of the lesson.
  // Only an explicit retry after a load error needs a fresh module URL.
  const src='./oge-geometry-lab.js?v=polish-1'+(labRetry?'&retry='+labRetry:'');
  try{return (await import(src)).createGeometryLab;}
  catch(error){labRetry++;throw error;}
 }
 async function quest(remote){
  if(questLoading||document.querySelector('dialog[open]'))return;
  const start=current,group=groups.get(start.prototypeId);
  questLoading=true;questButton.setAttribute('aria-busy','true');
  try{
   const [{createGeometryQuest},claims]=await Promise.all([
    loadQuest(),
    config.exam===19?import('./oge-quest-claims.js').catch(()=>null):null
   ]);
   if(document.querySelector('dialog[open]')||!stillScene(remote))return;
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
   startActivity('quest','Геометрический квест',questButton,onSync=>createGeometryQuest({
    host:activityHost,exam:config.exam,questions,postcard,onSync,onCorrect:signalCelebration,
    resolveQuestion:id=>byId.has(id)?prepare(byId.get(id)):undefined,
    topicAvailable:topicCount>=3,linkedRoute:!!linkedQuest,linkedRouteUnavailable,
    topicLabel:config.exam===19?'По формату листа':'По теме листа',
    shareRoute:ids=>createQuestRouteLink(location.href,ids,config.exam),
    loadLab,renderQuestion:renderFuelQuestion,renderMath:rich,
    checkAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers,config.exam===19),
    onClose:closeActivity
   }),remote);
  }catch(error){questError.textContent=questLoadError;console.error(error);}
  finally{questLoading=false;questButton.removeAttribute('aria-busy');}
 }
 questButton.onclick=()=>void quest();
 function drive(remote){
  if(remote?.v!==1)remote=null;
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
  startActivity('race','Георалли',$('#ogeDrive'),onSync=>createFuelRace({
   host:activityHost,getQuestion:index=>route[index],onRestart:makeRoute,onCorrect:signalCelebration,
   onSync:liveSceneAllowed()?onSync:undefined,getRoute:()=>route.map(t=>t.id),
   applyRoute:ids=>{
    if(!Array.isArray(ids)||ids.length!==3||new Set(ids).size!==3||!ids.every(id=>byId.has(id)))return false;
    route=ids.map(id=>byId.get(id));return true;
   },
   renderQuestion:renderFuelQuestion,
   isAnswerFormatValid:raw=>!!keyAnswer(raw,config.exam===19),
   checkAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers,config.exam===19),
   onClose:closeActivity,theme:config.theme,exam:config.exam
  }),remote);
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
  pointer?.flush();
  const records=mode==='notes'?active().getRecords():[], ret=[];
  const participants=Object.entries(roomMembers).filter(([id,m])=>okId(id)&&m?.role==='student'&&memberSlots.has(m.seat))
    .sort((a,b)=>a[1].seat.localeCompare(b[1].seat)||(a[1].joinedAt||0)-(b[1].joinedAt||0));
  for(const task of all){
   const typed=mode==='notes'&&typeof drafts[task.id]==='string'?drafts[task.id].trim():'';
   const recordsFor=view=>zones.flatMap(zone=>records
     .filter(r=>!r.deleted&&r.surface===prefixSurface(task.id,zone,view))
     .map(r=>({...r,zone})));
   const common=joined()?recordsFor('shared'):[];
   let count=0;
   if(teacher()&&mode==='notes'){
    for(const [id,p] of participants){
     const mine=recordsFor(id);
     if(!mine.length)continue;
     ret.push({task,view:p.seat,ink:[...mine,...common],typed:count?'':typed,hasInk:true});
     count++;
    }
   }
   if(!count){
    const ink=teacher()?common:[...recordsFor(joined()?panelKey():'solo'),...common];
    ret.push({task,ink,typed,hasInk:!!(ink.length||typed)});
   }
  }
  return ret;
 }
 function capture(page,{includeInk}){
  const css='p{white-space:pre-line;margin:.45em 0} h1{font-size:29px;margin:0 0 15px}';
  const p=create('div');p.style.cssText='position:relative;width:1150px;height:790px;background:#fffbf2;color:#272723;font:21px/1.35 Arial,sans-serif;padding:38px;box-sizing:border-box';
  p.append(create('h1',config.title+' · '+page.task.sourceId+(page.view?' · '+page.view:'')));
  const text=create('p'),claims=[];
  if(config.exam===19){
   const lines=page.task.statement.split(/\n(?=\s*[123][).])/);
   rich(text,lines.shift());
   for(const line of lines){
    const item=create('span');item.style.display='block';rich(item,line);text.append(item);claims.push(item);
   }
  }else rich(text,page.task.statement);
  p.append(text);
  const panels=create('div');panels.style.cssText='display:flex;gap:20px;margin-top:18px';p.append(panels);
  const refs={text};
  for(const zone of ['figure','pad']){
   const box=create('div');box.style.cssText='position:relative;width:49%;height:377px;background-color:#fffdf6;border:1px solid #ddd7c8;overflow:hidden';
   refs[zone]=box;
   if(zone==='figure'&&config.exam!==19){
    const f=diagram(page.task.svg,'pdf');
    if(f){
      const v=f.viewBox.baseVal,ratio=v.height?v.width/v.height:1.6667,w=Math.min(520,360*ratio),h=w/ratio;
      const frame=create('div');frame.style.cssText='position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:'+w+'px;height:'+h+'px';
      f.style.cssText='width:100%;height:100%';frame.append(f);box.append(frame);refs.figure=frame;
    }
   }else box.style.backgroundImage='radial-gradient(#d3cdc0 1px, transparent 1px)';
   box.style.backgroundSize='16px 16px';panels.append(box);
  }
  if(includeInk&&page.typed)caption(p,'Записанный ответ: '+page.typed);
  if(includeInk&&page.ink.length){
   // Measure the export's own 1150×790 layout, never navigate a shared lesson.
   const host=create('div');
   host.style.cssText='position:fixed;inset:0;visibility:hidden;pointer-events:none;overflow:hidden';
   host.attachShadow({mode:'closed'}).append(create('style',css),p);
   document.body.append(host);
   try{
    const rect=p.getBoundingClientRect();
    const out={page:unit,left:[0,0,500,1000],right:[500,0,500,1000]};
    for(const [key,el] of Object.entries(refs))out[key]=box(el,rect);
    claims.forEach((c,i)=>out['claim'+(i+1)]=box(c,rect));
    p.append(imageStroke(page.ink.map(r=>({...r,points:project(r,r.zone,out)}))));
   }finally{host.remove();}
  }
  return captureWorksheetJpeg({node:p,width:1150,height:790,scale:1.35,quality:.88,background:'#fffbf2',css});
 }
 async function exportPdf(mode){
  if(!lesson.pdf.canExport(mode))return;
  if(lesson.pdf.busy){notify('PDF уже собирается.');return;}
  closeDialog();
  try{const b=await lesson.pdf.download(mode);notify(b?'PDF готов.':'На листах пока нет записей.');}
  catch{notify('Не удалось собрать PDF. Проверьте, что урок не сменился, и попробуйте ещё раз.');}
 }
 function closeDialog(){if(dialog.open)dialog.close();}
 dialog.addEventListener('close',()=>{sharedDialogClosed(dialog,'help');if(!dialog.open&&dialogFocus?.isConnected)dialogFocus.focus({preventScroll:true});});
 // New rooms use the current epoch's collaborative streams, never older
 // pupils' private streams. Observer mode cannot subscribe to peer ink.
 function connectRoomInk(){
  const streams=new Map(),listener=feed,connectedScope=scope,connectedMember=member,sharedMode=collaborative();let closed=false;
  function open(id,canWrite=false){
   if(closed)return null;
   if(streams.has(id))return streams.get(id);
   const stream=runtime.realtime.createDrawing({mode:'live-v2',
    path:id==='shared'?'slideSharedInk':(sharedMode?'slideCollaborativeInk/':'slidePupilInk/')+id,scope:connectedScope,
    ...(canWrite?{storage,storageKey:prefix+':ink:'+scope+':'+member+':'+id}:{}),
    onChange:listener,onError:()=>notify('Связь прервана. Записи пока хранятся на устройстве.')});
   streams.set(id,stream);return stream;
  }
  const shared=open('shared',teacher());
  const writer=teacher()?shared:role==='student'?open(member,true):null;
  return {
   members(list){
    if(teacher()){
     for(const [id,p] of Object.entries(list))if(okId(id)&&p?.role==='student'&&memberSlots.has(p.seat))open(id);
    }else if(sharedMode&&confirmedPupil()){
     const peerIds=roomPupilIds().filter(id=>id!==connectedMember);
     for(const id of peerIds)open(id);
     for(const [id,stream] of streams)if(id!=='shared'&&id!==connectedMember&&!peerIds.includes(id)){
      stream.dispose();streams.delete(id);
     }
    }
   },
   getRecords(surface){return Array.from(streams.values()).flatMap(s=>s.getRecords(surface));},
   startStroke:(...params)=>writer?.startStroke(...params),
   append:(...params)=>writer?.append(...params),finish:(...params)=>writer?.finish(...params),
   erase:(...params)=>writer?.erase(...params),flush:()=>writer?.flush(),
   async eraseConfirmed(record,mayErase=canEraseInk){
    const board=sec(),pupil=pupilOnBoard();
    const stillAllowed=()=>!closed&&net&&scope===connectedScope&&member===connectedMember&&sec()===board&&pupilOnBoard()===pupil&&
      (confirmedTeacher()||confirmedPupil())&&mayErase(record);
    if(!stillAllowed())return false;
    const owner=teacher()?(record.author===member?'shared':pupil):member;
    return !!owner&&!!(await streams.get(owner)?.eraseConfirmed?.(record.id,record.surface,stillAllowed));
   },
   dispose(){if(closed)return;closed=true;for(const s of streams.values())s.dispose();streams.clear();}
  };
 }
 function remoteDisconnect(){
  theoryInk?.flush();
  const stopped=unsubs;unsubs=[];for(const off of stopped)off();
  if(sceneView){closeSynced(reference);closeSynced(activity);if(sceneView.kind==='help')closeSynced(dialog);}
  stopCelebrationFeed();
  sceneRaw=null;sceneView=null;sceneRev=0;localSceneTask=null;sceneWrites.length=0;
  clearTimeout(draftTimer);draftTimer=null;stopDrafts?.();stopDrafts=null;roomDrafts={};draftView='';visibleDraft=null;
  const old=remote;remote=null;old?.dispose();
  const p=presence;presence=null;void p?.stop();
 }
 async function leave(){
  ++run;
  pointer?.flush();
  const was=role, oldMember=member, oldEpoch=epoch, rt=transport;
  if(collaborative()&&net&&canDriveWork())void rt.remove('epochs/'+oldEpoch+'/worksheetAnswers/'+oldMember).catch(()=>{});
  remoteDisconnect();room=null;roomMeta=null;role='';epoch='';seat='';member='';scope='';net=false;roomOwner='';seatOwners={};roomMembers={};profileKey='';solved=own;drafts=localDraft;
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
   role=as;member=id;seat=assigned;epoch=key;scope=key;roomOwner=live.owner;room={name};roomMeta=live;
   profileKey=profile&&as==='student'?prefix+':work:'+epoch+':'+profile:'';
   drafts=profileKey?read(profileKey+':drafts',{}):{};solved=profileKey?validSet(read(profileKey+':solved',[])):new Set();
   presence={async stop(){try{await disconnect.cancel();}catch{}try{await transport.update(path,{online:false});}catch{}}};
   remote=connectRoomInk();
   if(live.collab===1&&as!=='observer')unsubs.push(transport.subscribe('epochs/'+key+'/scene',snap=>{
    if(epoch!==key||member!==id)return;
    sceneRaw=snap.val();void followScene();
   }));
   unsubs.push(transport.subscribe('meta',snap=>{
    const v=snap.val();if(!joined())return;
    if(!check(v)||v.epoch!==epoch||v.owner!==roomOwner||v.collab!==roomMeta?.collab){void leave();notify('Учитель открыл другой урок. Подключитесь снова.');return;}
    if(roomMeta?.pageRev!==v.pageRev&&sceneView){closeSynced(reference);closeSynced(activity);if(sceneView.kind==='help')closeSynced(dialog);sceneView=null;}
    roomMeta=v;
    setTask(byId.get(v.id));
    void followScene();
   },()=>notify('Нет связи с листом урока.')));
   function refreshRoomMembers(){
    remote?.members(roomMembers);syncDraftsSubscription();
    if(collaborative()){syncInk();showWorksheetDraft();listenCelebrations();void followScene();}
   }
   unsubs.push(transport.subscribe('epochs/'+epoch+'/members',snap=>{
    roomMembers=snap.val()||{};refreshRoomMembers();lesson.ui.setMembers(roomMembers);
    const r=$('#ogeRoster');if(r&&net)r.textContent=Object.values(roomMembers).filter(x=>x?.online).length+' онлайн';
   }));
   function hasSeat(v){return role!=='student'||v?.epoch===epoch&&v[seat]===member;}
   function displaced(){void leave();notify('Ваше место перешло другому участнику. Войдите в урок снова.');}
   unsubs.push(transport.subscribe('seats',snap=>{
    const v=snap.val();if(v?.epoch!==epoch)return;
    if(!hasSeat(v)){displaced();return;}
    seatOwners=v;refreshRoomMembers();
    if(teacher()&&!collaborative())syncInk();
    syncPagingControls();
    input.disabled=$('#ogeCheck').disabled=!canWriteSheet();
    for(const c of document.querySelectorAll('[data-oge-choice]'))c.disabled=!canWriteSheet();
   }));
   if(live.collab===1&&as!=='observer'&&transport.subscribeServerClock)unsubs.push(transport.subscribeServerClock(snap=>{
    if(epoch===key&&member===id)serverClockOffset=Number(snap.val())||0;
   }));
   unsubs.push(transport.subscribeConnection(snap=>{
    if(!joined()||epoch!==key)return;
    net=snap.val()===true;lesson.ui.setStatus(net?'online':'offline');syncPagingControls();
    if(net)listenCelebrations();else stopCelebrationFeed();
    const badge=$('#ogeRoster');if(badge)badge.textContent=net?Object.values(roomMembers).filter(x=>x?.online).length+' онлайн':'Нет сети';
    if(net)void (async()=>{
     try{
      const latest=role==='student'?(await transport.get('seats')).val():null;
      if(epoch!==key||member!==id||!net)return;
      if(!hasSeat(latest)){displaced();return;}
      await disconnect.update({online:false});
      if(epoch===key&&member===id&&net){await transport.update(path,{online:true});void followScene();}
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
    const key=uuid();meta={active:true,epoch:key,owner:uuid(),id:current.id,collab:1,pageRev:0};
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
 let clearingWorksheet=false;
 async function clearWorksheet(){
  if(clearingWorksheet||activity.open||dialog.open||joined()&&!confirmedTeacher()&&!confirmedPupil())return;
  pointer.flush();
  const queue=editableInk();
  if(!queue.length){notify('На этом листе нет пометок для удаления.');return;}
  if(joined()&&!net){notify('Для удаления пометок восстановите связь.');return;}
  const page=current.id,pageRev=worksheetRevision(roomMeta),lessonEpoch=epoch,lessonRole=role,lessonMember=member,board=sec(),pupil=pupilOnBoard();
  const sameWorksheet=()=>current.id===page&&worksheetRevision(roomMeta)===pageRev&&epoch===lessonEpoch&&role===lessonRole&&member===lessonMember&&sec()===board&&pupilOnBoard()===pupil;
  clearingWorksheet=true;
  notify('Удаляем пометки на этом листе…');
  let timer,expired=false;
  const timeout=new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve(null);},6500);});
  const removeInGroups=async()=>{
   const outcomes=[];
   for(let i=0;i<queue.length&&!expired&&sameWorksheet();i+=12)
    outcomes.push(...await Promise.allSettled(queue.slice(i,i+12).map(r=>eraseInk(r,true))));
   return outcomes;
  };
  try{
   const removed=await Promise.race([removeInGroups(),timeout]);
   if(!sameWorksheet())return;
   if(!removed){notify('Удаление ещё не подтверждено. Проверьте связь.');return;}
   if(removed.every(r=>r.status==='fulfilled'&&r.value))notify('Пометки на текущем листе удалены.');
   else notify(removed.some(r=>r.status==='fulfilled'&&r.value)?'Часть пометок не удалось удалить.':
     net?'Не удалось удалить пометки. Попробуйте ещё раз.':'Для удаления пометок восстановите связь.');
  }finally{clearTimeout(timer);clearingWorksheet=false;}
 }
 const lesson=await createStandaloneLesson({
  realtime:{config:firebaseConfig,namespace:'sharedGuides',appId:config.appId,sessionId:'slideSessionV2'},
  data:{studentAuth:false},
  ui:{storageKey:prefix+':toolbar',studentLimit:null,color:brush,width:thickness,maskStudentCode:true,theme:config.theme,
   callbacks:{onTeacherCode:onTeacher,onStudentCode:onStudent,onNewLesson:()=>teacherVerified&&startTeacher(true),onRestoreLesson:()=>teacherVerified&&startTeacher(false),
    onDismiss:()=>{++run;},onLeave:()=>{teacherVerified=false;void leave();},
    onSwitchStudent:async()=>{await leave();lesson.ui.showStudentCode();},
    onTool:t=>{tool=t;pointer.setTool(t);},
    onColor:c=>{brush=c;pointer.setColor(c);},
    onWidth:w=>{thickness=w;pointer.setWidth(w);},
    onUndo:()=>{if(!activity.open&&!dialog.open)pointer.undo();},
    canClearOwn:()=>role==='student',onClear:clearWorksheet
   }},
  pdf:{getRole:()=>role,getSessionKey:()=>[epoch,member,seat].join(':'),getPages:snapshot,capture,
   filename:mode=>'ОГЭ-'+config.exam+'-'+(mode==='all'?'все-листы':'записи')+'.pdf',
   onProgress:(i,n)=>notify('Собираем PDF: '+i+' / '+n)}
 });
 pointer=lesson.createInkPointerController({
  svg:paper,stream:proxy,getSurface:()=>authorizedSurface(2),getAuthor,canDraw:canWriteSheet,canErase:canEraseInk,
  keyboardTarget:null,initialTool:tool,color:brush,width:thickness
 });
 for(const [id,fn] of Object.entries({
  ogePrev:()=>step(-1),ogeNext:()=>step(1),ogeVariant:variant,ogeHelp:help,ogeDrive:drive,ogeFormulas:formulas,ogePad:()=>{
   const pane=document.body.dataset.focus==='ink'?'work':'ink';resizePane(pane);
   sceneEvent({type:'sheet',id:sceneView?.id??uuid(),value:{pane}});
  },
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
 for(const b of document.querySelectorAll('[data-oge-seat]'))b.onclick=()=>{if(!teacher()||!memberSlots.has(b.dataset.ogeSeat))return;pointer.flush();seat=b.dataset.ogeSeat;roomUI();syncInk();};
 const select=$('#ogeIndex');
 for(const id of pages){
  const t=groups.get(id)[0],o=create('option',t.sourceId+' · '+t.prototypeLabel);o.value=id;select.append(o);
 }
 select.onchange=()=>void choose(groups.get(select.value)?.[0]);
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||document.querySelector('dialog[open]')||e.target?.closest?.('input,textarea,select,button,summary,[contenteditable=true]'))return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1);}
 });
 addEventListener('pagehide',()=>{closeSynced(reference);closeSynced(activity);disposeActivity();pointer.flush();if(joined())void leave();});
 roomUI();setTask(current,true);
 if(!new URLSearchParams(location.search).has('quest')&&!read(theorySeenKey,false))void openTheory(true);
 return lesson;
}

const mount=document.querySelector('#ogeData');
if(mount)try{await bootGeometryGuide(JSON.parse(mount.textContent));}
catch(error){console.error(error);document.querySelector('#ogeResult').textContent='Не удалось загрузить гайд. Обновите страницу.';}
