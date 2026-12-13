import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {attachRoomBrowser,runTwoRoomBrowserDriver} from './scale07-two-room-driver.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>digest(JSON.stringify(stable(x)));
const wire=(socket,event,msg)=>socket.emit(event,{payload:JSON.stringify(msg)+String.fromCharCode(30)});
// Local event/DOM doubles only. No real browser, server, socket or database.
// Exercise actual driver, original ink helpers and existing criterion unchanged.
async function fixture(drop){
  const rooms=['a','b'].map((owner,i)=>({owner,workspace:'1'.repeat(32),board:'board-'+String(i+2).repeat(32),origin:'http://127.0.0.1:'+String(18081+i),boardId:[8,4,4,4,12].map(n=>String(i+2).repeat(n)).join('-'),store:[],head:0,held:false,pages:[],members:[]}));
  const revision=digest('tas-static-room-routing:v1\n'+rooms.map(r=>r.workspace+'|'+r.board+'|'+r.owner).sort().join('\n'));
  const calls={saved:0,reconnected:0,svg:0,held:0};const reads=new Set();let serial=0;
  class Page extends EventEmitter{
    constructor(room,role){super();this.room=room;this.role=role;this.online=true;this.elements=[];this.handlers={};this.roles=[];this.observers=[];this.paths=[];this.status='Сохранено';this.active=null;this.buttons=0;this.generation=0;this.init=[];
      const target={isConnected:true,querySelectorAll:()=>this.paths},self=this;
      class Observer{constructor(cb){this.cb=cb;this.records=[];this.active=true;self.observers.push(this);}observe(t){this.target=t;}disconnect(){this.active=false;}takeRecords(){return this.records.splice(0);}}
      const window={addEventListener:(k,fn)=>{(this.handlers[k]??=[]).push(fn);},__BOARD_EDITOR:{getAppState:()=>({activeTool:{type:'freedraw'},newElement:this.active}),getSceneElementsIncludingDeleted:()=>structuredClone(this.elements),getFiles:()=>({})}};
      if(drop!=='no-roles')window.__S07_SOCKET_ROLES=()=>this.roles.slice().reverse();
      const document={documentElement:{},visibilityState:'visible',hasFocus:()=>true,querySelector:s=>s==='#status'?{textContent:this.status}:target,querySelectorAll:()=>this.paths};
      this.vm=vm.createContext({window,document,MutationObserver:Observer,crypto:webcrypto,TextEncoder,Date,performance,structuredClone});
      this.ctx={routeWebSocket:async(_pattern,cb)=>{this.routeHandler=cb;}};
      this.mouse={move:async()=>this.move(),down:async()=>this.down(),up:async()=>this.up()};
    }
    context(){return this.ctx;}async addInitScript(fn){this.init.push(fn);}
    async evaluate(fn,arg){this.vm.arg=arg;return structuredClone(await vm.runInContext('('+fn.toString()+')(arg)',this.vm));}
    async waitForFunction(fn,arg){if(!await this.evaluate(fn,arg)){const e=Error('local condition missing');e.name='TimeoutError';throw e;}}
    async waitForTimeout(ms){tick(ms);if(!this.online&&this.role==='student'&&drop!=='missing-close')await this.connect();}
    getByRole(){return {click:async()=>{}};}locator(){return {first:()=>({waitFor:async()=>{assert.equal(this.paths.length,0);}})};}
    pointer(kind){if(drop==='pointerup'&&kind==='pointerup'&&this.room.owner==='a')return;for(const cb of this.handlers[kind]??[])cb({buttons:this.buttons,timeStamp:performance.now()});}
    trace(kind,id,seq){this.vm.window.__TAS_LOAD_WIRE.push({kind,id,seq,at:Date.now()});}
    async connect(){
      this.generation++;this.online=true;this.status='Сохранено';this.elements=structuredClone(this.room.store);
      if(this.generation>1)calls.reconnected++;
      const token='local-token-'+this.room.owner+this.role+this.generation,permit={workspace:this.room.workspace,board:this.room.board,role:'editor',token,route:{owner:this.room.owner,origin:this.room.origin,revision}};
      this.emit('response',{url:()=>this.room.origin+'/api/v1/'+this.role+'/board-prototype/boards/'+this.room.boardId+'/permit',status:()=>200,request:()=>({method:()=> 'POST'}),json:async()=>structuredClone(permit)});
      this.sockets=[];
      const lanes=['durable','preview-publish','preview-receive'];
      if(drop==='four')lanes.push('preview-receive');
      for(const lane of lanes){
        const row={id:webcrypto.randomUUID(),role:lane,state:lane==='preview-receive'?'reading':'joined'};
        if(lane==='preview-publish'&&['standby','false-publisher'].includes(drop))row.role='preview-receive';
        if(lane==='preview-publish'&&drop==='roles-reused')row.id=this.roles[0].id;
        this.roles.push(row);
        const ws=new EventEmitter();ws.url=()=>this.room.origin.replace('http:','ws:')+'/hubs/board-rt01';let closed=false;
        const close=async()=>{if(closed)return;closed=true;if(drop!=='missing-close')row.state='closed';ws.emit('close');this.online=false;this.status='Нет связи';};
        if(this.routeHandler)this.routeHandler({close,connectToServer:()=>({close})});
        this.emit('websocket',ws);this.sockets.push(ws);
        wire(ws,'framesent',{type:1,target:lane==='durable'?'Join':'JoinPreview',invocationId:'1',arguments:[token]});
        if(!(drop==='join'&&this.room.owner==='a'&&this.role==='student'&&lane==='durable'&&this.generation===2))wire(ws,'framereceived',{type:3,invocationId:'1',result:{protocolVersion:1,workspace:permit.workspace,board:permit.board,role:permit.role,routeOwner:permit.route.owner,routeRevision:revision}});
        if(lane==='preview-publish'&&drop==='false-publisher'){
          wire(ws,'framesent',{type:1,target:'PublishPreview',invocationId:'2',arguments:[null]});
          wire(ws,'framereceived',{type:3,invocationId:'2',result:{ok:true}});
        }
        if(lane==='preview-receive'){wire(ws,'framesent',{type:1,target:'WaitPreview',invocationId:'2',arguments:[0]});wire(ws,'framereceived',{type:3,invocationId:'2',result:{ok:true,...(drop==='bad-revision'?{}:{revision:0}),previews:[]}});}
      }
      await Promise.resolve();
    }
    async start(){for(const fn of this.init)await this.evaluate(fn);await this.connect();}
    async down(){assert.equal(this.room.held,false);this.room.held=true;this.buttons=1;this.active={id:this.room.owner+'-'+(this.room.head+1),type:'freedraw',isDeleted:false};this.strokeId='12345678-1234-1234-1234-'+String(++serial).padStart(12,'0');this.seq=0;this.pointer('pointerdown');this.trace('strokeStart',this.strokeId,null);calls.held++;}
    async move(){this.pointer('pointermove');if(!this.buttons)return;const peer=this.room.pages[1];if(!peer.online)return;this.seq++;if(this.seq>2)return;
      if(drop==='early-save'&&this.room.owner==='a'&&this.seq===1){const id='90',messageId='early';wire(this.sockets[0],'framesent',{type:1,target:'SubmitLegacy',invocationId:id,arguments:[{messageId}]});wire(this.sockets[0],'framereceived',{type:3,invocationId:id,result:{ok:true,seq:1,messageId}});}
      this.trace('dispatch',this.strokeId,this.seq);const p=this.sockets[1],q=peer.sockets[2],id=String(this.seq+2);
      wire(p,'framesent',{type:1,target:'PublishPreview',invocationId:id,arguments:[{strokeId:this.strokeId,sequence:this.seq}]});wire(p,'framereceived',{type:3,invocationId:id,result:{ok:true}});
      wire(q,'framesent',{type:1,target:'WaitPreview',invocationId:id,arguments:[this.seq]});wire(q,'framereceived',{type:3,invocationId:id,result:{ok:true,revision:this.seq,previews:[{strokeId:this.strokeId,sequence:this.seq}]}});
      peer.trace('decode',this.strokeId,this.seq);peer.trace('dom',this.strokeId,this.seq);
      if(drop==='ink'&&this.room.owner==='a')return;
      const path={nodeType:1,matches:s=>s==='path',querySelector:()=>null,contains:()=>false,getAttribute:k=>k==='stroke'?'#242631':'M0 0 L'+this.seq+' 1'};peer.paths=[path];
      for(const o of peer.observers)if(o.active)o.cb([{type:'childList',addedNodes:[path],removedNodes:[]}]);calls.svg++;
      // Actual passive guard sees a transient path in the other room when injected.
      if(drop==='cross'&&this.room.owner==='a'&&this.seq===1){const foreign=rooms[1].pages[0];for(const o of foreign.observers)if(o.active)o.cb([{type:'childList',addedNodes:[path],removedNodes:[path]}]);}
    }
    async up(){assert.equal(this.room.held,true);this.buttons=0;this.pointer('pointerup');this.room.held=false;this.room.store.push(this.active);this.room.head++;this.active=null;
      const messageId='local-operation-'+this.room.head,id=String(100+this.room.head);
      wire(this.sockets[0],'framesent',{type:1,target:'SubmitLegacy',invocationId:id,arguments:[{messageId}]});
      if(!(drop==='ack'&&this.room.owner==='a'))wire(this.sockets[0],'framereceived',{type:3,invocationId:id,result:{ok:true,seq:this.room.head,messageId}});
      for(const p of this.room.pages){p.paths=[];if(p.online)p.elements=structuredClone(this.room.store);}}
  }
  for(const room of rooms){
    for(const role of ['teacher','student']){const p=new Page(room,role);room.pages.push(p);room.members.push(await attachRoomBrowser(p,{apiBase:room.origin,role,boardId:room.boardId}));await p.start();}
    room.stored=async label=>{assert.equal(room.held,false,'durable read while pointer held');const key=room.owner+'|'+room.head+'|'+label;if(label.endsWith('-saved')&&!reads.has(key)){calls.saved++;reads.add(key);}return {head:room.head,hash:fingerprint(room.store),elements:structuredClone(room.store)};};
  }
  return {rooms,calls};
}
let time=100000;const tick=ms=>{time+=ms;};
test('browser event driver reaches existing two-room criterion and refuses missing observations',async()=>{
  const original=Date.now;Date.now=()=>time;
  try{
    const good=await fixture();assert.deepEqual(await runTwoRoomBrowserDriver(good.rooms),{status:'CRITERION_MATCH',rooms:2,members:4,strokes:4,reconnects:2,runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN'});assert.deepEqual(good.calls,{saved:4,reconnected:2,svg:4,held:4});
    for(const [drop,reason] of [['ink','HELD_GATE_FAILED'],['pointerup','POINTER_WINDOW_UNOBSERVED'],['join','RECONNECT_JOIN_MISSING'],['cross','CROSS_ROOM_INK'],['ack','DURABLE_ACK_MISSING'],['early-save','DURABLE_DURING_HELD']]){
      const f=await fixture(drop);await assert.rejects(runTwoRoomBrowserDriver(f.rooms),new RegExp(reason));
      if(drop==='ink'||drop==='pointerup')assert.equal(f.calls.saved,0);
    }
  }finally{Date.now=original;}
});

test('equal JoinPreview replies cannot substitute for role, single live publisher and actual close',async()=>{
  const original=Date.now;Date.now=()=>time;
  try{
    for(const [drop,reason] of [['bad-revision','BROWSER_EVIDENCE_INVALID'],['standby','JOIN_COVERAGE_MISSING'],['false-publisher','JOIN_COVERAGE_MISSING'],['four','JOIN_COVERAGE_MISSING'],
      ['no-roles','S07_ROLE_PROOF_MISSING'],['roles-reused','S07_ROLE_PROOF_MISSING'],['missing-close','OLD_SOCKETS_NOT_CLOSED']]){
      const f=await fixture(drop);await assert.rejects(runTwoRoomBrowserDriver(f.rooms),new RegExp(reason));
      if(drop!=='missing-close')assert.equal(f.calls.held,0);
    }
  }finally{Date.now=original;}
});
