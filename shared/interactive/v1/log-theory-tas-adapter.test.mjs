import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {logTheoryMaterial,validLogTheoryAction,validLogTheoryInk,validLogTheoryCursor,mergeLogTheoryPatch,logTheoryReduce,createLogTheoryTasAdapter} from './log-theory-tas-adapter.mjs';
const html=await readFile(new URL('../../../EGA/7/лог-теория.html',import.meta.url),'utf8');
const qsrc=html.slice(html.indexOf('const QS='),html.indexOf("const grid=$('s7grid')"));
const qs=vm.runInNewContext(qsrc+';QS');
const tileSource=html.slice(html.indexOf('const TILES='),html.indexOf(",shelf=$('s6shelf')"));const tiles=vm.runInNewContext(tileSource+';TILES');
const action=patch=>({type:'patch',patch});const practice=(solved,hintKind,question,tip=null,reset=false)=>({solved,hintKind,question,tip,reset});
test('all 8 real logarithm answers and domino chain satisfy independent arithmetic',()=>{
 const log=(a,b)=>Math.log(b)/Math.log(a);
 const expected=[log(7,1),log(9,9),log(3,81),Math.pow(2,log(2,8)+log(2,4)),log(5,250)-log(5,2),log(2,8**2),log(3,32)/log(3,2),log(Math.sqrt(5),25)];
 assert.equal(qs.length,expected.length);for(let i=0;i<qs.length;i++)assert.ok(Math.abs(+qs[i].a-expected[i])<1e-10,qs[i].q);
 assert.equal(tiles.length,4);for(let i=1;i<tiles.length;i++)assert.equal(tiles[i-1][1],tiles[i][0]);assert.ok(Math.abs(tiles.reduce((v,[a,b])=>v*log(a,b),1)-2)<1e-10);
});
test('strict field grammar, only finite practice hint IDs and fixed anchored ink',()=>{
 for(const p of [{s1:{a:5,n:3},done:['s1']},{s2:{n:5,touched:3}},{s3:{A:3,B:2,OP:'−'}},{s4:{k:4}},{s5:{a:null}},{s6:{order:['2-5','7-9','3-2','5-7'],placed:[[3,2],[2,5]]}},{s7:practice([0,2],'correct',2)},{s7:practice([0],'error',2,2)},{s7:practice([],'idle',null,null,true)}])assert.ok(validLogTheoryAction(action(p)),JSON.stringify(p));
 for(const p of [{s1:{a:1,n:5}},{s2:{n:4,touched:4}},{s3:{A:1,B:2,OP:'<img>'}},{s6:{order:['2-5','2-5','3-2','5-7'],placed:[]}},{s6:{order:['2-5','7-9','3-2','5-7'],placed:[[2,5]]}},{s7:practice([0,0],'correct',0)},{s7:practice([0],'complete',null)},{s7:{...practice([0],'correct',0),hint:'private user input'}},{score:100},{done:['s8']}])assert.equal(validLogTheoryAction(action(p)),false,JSON.stringify(p));
 const ink={epoch:0,rev:1,anchor:'s7',color:'#b0392b',width:4,done:false,points:[[5,10],[1000,900]]};assert.ok(validLogTheoryInk(ink));assert.equal(validLogTheoryInk({...ink,anchor:'unregistered'}),false);assert.equal(validLogTheoryInk({...ink,points:Array(257).fill([0,0])}),false);
 assert.ok(validLogTheoryCursor({anchor:'hero',x:10,y:100,rev:2}));assert.equal(validLogTheoryCursor({anchor:'s8',x:10,y:100,rev:2}),false);
});
test('monotonic progress and concurrent practice merge is deterministic; reset explicit and nonsticky',()=>{
 let state={boardEpoch:0,done:[],s7:practice([],'idle',null)};
 state=logTheoryReduce(state,action({done:['s1']}));state=logTheoryReduce(state,action({done:['s2']}));assert.deepEqual(state.done,['s1','s2']);
 state=logTheoryReduce(state,action({s7:practice([0,2],'correct',2)}));state=logTheoryReduce(state,action({s7:practice([1],'correct',1)}));assert.deepEqual(state.s7.solved,[0,1,2]);
 state=logTheoryReduce(state,action({s7:practice([0,3,4,5,6,7],'correct',7)}));assert.equal(state.s7.hintKind,'complete');assert.equal(state.s7.solved.length,8);assert.ok(state.done.includes('s7'));
 state=logTheoryReduce(state,action({s7:practice([],'idle',null,null,true)}));assert.deepEqual(state.s7.solved,[]);assert.equal(state.s7.reset,false);assert.ok(state.done.includes('s7'));
 const queued=mergeLogTheoryPatch({s7:practice([],'idle',null,null,true)},{s7:practice([0],'correct',0)});assert.ok(queued.s7.reset);assert.ok(validLogTheoryAction(action(queued)));
 state=logTheoryReduce(state,action(queued));assert.deepEqual(state.s7.solved,[0]);assert.equal(state.s7.reset,false);
});
test('shared runtime: personal scope and anchored local erase/cursor do not publish grade data',async()=>{
 const handlers=new Map(),events=[],heads={shared:0,personal:0};let status,view;
 const channel={session:{materialId:logTheoryMaterial,materialVersion:1,mode:'teacher-led',participantCount:2,participantSlot:1},role:'student',capabilities:{streams:['shared','personal'],writable:{personal:['object','ink']}},subscribe(s,fn){handlers.set(s,fn);return ()=>handlers.delete(s)},onStatus(fn){status=fn;return ()=>{}},close(){},async send(stream,kind,target,value){events.push({stream,kind,target,value});return {revision:++heads[stream]}}};
 const a=createLogTheoryTasAdapter({channel,createState:()=>({boardEpoch:0,done:[],s1:{a:2,n:0}})});status({state:'ready'});a.drawing.subscribeSnapshot(s=>view=s.val());
 assert.equal(a.canWrite(),false);await assert.rejects(a.action(action({s1:{a:5,n:2}})));assert.ok(a.choose('personal'));await a.action(action({s1:{a:5,n:2},done:['s1']}));
 const id=a.newStrokeId();await a.drawing.set(id,{epoch:0,anchorId:'s7',color:'#b0392b',width:4,points:[{x:.2,y:.3}],done:true});await new Promise(r=>setTimeout(r,140));assert.equal(view[id].anchorId,'s7');
 await a.drawing.updateMany({[id]:null});await new Promise(r=>setTimeout(r,140));assert.deepEqual(view,{});assert.ok(events.every(e=>e.stream==='personal'&&e.target.startsWith('log-theory:')));a.choose('shared');assert.equal(a.read().s1.n,0);status({state:'blocked'});assert.equal(a.canWrite(),false);
});
