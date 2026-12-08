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
export function newPageSpec(elements){
  const pages=boardPages(elements);
  const right=elements.filter(e=>!e.isDeleted).reduce((max,e)=>Math.max(max,Number.isFinite(e.x+e.width)?e.x+Math.max(0,e.width):0),80);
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
