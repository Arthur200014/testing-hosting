import {acceptTasLessonChannel} from './tas-lesson-channel.mjs';
import {createDerivative12TasAdapter,validDerivative12Action,derivative12Anchors,derivative12Protos,derivative12Reduce} from './derivative12-tas-adapter.mjs';
export async function startDerivative12TasPage(){
 const $=id=>document.getElementById(id),allowedAnchors=new Set(derivative12Anchors),local=window.Derivative12Tas;if(!local)throw Error('Гайд недоступен');
 for(const id of derivative12Anchors)if($(id))$(id).setAttribute('data-board-anchor',id);
 const style=document.createElement('style');style.textContent=`#globalBoard{position:absolute;inset:0 auto auto 0;z-index:40;pointer-events:none;overflow:visible}#globalBoard.draw-active,#globalBoard.erase-active{pointer-events:auto;touch-action:none}#sessionPanel{position:fixed;z-index:65;top:calc(var(--tas-hud-height,64px) + 6px);right:8px;max-width:calc(100vw - 16px);border-radius:8px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font:600 13px/1.3 system-ui;color:#fff;padding:6px 12px;background:#282315}#sessionPanel button,#boardToolbar button{border:1px solid #bcae89;border-radius:8px;padding:7px 9px;background:#fff9eb;color:#2d2418;font:600 13px system-ui;cursor:pointer}#sessionPanel button[aria-pressed=true],#boardToolbar button.active{background:#ffcf54;color:#271a08}#boardToolbar{position:fixed;z-index:65;left:8px;bottom:8px;max-width:calc(100vw - 16px);display:flex;gap:5px;flex-wrap:wrap;align-items:center;padding:8px;border-radius:12px;background:#3c3122;color:#fff;box-shadow:0 6px 24px #0006}#boardToolbar .hidden{display:none!important}#boardToolbar input[type=range]{width:75px}#boardToolbar input[type=color]{width:34px;height:30px}#boardToolbar label{font:600 12px system-ui}#sessionPanel [hidden]{display:none!important}@media(max-width:500px){#sessionPanel{font-size:11px}#boardToolbar{padding:5px;gap:3px}#boardToolbar button{padding:6px}}`;
 document.head.append(style);
 const panel=document.createElement('div');panel.id='sessionPanel';panel.innerHTML='<b id="sessionWho">TAS</b><span id="sessionStatus" role="status" data-tas-status>Подключение…</span>';document.body.append(panel);const hud=document.querySelector('.hud');const sizeHud=()=>document.documentElement.style.setProperty('--tas-hud-height',Math.ceil(hud.getBoundingClientRect().height)+'px');sizeHud();if(typeof ResizeObserver==='function')new ResizeObserver(sizeHud).observe(hud);
 const status=$('sessionStatus'),choices=document.createElement('div');choices.hidden=true;choices.style.cssText='display:flex;gap:5px';panel.append(choices);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.id='globalBoard';svg.setAttribute('aria-hidden','true');document.body.append(svg);
 const toolbar=document.createElement('aside');toolbar.id='boardToolbar';toolbar.setAttribute('aria-label','Отдельная общая доска TAS');toolbar.innerHTML='<b>Доска TAS</b><button type="button" data-board-tool="cursor" class="active" aria-pressed="true">Курсор</button><button type="button" data-board-tool="pen">Перо</button><button type="button" data-board-tool="eraser">Ластик</button><label>Цвет <input type="color" id="boardColor" value="#c8102e"></label><label>Толщина <input type="range" id="boardWidth" min="1" max="30" value="4"><output id="boardWidthOut">4</output></label><button type="button" id="boardUndo">Отменить</button><button type="button" id="boardClear">Очистить доску TAS</button><button type="button" id="boardPull">Показать экран ученику</button>';document.body.append(toolbar);
 let adapter=null,role=null,tool='cursor',active=null,activePointer=null,strokes={},lastStatus='syncing',failed=false,scopeBusy=false,flushTask=null,inflight=null,timer=null,lastEffect=null,restored=false;
 const paths=new Map(),pending=new Map();let frame=0,lastPoint=null;
 const cursor=document.createElement('div');cursor.className='tas-derivative12-cursor';cursor.style.cssText='position:absolute;width:14px;height:14px;border:2px solid #fff;border-radius:50%;background:#c94734;z-index:42;pointer-events:none;display:none';document.body.append(cursor);
 let cursorTimer=0;
 const setStatus=()=>{const labels={syncing:'Восстанавливаем урок…',ready:'Сохранено',pending:'Сохранение…',offline:'Нет связи',conflict:'Не сохранено',blocked:'Доступ закрыт',closed:'Урок закрыт'};status.textContent='TAS · '+(failed?'Не сохранено':pending.size||flushTask?'Сохранение…':labels[lastStatus]||'Подключение…');};
 const live=()=>['ready','pending','conflict'].includes(lastStatus)&&!scopeBusy;
 function reflect(){
  const canWrite=!!adapter?.canWrite()&&live(),canInk=!!adapter?.canInk()&&live();
  document.querySelectorAll('.animate-proto,[data-tas-flashcard]').forEach(el=>{el.disabled=!canWrite});
  toolbar.style.display=canInk?'':'none';$('boardClear').classList.toggle('hidden',!(canInk&&(adapter.teacher||adapter.stream()==='personal')));$('boardPull').classList.toggle('hidden',!(canWrite&&adapter.teacher));
  for(const button of choices.querySelectorAll('button'))button.setAttribute('aria-pressed',String(adapter?.stream()===button.dataset.scope));
  if(!canInk){tool='cursor';active=null;activePointer=null;svg.classList.remove('draw-active','erase-active')}
  setStatus();
 }
 function preview(state=adapter.read()){if(inflight)state=derivative12Reduce(state,inflight);for(const v of pending.values())state=derivative12Reduce(state,v);return state;}
 function follow(focus){const el=$(focus.anchor);if(!el)return;const rect=el.getBoundingClientRect();scrollTo({top:Math.max(0,rect.top+scrollY+rect.height*focus.ratio/1000-Math.min(innerHeight*.38,320)),behavior:'instant'});}
 function renderState(next){const view=preview(next);for(const id of derivative12Protos)local.setStep(id,view.steps[id]);view.flips.forEach((v,i)=>local.setFlip(i,v));
  if(role==='student'&&adapter?.stream()==='shared'){if(!restored){restored=true;follow(next.focus);}if(next.effect?.kind==='focus'&&next.effect.id!==lastEffect){lastEffect=next.effect.id;follow(next.effect);}}
  reflect();
 }
 async function flush(){if(timer!==null){clearTimeout(timer);timer=null}if(flushTask)return flushTask;if(!adapter?.canWrite()||!pending.size)return;const [key,value]=pending.entries().next().value;pending.delete(key);const scope=adapter.stream();inflight=value;setStatus();flushTask=(async()=>{try{await adapter.action(value);failed=false;}catch{failed=true;pending.clear();}finally{inflight=null;flushTask=null;if(adapter.stream()===scope)renderState(adapter.read());setStatus();}})();await flushTask;if(pending.size&&adapter.canWrite())return flush();}
 function enqueue(key,value){if(!adapter?.canWrite()||!live()||!validDerivative12Action(value)||value.type==='focus'&&!adapter.teacher){if(adapter)renderState(adapter.read());return false;}failed=false;pending.set(key,value);setStatus();if(timer===null)timer=setTimeout(()=>{timer=null;void flush()},80);return true;}
 window.addEventListener('tas:derivative12-step',e=>enqueue('step:'+e.detail.proto,{type:'step',...e.detail}));
 window.addEventListener('tas:derivative12-flip',e=>enqueue('flip:'+e.detail.index,{type:'flip',...e.detail}));
 // Only explicit teacher navigation follows peers. Student nav, themes, audio,
 // the local notepad textarea and its entirely separate canvas are never journaled.
 for(const b of document.querySelectorAll('[data-go],#protoRoute a'))b.addEventListener('click',()=>{if(!adapter?.teacher||!live())return;const anchor=b.dataset.go||b.getAttribute('href')?.slice(1);enqueue('focus',{type:'focus',anchor,ratio:0});});
 for(const [which,label] of [['shared','Общий экран'],['personal','Свой экран']]){const button=document.createElement('button');button.type='button';button.dataset.scope=which;button.textContent=label;button.onclick=async()=>{if(scopeBusy||activePointer!==null||!adapter||which===adapter.stream())return;scopeBusy=true;do{await flush()}while(adapter.canWrite()&&(flushTask||pending.size));if(flushTask||pending.size){scopeBusy=false;reflect();return;}setTool('cursor');clearPaths();lastEffect=null;restored=false;adapter.choose(which);scopeBusy=false;reflect();};choices.append(button);}
 function anchorRect(id){if(!allowedAnchors.has(id))return null;const el=$(id);if(!el)return null;const r=el.getBoundingClientRect();return {x:r.left+scrollX,y:r.top+scrollY,w:Math.max(1,r.width),h:Math.max(1,r.height)};}
 const clamp=n=>Math.max(0,Math.min(1,n));
 function anchorAt(e){for(const node of document.elementsFromPoint(e.clientX,e.clientY)){if(node.closest?.('#notes'))return null;if(node===svg||node===cursor||node.closest?.('#boardToolbar'))continue;const a=node.closest?.('[data-board-anchor]');if(a&&allowedAnchors.has(a.id))return a.id;}return null;}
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
 $('boardPull').onclick=()=>{if(!adapter?.teacher||!adapter.canWrite())return;const focus=scrollY+Math.min(innerHeight*.38,320);let best=derivative12Anchors[0],dist=Infinity;
  for(const key of derivative12Anchors){const r=anchorRect(key);if(!r)continue;const d=focus<r.y?r.y-focus:focus>r.y+r.h?focus-r.y-r.h:0;if(d<dist||d===dist&&r.h<(anchorRect(best)?.h||Infinity)){dist=d;best=key;}}const rect=anchorRect(best);if(rect)void adapter.action({type:'focus',anchor:best,ratio:Math.round(clamp((focus-rect.y)/rect.h)*1000)}).catch(()=>{failed=true;reflect()});};
 function remoteCursor(c){clearTimeout(cursorTimer);if(!c){cursor.style.display='none';return}const r=anchorRect(c.anchorId);if(!r)return;cursor.style.left=(r.x+c.x*r.w-7)+'px';cursor.style.top=(r.y+c.y*r.h-7)+'px';cursor.style.display='block';cursorTimer=setTimeout(()=>{cursor.style.display='none'},1500);}
 window.addEventListener('pointermove',e=>{if(!adapter?.teacher||tool!=='cursor'||e.target.closest?.('#notes'))return;const id=e.target.closest?.('[data-board-anchor]')?.id;if(!allowedAnchors.has(id))return;const p=point(e,id);if(p)adapter.cursor(p.x,p.y,Date.now(),id)},{passive:true});
 resize();reflect();
 try{
  window.removeEventListener('message',window.captureDerivative12TasEvent);const channel=await acceptTasLessonChannel({initialEvent:window.__derivative12TasEvent});window.__derivative12TasEvent=null;
  role=channel.role;$('sessionWho').textContent='TAS · '+(role==='teacher'?'Учитель':'Ученик '+channel.session.participantSlot);
  adapter=createDerivative12TasAdapter({channel,onState:renderState,onStatus:s=>{lastStatus=s.state;reflect()},onCursor:remoteCursor,onError:()=>{failed=true;reflect()}});
  adapter.drawing.subscribeSnapshot(snap=>{strokes=snap.val();renderBoard()});
  if(!adapter.teacher&&!adapter.inspection&&channel.session.mode!=='personal')choices.hidden=false;
  window.addEventListener('pagehide',()=>adapter.close(),{once:true});reflect();
 }catch{lastStatus='blocked';failed=true;reflect();}
}
