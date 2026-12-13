// Test-only, two-module ESM build. No project Vite config, static assets,
// bundler, server or output directory. Both modules stay in memory.
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./editor',import.meta.url));
const transport='1b1588e706d26d0a512044a45cb56f37ec1177f3';
const route='c158846095722309a9c15a6e5900efb89fa41aa3';
const ensure=(value,reason)=>{if(!value)throw Error(reason);};

// In the test module, not a Playwright ordering heuristic. Only the read
// projection is visible to the driver. Never inspect frames or credentials.
function observe(){
  const rows=[],index=new WeakMap();
  const check=ok=>{if(!ok)throw Error('S07_SOCKET_PROBE_INVALID');};
  function arm(origin,hosted){
    const fixture=window.__BOARD_TEST_CONFIG;
    check(location.origin==='http://127.0.0.1:8768'&&!!window.__S07_DOCUMENT&&
      fixture?.metrics===true&&fixture.transport==='signalr'&&fixture.url===origin&&
      !hosted&&['http://127.0.0.1:18081','http://127.0.0.1:18082'].includes(origin)&&rows.length<32);
    if(!rows.length)Object.defineProperty(window,'__S07_SOCKET_ROLES',{value:()=>rows.map(row=>({...row}))});
  }
  function bind(socket,preview,publisher){
    check(!index.has(socket)&&(!publisher||preview));
    const row={id:crypto.randomUUID(),role:!preview?'durable':publisher?'preview-publish':'preview-receive',state:'opening'};
    socket.addEventListener('close',()=>{row.state='closed';},{once:true});
    index.set(socket,row);rows.push(row);
  }
  function joined(socket){
    const row=index.get(socket);check(row?.state==='opening');row.state='joined';
  }
  function reading(socket){
    const row=index.get(socket);check(row?.role==='preview-receive'&&row.state!=='closed');
    row.state='reading';
  }
  return {arm,bind,joined,reading};
}

// Only the two exact local modules consumed by the disposable browser probe.
// No disk output or third-party dependency is needed for this ESM graph.
export function socketRoleProbe(config){
  ensure(config?.mode==='scale07-disposable'&&config.root===root&&config.write===false&&
    config.configFile===false&&Object.keys(config).length===4,'S07_BUILD_NOT_DISPOSABLE');
  let used=false;
  const hash=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
  return (source,room)=>{
    ensure(!used,'S07_BUILD_ALREADY_USED');used=true;
    ensure(hash(source)===transport&&hash(room)===route,'S07_TRANSPORT_NOT_PINNED');
    const open='const socket=new WebSocketImpl(target.href);';
    const wait="result=await invoke('WaitPreview',[payload.after],timeout);";
    const validated="throw new Error('Invalid preview revision');";
    const code='const roleProbe=('+observe.toString()+')();\n'+source
      .replace(open,'roleProbe.arm(originalOrigin,hosted);'+open+'roleProbe.bind(socket,previewOnly,previewPublisher);')
      .replace('joined=true;','joined=true;roleProbe.joined(socket);')
      .replace(wait,'const observedSocket=active;'+wait)
      .replace(validated,validated+'if(active===observedSocket)roleProbe.reading(observedSocket);');
    return Object.freeze({'/signalr-transport.mjs':code,'/room-route.mjs':room});
  };
}

// Corroborate the whole socket set against Playwright's independent wire
// checks. No join token, session id, origin or frame is copied into the trace.
export async function socketRoles(page,wireCount,previous=[]){
  const rows=await page.evaluate(()=>window.__S07_SOCKET_ROLES?.());
  const lanes=['durable','preview-publish','preview-receive'];
  ensure(Array.isArray(rows)&&rows.length<=32&&new Set(rows.map(r=>r?.id)).size===rows.length&&
    rows.every(r=>r&&Object.keys(r).sort().join(',')==='id,role,state'&&
      typeof r.id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(r.id)&&
      lanes.includes(r.role)&&['opening','joined','reading','closed'].includes(r.state)),'S07_ROLE_PROOF_MISSING');
  if(rows.length!==wireCount)return null;
  if(previous.length)return previous.every(p=>rows.some(r=>r.id===p.id&&r.role===p.role&&r.state==='closed'));
  const live=rows.filter(r=>r.state!=='closed');
  return live.length===3&&lanes.every(l=>live.some(r=>r.role===l&&r.state===(l==='preview-receive'?'reading':'joined')))?live:null;
}
