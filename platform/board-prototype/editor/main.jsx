import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Excalidraw, CaptureUpdateAction, convertToExcalidrawElements, getFreeDrawSvgPath, exportToCanvas } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import './board-shell.css';
import {BoardChrome,BoardIcon,BoardStatus} from './board-shell.jsx';
import { connectScene, lessonPermit } from './scene-client.mjs';
import { createPersonalThumbnailPublisher } from './personal-board-thumbnail.mjs';
import { bindRoomRoute } from './room-route.mjs';
import { hostedBoardPrefix, boardDisplayContext } from '../../lesson-board-ui.mjs';
import { applyBoardChromeAppearance } from './board-chrome-appearance';
// Local fonts only; no vendor/CDN subscription or remote asset dependency.
window.EXCALIDRAW_ASSET_PATH = new URL('./excalidraw-assets/', document.baseURI).href;
let client, thumbnailPublisher, starting = false;
let config = window.__BOARD_TEST_CONFIG;

function App() {
  const [readOnly,setReadOnly]=React.useState(false);
  const [status, setStatus] = React.useState('Загрузка доски');
  const [checkpointBusy,setCheckpointBusy]=React.useState(false),[checkpointStatus,setCheckpointStatus]=React.useState('');
  const [loaded,setLoaded]=React.useState(false),[attachments,setAttachments]=React.useState([]),[fileError,setFileError]=React.useState('');
  // Board drawers and popovers share one owner so only the visible panel handles Escape.
  const [panel,setPanel]=React.useState(''),[showSettings,setShowSettings]=React.useState(false);
  const filesOpen=panel==='files';
  const filesToggle=React.useRef(null),filesClose=React.useRef(null),previewOverlay=React.useRef(null);
  const [presence,setPresence]=React.useState(null);
  const closeFiles=()=>{setPanel('');filesToggle.current?.focus();};
  React.useEffect(()=>{
    if(!filesOpen) return;
    filesClose.current?.focus();
    const onKey=event=>{if(event.key==='Escape'){event.preventDefault();closeFiles();}};
    document.addEventListener('keydown',onKey);
    return ()=>document.removeEventListener('keydown',onKey);
  },[filesOpen]);
  React.useEffect(()=>{
    const pending=()=>Boolean(client?.hasPendingChanges());
    window.__TAS_BOARD_HAS_PENDING=pending;
    const closePreview=event=>{if(!event.persisted)thumbnailPublisher?.close();};
    window.addEventListener('pagehide',closePreview);
    return ()=>{delete window.__TAS_BOARD_HAS_PENDING;delete window.__TAS_BOARD_FLUSH_THUMBNAIL;window.removeEventListener('pagehide',closePreview);thumbnailPublisher?.close();};
  },[]);
  if (!config) return <p>Откройте доску через изолированный тестовый runner.</p>;
  return <div className={'tas-board'+(showSettings?' tas-tool-settings':'')}><Excalidraw langCode="ru-RU" theme="light" viewModeEnabled={!loaded||readOnly} excalidrawAPI={api => {
    if (client || starting) return;
    starting = true;
    // Test harness can inspect the real editor state; no substitute scene model.
    window.__BOARD_EDITOR = api;
    const start = async () => {
      // Isolated load harness can supply a token from ordinary API re-login.
      // This never bypasses permit issuance or adds an API/relay credential.
      const getPermit = async () => {
        const accessToken = config.sessionProvider ? await window.__BOARD_SESSION_TOKEN() : config.session.accessToken;
        try { return await lessonPermit({...config.session, accessToken}); }
        catch (error) {
          if (error.status !== 401 || config.session.apiBase !== location.origin) throw error;
          const restored = await fetch(config.session.apiBase + '/api/v1/' + config.session.role + '-sessions/current',
            {credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
          if (restored.status !== 200) throw error;
          const session = await restored.json();
          const claims = token => JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
          const previous = claims(accessToken);
          const renewed = claims(session.accessToken);
          if (['sub', 'workspace_id', 'membership_id', 'role', 'workspace_role'].some(key => previous[key] !== renewed[key])) throw error;
          config.session.accessToken = session.accessToken;
          return lessonPermit(config.session);
        }
      };
      const permit = config.session ? await getPermit() : config.permit;
      if (config.session && permit.keyVersion !== 1) throw new Error('Unsupported scene key version');
      setReadOnly(permit.role === 'viewer');
      const sceneKey = config.session ? permit.sceneKey : config.sceneKey;
      const isolated=Boolean(config.session&&config.transport==='signalr'&&!hostedBoardPrefix()&&location.protocol==='http:'&&location.hostname==='127.0.0.1');
      const routeBinding=bindRoomRoute(permit,config.url,isolated,config.session?getPermit:undefined);
      thumbnailPublisher = createPersonalThumbnailPublisher(config.session,exportToCanvas);
      client = connectScene({ ...config, ...routeBinding, permit, sceneKey, api, onDurableScene:thumbnailPublisher?.offer, CaptureUpdateAction, convertToExcalidrawElements, getFreeDrawSvgPath, flushInk:flushSync, status: setStatus, onHandoffPaused:paused=>flushSync(()=>setReadOnly(paused||permit.role==='viewer')), onRoleInvalidated:()=>{thumbnailPublisher?.close();flushSync(()=>setReadOnly(true));}, onReady:()=>setLoaded(true), onAttachments:setAttachments, previewOverlay:previewOverlay.current,onPresence:setPresence, onApplied:config.metrics?entry=>{const m=window.__BOARD_METRICS;if(m.applied.length<2000)m.applied.push(entry);else m.dropped++;}:undefined,onAcknowledged:config.metrics?entry=>{const m=window.__BOARD_METRICS;if(m.acks.length<2000)m.acks.push(entry);else m.dropped++;}:undefined });
      if(thumbnailPublisher)window.__TAS_BOARD_FLUSH_THUMBNAIL=()=>thumbnailPublisher.flush(client.durablePreviewRevision);
      if(isolated&&client.prepareHandoff&&client.completeHandoff)window.__TAS_BOARD_HANDOFF=Object.freeze({prepare:()=>client.prepareHandoff(),complete:()=>client.completeHandoff()});
    };
    start().catch(() => setStatus('Нет доступа к занятию'));
  }} onChange={(elements,appState,files) => client?.changed(elements,files)} initialData={{appState:{currentItemFontFamily:1,viewBackgroundColor:'transparent'}}}
    UIOptions={{canvasActions:{loadScene:false,saveAsImage:false,export:false,changeViewBackgroundColor:false,toggleTheme:false}}}/>
    <svg className="tas-preview-overlay" ref={previewOverlay} data-testid="board-preview-overlay" aria-hidden="true"/>
    <BoardStatus status={status}/>
    <BoardChrome api={loaded?window.__BOARD_EDITOR:null} readOnly={readOnly} loaded={loaded} openStudio={config.nativeStudio&&config.session?.role==='teacher'?()=>window.parent.postMessage({type:'tas:open-native-studio'},location.origin):undefined} toggleLessonFullscreen={config.lessonFullscreen?()=>window.parent.postMessage({type:'tas:toggle-lesson-fullscreen'},location.origin):undefined} showSettings={showSettings} setShowSettings={setShowSettings} panel={panel} setPanel={setPanel} filesToggle={filesToggle} attachments={attachments} presence={presence} display={loaded?boardDisplayContext(config.display,config.session?.role):null}/>
    <aside id="files" className="tas-panel" aria-label="Вложения доски" data-open={filesOpen} hidden={!filesOpen}>
      <header><strong>Вложения доски</strong><button type="button" className="tas-icon-button" ref={filesClose} aria-label="Закрыть вложения" title="Закрыть вложения" onClick={closeFiles}><BoardIcon name="close"/><span className="tas-visually-hidden">Закрыть вложения</span></button></header>
      {config.session?.role==='teacher'&&<><button type="button" className="tas-file-action" data-testid="board-checkpoint" disabled={!loaded||readOnly||checkpointBusy} onClick={async()=>{setCheckpointBusy(true);try{const base=await client.checkpoint();setCheckpointStatus('Контрольная точка: '+base);}catch(e){setCheckpointStatus(e.message);}finally{setCheckpointBusy(false);}}}>Создать контрольную точку</button><output data-testid="checkpoint-status">{checkpointStatus}</output></>}
      <label className="tas-file-picker"><BoardIcon name="plus"/><span>Добавить PNG, JPEG или PDF</span><input data-testid="board-file" type="file" accept="image/png,image/jpeg,application/pdf" disabled={!loaded||readOnly} onChange={async e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file){setFileError('');try{await client.addFile(file);}catch(error){setFileError(error.message);}}}}/></label>
      {fileError&&<p role="alert">{fileError}</p>}
      {attachments.map(f=><div key={f.id}><button type="button" className="tas-file-action" data-testid="board-download" onClick={async()=>{setFileError('');try{await client.downloadFile(f.id);}catch{setFileError('Нет доступа к файлу');}}}><BoardIcon name="file"/><span>{f.name}</span></button></div>)}
    </aside>
  </div>;
}
const root = createRoot(document.getElementById('root'));
function renderEditor() {
  if (config?.metrics) window.__BOARD_METRICS = {startedAt:Date.now(),applied:[],acks:[],dropped:0};
  root.render(<App/>);
}
renderEditor();

const hostedPilot = hostedBoardPrefix();
if (!config && window.parent !== window && (hostedPilot || location.hostname === '127.0.0.1')) {
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin) return;
    if (event.data?.type === 'tas:refresh-board-session' && config?.session && typeof event.data.accessToken === 'string') {
      config.session.accessToken = event.data.accessToken;
      return;
    }
    if (event.data?.type === 'tas:board-chrome-appearance') {
      if (hostedPilot && config?.session) applyBoardChromeAppearance(event.data);
      return;
    }
    if (config) return;
    const { type, relay, session, display, nativeStudio, lessonFullscreen } = event.data ?? {};
    if (type !== 'tas:open-lesson-board' || !['teacher','student'].includes(session?.role) || !session.accessToken) return;
    try {
      if (![relay, session.apiBase].every(value => {
        const url = new URL(value);
        return hostedPilot ? value === location.origin :
          url.protocol === location.protocol && url.hostname === '127.0.0.1' && url.origin === value;
      }) || (location.protocol === 'https:' && relay !== location.origin)) return;
    } catch { return; }
    // Loopback harness exercises the unchanged cabinet URL and postMessage path.
    const testTransport = !hostedPilot && location.protocol==='http:' && location.hostname==='127.0.0.1' && window.__BOARD_TEST_TRANSPORT==='signalr' ? 'signalr' : undefined;
    const marker=document.querySelector('meta[name="tas-board-transport"]')?.content;
    const selectedTransport=hostedPilot&&(marker==='signalr'||marker==='signalr-test')?'signalr':testTransport;
    const scheduled=typeof session.lessonId==='string'&&!session.classId&&!session.boardId&&!session.personalPreview;
    config = { url:relay, session, display:boardDisplayContext(display,session.role), nativeStudio:scheduled&&session.role==='teacher'&&nativeStudio===true, lessonFullscreen:scheduled&&lessonFullscreen===true, ...(selectedTransport ? {transport:selectedTransport} : {}) };
    renderEditor();
  });
}
