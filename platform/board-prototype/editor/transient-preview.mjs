import {createSignalRTransport} from './signalr-transport.mjs';

const MAX_POINTS=96,INTERVAL=180,MAX_BYTES=8192,MAX_COORD=1e7;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const colorPattern=/^#[0-9a-f]{6}$/i,idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=MAX_COORD;
const decoder=new TextDecoder(),encoder=new TextEncoder();
const from64=value=>Uint8Array.from(atob(value),x=>x.charCodeAt(0));
const round=n=>Math.round(n*100)/100;

export function appendPreviewPoint(points,x,y){
  if(!finite(x)||!finite(y))return points;
  const point=[round(x),round(y)],last=points.at(-1);
  if(last&&Math.hypot(last[0]-point[0],last[1]-point[1])<.25)return points;
  if(points.length>=MAX_POINTS){
    const reduced=points.filter((_,i)=>i%2===0);
    if(reduced.at(-1)!==last)reduced.push(last);
    points.splice(0,points.length,...reduced);
  }
  points.push(point);return points;
}
export function validPreview(value){
  return value&&Array.isArray(value.points)&&value.points.length>=1&&value.points.length<=MAX_POINTS&&
    value.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(finite))&&colorPattern.test(value.color)&&
    Number.isFinite(value.width)&&value.width>=.5&&value.width<=16&&Number.isFinite(value.opacity)&&value.opacity>=0&&value.opacity<=100&&
    (value.elementId===null||typeof value.elementId==='string'&&idPattern.test(value.elementId));
}
export function scenePoint(app,event){
  const z=app.zoom?.value;
  if(!Number.isFinite(z)||z<=0)return null;
  const x=(event.clientX-(app.offsetLeft??0))/z-app.scrollX,y=(event.clientY-(app.offsetTop??0))/z-app.scrollY;
  return finite(x)&&finite(y)?[x,y]:null;
}
function presenceShape(p){
  if(!p||typeof p.limited!=='boolean'||!['teachers','students','editors','viewers'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=0&&p[k]<=64))return null;
  if(p.teachers+p.students!==p.editors+p.viewers)return null;
  return {teachers:p.teachers,students:p.students,editors:p.editors,viewers:p.viewers,limited:p.limited};
}

// Local optimistic ink comes from Excalidraw, never from this layer. The
// overlay only shows authenticated, encrypted transient peer strokes. It is
// not an Excalidraw element, is never replayed/acknowledged, and is never saved.
export function createTransientPreview({api,overlay,url,hosted,permitSource,enabled,key,onPresence=()=>{}}){
  let closed=false,timer,raf,local=null,remote=[],boundToken,delay=INTERVAL,serial=0,lastPresence='';
  const net=createSignalRTransport(url,{hosted,previewOnly:true,onDisconnect:clearRemote});
  function presence(p){
    const next=JSON.stringify(p);if(next!==lastPresence){lastPresence=next;onPresence(p);}
  }
  function clearRemote(){remote=[];presence(null);overlay.replaceChildren();}
  function reset(){
    serial++;local=null;boundToken=undefined;net.disconnect();clearRemote();
  }
  function sample(event){
    if(!local||event.pointerId!==local.pointerId)return;
    const point=scenePoint(api.getAppState(),event);
    if(point)appendPreviewPoint(local.points,...point);
  }
  function begin(tool,_,raw){
    const event=raw.nativeEvent??raw;
    if(closed||!enabled()||permitSource().role==='viewer'||tool.type!=='freedraw'||event.button!==0||event.isPrimary===false)return;
    const app=api.getAppState(),color=app.currentItemStrokeColor,width=app.currentItemStrokeWidth,opacity=app.currentItemOpacity;
    if(!colorPattern.test(color)||!Number.isFinite(width)||width<.5||width>16||!Number.isFinite(opacity)||opacity<0||opacity>100)return;
    local={id:crypto.randomUUID(),sequence:0,pointerId:event.pointerId,points:[],color,width,opacity};
    sample(event);
  }
  function end(raw){
    const event=raw?.nativeEvent??raw;
    if(!event||event.pointerId===local?.pointerId)local=null;
  }
  const offDown=api.onPointerDown(begin),offUp=api.onPointerUp((_,__,event)=>end(event));
  const move=e=>{if(local){for(const event of e.getCoalescedEvents?.()??[e])sample(event);sample(e);}};
  const blur=()=>end();
  window.addEventListener('pointermove',move,{passive:true,capture:true});
  window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',end,true);window.addEventListener('blur',blur);
  function paint(){
    if(raf)return;
    raf=requestAnimationFrame(()=>{
      raf=undefined;if(closed)return;
      const app=api.getAppState(),z=app.zoom?.value;
      if(!Number.isFinite(z)||z<=0){overlay.replaceChildren();return;}
      const actual=new Set(api.getSceneElementsIncludingDeleted().map(e=>e.id));
      const group=document.createElementNS('http://www.w3.org/2000/svg','g');
      group.setAttribute('transform','translate('+((app.offsetLeft??0)+app.scrollX*z)+' '+((app.offsetTop??0)+app.scrollY*z)+') scale('+z+')');
      for(const row of remote){
        if(row.elementId&&actual.has(row.elementId))continue;
        const path=document.createElementNS('http://www.w3.org/2000/svg','path');
        let d=row.points.map((p,i)=>(i?'L':'M')+p[0]+' '+p[1]).join(' ');
        if(row.points.length===1)d+=' l0.01 0';
        path.setAttribute('d',d);path.setAttribute('fill','none');path.setAttribute('stroke',row.color);
        path.setAttribute('stroke-width',String(row.width*2));path.setAttribute('stroke-opacity',String(row.opacity/100));
        path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
        group.append(path);
      }
      overlay.replaceChildren(group);
    });
  }
  const offScroll=api.onScrollChange(()=>{if(remote.length)paint();});
  const offChange=api.onChange(()=>{if(remote.length)paint();});
  const resize=()=>{if(remote.length)paint();};window.addEventListener('resize',resize);
  function aad(scope,id,sequence){return encoder.encode('tas-board-preview:v1:'+scope.workspace+':'+scope.board+':'+id+':'+sequence);}
  async function encode(scope){
    const stroke=local;if(!stroke?.points.length)return null;
    const app=api.getAppState(),elementId=app.newElement?.type==='freedraw'&&idPattern.test(app.newElement.id)?app.newElement.id:null;
    const payload={points:stroke.points.map(p=>[...p]),color:stroke.color,width:stroke.width,opacity:stroke.opacity,elementId};
    const sequence=++stroke.sequence,iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(scope,stroke.id,sequence)},await key,encoder.encode(JSON.stringify(payload)));
    if(local!==stroke||data.byteLength>MAX_BYTES)return null;
    return {strokeId:stroke.id,sequence,iv,ciphertext:new Uint8Array(data)};
  }
  async function decode(scope,frame){
    if(!uuid.test(frame?.sourceId)||!uuid.test(frame?.strokeId)||!Number.isSafeInteger(frame.sequence)||frame.sequence<1||frame.sequence>1e9||
      typeof frame.ciphertext!=='string'||frame.ciphertext.length>10924||typeof frame.iv!=='string'||frame.iv.length!==16)return null;
    try{
      const data=from64(frame.ciphertext),iv=from64(frame.iv);
      if(data.length<16||data.length>MAX_BYTES||iv.length!==12)return null;
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(scope,frame.strokeId,frame.sequence)},await key,data);
      const value=JSON.parse(decoder.decode(plain));return validPreview(value)?value:null;
    }catch{return null;}
  }
  async function tick(){
    if(closed)return;
    const generation=serial;
    try{
      if(!enabled()){if(boundToken||remote.length||local)reset();return;}
      const scope=permitSource();
      if(!net.connected||boundToken!==scope.token){
        net.disconnect();await net.connect(scope);
        if(closed||generation!==serial||!enabled()){net.disconnect();return;}
        boundToken=scope.token;
      }
      const update=scope.role==='viewer'?null:await encode(scope);
      if(closed||generation!==serial||!enabled())return;
      const response=await net.request('preview',update,1500);
      if(closed||generation!==serial||!enabled())return;
      if(!Array.isArray(response.previews)||response.previews.length>64)throw new Error('Invalid transient projection');
      const rows=await Promise.all(response.previews.map(frame=>decode(scope,frame)));
      if(closed||generation!==serial||!enabled())return;
      remote=rows.filter(Boolean);presence(presenceShape(response.participants));paint();delay=INTERVAL;
    }catch{
      if(!closed&&generation===serial){reset();delay=Math.min(2000,Math.max(500,delay*2));}
    }finally{if(!closed)timer=setTimeout(tick,delay);}
  }
  tick();
  return {
    get drawing(){return !!local&&net.connected&&enabled();},
    reset,
    close(){if(closed)return;closed=true;clearTimeout(timer);if(raf)cancelAnimationFrame(raf);reset();net.close();offDown();offUp();offScroll();offChange();window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',end,true);window.removeEventListener('blur',blur);window.removeEventListener('resize',resize);}
  };
}
