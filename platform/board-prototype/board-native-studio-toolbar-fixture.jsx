// Isolated chrome fixture only; real BoardChrome, no server/scene data.
import React from 'react';import {createRoot} from 'react-dom/client';import {BoardChrome} from './editor/board-shell.jsx';import './editor/board-shell.css';import './editor/board-chrome-appearance.css';
const api={getSceneElements:()=>[],getAppState:()=>({activeTool:{type:'freedraw'}}),onChange:()=>()=>{}};
window.puzzleClicks=0;
function Fixture(){const [panel,setPanel]=React.useState(''),[settings,setSettings]=React.useState(false);const params=new URLSearchParams(location.search),readOnly=params.has('readonly');return <div className="tas-board"><BoardChrome api={api} loaded={!params.has('loading')} readOnly={readOnly} showSettings={settings} setShowSettings={setSettings} panel={panel} setPanel={setPanel} filesToggle={null} attachments={[]} presence={null} display={null} openStudio={params.has('admitted')?()=>window.puzzleClicks++:undefined}/></div>}
createRoot(document.querySelector('#root')).render(<Fixture/>);
