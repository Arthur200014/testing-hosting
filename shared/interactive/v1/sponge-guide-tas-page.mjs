import {acceptTasLessonChannel} from './tas-lesson-channel.mjs';
import {createSpongeGuideTasAdapter,spongeAnchors,spongePractice,spongePads} from './sponge-guide-tas-adapter.mjs';

export async function startSpongeGuideTasPage(){
 const $=id=>document.getElementById(id),svg=$('globalBoard'),panel=$('sessionPanel'),toolbar=$('boardToolbar'),status=$('sessionStatus'),cursor=$('teacherCursor');
 const allowed=new Set(spongeAnchors),clamp=n=>Math.max(0,Math.min(1,n));
 document.querySelector('.hero').id='hero';document.querySelector('.tail').id='tail';
 for(let i=0;i<spongePractice.length;i++){
  const pads=$(spongePractice[i])?.querySelectorAll('.practice-shared-pad');
  if(pads?.length!==1)throw Error('Изменилась версия заданий');pads[0].id=spongePads[i];
 }
 if(spongeAnchors.some(id=>!$(id)))throw Error('Изменилась версия гайда');
 for(const id of spongeAnchors)$(id).setAttribute('data-board-anchor',id);
 svg.removeAttribute('data-board-anchor');svg.setAttribute('preserveAspectRatio','none');
 panel.classList.add('show');status.setAttribute('role','status');status.dataset.tasStatus='';
 toolbar.querySelector('.board-toolhead b').textContent='Доска TAS';
 const style=document.createElement('style');style.textContent='html.tas-sponge .practice-shared-pad{pointer-events:none}.tas-sponge .session-panel{max-width:calc(100vw - 32px);flex-wrap:wrap}.tas-sponge .board-toolbar{max-width:calc(100vw - 28px);width:316px;right:14px;bottom:calc(var(--tas-sponge-panel,56px) + 14px)}.tas-sponge #boardUndo{grid-column:1/-1}.tas-sponge #globalBoard path{fill:none;stroke-linecap:round;stroke-linejoin:round}.tas-sponge .board-toolhead{touch-action:none}.tas-sponge [hidden]{display:none!important}@media(max-width:720px){.tas-sponge .session-panel{bottom:8px;left:8px;right:8px}.tas-sponge .board-toolbar{bottom:calc(var(--tas-sponge-panel,56px) + 18px);right:8px}}';
 document.head.append(style);
 const measurePanel=()=>document.documentElement.style.setProperty('--tas-sponge-panel',Math.ceil(panel.getBoundingClientRect().height)+'px');measurePanel();if(typeof ResizeObserver==='function')new ResizeObserver(measurePanel).observe(panel);
 const choices=document.createElement('div');choices.hidden=true;choices.style.cssText='display:flex;gap:6px';panel.append(choices);
 const undo=document.createElement('button');undo.type='button';undo.id='boardUndo';undo.textContent='Отменить свой штрих';toolbar.querySelector('.board-toolbody').insertBefore(undo,$('boardClear'));
 const clear=$('boardClear'),clearLabel='Очистить этот экран';
 let adapter=null,role=null,tool='cursor',active=null,pointer=null,strokes={},phase='syncing',failed=false,frame=0,lastPoint=null,cursorTimer=0,clearUntil=0,clearTimer=0;
 const paths=new Map();
 function reflect(){
  const labels={syncing:'Восстанавливаем урок…',ready:adapter?.inspection?'Только просмотр':'Сохранено',pending:'Сохранение…',offline:'Нет связи',conflict:'Не сохранено',blocked:'Доступ закрыт',closed:'Урок закрыт'};
  status.textContent='TAS · '+(failed&&phase!=='blocked'&&phase!=='closed'?'Не сохранено':labels[phase]||'Подключение…');
  $('connectionDot').classList.toggle('on',phase==='ready'||phase==='pending');
  const enabled=adapter?.canInk()&&phase!=='blocked'&&phase!=='closed';
  toolbar.classList.toggle('show',!!enabled);
  clear.hidden=!(adapter?.teacher||adapter?.stream()==='personal');
  if(!enabled){if(pointer!==null){try{svg.releasePointerCapture(pointer)}catch{}pointer=null;active=null;}setTool('cursor');}
  for(const button of choices.querySelectorAll('button'))button.setAttribute('aria-pressed',String(adapter?.stream()===button.dataset.scope));
 }
 function setTool(next){
  if(!['cursor','pencil','eraser'].includes(next)||pointer!==null||next!=='cursor'&&!adapter?.canInk())return;
  tool=next;svg.classList.toggle('draw-enabled',next==='pencil');svg.classList.toggle('erase-enabled',next==='eraser');
  for(const b of toolbar.querySelectorAll('[data-board-tool]')){const on=b.dataset.boardTool===next;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}
 }
 toolbar.querySelectorAll('[data-board-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.boardTool));
 $('boardWidth').oninput=e=>{$('boardWidthLabel').textContent='Толщина: '+e.target.value+' px'};
 $('boardCollapse').onclick=()=>{toolbar.classList.toggle('collapsed');$('boardCollapse').textContent=toolbar.classList.contains('collapsed')?'+':'−';};
 function clearArm(){clearUntil=0;clearTimeout(clearTimer);clear.textContent=clearLabel;}
 clearArm();
 for(const [which,label] of [['shared','Общий экран'],['personal','Свой экран']]){
  const b=document.createElement('button');b.type='button';b.className='system-btn';b.dataset.scope=which;b.textContent=label;b.onclick=()=>{
   if(!adapter||pointer!==null||which===adapter.stream())return;setTool('cursor');clearArm();failed=false;adapter.choose(which);reflect();
  };choices.append(b);
 }
 function anchorRect(id){
  if(!allowed.has(id))return null;const el=$(id),r=el?.getBoundingClientRect();return r&&r.width>1&&r.height>1?{x:r.left+scrollX,y:r.top+scrollY,w:r.width,h:r.height}:null;
 }
 function anchorAt(e){
  if(document.elementsFromPoint(e.clientX,e.clientY).some(el=>el.closest?.('#nav,#boardToolbar,#sessionPanel')))return null;
  const x=e.clientX+scrollX,y=e.clientY+scrollY;
  for(const id of [...spongePads,...spongePractice,...spongeAnchors.filter(a=>!spongePads.includes(a)&&!spongePractice.includes(a))]){
   const r=anchorRect(id);if(r&&x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h)return id;
  }return null;
 }
 function point(e,id){const r=anchorRect(id);return r?{x:clamp((e.clientX+scrollX-r.x)/r.w),y:clamp((e.clientY+scrollY-r.y)/r.h)}:null;}
 function pixels(stroke){const r=anchorRect(stroke.anchorId);return r?stroke.points.map(p=>[r.x+p.x*r.w,r.y+p.y*r.h]):[];}
 function path(stroke){const pts=pixels(stroke);return pts.length?pts.map(([x,y],i)=>(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)).join(' ')+(pts.length===1?' l .01 0':''):'';}
 function renderBoard(){
  for(const [id,el] of paths)if(!Object.hasOwn(strokes,id)){el.remove();paths.delete(id);}
  for(const [id,s] of Object.entries(strokes)){
   let el=paths.get(id);if(!el){el=document.createElementNS('http://www.w3.org/2000/svg','path');el.classList.add('board-stroke');el.dataset.strokeId=id;el.dataset.inkId=id;el.dataset.anchorId=s.anchorId;svg.append(el);paths.set(id,el);}
   el.setAttribute('stroke',s.color);el.setAttribute('stroke-width',String(s.width));el.setAttribute('d',path(s));
  }
 }
 function resize(){if(frame)return;frame=requestAnimationFrame(()=>{
  frame=0;const wrap=document.querySelector('.wrap'),r=wrap.getBoundingClientRect(),w=innerWidth,h=Math.max(innerHeight,Math.ceil(r.bottom+scrollY));
  svg.style.width=w+'px';svg.style.height=h+'px';svg.setAttribute('viewBox','0 0 '+w+' '+h);renderBoard();
 });}
 window.addEventListener('resize',resize);if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(document.querySelector('.wrap'));
 if(document.fonts?.ready)document.fonts.ready.then(resize);
 const fault=()=>{failed=true;reflect();};
 function remove(ids){if(!adapter?.canInk())return;const updates={};for(const id of ids)if(adapter.mayErase(id))updates[id]=null;if(Object.keys(updates).length)void adapter.drawing.updateMany(updates).catch(fault);}
 function distance(px,py,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy,t=length?clamp(((px-a[0])*dx+(py-a[1])*dy)/length):0;return Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy);}
 function erase(e){const x=e.clientX+scrollX,y=e.clientY+scrollY,radius=Math.max(14,Number($('boardWidth').value)*2.4);remove(Object.entries(strokes).filter(([id,s])=>adapter.mayErase(id)&&pixels(s).some((p,i,all)=>distance(x,y,all[Math.max(0,i-1)],p)<=radius+s.width/2)).map(([id])=>id));}
 function push(done=false){if(!active||!adapter?.canInk())return;active.done=done;void adapter.drawing.set(active.id,{...active,points:active.points.slice()}).catch(fault);}
 svg.addEventListener('pointerdown',e=>{
  if(!adapter?.canInk()||tool==='cursor'||pointer!==null||e.pointerType==='mouse'&&e.button!==0)return;
  const id=anchorAt(e);if(!id)return;const p=point(e,id);if(!p)return;pointer=e.pointerId;e.preventDefault();try{svg.setPointerCapture(pointer)}catch{}
  if(tool==='eraser'){erase(e);return;}active={id:adapter.newStrokeId(),anchorId:id,epoch:adapter.read().boardEpoch,color:$('boardColor').value,width:Number($('boardWidth').value),done:false,points:[p]};lastPoint=p;push();
 });
 svg.addEventListener('pointermove',e=>{if(e.pointerId!==pointer)return;e.preventDefault();if(tool==='eraser'){erase(e);return;}if(!active)return;const p=point(e,active.anchorId);if(!p||Math.hypot(p.x-lastPoint.x,p.y-lastPoint.y)<.001)return;active.points.push(p);lastPoint=p;if(active.points.length>512)active.points=active.points.filter((_,i)=>i%2===0||i===active.points.length-1);push();});
 function finish(e){if(e.pointerId!==pointer)return;try{svg.releasePointerCapture(pointer)}catch{}pointer=null;if(active){const p=point(e,active.anchorId);if(p&&e.type!=='pointercancel')active.points.push(p);push(true);active=null;}}
 svg.addEventListener('pointerup',finish);svg.addEventListener('pointercancel',finish);
 undo.onclick=()=>{if(!adapter?.canInk())return;const author=adapter.teacher?'teacher':'student-'+adapter.seat,own=Object.values(strokes).filter(s=>s.authorId===author).sort((a,b)=>b.updatedAt-a.updatedAt);if(own.length)remove([own[0].id]);};
 window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!document.activeElement?.matches('input,textarea,[contenteditable]')&&adapter?.canInk()){e.preventDefault();undo.click()}});
 clear.onclick=()=>{if(!adapter?.canInk()||!adapter.teacher&&adapter.stream()!=='personal'||pointer!==null)return;if(Date.now()<=clearUntil){clearArm();void adapter.drawing.clear().catch(fault);}else{clearUntil=Date.now()+3500;clear.textContent='Нажмите ещё раз для очистки';clearTimer=setTimeout(clearArm,3500);}};
 function remoteCursor(c){clearTimeout(cursorTimer);if(!c){cursor.classList.remove('show');return;}const r=anchorRect(c.anchorId);if(!r)return;cursor.style.left=(r.x+c.x*r.w)+'px';cursor.style.top=(r.y+c.y*r.h)+'px';cursor.classList.add('show');cursorTimer=setTimeout(()=>cursor.classList.remove('show'),1500);}
 window.addEventListener('pointermove',e=>{if(!adapter?.teacher||tool!=='cursor')return;const id=anchorAt(e),p=id&&point(e,id);if(p)adapter.cursor(p.x,p.y,Date.now(),id)},{passive:true});
 // Toolbar placement is local ephemeral chrome; no identity or browser storage.
 const handle=$('boardDragHandle');let drag=null;
 handle.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const r=toolbar.getBoundingClientRect();drag={pointer:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};try{handle.setPointerCapture(e.pointerId)}catch{}e.preventDefault()});
 handle.addEventListener('pointermove',e=>{if(drag?.pointer!==e.pointerId)return;toolbar.style.left=Math.max(8,Math.min(innerWidth-toolbar.offsetWidth-8,e.clientX-drag.x))+'px';toolbar.style.top=Math.max(8,Math.min(innerHeight-panel.offsetHeight-toolbar.offsetHeight-20,e.clientY-drag.y))+'px';toolbar.style.right='auto';toolbar.style.bottom='auto'});
 const stopDrag=e=>{if(drag?.pointer===e.pointerId)drag=null};handle.addEventListener('pointerup',stopDrag);handle.addEventListener('pointercancel',stopDrag);
 resize();reflect();
 try{
  window.removeEventListener('message',window.captureSpongeTasEvent);const channel=await acceptTasLessonChannel({initialEvent:window.__spongeTasEvent});window.__spongeTasEvent=null;
  role=channel.role;$('sessionName').textContent='TAS · '+(role==='teacher'?'Учитель':'Ученик '+channel.session.participantSlot);
  adapter=createSpongeGuideTasAdapter({channel,onState:()=>reflect(),onStatus:s=>{phase=s.state;if(phase==='ready')failed=false;reflect()},onCursor:remoteCursor,onError:fault});
  adapter.drawing.subscribeSnapshot(snap=>{strokes=snap.val();renderBoard()});
  if(!adapter.teacher&&!adapter.inspection&&channel.session.mode!=='personal')choices.hidden=false;
  window.addEventListener('pagehide',()=>adapter.close(),{once:true});reflect();
 }catch{phase='blocked';failed=true;reflect();}
}
