import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {minecraftControls as controls,minecraftAnchors as anchors,minecraftMaterial,minecraftState,minecraftReduce,validMinecraftAction,validMinecraftInk,validMinecraftCursor,createMinecraftTasAdapter} from './minecraft-guide-tas-adapter.mjs';

const set=(id,value)=>({type:'set',id,value}),byKey=key=>controls.find(c=>c.key===key);

test('all finite control bounds and anchors agree exactly with server policy',async()=>{
 const source=await readFile(new URL('../../../platform/src/Platform.Api/InteractiveLessons/MinecraftGuideEventPolicy.cs',import.meta.url),'utf8');
 const bounds=[...source.slice(source.indexOf('Bounds=['),source.indexOf('internal static bool Action')).matchAll(/\((-?\d+),(-?\d+)\)/g)].map(a=>[+a[1],+a[2]]);
 assert.equal(controls.length,188);assert.deepEqual(bounds,controls.map(c=>[c.wireMin,c.max]));
 assert.deepEqual(JSON.parse(source.match(/Anchors=(\[[^\n]+?\]);/)[1]),anchors);
 assert.equal(new Set(controls.map(c=>c.key)).size,188);
 for(const [i,c] of controls.entries()){
  assert.equal(c.id,i);for(const n of [c.wireMin,c.def,c.max])assert.ok(validMinecraftAction(set(i,n)),JSON.stringify(c));
  for(const n of [c.wireMin-1,c.max+1,NaN,Infinity,'0',0.5,null])assert.equal(validMinecraftAction(set(i,n)),false,JSON.stringify(c));
 }
 assert.ok(validMinecraftAction({type:'pulse',id:0}));assert.ok(validMinecraftAction({type:'pulse',id:1}));
 for(const a of [{type:'pulse',id:2},{type:'set',id:188,value:0},{type:'set',id:1,value:0,selector:'input'},{type:'set',id:-1,value:0},{type:'set',id:1,value:'x'},{type:'pull',anchor:'user-private',y:0,viewportY:0},{type:'clearBoard',score:100},{type:'submit',score:100}])assert.equal(validMinecraftAction(a),false);
 for(const anchor of anchors){assert.ok(validMinecraftAction({type:'pull',anchor,y:1000,viewportY:0}));assert.ok(validMinecraftInk({epoch:0,rev:1,anchor,color:'#ab12CD',width:30,done:true,points:[[0,1000]]}));assert.ok(validMinecraftCursor({anchor,x:0,y:1000,rev:1}));}
 assert.equal(validMinecraftInk({epoch:0,rev:1,anchor:'start',color:'#123456',width:4,done:true,points:Array(257).fill([0,0])}),false);
});

test('equation reveal, river clamp and table eligibility reduce deterministically',()=>{
 let state=minecraftState();const apply=(key,v)=>state=minecraftReduce(state,set(byKey(key).id,v)),get=key=>state.values[byKey(key).id];
 apply('eqmode',2);apply('syncState:equationLabOpen',7);assert.equal(get('syncState:equationLabOpen'),7);
 apply('eqmode',0);assert.equal(get('syncState:equationLabOpen'),0);apply('syncState:equationLabOpen',7);assert.equal(get('syncState:equationLabOpen'),4);
 apply('id:riverBoat',0);apply('id:riverCurrent',11);assert.equal(get('id:riverCurrent'),2);
 for(const group of controls.filter(c=>c.key.startsWith('eqChoice:'))){
   const fields=controls.filter(c=>c.key.startsWith('practiceSelect:'+group.key.slice(9)+':'));
   assert.ok(fields.length>0);apply(group.key,1);assert.equal(get(group.key),-1);
   for(const c of fields)apply(c.key,c.correct);apply(group.key,1);assert.equal(get(group.key),1);
   apply(fields[0].key,0);assert.equal(get(group.key),-1);
 }
 const before=state.values.slice();state=minecraftReduce(state,{type:'clearBoard'});assert.equal(state.boardEpoch,1);assert.deepEqual(state.values,before);
});

test('student local stream uses journal only, own ink and no teacher control',async()=>{
 const events=[],heads={shared:0,personal:0},handlers=new Map();let status;
 const channel={session:{materialId:minecraftMaterial,materialVersion:1,mode:'teacher-led',participantCount:2,participantSlot:1},role:'student',capabilities:{streams:['shared','personal'],writable:{personal:['object','ink']}},subscribe(s,fn){handlers.set(s,fn);return ()=>handlers.delete(s)},onStatus(fn){status=fn;return ()=>{}},close(){},async send(stream,kind,target,value){events.push({stream,kind,target,value});return {revision:++heads[stream]}}};
 const a=createMinecraftTasAdapter({channel});status({state:'ready'});
 await assert.rejects(a.action(set(52,0)));assert.ok(a.choose('personal'));await a.action(set(52,0));
 assert.equal(a.read().values[52],0);const id=a.newStrokeId();
 await a.drawing.set(id,{epoch:0,anchorId:'pad-p1',color:'#123456',width:4,points:[{x:0.1,y:0.2}],done:true});
 await new Promise(r=>setTimeout(r,140));assert.equal(events.filter(x=>x.kind==='ink').length,1);assert.equal(a.mayErase('s0-'+id.slice(3)),false);
 a.choose('shared');assert.equal(a.read().values[52],byKey('id:priceBase').def);assert.ok(events.every(e=>e.stream==='personal'&&e.target.startsWith('minecraft-guide:')&&!Object.hasOwn(e.value,'score')));
 status({state:'blocked'});assert.equal(a.canWrite(),false);a.close();
});
