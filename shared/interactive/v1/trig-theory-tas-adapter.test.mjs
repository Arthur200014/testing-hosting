import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createTrigTheoryTasAdapter,trigTheoryMaterial,trigTheoryAction,validTrigTheoryAction,validTrigTheoryInk} from './trig-theory-tas-adapter.mjs';
const html=await readFile(new URL('../../../EGA/6/триг-теория.html',import.meta.url),'utf8');
const parser=html.slice(html.indexOf('function parseAngle('),html.indexOf('\nconst norm360='));
const parse=runInNewContext(parser+';parseAngle');
test('real diary angle parser: numeric, radians, valid signs and deterministic arithmetic',()=>{
 for(const [input,expected] of [['30',30],['−30°',-30],['π/6',30],['5π/6',150],['-pi/6',-30],['(3π)/4',135],['2π',360],['1,5π',270],['-(π/2)+π',90],['1/2π',90],['90 град.',90]]){
  assert.ok(Math.abs(parse(input)-expected)<1e-8,input);
 }
 for(const input of ['',null,'30oops','π/0','Infinity','Math.PI','alert(1)','π+','(π/2','1e999','π'.repeat(60)])assert.equal(parse(input),null,input);
 assert.doesNotMatch(parser,/\bFunction\s*\(|\beval\s*\(/);
});
test('action and ink allowlists deny arbitrary state, scores, malformed/oversize data',()=>{
 assert.ok(validTrigTheoryAction({type:'value',label:'√3/2',value:Math.sqrt(3)/2}));
 for(const v of [{type:'screen',screen:'game'},{type:'startLevel',level:6},{type:'home',score:100},{type:'angles',values:['<svg/>']},{type:'startSort',order:[1,1,2,3,4,5,6,7,8]}])assert.equal(validTrigTheoryAction(v),false);
 assert.ok(validTrigTheoryInk({epoch:0,rev:1,color:'#b0392b',width:6,done:false,points:[[0,0],[1000,600]]}));
 assert.equal(validTrigTheoryInk({epoch:0,rev:1,color:'#b0392b',width:6,done:false,points:Array(257).fill([0,0])}),false);
});
function fixture(role='student',mode='teacher-led',slot=1){
 const handlers=new Map(),events=[],heads={shared:0,personal:0};let status;
 const perms=role==='teacher'?{shared:['object','ink']}:{personal:['object','ink'],...(mode==='shared'?{shared:['object','ink']}:{})};
 const channel={session:{materialId:trigTheoryMaterial,materialVersion:1,mode,participantCount:2,participantSlot:role==='teacher'?0:slot},role,
  capabilities:{streams:role==='teacher'?['shared']:mode==='personal'?['personal']:['shared','personal'],writable:perms},
  subscribe(s,fn){handlers.set(s,fn);return ()=>handlers.delete(s)},onStatus(fn){status=fn;return ()=>{}},
  close(){},async send(stream,kind,target,value){events.push({stream,kind,target,value});return {revision:++heads[stream]}}};
 const adapter=createTrigTheoryTasAdapter({channel,createState:()=>({boardEpoch:0,actions:[]}),reduce:(state,a)=>({...state,boardEpoch:state.boardEpoch+(a.type==='clearBoard'?1:0),actions:[...state.actions,a]})});
 return {adapter,events,status:s=>status({state:s}),receive:(s,kind,target,value)=>handlers.get(s)({kind,target,value,revision:++heads[s]})};
}
test('teacher-led and private work use same journal; seat 2 personal ink, no echo',async()=>{
 const f=fixture('student','teacher-led',2),a=f.adapter;f.status('ready');
 f.receive('shared','object',trigTheoryAction,{type:'startLevel',level:5});
 assert.equal(a.read().actions.at(-1).level,5);
 assert.equal(a.canWrite(),false);await assert.rejects(a.action({type:'home'}));
 assert.ok(a.choose('personal'));assert.ok(a.canWrite());assert.deepEqual(a.read().actions,[]);
 await a.action({type:'startLevel',level:4});assert.equal(a.read().actions.at(-1).level,4);
 const id=a.newStrokeId();assert.match(id,/^s2-/);
 await a.drawing.set(id,{epoch:0,points:[[.1,.2]],color:'#b0392b',width:6,done:false});
 await a.drawing.update(id,{points:[[.1,.2],[.4,.5]],done:true});
 await new Promise(resolve=>setTimeout(resolve,200));
 const event=f.events.find(x=>x.kind==='ink');assert.equal(event.stream,'personal');assert.match(event.target,/^trig:stroke:2:/);
 assert.deepEqual(event.value.points,[[100,200],[400,500]]);
 assert.equal(f.events.filter(x=>x.kind==='ink').length,1); // coalesced, not two writers
 a.choose('shared');assert.equal(a.read().actions.at(-1).level,5);
 f.status('blocked');assert.equal(a.canWrite(),false);await assert.rejects(a.action({type:'home'}));
});
