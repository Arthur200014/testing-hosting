// One local API, no A/B routing or hidden session acquisition. Pair and group
// share individual I/O, never crew construction or acceptance criteria.
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {isDeepStrictEqual} from 'node:util';
import {createSignalRTransport} from './editor/signalr-transport.mjs';
import {createScale06Session,prepareScale06Room,settleAll} from './scale06-session.mjs';
import {editorSnapshot} from './browser-probes.mjs';
import {waitForInkGate} from './scale06-ink-evidence.mjs';
import {installSplit40InkObserver} from './scale07-split40-first-visible.mjs';

const api='http://127.0.0.1:18081',site='http://127.0.0.1:8768';
const compact=s=>s.replaceAll('-','');
const need=(v,code)=>{if(!v)throw Error(code);};
const encoder=new TextEncoder(),decoder=new TextDecoder();
const pct=a=>a.length?[...a].sort((a,b)=>a-b)[Math.ceil(.95*a.length)-1]:null;
const scope=r=>({workspace:compact(r.workspace),board:'lesson-'+compact(r.lesson)});

export function validatePairPermit(v,r,at){
  const key=scope(r);
  need(v?.workspace===key.workspace&&v.board===key.board&&v.role==='editor'&&
    v.keyVersion===1&&typeof v.token==='string'&&v.token.length>0&&
    typeof v.sceneKey==='string'&&Buffer.from(v.sceneKey,'base64').length===32&&v.route==null&&
    Number.isSafeInteger(v.expiresAt)&&v.expiresAt*1000>at&&v.expiresAt*1000<=at+120000,'PAIR_PERMIT');
}

// Only keep invocation IDs, role + scope matches, never frame contents.
export function observePairJoin(ws,r,broken){
  const key=scope(r);let joined=null,request=null,closed=false;
  for(const direction of ['framesent','framereceived'])ws.on(direction,({payload})=>{
    try{
      for(const raw of payload.split('\u001e')){
        if(!raw)continue;
        const m=JSON.parse(raw);
        if(direction==='framesent'&&m.type===1&&['Join','JoinPreview'].includes(m.target)){
          need(!request&&typeof m.invocationId==='string','JOIN_SHAPE');
          request={id:m.invocationId,lane:m.target};
        }else if(direction==='framereceived'&&request&&m.type===3&&m.invocationId===request.id){
          const x=m.result;
          need(!closed&&!m.error&&x?.protocolVersion===1&&x.role==='editor'&&
            x.workspace===key.workspace&&x.board===key.board&&x.previewVersion===1,'JOIN_SCOPE');
          joined=request.lane;
        }
      }
    }catch{broken();}
  });
  ws.on('socketerror',broken);
  ws.on('close',()=>{closed=true;});
  return ()=>closed?null:joined;
}

// Count only transport events, never decode or retain payloads. "Peak" is
// the maximum overlapping socket lifetimes observed by this client adapter,
// not simultaneous server RPCs or a count of physical devices. A context
// retirement without a Playwright close event is not a recorded socket close.
export function pairWireMeter(){
  const init=()=>({opened:0,closed:0,retired:0,live:0,peak:0,sentFrames:0,receivedFrames:0,sentBytes:0,receivedBytes:0});
  const browser=init(),protocol=init();
  function track(kind){
    need(kind==='browser'||kind==='protocol','PAIR_WIRE');
    const w=kind==='browser'?browser:protocol;
    let active=false,done=false;
    const open=()=>{
      if(done||active)return;
      active=true;w.opened++;w.live++;w.peak=Math.max(w.peak,w.live);
    };
    function frame(direction,payload){
      if(done)return;
      // The first browser frame confirms an established socket. Protocol
      // clients also supply an explicit open event.
      open();
      w[direction+'Frames']++;w[direction+'Bytes']+=Buffer.byteLength(payload);
    }
    function finish(key){
      if(done)return;
      done=true;
      if(active){w.live--;w[key]++;}
    }
    return {open,sent:data=>frame('sent',data),received:data=>frame('received',data),
      closed:()=>finish('closed'),retired:()=>finish('retired')};
  }
  return {track,snapshot:()=>({browser:{...browser},protocol:{...protocol}})};
}

export function pairClients({rooms,browser,now,signal,tokenFor}){
  const crew=rooms.map((r,index)=>({...r,...{index,key:scope(r),real:index<4,head:0,expected:new Map(),writers:new Set(),
    members:[{slot:index,role:'teacher',subject:r.teacher},{slot:index+20,role:'student',subject:r.students[0].subject}]}}));
  return clientOperations({crew,browser,now,signal,tokenFor},false);
}

// Explicit test seam, not a second runner. No fallback to a pair, site, or
// credential. The caller must own the already admitted 10 x (1+3) fixture.
export function openGroupIO({crew,browser,now,signal,tokenFor}){
  const valid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)&&/[1-9a-f]/.test(x);
  need(Array.isArray(crew)&&crew.length===10&&signal?.aborted===false&&
    typeof tokenFor==='function'&&typeof now==='function'&&browser?.isConnected()&&browser.contexts().length===0&&
    crew.every((r,i)=>r.index===i&&r.real===(i<2)&&r.individualClassId===null&&r.teacherSlot===i&&
      [r.workspace,r.lesson,r.groupClassId,r.teacher].every(valid)&&isDeepStrictEqual(r.key,scope(r))&&
      r.head===0&&r.members?.length===4&&r.students?.length===3&&r.expected?.size===0&&r.writers?.size===0&&
      r.members.every((p,j)=>!p.context&&!p.session&&!p.page&&valid(p.subject)&&
        (j===0?p.role==='teacher'&&p.subject===r.teacher&&p.slot===i:
          p.role==='student'&&p.subject===r.students[j-1].subject&&p.slot===r.students[j-1].slot&&p.slot===10+3*i+j-1)))&&
    new Set(crew.flatMap(r=>[r.workspace,r.lesson,r.groupClassId,...r.members.map(p=>p.subject)])).size===70,
    'GROUP_CREW');
  return clientOperations({crew,browser,now,signal,tokenFor},true);
}

function clientOperations({crew,browser,now,signal,tokenFor},groups){
  const stats={permits:0,protocolBindings:0,peerInk:0,visibleStrokes:0,saves:0,idle:0,returns:0,
    wsOpened:0,wsClosed:0,contextsClosed:0};
  const meter=pairWireMeter();
  const timed={visible:[],ack:[],protocolPreview:[],rejoin:[]};
  const sockets=new Set();
  const wait=ms=>delay(ms,undefined,{signal});
  let error=false;
  const broken=()=>{error=true;};
  const check=()=>{signal.throwIfAborted();need(!error&&browser.isConnected(),'PAIR_CLIENT');};
  const url=(r,p)=>api+'/api/v1/'+p.role+'/board-prototype/lessons/'+r.lesson+'/permit';
  function permit(r,p,v){
    const t=Date.now();validatePairPermit(v,r,t);
    need(!r.scene||r.scene===v.sceneKey,'PAIR_SCENE');
    r.scene=v.sceneKey;
    // Leave one full second for native clock quantisation.
    p.until=now()+v.expiresAt*1000-t-1000;stats.permits++;
    return v;
  }
  async function connectProtocol(r,p){
    if(!p.session){
      p.after=0;p.ws=new Set();
      class Socket extends WebSocket {
        constructor(uri){
          super(uri);p.ws.add(this);sockets.add(this);stats.wsOpened++;
          const wire=this.wire=meter.track('protocol');
          this.addEventListener('open',wire.open);
          this.addEventListener('message',e=>wire.received(e.data));
          this.addEventListener('close',wire.closed);
          this.addEventListener('close',()=>{p.ws.delete(this);sockets.delete(this);stats.wsClosed++;});
        }
        send(data){super.send(data);this.wire.sent(data);}
      }
      p.session=createScale06Session({
        acquireIdentity:async(min,local)=>{local.throwIfAborted();check();return tokenFor(p.slot,min);},
        issuePermit:async(identity,local)=>{
          check();
          const response=await fetch(url(r,p),{method:'POST',headers:{Connection:'close',Authorization:'Bearer '+identity.token},
            redirect:'error',signal:AbortSignal.any([signal,local,AbortSignal.timeout(5000)])});
          need(response.status===200,'PAIR_PERMIT_HTTP');
          return permit(r,p,await response.json());
        },
        openTransport:async(v,local)=>{
          const key=await crypto.subtle.importKey('raw',Buffer.from(v.sceneKey,'base64'),'AES-GCM',false,['encrypt','decrypt']);
          const lane=opt=>createSignalRTransport(api,{WebSocketImpl:Socket,...opt});
          const links={durable:lane(),reader:lane({previewOnly:true}),writer:lane({previewOnly:true,previewPublisher:true})};
          const all=Object.values(links),close=()=>all.forEach(l=>l.close());
          local.addEventListener('abort',close,{once:true});
          try{
            check();local.throwIfAborted();
            await settleAll(all.map(l=>l.connect(v)));check();local.throwIfAborted();
            need(all.every(l=>l.connected),'PAIR_TRANSPORT');
            stats.protocolBindings++;return {key,links};
          }catch(e){close();throw e;}
          finally{local.removeEventListener('abort',close);}
        }
      });
    }
    await p.session.connect();check();
  }
  async function connectPage(r,p){
    check();
    const context=p.context=await browser.newContext({viewport:{width:1100,height:800},serviceWorkers:'block'});
    p.until=0;p.links=[];p.pending=new Set();p.retire=[];
    await context.route('**/*',route=>{
      const u=new URL(route.request().url());
      return (u.origin===site||u.origin===api&&u.href===url(r,p)||['data:','blob:'].includes(u.protocol))?
        route.continue():route.abort();
    });
    const page=p.page=await context.newPage();
    page.on('pageerror',broken);page.on('crash',broken);
    page.on('response',resp=>{
      if(resp.url()!==url(r,p)||resp.request().method()!=='POST')return;
      const task=(async()=>{need(resp.status()===200,'PAIR_PERMIT_HTTP');permit(r,p,await resp.json());})().catch(broken);
      p.pending.add(task);task.finally(()=>p.pending.delete(task));
    });
    page.on('websocket',ws=>{
      if(ws.url()!=='ws://127.0.0.1:18081/hubs/board-rt01'){broken();return;}
      p.links.push(observePairJoin(ws,r,broken));
      const wire=meter.track('browser');p.retire.push(wire.retired);
      ws.on('framesent',e=>wire.sent(e.payload));
      ws.on('framereceived',e=>wire.received(e.payload));
      ws.on('close',wire.closed);
    });
    await page.exposeFunction('__BOARD_SESSION_TOKEN',()=>tokenFor(p.slot,30000).token);
    await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{
      url:api,transport:'signalr',sessionProvider:true,metrics:true,session:{apiBase:api,role:p.role,lessonId:r.lesson}
    });
    await page.goto(site,{timeout:20000});
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено',null,{timeout:20000});
    await Promise.all(p.pending);check();
  }
  async function leave(r,p){
    if(!r.real){
      p.session?.disconnect();
      for(let i=0;p.ws?.size&&i<80;i++)await wait(50);
      need(!p.ws?.size,'PAIR_OLD_SOCKET');
    }else if(p.context){
      await p.context.close();await Promise.all(p.pending);
      need(p.page.isClosed()&&!browser.contexts().includes(p.context),'PAIR_OLD_PAGE');
      p.retire.forEach(retire=>retire());
      p.context=null;stats.contextsClosed++;
    }
  }
  const join=(r,p)=>r.real?connectPage(r,p):connectProtocol(r,p);
  async function encrypt(p,value,aad){
    const iv=new Uint8Array(randomBytes(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,...(aad?{additionalData:encoder.encode(aad)}:{})},
      p.session.key,encoder.encode(JSON.stringify(value)));
    return {iv,ciphertext:new Uint8Array(cipher)};
  }
  async function decrypt(p,f,aad){
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(f.iv,'base64'),
      ...(aad?{additionalData:encoder.encode(aad)}:{})},p.session.key,Buffer.from(f.ciphertext,'base64'));
    return JSON.parse(decoder.decode(bytes));
  }
  async function converge(r,participants=r.members){
    check();
    if(r.real){
      let last;
      for(let attempt=0;attempt<80;attempt++){
        const values=await Promise.all(participants.map(p=>p.page.evaluate(editorSnapshot)));
        const same=values.every(x=>x.status==='Сохранено'&&x.hash&&x.hash===values[0].hash&&x.active===r.head&&x.deleted===0);
        if(same&&last===values[0].hash)return last;
        last=same?values[0].hash:null;await wait(100);
      }
      throw Error('PAIR_CONVERGENCE');
    }
    await settleAll(participants.map(async p=>{
      const v=await p.session.request('replay',{after:p.after});
      need(!v.checkpoint&&!v.more&&Array.isArray(v.frames),'PAIR_REPLAY');
      for(const f of v.frames){
        need(f.seq===p.after+1&&r.expected.has(f.seq)&&isDeepStrictEqual(await decrypt(p,f),
          {elements:[r.expected.get(f.seq)],attachments:[]}),'PAIR_GEOMETRY');
        p.after=f.seq;
      }
      need(p.after===r.head,'PAIR_HEAD');
    }));
    return r.head;
  }
  async function read(p,lease,stroke,sequence,body,aad){
    const t=now();
    const v=await p.session.request('preview:wait',{after:-1},{lease});
    need(v.participants?.limited===false&&v.previews?.length===(stroke?1:0),'PAIR_PREVIEW');
    if(stroke){
      const f=v.previews[0];
      need(f.strokeId===stroke&&f.sequence===sequence&&isDeepStrictEqual(await decrypt(p,f,aad),body),'PAIR_PREVIEW_SCOPE');
      timed.protocolPreview.push(now()-t);
    }
  }
  async function writeProtocol(r,writer,peer){
    const participants=peer?[writer,peer]:[writer];
    const leases=await prepareScale06Room(participants.map(p=>p.session));
    return protocolStroke(r,writer,leases.get(writer.session),
      peer?(_,readOne)=>readOne(peer,leases.get(peer.session)):null);
  }
  async function protocolStroke(r,writer,lease,observe){
    const id=randomUUID(),e={id,type:'freedraw',x:200+r.index*3,y:200+r.head*5,width:90,height:25,angle:0,
      strokeColor:'#15803d',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:2,strokeStyle:'solid',roughness:0,
      opacity:100,groupIds:[],frameId:null,roundness:null,seed:r.head+1,version:1,versionNonce:r.head+1,isDeleted:false,
      boundElements:null,updated:Date.now(),link:null,locked:false,points:[[0,0],[30,10],[60,5],[90,25]],
      pressures:[],simulatePressure:true,lastCommittedPoint:null,index:null};
    for(let i=1;i<=3;i++){
      check();
      const body={points:e.points.slice(0,i+1),color:e.strokeColor,width:2,opacity:100,elementId:id};
      const aad='tas-board-preview:v1:'+r.key.workspace+':'+r.key.board+':'+id+':'+i;
      const value=await writer.session.request('preview:publish',{strokeId:id,sequence:i,...await encrypt(writer,body,aad)},{lease});
      need(value.limited!==true,'PAIR_PUBLISH');
      if(observe)await observe(i,async(p,readerLease)=>{
        await read(p,readerLease,id,i,body,aad);return true;
      });
    }
    const messageId=randomUUID(),packet={messageId,...await encrypt(writer,{elements:[e],attachments:[]}),fileIds:[]};
    const t=now(),ack=await writer.session.request('submit',packet,{lease});
    need(ack.messageId===messageId&&ack.seq===r.head+1,'PAIR_ACK');timed.ack.push(now()-t);
    r.expected.set(ack.seq,e);
    await writer.session.request('preview:publish',null,{lease});
    if(observe)await observe(0,async(p,readerLease)=>{await read(p,readerLease);return true;});
    return ack.seq;
  }
  async function writeBrowser(r,writer,peer){
    await heldStroke(r,writer,peer?[peer]:[],{check,wait},(updates,ms)=>{
      stats.peerInk+=updates;stats.visibleStrokes++;timed.visible.push(ms);
    });
  }
  async function write(r,away=false){
    check();
    const writer=r.members[away?0:r.head%2];
    const peer=away?null:r.members.find(p=>p!==writer);
    if(r.real)await writeBrowser(r,writer,peer);else await writeProtocol(r,writer,peer);
    r.head++;
    r.hash=await converge(r,away?[writer]:r.members);
    if(r.real){
      const ack=await writer.page.evaluate(()=>window.__BOARD_METRICS.acks.at(-1));
      need(ack?.seq===r.head&&Number.isFinite(ack.clientAckMs),'PAIR_BROWSER_ACK');timed.ack.push(ack.clientAckMs);
    }
    if(!away)r.writers.add(writer.slot);
    stats.saves++;
  }
  const online=(r,p)=>r.real?p.context&&!p.page.isClosed()&&
    ['Join','JoinPreview'].every(l=>p.links.some(get=>get()===l)):p.session.readyFor();
  async function confirmed(r){
    for(let i=0;i<60;i++){
      check();
      if(r.members.every(p=>online(r,p)&&p.until>now()))return;
      await wait(50);
    }
    throw Error('PAIR_OFFLINE');
  }
  async function connect(){
    check();need(browser.contexts().length===0,'PAIR_DIRTY');
    await settleAll(crew.map(async r=>{
      await settleAll(r.members.map(p=>join(r,p)));await converge(r);
    }));
    await settleAll(crew.map(confirmed));check();
    need(browser.contexts().length===8,'PAIR_CONTEXTS');
    return crew.flatMap(r=>r.members.map(p=>({slot:p.slot,room:r.index,workspace:r.workspace,lesson:r.lesson,
      role:'editor',subject:p.subject,browser:r.real,online:Boolean(online(r,p)),permitUntilLower:p.until})))
      .sort((a,b)=>a.slot-b.slot);
  }
  async function round(i){
    check();
    await settleAll(crew.map(async r=>{
      if(r.real||r.index%2===i%2)return write(r);
      await settleAll(r.members.map(p=>read(p)));await converge(r);stats.idle++;
    }));
    check();
    need(browser.contexts().length===8&&stats.saves===12*i&&stats.idle===8*i&&stats.visibleStrokes===4*i,'PAIR_MIX');
    need(new Set(crew.filter(r=>r.real).map(r=>r.hash)).size===4,'PAIR_ROOM_HASH');
    return {mixed:true,allWrote:crew.every(r=>r.writers.size===2),visibleBeforeRelease:stats.peerInk>=8*i};
  }
  async function recover(){
    check();
    const previous=crew.map(r=>r.head);
    await settleAll(crew.map(r=>leave(r,r.members[1])));
    for(let i=0;sockets.size>48&&i<40;i++)await wait(50);
    need(browser.contexts().length===4&&sockets.size===48,'PAIR_ABSENCE');
    await settleAll(crew.map(r=>write(r,true)));
    return settleAll(crew.map(async r=>{
      const p=r.members[1],t=now(),old=previous[r.index];
      need(r.head===old+1&&(r.real||p.after===old),'PAIR_ABSENT_WRITE');
      await join(r,p);
      need(await converge(r)===r.hash,'PAIR_REJOIN_HASH');await confirmed(r);
      timed.rejoin.push(now()-t);stats.returns++;
      return {room:r.index,rejoined:true,writeWhileAway:true,exactReplay:true};
    }));
  }
  function stop(){
    for(const r of crew)for(const p of r.members)p.session?.disconnect();
    for(const ws of sockets)ws.close();
    if(browser.isConnected())void browser.close().catch(()=>{});
  }
  signal.addEventListener('abort',stop,{once:true});
  if(groups){
    const member=(r,p)=>need(crew[r.index]===r&&r.members.includes(p)&&isDeepStrictEqual(r.key,scope(r)),'GROUP_MEMBER');
    const resources=()=>({liveSockets:sockets.size,liveContexts:browser.contexts().length,
      contextsClosed:stats.contextsClosed,wsOpened:stats.wsOpened,wsClosed:stats.wsClosed});
    return Object.freeze({check,wait,online,confirmed,converge,read,resources,
      join:(r,p)=>{check();member(r,p);return join(r,p);},
      leave:(r,p)=>{member(r,p);return leave(r,p);},
      protocolStroke:(r,w,lease,observe)=>{
        check();member(r,w);
        const peers=r.members.filter(p=>p!==w&&p.session?.readyFor());
        need(!r.real&&typeof observe==='function'&&w.session?.readyFor()&&lease===w.session.generation&&
          (peers.length===3||peers.length===2&&w===r.members[0]&&!peers.includes(r.members[1])&&
            r.members[1].ws?.size===0),'GROUP_OBSERVERS');
        return protocolStroke(r,w,lease,async(sequence,readOne)=>{
          const pending=new Set(peers),seen=new Set();
          await observe(sequence,async(p,readerLease)=>{
            need(pending.delete(p)&&readerLease===p.session.generation,'GROUP_READER');
            await readOne(p,readerLease);seen.add(p);return true;
          });
          need(seen.size===peers.length,'GROUP_MISSING_READER');
        });
      },
      measurements:({visible,ack,rejoin})=>{
        const {permits,protocolBindings,txBytes,rxBytes,wires}=metrics();
        // Keep only aggregate timing data. Empty series stay null, never 0.
        const samples={visible,ack:[...timed.ack,...ack],protocolPreview:timed.protocolPreview,rejoin};
        need(Object.values(samples).every(xs=>xs.every(ms=>Number.isFinite(ms)&&ms>=0)),'GROUP_TIMING');
        return {permits,protocolBindings,txBytes,rxBytes,wires,
          sampleCounts:Object.fromEntries(Object.entries(samples).map(([k,xs])=>[k,xs.length])),
          p95Ms:Object.fromEntries(Object.entries(samples).map(([k,xs])=>[k,pct(xs)]))};
      },
      release:()=>{
        check();need(!sockets.size&&!browser.contexts().length&&stats.wsOpened===stats.wsClosed&&
          stats.contextsClosed===10,'GROUP_DRAIN');
        signal.removeEventListener('abort',stop);
      }});
  }
  async function drain(){
    await settleAll(crew.flatMap(r=>r.members.map(p=>leave(r,p))));
    check();
    need(stats.wsOpened>0&&stats.wsOpened===stats.wsClosed&&stats.contextsClosed===12,'PAIR_DRAIN');
    signal.removeEventListener('abort',stop);
    return {liveSockets:sockets.size,liveContexts:browser.contexts().length,heads:crew.map(r=>r.head)};
  }
  function metrics(){
    const wires=meter.snapshot();
    return {...stats,wires,txBytes:wires.browser.sentBytes+wires.protocol.sentBytes,
      rxBytes:wires.browser.receivedBytes+wires.protocol.receivedBytes,
      p95Ms:Object.fromEntries(Object.entries(timed).map(([k,a])=>[k,pct(a)]))};
  }
  return {connect,round,recover,drain,metrics};
}

// In a pair there may be zero observers during recovery. In a group the
// absent member is never counted; every remaining observer must independently
// witness movement before release. Keep Pair40's original single-view gate.
export async function heldStroke(r,writer,peers,{check,wait},record){
  const group=r.members.length===4;
  need((group?peers.length===3||peers.length===2&&writer===r.members[0]&&
      !peers.includes(r.members[1])&&!r.members[1].context&&r.members[1].page?.isClosed():r.members.length===2&&peers.length<=1)&&
    r.members.includes(writer)&&peers.every(p=>r.members.includes(p))&&
    new Set([writer.page,...peers.map(p=>p.page)]).size===1+peers.length,'PAIR_AUDIENCE');
  const color=r.index%2?'#dc2626':'#242631',name=r.index%2?'Красное перо':'Чёрное перо';
  const page=writer.page,selector='[data-testid=board-preview-overlay] path';
  await page.getByRole('button',{name,exact:true}).click();
  await page.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  if(peers.length)await settleAll(peers.map(async peer=>{
    await peer.page.locator(selector).first().waitFor({state:'detached',timeout:5000});
    await peer.page.evaluate(installSplit40InkObserver,{selector,color});
  }));
  const x=290+(r.head%5)*70,y=320+(r.head%3)*60+r.index*5;
  await page.mouse.move(x,y);const first=Date.now();await page.mouse.down();
  try{
    for(let i=1;i<=16;i++){check();await page.mouse.move(x+i*7,y+(i%3)*9);await wait(50);}
    if(!peers.length)return;
    const gate=await waitForInkGate(peers);
    need(!gate.failed&&gate.checks.length===peers.length,'PAIR_INK_TIMEOUT');
    await settleAll(peers.map(async peer=>{
      const view=await peer.page.evaluate(()=>{
        const s=window.__S06_INK;s.observer.disconnect();
        return {updates:s.updates,first:s.first,foreign:s.foreign,firstAt:s.updatesAt?.[0],second:s.updatesAt?.[1]};
      });
      if(group){
        need(view.foreign===false&&Number.isSafeInteger(view.updates)&&view.updates>=2&&
          Number.isSafeInteger(view.firstAt)&&Number.isSafeInteger(view.second)&&
          view.firstAt>=first&&view.second>=view.firstAt&&view.second<=Math.min(Date.now(),first+5000),'GROUP_INK');
        record?.(view.updates,view.firstAt-first);
      }else{
        need(!view.foreign&&view.updates>=2&&view.first>=first,'PAIR_INK');
        record(view.updates,view.first-first);
      }
    }));
  }finally{if(!page.isClosed())await page.mouse.up();}
}
