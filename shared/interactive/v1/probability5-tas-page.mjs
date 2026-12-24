import {acceptTasLessonChannel} from './tas-lesson-channel.mjs';
import {createProbability5TasAdapter,validProbability5Action,probability5Anchors} from './probability5-tas-adapter.mjs';

export async function startProbability5TasPage(){
 const $=id=>document.getElementById(id),chapters=['p1','p2','p3','p4','p5'],allowedAnchors=new Set(probability5Anchors);
 const local=window.Probability5,svg=$('globalBoard'),panel=$('sessionPanel'),toolbar=$('boardToolbar');if(!local||!svg||!panel||!toolbar)throw Error('Гайд недоступен');
 const answerSelector='.prob5-input,.prob5-check';
 for(const id of ['joinFab','lessonModal','newSessionBtn','changeStudentBtn']){const el=$(id);if(el){el.inert=true;el.style.display='none'}}
 panel.classList.add('show');$('sessionWho').textContent='TAS';$('sessionStatus').textContent='Подключение…';$('sessionCount').textContent='';$('sessionMembers').textContent='';
 const status=$('sessionStatus');status.dataset.tasStatus='';status.setAttribute('role','status');status.style.setProperty('display','inline-block','important');$('sessionWho').style.setProperty('display','inline-block','important');$('sessionMiniToggle').style.display='none';toolbar.classList.add('connected');toolbar.inert=false;
 const choices=document.createElement('div');choices.hidden=true;panel.append(choices);
 let adapter=null,role=null,tool='cursor',active=null,activePointer=null,strokes={},lastStatus='syncing',failed=false,scopeBusy=false,flushTask=null,inflight=null,timer=null,lastEffect=null;
 const paths=new Map(),pending=new Map();
 let frame=0,lastPoint=null;
 const cursor=document.createElement('div');cursor.className='tas-prob5-cursor';cursor.style.cssText='position:absolute;width:14px;height:14px;border:2px solid #fff;border-radius:50%;background:#c94734;z-index:80;pointer-events:none;display:none';document.body.append(cursor);
 let cursorTimer=0;
 const setStatus=()=>{const labels={syncing:'Восстанавливаем урок…',ready:'Сохранено',pending:'Сохранение…',offline:'Нет связи',conflict:'Не сохранено',blocked:'Доступ закрыт',closed:'Урок закрыт'};status.textContent='TAS · '+(failed?'Не сохранено':pending.size||flushTask?'Сохранение…':labels[lastStatus]||'Подключение…');};
 const live=()=>['ready','pending','conflict'].includes(lastStatus)&&!scopeBusy;
 function reflect(){
  const canWrite=!!adapter?.canWrite()&&live(),canInk=!!adapter?.canInk()&&live(),canAnswer=!!adapter&&!adapter.inspection&&live();
  document.querySelectorAll('.prob5-practice').forEach(el=>{el.inert=false});
  // Newly drawn solution pages recreate their buttons; use live selectors.
  document.querySelectorAll('.bank-prev,.bank-next,.prob5-new,.prob5-modes button,.prob5-solve').forEach(el=>{el.disabled=!canWrite});
  document.querySelectorAll('.p5-exp-prev,.p5-exp-next').forEach(el=>{
   const exp=el.closest('.p5-explainer'),index=Number(exp?.dataset.viewStep||0),n=exp?.querySelectorAll('[data-p5-story]').length||1;
   el.disabled=!canWrite||(el.classList.contains('p5-exp-prev')?index===0:index>=n-1);
  });
  document.querySelectorAll(answerSelector).forEach(el=>{el.disabled=!canAnswer});
  toolbar.style.display=canInk?'':'none';
  $('boardClear').classList.toggle('hidden',!(canInk&&(adapter.teacher||adapter.stream()==='personal')));
  $('boardPull').classList.toggle('hidden',!(canWrite&&adapter.teacher));
  for(const button of choices.querySelectorAll('button'))button.setAttribute('aria-pressed',String(adapter?.stream()===button.dataset.scope));
  if(!canInk){tool='cursor';active=null;activePointer=null;svg.classList.remove('draw-active','erase-active')}
  setStatus();
 }
 function renderState(next){
  for(const key of chapters)local.applyTasView(Number(key.slice(1)),pending.get(key)||(inflight?.chapter===key?inflight.value:next[key]));
  if(next.effect?.kind==='pull'&&next.effect.id!==lastEffect){
   lastEffect=next.effect.id;
   if(role==='student'&&adapter?.stream()==='shared'){
    const el=$(next.effect.chapter);if(el){const rect=el.getBoundingClientRect();scrollTo({top:Math.max(0,rect.top+scrollY+rect.height*next.effect.ratio/1000-Math.min(innerHeight*.38,320)),behavior:'instant'});}
   }
  }
  reflect();
 }
 async function flush(){
  if(timer!==null){clearTimeout(timer);timer=null}
  if(flushTask)return flushTask;
  if(!adapter?.canWrite()||!pending.size)return;
  const [chapter,value]=pending.entries().next().value;pending.delete(chapter);
  const scope=adapter.stream();inflight={chapter,value};setStatus();
  flushTask=(async()=>{try{await adapter.action({type:'chapter',chapter,value});failed=false;}
   catch{failed=true;pending.clear();}
   finally{inflight=null;flushTask=null;if(adapter.stream()===scope)renderState(adapter.read());setStatus();}})();
  await flushTask;
  if(pending.size&&adapter.canWrite())return flush();
 }
 // Entire chapter recipe is atomic. No text, answer, correctness or scoring
 // event ever reaches the protected journal.
 window.addEventListener('tas:prob5-chapter',event=>{
  const v={type:'chapter',...event.detail};
  if(!adapter?.canWrite()||!live()||!validProbability5Action(v)){if(adapter)renderState(adapter.read());return;}
  failed=false;pending.set(v.chapter,v.value);setStatus();
  if(timer===null)timer=setTimeout(()=>{timer=null;void flush()},80);
 });
 for(const [which,label] of [['shared','Общий экран'],['personal','Свой экран']]){
  const button=document.createElement('button');button.type='button';button.dataset.scope=which;button.textContent=label;
  button.onclick=async()=>{if(scopeBusy||activePointer!==null||!adapter||which===adapter.stream())return;scopeBusy=true;
   do{await flush()}while(adapter.canWrite()&&(flushTask||pending.size));if(flushTask||pending.size){scopeBusy=false;reflect();return;}
   local.clearTasAnswers();setTool('cursor');clearPaths();lastEffect=null;adapter.choose(which);scopeBusy=false;reflect();};
  choices.append(button);
 }
 function anchorRect(id){if(!allowedAnchors.has(id))return null;const el=$(id);if(!el)return null;const r=el.getBoundingClientRect();return {x:r.left+scrollX,y:r.top+scrollY,w:Math.max(1,r.width),h:Math.max(1,r.height)};}
 const clamp=n=>Math.max(0,Math.min(1,n));
 function anchorAt(e){for(const node of document.elementsFromPoint(e.clientX,e.clientY)){if(node===svg||node===cursor||node.closest?.('#boardToolbar'))continue;const a=node.closest?.('[data-board-anchor]');if(a&&allowedAnchors.has(a.id))return a.id;}return null;}
 function point(e,id){const r=anchorRect(id);return r?{x:clamp((e.clientX+scrollX-r.x)/r.w),y:clamp((e.clientY+scrollY-r.y)/r.h)}:null;}
 function pixels(stroke){const r=anchorRect(stroke.anchorId);return r?stroke.points.map(p=>[r.x+p.x*r.w,r.y+p.y*r.h]):[];}
 function path(stroke){const pts=pixels(stroke);return pts.length?pts.map(([x,y],i)=>(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)).join(' ')+(pts.length===1?' l .01 0':''):'';}
 function clearPaths(){for(const el of paths.values())el.remove();paths.clear();strokes={};}
 function renderBoard(){
  for(const [id,el] of paths)if(!Object.hasOwn(strokes,id)){el.remove();paths.delete(id);}
  for(const [id,s] of Object.entries(strokes)){let el=paths.get(id);if(!el){el=document.createElementNS('http://www.w3.org/2000/svg','path');el.classList.add('board-stroke');el.dataset.strokeId=id;el.setAttribute('fill','none');el.setAttribute('stroke-linecap','round');el.setAttribute('stroke-linejoin','round');svg.append(el);paths.set(id,el)}
   el.setAttribute('stroke',s.color);el.setAttribute('stroke-width',String(s.width));el.setAttribute('d',path(s));}
 }
 function resize(){if(frame)return;frame=requestAnimationFrame(()=>{frame=0;const w=Math.max(innerWidth,document.documentElement.scrollWidth,document.body.scrollWidth),h=Math.max(innerHeight,document.documentElement.scrollHeight,document.body.scrollHeight);svg.style.width=w+'px';svg.style.height=h+'px';svg.setAttribute('viewBox','0 0 '+w+' '+h);renderBoard()});}
 window.addEventListener('resize',resize);window.addEventListener('guide:resizeboard',resize);if(typeof ResizeObserver==='function'){const observer=new ResizeObserver(resize);observer.observe(document.querySelector('main')||document.body);}
 function setTool(next){if(!['cursor','pen','eraser'].includes(next)||activePointer!==null||next!=='cursor'&&!adapter?.canInk())return;tool=next;
  svg.classList.toggle('draw-active',next==='pen');svg.classList.toggle('erase-active',next==='eraser');
  document.querySelectorAll('[data-board-tool]').forEach(b=>{b.classList.toggle('active',b.dataset.boardTool===next);b.setAttribute('aria-pressed',String(b.dataset.boardTool===next));});}
 document.querySelectorAll('[data-board-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.boardTool));
 $('boardWidth').oninput=e=>{$('boardWidthOut').textContent=e.target.value};
 const ownAuthor=()=>adapter?.teacher?'teacher':'student-'+adapter?.seat;
 function remove(ids){if(!adapter?.canInk())return;const updates={};for(const id of ids)if(adapter.mayErase(id))updates[id]=null;if(Object.keys(updates).length)void adapter.drawing.updateMany(updates).catch(()=>{failed=true;reflect()});}
 function dist(px,py,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;const t=length?clamp(((px-a[0])*dx+(py-a[1])*dy)/length):0;return Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy);}
 function erase(e){const x=e.clientX+scrollX,y=e.clientY+scrollY,radius=Math.max(14,Number($('boardWidth').value)*2.4);remove(Object.entries(strokes).filter(([id,s])=>adapter.mayErase(id)&&pixels(s).some((p,i,all)=>dist(x,y,all[Math.max(0,i-1)],p)<=radius+s.width/2)).map(([id])=>id));}
 function push(done=false){if(!active||!adapter?.canInk())return;active.done=done;void adapter.drawing.set(active.id,{...active,points:active.points.slice()}).catch(()=>{failed=true;reflect()});}
 svg.addEventListener('pointerdown',e=>{if(!adapter?.canInk()||!live()||tool==='cursor'||activePointer!==null||e.pointerType==='mouse'&&e.button!==0)return;
  const id=anchorAt(e);if(!id)return;activePointer=e.pointerId;e.preventDefault();try{svg.setPointerCapture(e.pointerId)}catch{}
  if(tool==='eraser'){erase(e);return;}const p=point(e,id);if(!p){activePointer=null;return;}
  active={id:adapter.newStrokeId(),anchorId:id,epoch:adapter.read().boardEpoch,color:$('boardColor').value,width:Number($('boardWidth').value),done:false,points:[p]};lastPoint=p;push();
 });
 svg.addEventListener('pointermove',e=>{if(e.pointerId!==activePointer)return;e.preventDefault();if(tool==='eraser'){erase(e);return;}if(!active)return;
  const p=point(e,active.anchorId);if(!p||Math.hypot(p.x-lastPoint.x,p.y-lastPoint.y)<.001)return;
  active.points.push(p);lastPoint=p;if(active.points.length>512)active.points=active.points.filter((_,i)=>i%2===0||i===active.points.length-1);push();});
 function finish(e){if(e.pointerId!==activePointer)return;try{svg.releasePointerCapture(e.pointerId)}catch{}activePointer=null;if(active){const p=point(e,active.anchorId);if(p&&e.type!=='pointercancel')active.points.push(p);push(true);active=null;}}
 svg.addEventListener('pointerup',finish);svg.addEventListener('pointercancel',finish);
 $('boardUndo').onclick=()=>{const own=Object.values(strokes).filter(s=>s.authorId===ownAuthor()).sort((a,b)=>b.updatedAt-a.updatedAt);if(own.length)remove([own[0].id]);};
 window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!document.activeElement?.matches('input,textarea,[contenteditable]')&&adapter?.canInk()){e.preventDefault();$('boardUndo').click()}});
 $('boardClear').onclick=()=>{if(adapter?.canInk()&&(adapter.teacher||adapter.stream()==='personal')&&confirm('Очистить рисунки на этом экране?'))void adapter.drawing.clear().catch(()=>{failed=true;reflect()});};
 $('boardPull').onclick=()=>{if(!adapter?.teacher||!adapter.canWrite())return;const focus=scrollY+Math.min(innerHeight*.38,320);let best=chapters[0],dist=Infinity;
  for(const key of chapters){const r=anchorRect(key);if(!r)continue;const d=focus<r.y?r.y-focus:focus>r.y+r.h?focus-r.y-r.h:0;if(d<dist){dist=d;best=key;}}const rect=anchorRect(best);if(rect)void adapter.action({type:'pull',chapter:best,ratio:Math.round(clamp((focus-rect.y)/rect.h)*1000)}).catch(()=>{failed=true;reflect()});};
 function remoteCursor(c){clearTimeout(cursorTimer);if(!c){cursor.style.display='none';return}const r=anchorRect(c.anchorId);if(!r)return;cursor.style.left=(r.x+c.x*r.w-7)+'px';cursor.style.top=(r.y+c.y*r.h-7)+'px';cursor.style.display='block';cursorTimer=setTimeout(()=>{cursor.style.display='none'},1500);}
 window.addEventListener('pointermove',e=>{if(!adapter?.teacher||tool!=='cursor')return;const id=e.target.closest?.('[data-board-anchor]')?.id;if(!allowedAnchors.has(id))return;const p=point(e,id);if(p)adapter.cursor(p.x,p.y,Date.now(),id)},{passive:true});
 resize();reflect();
 try{
  window.removeEventListener('message',window.captureProb5TasEvent);const channel=await acceptTasLessonChannel({initialEvent:window.__prob5TasEvent});window.__prob5TasEvent=null;
  role=channel.role;$('sessionWho').textContent='TAS · '+(role==='teacher'?'Учитель':'Ученик '+channel.session.participantSlot);
  adapter=createProbability5TasAdapter({channel,onState:renderState,onStatus:s=>{lastStatus=s.state;reflect()},onCursor:remoteCursor,onError:()=>{failed=true;reflect()}});
  adapter.drawing.subscribeSnapshot(snap=>{strokes=snap.val();renderBoard()});
  if(!adapter.teacher&&!adapter.inspection&&channel.session.mode!=='personal')choices.hidden=false;
  window.addEventListener('pagehide',()=>adapter.close(),{once:true});reflect();
 }catch{lastStatus='blocked';failed=true;reflect();}
}
