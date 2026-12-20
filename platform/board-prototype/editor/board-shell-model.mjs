// UI-only models. Page frames use the existing Excalidraw element journal.
export const BASE_PAGE="base";
export const PEN_PRESETS=[
  {id:"graphite",label:"Чёрное перо",color:"#242631",opacity:100,width:2},
  {id:"blue",label:"Синее перо",color:"#2563eb",opacity:100,width:2},
  {id:"red",label:"Красное перо",color:"#dc2626",opacity:100,width:2},
  {id:"green",label:"Зелёное перо",color:"#16834a",opacity:100,width:2},
  {id:"yellow",label:"Жёлтый маркер",color:"#eab308",opacity:35,width:4},
  {id:"violet",label:"Фиолетовый маркер",color:"#8b5cf6",opacity:35,width:4},
];
export const isPage=e=>e.type==="frame"&&!e.isDeleted&&e.customData?.tasBoardPage===1;
export function boardPages(elements){
  return [{id:BASE_PAGE,name:"Основной холст"},...elements.filter(isPage).map((e,i)=>({id:e.id,name:e.name?.trim()||"Страница "+(i+2)}))];
}
export function pageTarget(elements,id){
  const active=elements.filter(e=>!e.isDeleted);
  if(id!==BASE_PAGE)return active.filter(e=>isPage(e)&&e.id===id);
  const pages=new Set(active.filter(isPage).map(e=>e.id));
  return active.filter(e=>!isPage(e)&&!pages.has(e.frameId));
}
// The page and overview use the same scene-space bounds, including rotation.
function elementOverviewBounds(e){
  if(e.isDeleted||![e.x,e.y,e.width,e.height].every(Number.isFinite))return null;
  const x=Math.min(e.x,e.x+e.width),y=Math.min(e.y,e.y+e.height);
  const w=Math.abs(e.width),h=Math.abs(e.height),a=Number.isFinite(e.angle)?e.angle:0;
  const width=Math.abs(Math.cos(a))*w+Math.abs(Math.sin(a))*h,height=Math.abs(Math.sin(a))*w+Math.abs(Math.cos(a))*h;
  const r={x:x+(w-width)/2,y:y+(h-height)/2,width,height};
  return [r.x,r.y,r.width,r.height,r.x+r.width,r.y+r.height].every(Number.isFinite)?r:null;
}
export function newPageSpec(elements){
  const pages=boardPages(elements);
  let right=80;
  for(const e of elements){
    const bounds=elementOverviewBounds(e);
    if(bounds)right=Math.max(right,bounds.x+bounds.width);
  }
  const last=pages.reduce((max,p)=>Math.max(max,Number(/^Страница (\d+)$/.exec(p.name)?.[1]??0)),pages.length);
  return {type:"frame",children:[],name:"Страница "+(last+1),x:right+160,y:80,width:960,height:680,customData:{tasBoardPage:1}};
}
export function timerLabel(ms){
  const seconds=Math.max(0,Math.floor(ms/1000)),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),rest=seconds%60;
  const pad=n=>String(n).padStart(2,"0");
  return hours?pad(hours)+":"+pad(minutes)+":"+pad(rest):pad(minutes)+":"+pad(rest);
}
export function statusKind(status){
  if(status==="Сохранено")return "ready";
  if(status==="Не сохранено")return "pending";
  if(status==="Загрузка доски")return "loading";
  if(status==="Создание контрольной точки")return "checkpoint";
  return "problem";
}
export function textMatches(elements,query){
  const q=query.trim().toLocaleLowerCase("ru");
  if(!q)return [];
  return elements.filter(e=>!e.isDeleted&&e.type==="text"&&String(e.originalText??e.text??"").toLocaleLowerCase("ru").includes(q))
    .slice(0,30).map(e=>({id:e.id,text:String(e.originalText??e.text??"").slice(0,140)}));
}

// Search follows the already-authorized editor scene, without new requests or writes.
export function watchTextMatches(api,query,onMatches,{
  schedule=callback=>requestAnimationFrame(callback), cancel=frame=>cancelAnimationFrame(frame),
}={}){
  if(!query.trim()){onMatches([]);return ()=>{};}
  let frame=null,last=null,stopped=false;
  const refresh=()=>{
    frame=null;
    if(stopped)return;
    const rows=textMatches(api.getSceneElements(),query);
    if(last&&rows.length===last.length&&rows.every((row,i)=>row.id===last[i].id&&row.text===last[i].text))return;
    last=rows;
    onMatches(rows);
  };
  const unsubscribe=api.onChange(()=>{
    if(!stopped&&frame===null)frame=schedule(refresh);
  });
  refresh();
  return ()=>{
    stopped=true;
    unsubscribe();
    if(frame!==null)cancel(frame);
  };
}

/** Camera-only helpers. Do not write scene records or change selected elements. */
export function cameraView(app){
  const z=app.zoom?.value,w=app.width,h=app.height,x=app.scrollX,y=app.scrollY;
  if(![z,w,h,x,y].every(Number.isFinite)||z<=0||w<=0||h<=0)return null;
  return {x:-x,y:-y,width:w/z,height:h/z,zoom:z};
}
export function cameraAt(app,x,y,zoom=app.zoom?.value){
  if(!cameraView(app)||![x,y,zoom].every(Number.isFinite)||zoom<=0)return null;
  const z=Math.min(10,Math.max(.1,Math.round(zoom*100)/100));
  return {scrollX:app.width/(2*z)-x,scrollY:app.height/(2*z)-y,zoom:{value:z}};
}
export function cameraZoom(app,delta){
  const v=cameraView(app);
  if(!v||!Number.isFinite(delta))return null;
  return cameraAt(app,v.x+v.width/2,v.y+v.height/2,Math.max(.1,v.zoom+delta));
}
export function mapOverview(elements,app){
  const v=cameraView(app);if(!v)return null;
  let left=v.x,top=v.y,right=v.x+v.width,bottom=v.y+v.height;
  const marks=[];
  for(const e of elements){
    const r=elementOverviewBounds(e);if(!r)continue;
    left=Math.min(left,r.x);top=Math.min(top,r.y);right=Math.max(right,r.x+r.width);bottom=Math.max(bottom,r.y+r.height);
    if(marks.length<180)marks.push({...r,page:isPage(e)});
  }
  const spanX=Math.max(1,right-left),spanY=Math.max(1,bottom-top);
  if(![spanX,spanY].every(Number.isFinite))return null;
  const scale=Math.min(208/spanX,128/spanY),offsetX=(232-spanX*scale)/2,offsetY=(152-spanY*scale)/2;
  const project=r=>({x:offsetX+(r.x-left)*scale,y:offsetY+(r.y-top)*scale,width:Math.max(1,r.width*scale),height:Math.max(1,r.height*scale)});
  return {left,top,scale,offsetX,offsetY,zoom:v.zoom,view:project(v),marks:marks.map(r=>({...project(r),page:r.page}))};
}
export function overviewPoint(map,x,y){
  if(!map||![x,y,map.scale].every(Number.isFinite)||map.scale<=0)return null;
  const p={x:map.left+(x-map.offsetX)/map.scale,y:map.top+(y-map.offsetY)/map.scale};
  return Number.isFinite(p.x)&&Number.isFinite(p.y)?p:null;
}
