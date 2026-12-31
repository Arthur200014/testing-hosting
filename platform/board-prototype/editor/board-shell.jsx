import React from "react";
import {CaptureUpdateAction,convertToExcalidrawElements} from "@excalidraw/excalidraw";
import {BASE_PAGE,PEN_PRESETS,boardPages,pageTarget,newPageSpec,timerLabel,statusKind,watchTextMatches,cameraView,cameraAt,cameraZoom,mapOverview,overviewPoint} from "./board-shell-model.mjs";

const glyphs={
  pen:<><path d="m15 4 5 5M4 20l5-1 12-12-5-5L4 14z"/><path d="M4 20h15"/></>,
  puzzle:<path d="M9 5V3a3 3 0 0 1 6 0v2h5v5h-2a3 3 0 0 0 0 6h2v5h-5v-2a3 3 0 0 0-6 0v2H4v-5h2a3 3 0 0 0 0-6H4V5Z"/>,
  marker:<><path d="m12 4 8 8-7 7-8-8zM5 11l-2 7 7-2M3 21h10"/></>,
  search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  settings:<><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="white"/><circle cx="15" cy="17" r="2" fill="white"/></>,
  play:<path d="m9 5 11 7-11 7z"/>,
  pause:<><path d="M9 5v14M15 5v14"/></>,
  reset:<><path d="M4 10a8 8 0 1 1 2 7M4 4v6h6"/></>,
  people:<><circle cx="9" cy="8" r="3"/><path d="M3 19v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5"/></>,
  file:<><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 13h6M9 17h6"/></>,
  plus:<path d="M12 5v14M5 12h14"/>,
  prev:<path d="m15 6-6 6 6 6"/>,
  next:<path d="m9 6 6 6-6 6"/>,
  pages:<><rect x="4" y="5" width="12" height="14" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/></>,
  fit:<><path d="M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/></>,
  fullscreen:<path d="M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5"/>,
  map:<><rect x="3" y="4" width="18" height="16" rx="2"/><rect x="7" y="8" width="7" height="6" rx="1"/><path d="M16 16h2"/></>,
  minus:<path d="M5 12h14"/>,
  help:<><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17h.01"/></>,
  close:<path d="m6 6 12 12M18 6 6 18"/>,
};
export function BoardIcon({name}){
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{glyphs[name]}</svg>;
}
function IconButton({icon,label,children,...props}){
  return <button type="button" className="tas-icon-button" title={label} aria-label={label} {...props}><BoardIcon name={icon}/>{children}</button>;
}
function LocalTimer(){
  const [elapsed,setElapsed]=React.useState(0),[start,setStart]=React.useState(null),[now,setNow]=React.useState(0);
  React.useEffect(()=>{
    if(start===null)return;
    const interval=setInterval(()=>setNow(performance.now()),250);
    return ()=>clearInterval(interval);
  },[start]);
  const total=elapsed+(start===null?0:Math.max(0,now-start));
  return <div className="tas-timer" aria-label="Локальный таймер занятия">
    <span title="Локальный таймер, не синхронизируется с другими участниками" className="tas-timer-value" data-testid="board-timer">{timerLabel(total)}</span>
    <IconButton icon={start===null?"play":"pause"} label={start===null?"Запустить таймер":"Пауза таймера"} onClick={()=>{
      const t=performance.now();if(start===null){setNow(t);setStart(t);}else{setElapsed(elapsed+Math.max(0,t-start));setStart(null);}
    }}/>
    <IconButton icon="reset" label="Сбросить таймер" onClick={()=>{setElapsed(0);setStart(null);}}/>
  </div>;
}
export function BoardStatus({status}){
  const kind=statusKind(status),[delayed,setDelayed]=React.useState(false);
  React.useEffect(()=>{
    setDelayed(false);if(kind!=="pending")return;
    const timeout=setTimeout(()=>setDelayed(true),1500);return ()=>clearTimeout(timeout);
  },[kind]);
  const visible=kind==="problem"?status:kind==="loading"?"Загрузка доски":kind==="pending"&&delayed?"Есть несинхронизированные изменения":"";
  return <><output id="status" hidden aria-hidden="true" data-sync={kind}>{status}</output>
    {visible&&<div className="tas-sync-notice" role="status" data-testid="board-sync-notice">{visible}</div>}
  </>;
}

function CanvasOverview({api}){
  const [map,setMap]=React.useState(()=>mapOverview(api.getSceneElements(),api.getAppState()));
  const svgRef=React.useRef(null);
  React.useEffect(()=>{
    let frame=0;
    const update=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;setMap(mapOverview(api.getSceneElements(),api.getAppState()));});};
    update();const off=api.onChange(update);
    return ()=>{off();cancelAnimationFrame(frame);};
  },[api]);
  const apply=state=>{if(state)api.updateScene({appState:state,captureUpdate:CaptureUpdateAction.NEVER});};
  const move=(dx,dy)=>{
    const app=api.getAppState(),v=cameraView(app);if(!v)return;
    apply(cameraAt(app,v.x+v.width/2+v.width*dx,v.y+v.height/2+v.height*dy));
  };
  if(!map)return <p>Обзор пока недоступен</p>;
  return <div className="tas-overview">
    <div className="tas-map-wrap">
      <svg ref={svgRef} viewBox="0 0 232 152" role="img" aria-label="Мини-карта содержимого и текущего положения камеры" data-testid="board-minimap">
        <rect x="0" y="0" width="232" height="152" rx="8" fill="#faf9fd"/>
        {map.marks.map((r,i)=><rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} rx="1" fill={r.page?"none":"#b3afbf"} stroke={r.page?"#aaa0c8":"none"}/>)}
        <rect x={map.view.x} y={map.view.y} width={map.view.width} height={map.view.height} rx="2" fill="#7957d520" stroke="#6941c6" strokeWidth="1.5" data-testid="board-map-camera"/>
      </svg>
      <button type="button" className="tas-map-target" aria-label="Переместить камеру по мини-карте" onClick={event=>{
        if(event.detail===0)return;
        const rect=svgRef.current.getBoundingClientRect();if(!rect.width||!rect.height)return;
        const scale=Math.min(rect.width/232,rect.height/152);
        const point=overviewPoint(map,(event.clientX-rect.left-(rect.width-232*scale)/2)/scale,(event.clientY-rect.top-(rect.height-152*scale)/2)/scale);
        if(point)apply(cameraAt(api.getAppState(),point.x,point.y));
      }} onKeyDown={event=>{
        const offsets={ArrowLeft:[-.25,0],ArrowRight:[.25,0],ArrowUp:[0,-.25],ArrowDown:[0,.25]};
        if(offsets[event.key]){event.preventDefault();event.stopPropagation();move(...offsets[event.key]);}
      }}/>
    </div>
    <div className="tas-overview-actions">
      <IconButton icon="prev" label="Камера влево" onClick={()=>move(-.25,0)}/>
      <IconButton icon="next" label="Камера вправо" onClick={()=>move(.25,0)}/>
      <IconButton icon="minus" label="Уменьшить масштаб карты" disabled={map.zoom<=.1} onClick={()=>apply(cameraZoom(api.getAppState(),-.1))}/>
      <button type="button" className="tas-page-count" aria-label="Вернуть масштаб 100 процентов" onClick={()=>{const app=api.getAppState(),v=cameraView(app);if(v)apply(cameraAt(app,v.x+v.width/2,v.y+v.height/2,1));}} data-testid="board-zoom-value">{Math.round(map.zoom*100)}%</button>
      <IconButton icon="plus" label="Увеличить масштаб карты" disabled={map.zoom>=10} onClick={()=>apply(cameraZoom(api.getAppState(),.1))}/>
    </div>
    <p>Щёлкните по карте или используйте стрелки. Камера и масштаб видны только вам.</p>
  </div>;
}

export function BoardChrome({api,readOnly,loaded,openStudio,toggleLessonFullscreen,showSettings,setShowSettings,panel,setPanel,filesToggle,attachments,presence,display}){
  const [tools,setTools]=React.useState(null),[pages,setPages]=React.useState([{id:BASE_PAGE,name:"Основной холст"}]),[page,setPage]=React.useState(BASE_PAGE);
  const filesOpen=panel==="files";
  const [query,setQuery]=React.useState(""),[searchResult,setSearchResult]=React.useState(null),[notice,setNotice]=React.useState("");
  const focusReturn=React.useRef(null),searchInput=React.useRef(null),paneRef=React.useRef(null);
  const lastTools=React.useRef(""),lastPages=React.useRef("");
  const usable=loaded&&!!api;
  React.useEffect(()=>{
    if(!api)return;
    const refresh=(elements,app)=>{
      const next={type:app.activeTool?.type,color:app.currentItemStrokeColor,opacity:app.currentItemOpacity,width:app.currentItemStrokeWidth};
      const nextKey=JSON.stringify(next);if(lastTools.current!==nextKey){lastTools.current=nextKey;setTools(next);}
      const list=boardPages(elements),key=JSON.stringify(list);
      if(lastPages.current!==key){lastPages.current=key;setPages(list);setPage(old=>list.some(p=>p.id===old)?old:BASE_PAGE);}
    };
    refresh(api.getSceneElements(),api.getAppState());
    return api.onChange(refresh);
  },[api]);
  const found=searchResult?.query===query?searchResult.rows:null;
  React.useEffect(()=>{
    if(!usable||panel!=="search"||!query.trim())return;
    return watchTextMatches(api,query,rows=>setSearchResult({query,rows}));
  },[api,usable,panel,query]);
  function closePanel(){setPanel("");focusReturn.current?.focus();}
  React.useEffect(()=>{
    if(!panel||filesOpen)return;
    (panel==="search"?searchInput.current:paneRef.current)?.focus();
    const key=e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();closePanel();}};
    document.addEventListener("keydown",key,true);return ()=>document.removeEventListener("keydown",key,true);
  },[panel,filesOpen]);
  function openPanel(name,e){if(panel===name){closePanel();return;}focusReturn.current=e.currentTarget;setPanel(name);setNotice("");if(name==="search"){setQuery("");setSearchResult(null);}}
  const choosePen=p=>{
    if(!usable||readOnly)return;
    api.setActiveTool({type:"freedraw",locked:true});
    api.updateScene({appState:{currentItemStrokeColor:p.color,currentItemOpacity:p.opacity,currentItemStrokeWidth:p.width},captureUpdate:CaptureUpdateAction.NEVER});
  };
  const goto=id=>{
    if(!usable)return;
    const target=pageTarget(api.getSceneElements(),id);
    if(id!==BASE_PAGE&&!target.length)return;
    if(target.length)api.scrollToContent(target,{fitToContent:true,animate:false});
    else api.updateScene({appState:{scrollX:0,scrollY:0,zoom:{value:1}},captureUpdate:CaptureUpdateAction.NEVER});
    setPage(id);
  };
  const addPage=()=>{
    if(!usable||readOnly)return;
    const elements=api.getSceneElementsIncludingDeleted(),spec=newPageSpec(elements);
    if(!Number.isFinite(spec.x)||Math.abs(spec.x)>100000000){setNotice("Не удалось разместить новую страницу");return;}
    const [frame]=convertToExcalidrawElements([spec]);
    api.updateScene({elements:[...elements,frame],captureUpdate:CaptureUpdateAction.IMMEDIATELY});
    api.scrollToContent([frame],{fitToContent:true,animate:false});
    setPage(frame.id);
  };
  const current=Math.max(0,pages.findIndex(p=>p.id===page));
  const fullscreen=async()=>{
    setNotice("");
    if(toggleLessonFullscreen){toggleLessonFullscreen();return;}
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
    catch{setNotice("Полноэкранный режим недоступен в этом окне");}
  };
  const studioAction=async()=>{
    // Leave only a legacy child-frame fullscreen; the parent lesson dialog remains mounted.
    if(document.fullscreenElement)try{await document.exitFullscreen();}catch{return;}
    if(usable&&!readOnly)openStudio?.();
  };
  return <>
    <div className="tas-board-top-left tas-panel" aria-label="Действия доски">
      <IconButton icon="search" label="Поиск по тексту" disabled={!usable} aria-expanded={panel==="search"} onClick={e=>openPanel("search",e)}/>
      {!readOnly&&<IconButton icon="settings" label="Настройки инструмента" disabled={!usable} aria-pressed={showSettings} onClick={()=>setShowSettings(v=>!v)}/>}
    </div>
    {!readOnly&&<IconButton icon="pen" label="Перья и маркеры" className="tas-icon-button tas-pen-toggle tas-panel" disabled={!usable} aria-expanded={panel==="pens"} aria-controls="tas-quick-pens" onClick={e=>openPanel("pens",e)}/>}
    {!readOnly&&<div id="tas-quick-pens" className="tas-pens tas-panel" data-compact-open={panel==="pens"} ref={panel==="pens"?paneRef:null} tabIndex={panel==="pens"?-1:undefined} role="group" aria-label="Быстрые перья и маркеры">
      {PEN_PRESETS.map(p=><button type="button" className="tas-pen" key={p.id} title={p.label} aria-label={p.label} aria-pressed={tools?.type==="freedraw"&&tools.color?.toLowerCase()===p.color&&tools.opacity===p.opacity&&tools.width===p.width} disabled={!usable} onClick={()=>{choosePen(p);if(panel==="pens")closePanel();}} style={{"--pen":p.color}}><BoardIcon name={p.opacity<100?"marker":"pen"}/></button>)}
      {!!openStudio&&<IconButton icon="puzzle" label="Интерактивы" className="tas-icon-button tas-studio-puzzle" disabled={!usable} onClick={studioAction}/>}
    </div>}
    {!readOnly&&!!openStudio&&<IconButton icon="puzzle" label="Интерактивы" className="tas-icon-button tas-studio-puzzle-compact tas-panel" disabled={!usable} onClick={studioAction}/>}
    <div className="tas-board-top-right">
      <LocalTimer/>
      <span className={"tas-role-label"+(readOnly?" tas-role-readonly":"")} data-testid={readOnly?"board-read-only":undefined}>{!loaded?"Подключение":readOnly?"Только просмотр":"Редактирование"}</span>
      {(presence||display?.roster?.length>0)&&<button type="button" className="tas-file-toggle tas-panel tas-presence-toggle" aria-label="Участники" aria-expanded={panel==="presence"} onClick={e=>openPanel("presence",e)}><BoardIcon name="people"/><span data-testid="board-presence-count">{presence?presence.teachers+presence.students:'—'}</span></button>}
      <button type="button" className="tas-file-toggle tas-panel" ref={filesToggle} aria-expanded={filesOpen} aria-controls="files" onClick={e=>openPanel("files",e)}><BoardIcon name="file"/><span>Вложения{attachments.length?" ("+attachments.length+")":""}</span></button>
    </div>
    <div className="tas-pages tas-panel" aria-label="Страницы доски">
      <IconButton icon="prev" label="Предыдущая страница" disabled={!usable||current===0} onClick={()=>goto(pages[current-1].id)}/>
      <button type="button" className="tas-page-count" aria-label="Обзор страниц" aria-expanded={panel==="pages"} disabled={!usable} onClick={e=>openPanel("pages",e)}><BoardIcon name="pages"/><span data-testid="board-page-count">{current+1} / {pages.length}</span></button>
      <IconButton icon="next" label="Следующая страница" disabled={!usable||current===pages.length-1} onClick={()=>goto(pages[current+1].id)}/>
      {!readOnly&&<IconButton icon="plus" label="Добавить страницу" disabled={!usable} onClick={addPage}/>}
    </div>
    {display?.title&&<div className="tas-board-caption" title={display.title} data-testid="board-active-title">{display.title}</div>}
    <div className="tas-viewport tas-panel" aria-label="Навигация по холсту">
      <IconButton icon="map" label="Мини-карта и масштаб" disabled={!usable} aria-expanded={panel==="map"} onClick={e=>openPanel("map",e)}/>
      <IconButton className="tas-icon-button tas-expanded-nav" icon="fit" label="Показать весь холст" disabled={!usable} onClick={()=>api.scrollToContent(api.getSceneElements(),{fitToContent:true,animate:false})}/>
      <IconButton className="tas-icon-button tas-expanded-nav" icon="fullscreen" label="Полноэкранный режим" onClick={fullscreen}/>
      <IconButton className="tas-icon-button tas-expanded-nav" icon="help" label="Горячие клавиши" aria-expanded={panel==="help"} onClick={e=>openPanel("help",e)}/>
    </div>
    {panel&&!filesOpen&&panel!=="pens"&&<section ref={paneRef} tabIndex={-1} className={"tas-popover tas-panel tas-popover-"+panel} aria-label={panel==="search"?"Поиск по тексту":panel==="pages"?"Обзор страниц":panel==="presence"?"Участники":panel==="map"?"Мини-карта и масштаб":"Горячие клавиши"}>
      <header><strong>{panel==="search"?"Поиск по тексту":panel==="pages"?"Страницы":panel==="presence"?"Участники":panel==="map"?"Мини-карта и масштаб":"Горячие клавиши"}</strong><IconButton icon="close" label="Закрыть панель" onClick={closePanel}/></header>
      {panel==="search"?<>
        <input ref={searchInput} aria-label="Текст для поиска" value={query} placeholder="Найти на доске" onChange={e=>{setQuery(e.target.value);setSearchResult(null);}}/>
        {found?.map(row=><button type="button" className="tas-result" key={row.id} onClick={()=>{api.scrollToContent(row.id,{animate:false});closePanel();}}>{row.text}</button>)}
        {query.trim()&&found?.length===0&&<p>Ничего не найдено</p>}
      </>:panel==="map"?<><CanvasOverview api={api}/><div className="tas-compact-nav-actions" aria-label="Дополнительные действия камеры">
        <IconButton icon="fit" label="Показать весь холст" disabled={!usable} onClick={()=>{api.scrollToContent(api.getSceneElements(),{fitToContent:true,animate:false});closePanel();}}/>
        <IconButton icon="fullscreen" label="Полноэкранный режим" onClick={()=>{closePanel();fullscreen();}}/>
        <IconButton icon="help" label="Горячие клавиши" aria-expanded={false} onClick={()=>setPanel("help")}/>
      </div></>:panel==="pages"?pages.map((p,i)=><button type="button" key={p.id} className="tas-result" aria-current={page===p.id?"page":undefined} onClick={()=>{goto(p.id);closePanel();}}>{i+1}. {p.name}</button>):panel==="presence"?<><p>Недавно активные участники нового редактора. Без дублирования вкладок.</p>{presence?<dl className="tas-shortcuts"><dt>Преподаватели</dt><dd>{presence.teachers}</dd><dt>Ученики</dt><dd>{presence.students}</dd><dt>Редактирование</dt><dd>{presence.editors}</dd><dt>Только просмотр</dt><dd>{presence.viewers}</dd></dl>:<p>Связь с предпросмотром прервана</p>}{presence?.limited&&<p>Список подключений неполный.</p>}{display?.roster?.length>0&&<div className="tas-roster"><strong>Состав класса</strong><p>По данным кабинета, не список подключений.</p><ul>{display.roster.map((name,i)=><li key={i}>{name}</li>)}</ul>{display.rosterLimited&&<p>Показаны первые 100 участников.</p>}</div>}</>:<dl className="tas-shortcuts"><dt>Выбор</dt><dd>V / 1</dd><dt>Прямоугольник</dt><dd>R / 2</dd><dt>Свободное рисование</dt><dd>P / 7</dd><dt>Текст</dt><dd>T / 8</dd><dt>Панорамирование</dt><dd>Пробел + перетаскивание</dd><dt>Отменить действие</dt><dd>Ctrl / Cmd + Z</dd></dl>}
    </section>}
    {notice&&<div className="tas-local-notice" role="status">{notice}<IconButton icon="close" label="Закрыть сообщение" onClick={()=>setNotice("")}/></div>}
  </>;
}
