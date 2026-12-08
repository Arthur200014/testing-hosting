import React from 'react';

const pens=[
  {name:'Чёрное перо',color:'#25252e',opacity:100},
  {name:'Синее перо',color:'#345ecf',opacity:100},
  {name:'Красное перо',color:'#cc4354',opacity:100},
  {name:'Зелёное перо',color:'#20815c',opacity:100},
  {name:'Жёлтый маркер',color:'#e4b829',opacity:35},
  {name:'Розовый маркер',color:'#d75e9d',opacity:35},
  {name:'Голубой маркер',color:'#39a8cc',opacity:35}
];

export function SyncIndicator({status}){
  const state=status==='Сохранено'?'synced':status==='Не сохранено'||status==='Создание контрольной точки'?'pending':status==='Загрузка доски'?'loading':status==='Нет доступа к занятию'?'denied':'problem';
  return <output id="status" role="status" aria-live="polite" data-sync-state={state}>{state==='synced'||state==='pending'?'':status}</output>;
}

function Glyph({type}){
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {type==='pen'?<><path d="m4 20 2-6L17 3l4 4L10 18l-6 2Z"/><path d="m14 6 4 4M6 14l4 4"/></>:type==='marker'?<><path d="m5 17 2-5L17 2l5 5-10 10-5 2-2-2Z"/><path d="m3 22 5-3M14 5l5 5"/></>:type==='pause'?<><path d="M9 5v14M15 5v14"/></>:type==='play'?<path d="m9 5 11 7-11 7V5Z"/>:type==='reset'?<><path d="M4 10a8 8 0 1 1 2 8M4 4v6h6"/></>:<><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 2h4"/></>}
  </svg>;
}

function LessonTimer(){
  const [running,setRunning]=React.useState(false),[elapsed,setElapsed]=React.useState(0);
  const started=React.useRef(null),accumulated=React.useRef(0);
  const update=()=>setElapsed(Math.floor((accumulated.current+(started.current===null?0:performance.now()-started.current))/1000));
  React.useEffect(()=>{if(!running)return;const id=setInterval(update,250);return()=>clearInterval(id);},[running]);
  const toggle=()=>{if(started.current===null){started.current=performance.now();setRunning(true);}else{accumulated.current+=performance.now()-started.current;started.current=null;setRunning(false);}update();};
  const reset=()=>{accumulated.current=0;started.current=null;setRunning(false);update();};
  const time=[Math.floor(elapsed/3600),Math.floor(elapsed/60)%60,elapsed%60].map(n=>String(n).padStart(2,'0')).join(':');
  return <div className="tas-timer" aria-label="Локальный таймер занятия"><span className="tas-clock-icon"><Glyph type="clock"/></span><span className="tas-clock" title="Время этого открытого редактора; не синхронизируется с участниками" data-testid="board-timer">{time}</span><button type="button" aria-label={running?'Приостановить таймер':'Запустить таймер'} title={running?'Пауза':'Старт'} onClick={toggle}><Glyph type={running?'pause':'play'}/></button><button type="button" aria-label="Сбросить таймер" title="Сбросить таймер" onClick={reset}><Glyph type="reset"/></button></div>;
}

export function BoardChrome({api,enabled,pen,onPen}){
  const choose=({color,opacity})=>{
    if(!api||!enabled)return;
    api.setActiveTool({type:'freedraw'});
    api.updateScene({appState:{currentItemStrokeColor:color,currentItemOpacity:opacity,currentItemStrokeWidth:opacity===100?2:4}});
    onPen(color+':'+opacity);
  };
  return <><header className="tas-board-header"><div className="tas-board-tab"><span className="tas-board-mark" aria-hidden="true">T</span><span>Доска</span></div><LessonTimer/></header>
    {enabled&&<div className="tas-pens" role="toolbar" aria-label="Быстрые перья и маркеры">{pens.map(p=><button type="button" key={p.name} aria-label={p.name} title={p.name} aria-pressed={pen===p.color+':'+p.opacity} onClick={()=>choose(p)} style={{'--pen-color':p.color}}><Glyph type={p.opacity===100?'pen':'marker'}/></button>)}</div>}
  </>;
}
