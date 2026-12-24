import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {mudTrigMaterial,validMudTrigAction,validMudTrigInk,validMudTrigCursor,mudTrigReduce,createMudTrigTasAdapter} from './mud-trig-tas-adapter.mjs';
const html=await readFile(new URL('../../../EGA/7/привидение.html',import.meta.url),'utf8');
const mathSource=html.slice(html.indexOf('function normalizeAngle('),html.indexOf('function updateCircle('));
const qSource=html.slice(html.indexOf('const QUESTIONS = ['),html.indexOf('const ANSWER_POOL ='));
const math=vm.runInNewContext(mathSource+qSource+';({normalizeAngle,piLabel,decomposeAngle,quadrantOf,QUESTIONS})');
test('actual existing angle decomposition and 20 answers maintain mathematical parity',()=>{
 for(let angle=-360;angle<=720;angle+=15){
  const d=math.decomposeAngle(angle);assert.ok(d.normalized>=0&&d.normalized<360);assert.equal(d.anchor+d.diff,d.normalized);assert.ok(d.beta<=45);assert.equal(d.beta,Math.abs(d.diff));
 }
 assert.equal(math.piLabel(-315),'−7π/4');assert.equal(math.piLabel(600),'10π/3');assert.equal(math.quadrantOf(math.normalizeAngle(-315)),'I четверть');
 assert.equal(math.QUESTIONS.length,20);
 const values={'0':0,'1':1,'-1':-1,'\\tfrac12':.5,'-\\tfrac12':-.5,'\\tfrac{\\sqrt2}{2}':Math.SQRT1_2,'-\\tfrac{\\sqrt2}{2}':-Math.SQRT1_2,'\\tfrac{\\sqrt3}{2}':Math.sqrt(3)/2,'-\\tfrac{\\sqrt3}{2}':-Math.sqrt(3)/2,'\\sqrt3':Math.sqrt(3),'-\\sqrt3':-Math.sqrt(3)};
 for(const q of math.QUESTIONS){const rad=q.angle*Math.PI/180;const value=q.fn==='\\cot'?1/Math.tan(rad):Math[q.fn.slice(1)](rad);assert.ok(Math.abs(value-values[q.answer])<1e-10,JSON.stringify(q));assert.equal(q.sign,value<0?'−':'+');}
});
test('finite station records and bounded anchors reject unregistered data',()=>{
 const action=patch=>({type:'patch',patch});
 for(const p of [{s1:{angle:-315}},{journeyStarted:true},{s2:{step:3},done:[2]},{s3:{active:3,visited:[1,3]}},{s4:{gate:'odd',touched:true}},{exam:{started:true,questionIndex:19,currentStep:4,questionClean:false,finished:false}}])assert.ok(validMudTrigAction(action(p)),JSON.stringify(p));
 for(const p of [{s1:{angle:721}},{s1:{angle:1}},{s2:{step:3,script:'x'}},{s3:{active:2,visited:[1,3]}},{done:[1,1]},{score:100},{participants:{}},{s4:{gate:'<svg/>',touched:true}},{exam:{started:true,questionIndex:0,currentStep:0,questionClean:true,finished:true}}])assert.equal(validMudTrigAction(action(p)),false,JSON.stringify(p));
 const ink={epoch:0,rev:1,anchor:'station1',points:[[100,100],[200,200]],done:false,color:'#b0392b',width:4};assert.ok(validMudTrigInk(ink));assert.equal(validMudTrigInk({...ink,anchor:'private'}),false);assert.equal(validMudTrigInk({...ink,points:Array(257).fill([0,0])}),false);
 assert.ok(validMudTrigCursor({anchor:'hero',x:200,y:300,rev:1}));assert.equal(validMudTrigCursor({anchor:'unsafe',x:200,y:300,rev:1}),false);
 assert.deepEqual(mudTrigReduce({boardEpoch:0,s1:{angle:150}},action({s1:{angle:300}})),{boardEpoch:0,s1:{angle:300}});
 assert.equal(mudTrigReduce({boardEpoch:0},{type:'clearBoard'}).boardEpoch,1);
});
test('shared journal app adapter preserves private scope, final stroke erasure, anchor and coordinate bounds',async()=>{
 const handlers=new Map(),events=[],heads={shared:0,personal:0};let status,view;
 const channel={session:{materialId:mudTrigMaterial,materialVersion:1,mode:'shared',participantCount:2,participantSlot:2},role:'student',capabilities:{streams:['shared','personal'],writable:{shared:['object','ink'],personal:['object','ink']}},subscribe(s,fn){handlers.set(s,fn);return ()=>handlers.delete(s)},onStatus(fn){status=fn;return ()=>{}},close(){},async send(stream,kind,target,value){events.push({stream,kind,target,value});return {revision:++heads[stream]}}};
 const a=createMudTrigTasAdapter({channel,createState:()=>({boardEpoch:0,s1:{angle:150}})});status({state:'ready'});a.drawing.subscribeSnapshot(s=>view=s.val());
 assert.ok(a.choose('personal'));const id=a.newStrokeId();assert.match(id,/^s2-/);
 await a.drawing.set(id,{epoch:0,anchorId:'station2',color:'#b0392b',width:4,done:true,points:[{x:.1,y:.3},{x:.9,y:.8}]});
 assert.equal(view[id].anchorId,'station2');await new Promise(r=>setTimeout(r,150));assert.equal(events[0].stream,'personal');assert.deepEqual(events[0].value.points,[[100,300],[900,800]]);
 await a.action({type:'patch',patch:{s1:{angle:-315}}});assert.equal(a.read().s1.angle,-315);a.choose('shared');assert.equal(a.read().s1.angle,150);assert.deepEqual(view,{});
 const peer='mud-trig:stroke:1:11111111-2222-4333-8444-555555555555';const v={epoch:0,rev:1,anchor:'hero',color:'#aabbcc',width:4,done:false,points:[[100,200]]};
 const receive=value=>handlers.get('shared')({kind:'ink',target:peer,value,revision:++heads.shared});receive(v);assert.equal(Object.keys(view).length,1);assert.equal(a.mayErase(Object.keys(view)[0]),false);receive({epoch:0,rev:2,deleted:true});assert.deepEqual(view,{});receive({...v,rev:3});assert.deepEqual(view,{});
 await assert.rejects(a.action({type:'clearBoard'}));status({state:'blocked'});assert.equal(a.canWrite(),false);
});
