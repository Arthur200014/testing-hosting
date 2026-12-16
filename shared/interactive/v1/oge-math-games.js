import {practical} from './oge-math-games-practical.js';
import {algebra} from './oge-math-games-algebra.js';
import {special} from './oge-math-games-special.js';

export const games = {...practical,...algebra,...special};
const types={sort:'Сортировка',repair:'Найди ошибку',restore:'Собери решение',relay:'Эстафета шагов',match:'Соедини пары',route:'Маршрут на карте',hidden:'Что спрятано?',axis:'Построй на прямой'};
const verdicts=new Set(['ready','incomplete','wrong','correct','hint']);
const owns=(o,key)=>Object.hasOwn(o,key);
const list=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const obj=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>b[k]===v);
const format=(element,value,rich)=>{if(value)rich(element,value);return element;};
const make=(tag,cls,label)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(label!=null)el.textContent=label;return el;};
const btn=(action,label,cls='',id)=>{
 const b=make('button',cls,label);b.type='button';b.dataset.omgAct=action;if(id!=null)b.dataset.id=id;return b;
};
const pressed=(button,on)=>button.setAttribute('aria-pressed',String(on));
const group=(tag,cls,label)=>{const el=make(tag,cls);el.setAttribute('aria-label',label);return el;};
const ns='http://www.w3.org/2000/svg';
const svg=(tag,attrs={})=>{const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el;};
// A round is never synthesized using the answer to a different bank exercise.
export function orderMathGames(exam,tasks,anchor){
 const lookup=new Map(tasks.map(t=>[t.id,t]));
 const ordered=(games[exam]??[]).filter(r=>r.sourceIds.length&&r.sourceIds.every(id=>lookup.has(id)&&!lookup.get(id).ungraded));
 const rank=r=>r.sourceIds.includes(anchor.id)?0:r.sourceIds.some(id=>lookup.get(id).prototypeId===anchor.prototypeId)?1:2;
 return ordered.sort((a,b)=>rank(a)-rank(b));
}
const empty=(round,done=[])=>({round:round.id,placements:{},path:[],points:{},segments:[],diagnosed:false,marks:[],done,phase:'ready',source:false});
const markedRight=(r,state)=>!!r.diagnosis&&list([...state.marks].sort(),[...r.diagnosis.wrong].sort());
export function checkGame(round,state){
 if(round.diagnosis&&!state.diagnosed)return !state.marks.length?'incomplete':markedRight(round,state)?'identified':'wrong';
 if(round.mechanic==='route'){
  if(state.path.length<round.order.length)return 'incomplete';
  return list(state.path,round.order)?'correct':'wrong';
 }
 if(round.mechanic==='axis'){
  if(!Object.keys(state.points).length||!state.segments.length)return 'incomplete';
  return obj(state.points,round.axis.expected.points)&&list([...state.segments].sort(),[...round.axis.expected.segments].sort())?'correct':'wrong';
 }
 if(Object.keys(state.placements).length<round.items.length)return 'incomplete';
 return obj(state.placements,round.solutions)?'correct':'wrong';
}

export function createMathGames({exam,host,current,tasks,renderMath:rich,renderQuestion,renderDiagram,contexts,mountInk,onSync,onClose,cue,onCorrect}){
 const rounds=orderMathGames(exam,tasks,current),choices=new Map(rounds.map(r=>[r.id,r]));
 const bank=new Map(tasks.map(t=>[t.id,t]));
 if(!rounds.length)throw Error('Для этого задания нет проверенных игр');
 const fresh=(r,done)=>({...empty(r,done),source:exam<=5&&r.mechanic!=='route'});
 let s=fresh(rounds[0]),selection=null,drag=null,ink=null,visibleRound,observer=null,connectorFrame=0,dead=false;
 const round=()=>choices.get(s.round);
 const sheet=make('div','omg-shell');
 const root=make('section','omg');root.dataset.omg='';root.dataset.exam=String(exam);
 const head=make('header','omg-head'),heading=make('div','omg-heading');
 heading.append(make('p','omg-kicker','Тренажёр приёмов · ОГЭ №'+exam),make('h2','','Математические игры'));
 const meter=make('span','omg-meter');
 const close=btn('close','×','omg-close');close.setAttribute('aria-label','Закрыть игры');
 head.append(heading,meter,close);
 const tabs=group('nav','omg-tabs','Игровые раунды');
 const stage=make('div','omg-stage'), paper=group('main','omg-paper','Игровое поле');paper.tabIndex=0;
 const exercise=make('article','omg-exercise');
 const title=make('h3','omg-title');title.tabIndex=-1;
 const task=make('p','omg-question'),clue=make('p','omg-clue');
 const board=make('div','omg-board');
 const source=make('details','omg-source'),summary=make('summary','','Задание из банка'),material=make('div','omg-material');
 source.append(summary,material);
 exercise.append(title,task,clue,source,board);paper.append(exercise);stage.append(paper);
 const footer=make('footer','omg-footer');
 const feedback=make('div','omg-feedback');feedback.setAttribute('role','status');
 const actions=make('div','omg-actions');
 const reset=btn('reset','Сбросить','omg-reset'),hint=btn('hint','Подсказка','omg-hint');
 const check=btn('check','Проверить','omg-primary'),next=btn('next','Следующий раунд','omg-primary');
 actions.append(reset,hint,check,next);footer.append(feedback,actions);root.append(head,tabs,stage,footer);sheet.append(root);host.replaceChildren(sheet);
 const tabButtons=rounds.map((r,i)=>{
  const b=btn('round',types[r.mechanic]+' · '+(i+1),'omg-tab',r.id);tabs.append(b);return b;
 });
 const pointerFocus=()=>document.activeElement?.dataset?.omgAct?{
  act:document.activeElement.dataset.omgAct,id:document.activeElement.dataset.id
 }:null;
 function focusAction(action,id){
  const who=[...root.querySelectorAll('button[data-omg-act]')].find(x=>x.dataset.omgAct===action&&x.dataset.id===id&&!x.disabled&&!x.hidden);
  (who||title).focus({preventScroll:true});
 }
 function textTile(control,o){
  if(o.svg){
   const image=renderDiagram(o.svg,'omg-'+s.round+'-'+control.dataset.omgAct+'-'+o.id);
   if(image){image.setAttribute('aria-hidden','true');control.append(image);}
  }
  if(o.label)control.append(format(make('span','omg-tile-label'),o.label,rich));
  if(o.math)control.append(format(make('span','omg-tile-math'),'$'+o.math+'$',rich));
  if(!o.label&&o.svg)control.setAttribute('aria-label','График '+o.id);
  return control;
 }
 function mark(button,index){
  const tag=make('span','omg-link-mark',String(index+1));tag.setAttribute('aria-hidden','true');button.append(tag);
  button.dataset.link=String(index%6);
 }
 function tile(item,r,assigned=false){
  const b=textTile(btn('item',null,'omg-tile',item.id),item);
  pressed(b,selection===item.id);
  b.disabled=s.phase==='correct';
  if(!b.disabled&&r.mechanic!=='route')b.draggable=true;
  if(assigned)b.dataset.placed='true';
  return b;
 }
 function slot(target,r){
  const b=textTile(btn('target',null,'omg-target',target.id),target);
  b.disabled=s.phase==='correct';
  b.dataset.available=String(selection!=null);
  return b;
 }
 function drawLinks(){
  cancelAnimationFrame(connectorFrame);
  connectorFrame=requestAnimationFrame(()=>{
   const layer=board.querySelector('.omg-links');
   if(dead||!layer)return;
   const box=layer.getBoundingClientRect();layer.replaceChildren();
   if(box.width===0||box.height===0)return;
   layer.setAttribute('viewBox','0 0 '+box.width+' '+box.height);
   const from=[...board.querySelectorAll('[data-omg-act=item]')],to=[...board.querySelectorAll('[data-omg-act=target]')];
   from.forEach((item,i)=>{
    const dest=to.find(x=>x.dataset.id===s.placements[item.dataset.id]);
    if(!dest)return;
    const a=item.getBoundingClientRect(),b=dest.getBoundingClientRect();
    const x1=a.right-box.left,y1=a.top+a.height/2-box.top,x2=b.left-box.left,y2=b.top+b.height/2-box.top,mid=(x1+x2)/2;
    layer.append(svg('path',{d:'M'+x1+' '+y1+' C'+mid+' '+y1+' '+mid+' '+y2+' '+x2+' '+y2,'data-link':i%6}));
   });
  });
 }
 function renderBoard(r){
  board.replaceChildren();board.dataset.mechanic=r.mechanic;
  if(r.diagnosis&&!s.diagnosed){
   const lines=group('div','omg-diagnosis','Проверь строки чужого решения');
   lines.append(make('p','omg-diagnosis-title','Отметь все неверные строки. Затем проверь и исправь решение.'));
   r.diagnosis.options.forEach((item,i)=>{
    const b=textTile(btn('diagnose',null,'omg-diagnose',item.id),item);
    const number=make('span','omg-step-num',String(i+1));
    number.setAttribute('aria-hidden','true');b.prepend(number);
    pressed(b,s.marks.includes(item.id));lines.append(b);
   });
   board.append(lines);return;
  }
  if(r.mechanic==='axis'){
   const wrap=make('div','omg-axis'),grid=make('div','omg-axis-grid');
   const {ticks,segments}=r.axis;
   grid.style.gridTemplateColumns=Array.from({length:segments.length},(_,i)=>i===0?'minmax(44px,1fr)':'minmax(44px,auto) minmax(44px,1fr)').join(' ');
   for(const [i,segment] of segments.entries()){
    if(i>0){
     const t=ticks[i-1],kind=s.points[t.id]??'none', b=btn('point',null,'omg-axis-point',t.id);
     b.disabled=s.phase==='correct';b.dataset.point=kind;
     b.setAttribute('aria-label',(t.label||t.math)+': '+{none:'не отмечена',open:'выколота',closed:'закрашена'}[kind]+'. Нажми, чтобы изменить.');
     b.append(make('span','omg-axis-dot',{none:'·',open:'○',closed:'●'}[kind]),
      format(make('span','omg-axis-label'),t.math?'$'+t.math+'$':t.label,rich));
     grid.append(b);
    }
    const b=btn('segment',s.segments.includes(segment.id)?'✓':'','omg-axis-segment',segment.id);
    b.disabled=s.phase==='correct';b.setAttribute('aria-label',segment.label);
    if(i===0)b.dataset.arrow='left';if(i===segments.length-1)b.dataset.arrow='right';
    pressed(b,s.segments.includes(segment.id));grid.append(b);
   }
   wrap.append(grid,make('p','omg-axis-help','Точка: пусто → выколота → закрашена. Нажми участок прямой, чтобы включить его в ответ.'));
   board.append(wrap);return;
  }
  if(r.mechanic==='route'){
   const map=make('div','omg-map');map.dataset.omgRoute='true';
   const mapTask=bank.get(r.mapSourceId??r.sourceIds[0]);
   const mapSource=contexts?.[mapTask?.contextId]?.svg??mapTask?.svg;
   const diagram=mapSource&&renderDiagram(mapSource,'omg-map');
   if(diagram)map.append(diagram);
   const onMap=!!diagram&&r.items.every(x=>Number.isFinite(x.x)&&Number.isFinite(x.y));
   if(!onMap)map.classList.add('omg-map-list');
   const points=make('div','omg-map-nodes');
   points.toggleAttribute('data-overlay',onMap);
   if(onMap&&s.path.length>=2){
    const coords=s.path.map(id=>r.items.find(x=>x.id===id)).map(p=>p.x+','+p.y).join(' ');
    const trace=svg('svg',{class:'omg-route-trace',viewBox:'0 0 100 100',preserveAspectRatio:'none','aria-hidden':'true'});
    trace.append(svg('polyline',{points:coords,'vector-effect':'non-scaling-stroke'}));points.append(trace);
   }
   for(const item of r.items){
    const b=tile(item,r);b.classList.add('omg-map-node');
    if(onMap){b.style.setProperty('--x',item.x+'%');b.style.setProperty('--y',item.y+'%');}
    const index=s.path.indexOf(item.id);
    if(index>=0){pressed(b,true);mark(b,index);}
    points.append(b);
   }
   map.append(points);
   const path=group('ol','omg-path','Собранный маршрут');
   if(!s.path.length)path.append(make('li','omg-path-empty','Твой маршрут пока пуст'));
   for(const id of s.path)path.append(make('li','',r.items.find(x=>x.id===id).label||id));
   board.append(map,path);
   if(s.path.length&&s.phase!=='correct')board.append(btn('undo','Убрать последний пункт','omg-undo'));
   return;
  }
  if(r.mechanic==='match'){
   const row=make('div','omg-match'),left=group('div','omg-pairs','С чем соединить'),right=group('div','omg-pairs','Варианты');
   for(const [i,item] of r.items.entries()){
    const b=tile(item,r);if(s.placements[item.id])mark(b,i);left.append(b);
   }
   for(const target of r.targets){
    const b=slot(target,r),i=r.items.findIndex(item=>s.placements[item.id]===target.id);
    if(i>=0)mark(b,i);
    right.append(b);
   }
   row.append(left,svg('svg',{class:'omg-links','aria-hidden':'true'}),right);board.append(row);drawLinks();return;
  }
  const pool=group('div','omg-tiles','Карточки');
  for(const item of r.items.filter(i=>!owns(s.placements,i.id)))pool.append(tile(item,r));
  if(!pool.childElementCount)pool.append(make('p','omg-pool-empty','Все карточки на поле'));
  const targets=group('div','omg-buckets','Места для карточек');
  const locations=r.targets.map(t=>{
   const bucket=make('section','omg-bucket');bucket.dataset.drop=t.id;
   bucket.append(slot(t,r));
   const cards=make('div','omg-bucket-items');
   for(const item of r.items.filter(i=>s.placements[i.id]===t.id))cards.append(tile(item,r,true));
   if(!cards.childElementCount)cards.append(make('span','omg-slot-empty','Сюда'));
   bucket.append(cards);return bucket;
  });
  targets.append(...locations);board.append(pool,targets);
  if(selection&&owns(s.placements,selection))board.append(btn('unassign','Вернуть выбранную карточку','omg-undo'));
 }
 function showRound(r){
  ink?.destroy?.();visibleRound=r.id;paper.scrollTop=0;title.textContent=r.title;
  task.replaceChildren();format(task,r.prompt,rich);
  clue.hidden=!r.clue;clue.replaceChildren();format(clue,r.clue,rich);
  material.replaceChildren();
  summary.textContent='Из банка MathStart · '+r.sourceIds.map(id=>bank.get(id).sourceId).join(', ');
  for(const id of r.sourceIds)renderQuestion(material,bank.get(id));
  // Practical games require the bank's map/table. Show it as a clearly labeled
  // resource next to the game, rather than burying it in the answer gesture.
  source.dataset.needed=String(exam<=5&&r.mechanic!=='route');
  ink=mountInk?.({root,stage,main:paper,article:exercise,figure:board,footer,getPage:()=>r.id});
 }
 function redraw({keep=false,focus}={}){
  const r=round(),previous=keep?pointerFocus():null;
  if(visibleRound!==r.id)showRound(r);
  root.dataset.round=r.id;root.dataset.phase=s.phase;root.dataset.mechanic=r.mechanic;
  root.dataset.diagnosis=r.diagnosis?(s.diagnosed?'identified':'choose'):'none';
  meter.textContent=s.done.length+' из '+rounds.length+' пройдено';
  for(const b of tabButtons){
   pressed(b,b.dataset.id===r.id);b.dataset.done=String(s.done.includes(b.dataset.id));
  }
  if(source.open!==s.source)source.open=s.source;
  renderBoard(r);
  feedback.replaceChildren();
  if(s.diagnosed&&s.phase==='ready'&&!Object.keys(s.placements).length)feedback.textContent='Ошибочные строки найдены. Теперь восстанови решение карточками.';
  else if(s.phase==='correct')format(feedback,'Верно! '+r.explain,rich);
  else if(s.phase==='wrong'||s.phase==='hint')format(feedback,(s.phase==='wrong'?'Пока не сходится. ':'Подсказка: ')+(r.hint||'Сверь каждый шаг с условием.'),rich);
  else if(s.phase==='incomplete')feedback.textContent=r.diagnosis&&!s.diagnosed?'Отметь хотя бы одну неверную строку.':r.mechanic==='route'?'Сначала собери маршрут целиком.':r.mechanic==='axis'?'Отметь границы и выбери нужные участки.':'Сначала размести все карточки.';
  else feedback.textContent=r.diagnosis&&!s.diagnosed?'В решении могут быть несколько ошибок.':r.mechanic==='axis'?'Точка меняет тип нажатием. Участки отмечай отдельно.':r.mechanic==='route'?'Выбирай пункты по порядку.':
   selection?'Карточка выбрана. Выбери место.':'Перетащи карточку или выбери её, затем нажми нужное место.';
  check.hidden=s.phase==='correct';hint.hidden=s.phase==='correct';next.hidden=s.phase!=='correct';
  next.textContent=s.done.length===rounds.length?'Закончить игру':'Следующий раунд';
  reset.disabled=s.phase==='ready'&&!s.marks.length&&!s.path.length&&!s.segments.length&&!Object.keys(s.points).length&&!Object.keys(s.placements).length;
  if(focus)focusAction(focus.act,focus.id);else if(previous&&document.activeElement===document.body)focusAction(previous.act,previous.id);
 }
 function snapshot(){return {v:2,exam,...s,placements:{...s.placements},path:[...s.path],points:{...s.points},segments:[...s.segments],marks:[...s.marks],done:[...s.done]};}
 const publish=()=>onSync?.(snapshot());
 function edit(patch,focus){
  s={...s,phase:'ready',...patch};selection=null;redraw({keep:true,focus});publish();
 }
 function assign(itemId,targetId){
  const r=round();
  if(s.phase==='correct'||!r.items?.some(x=>x.id===itemId)||!r.targets?.some(x=>x.id===targetId))return;
  const placements={...s.placements};
  if(r.mechanic==='match')for(const [key,value] of Object.entries(placements))if(value===targetId)delete placements[key];
  placements[itemId]=targetId;
  edit({placements},{act:'item',id:itemId});
 }
 root.addEventListener('click',e=>{
  const b=e.target.closest?.('button[data-omg-act]');if(!b||dead)return;
  const action=b.dataset.omgAct,id=b.dataset.id,r=round();
  if(action==='close'){onClose?.();return;}
  if(action==='round'){
   if(id!==r.id&&choices.has(id)){s=fresh(choices.get(id),s.done);selection=null;redraw();title.focus({preventScroll:true});publish();}
   return;
  }
  if(action==='next'&&s.phase==='correct'){
   const index=rounds.findIndex(r=>r.id===s.round);
   const dest=[...rounds.slice(index+1),...rounds.slice(0,index)].find(r=>!s.done.includes(r.id));
   if(!dest){onClose?.();return;}s=fresh(dest,s.done);selection=null;redraw();title.focus({preventScroll:true});publish();return;
  }
  if(action==='reset'){s=fresh(r,s.done);selection=null;redraw();title.focus({preventScroll:true});publish();return;}
  if(s.phase==='correct')return;
  if(action==='hint'){s.phase='hint';redraw();publish();return;}
  if(action==='diagnose'){
   if(!s.diagnosed)edit({marks:s.marks.includes(id)?s.marks.filter(x=>x!==id):[...s.marks,id]},{act:'diagnose',id});
   return;
  }
  if(action==='check'){
   const phase=checkGame(r,s);selection=null;
   if(phase==='identified'){s.diagnosed=true;s.phase='ready';redraw();publish();return;}
   s.phase=phase;
   if(phase==='correct'&&!s.done.includes(r.id))s.done=[...s.done,r.id];
   redraw({focus:phase==='correct'?{act:'next'}:null});publish();
   if(phase==='correct'){cue?.('good');onCorrect?.();}else if(phase==='wrong')cue?.('bad');
   return;
  }
  if(action==='item'){
   if(r.mechanic==='route'){
    if(s.path.includes(id))return;
    if(s.path.length>=r.order.length){feedback.textContent='Маршрут заполнен. Проверь или убери последний пункт.';return;}
    edit({path:[...s.path,id]},{act:'item',id});return;
   }
   selection=selection===id?null:id;redraw({focus:{act:'item',id}});return;
  }
  if(action==='target'&&selection){assign(selection,id);return;}
  if(action==='target'){feedback.textContent='Сначала выбери карточку.';return;}
  if(action==='unassign'&&selection){
   const item=selection,placements={...s.placements};delete placements[item];edit({placements},{act:'item',id:item});return;
  }
  if(action==='undo'&&s.path.length){edit({path:s.path.slice(0,-1)},{act:'item',id:s.path.at(-1)});return;}
  if(action==='point'){
   const points={...s.points};if(points[id]==='closed')delete points[id];else points[id]=points[id]==='open'?'closed':'open';
   edit({points},{act:'point',id});return;
  }
  if(action==='segment'){
   edit({segments:s.segments.includes(id)?s.segments.filter(k=>k!==id):[...s.segments,id]},{act:'segment',id});
  }
 });
 root.addEventListener('dragstart',e=>{
  const item=e.target.closest?.('button[data-omg-act=item]');
  if(!item?.draggable||!e.dataTransfer)return;
  drag=item.dataset.id;
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',drag);
 });
 root.addEventListener('dragover',e=>{
  if(drag&&e.target.closest?.('[data-drop],button[data-omg-act=target]')){
   e.preventDefault();e.dataTransfer.dropEffect='move';
  }
 });
 root.addEventListener('drop',e=>{
  const target=e.target.closest?.('[data-drop],button[data-omg-act=target]');
  if(!target||!drag)return;e.preventDefault();const item=drag;drag=null;assign(item,target.dataset.drop??target.dataset.id);
 });
 root.addEventListener('dragend',()=>{drag=null;});
 source.addEventListener('toggle',()=>{
  if(dead||s.source===source.open)return;s.source=source.open;publish();
 });
 observer=new ResizeObserver(drawLinks);observer.observe(board);
 redraw();
 return {
  getSync:snapshot,
  applySync(raw){
   if(dead||raw?.v!==2||raw.exam!==exam||!choices.has(raw.round)||!verdicts.has(raw.phase)||typeof raw.source!=='boolean'||typeof raw.diagnosed!=='boolean')return false;
   const r=choices.get(raw.round);
   for(const [value,ids] of [[raw.path,r.mechanic==='route'?r.items.map(x=>x.id):[]],[raw.segments,r.axis?.segments.map(x=>x.id)??[]],[raw.done,[...choices.keys()]],[raw.marks,r.diagnosis?.options.map(x=>x.id)??[]]]){
    if(!Array.isArray(value)||new Set(value).size!==value.length||!value.every(id=>ids.includes(id)))return false;
   }
   if(raw.diagnosed&&!markedRight(r,raw)||r.diagnosis&&!raw.diagnosed&&Object.keys(raw.placements??{}).length)return false;
   if(raw.path.length>(r.order?.length??0))return false;
   const mapValid=(value,keyOk,valOk)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([k,v])=>keyOk(k)&&valOk(v));
   if(!mapValid(raw.placements,id=>r.mechanic!=='route'&&!!r.items?.some(x=>x.id===id),id=>!!r.targets?.some(x=>x.id===id))||
      !mapValid(raw.points,id=>!!r.axis?.ticks.some(x=>x.id===id),status=>status==='closed'||status==='open'))return false;
   if(r.mechanic==='match'&&new Set(Object.values(raw.placements)).size!==Object.keys(raw.placements).length)return false;
   if(['correct','wrong','incomplete'].includes(raw.phase)&&checkGame(r,raw)!==raw.phase)return false;
   if(raw.phase==='correct'&&!raw.done.includes(raw.round))return false;
   if(raw.round!==s.round)selection=null;
   if(JSON.stringify(snapshot())===JSON.stringify(raw))return true;
   s={round:raw.round,placements:{...raw.placements},path:[...raw.path],points:{...raw.points},segments:[...raw.segments],marks:[...raw.marks],diagnosed:raw.diagnosed,done:[...raw.done],phase:raw.phase,source:raw.source};
   redraw({keep:true});return true;
  },
  destroy(){dead=true;cancelAnimationFrame(connectorFrame);observer.disconnect();ink?.destroy?.();sheet.remove();}
 };
}
