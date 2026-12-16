import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlanimetryTasAdapter,createFormulaTasAdapter,createTasksTasAdapter} from './planimetry-tas-adapter.mjs';
const scope='11111111-1111-4111-8111-111111111111',roundId='22222222-2222-4222-8222-222222222222';
function fixture(history=[]){
 const sent=[],callbacks=new Set();
 const channel={session:{id:scope,materialId:'ege-task17-geometry-freehand-v2',mode:'personal'},role:'student',subscribe(stream,fn){assert.equal(stream,'personal');callbacks.add(fn);for(const e of history)fn(e);return()=>callbacks.delete(fn);},async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 return {channel,sent,receive:e=>{for(const fn of callbacks)fn(e);}};
}
const game={roundId,chapter:'all',mode:'all',pool:[0,1],done:[0],attempted:[0],first:[0],mistakes:[],cardId:0,order:[2,1,0,3],selected:2,shelf:0,streak:1,started:true,open:true};
test('planimetry restores real material IDs and quiz separately, rejects unknown IDs and scopes',async()=>{
 const f=fixture([{kind:'page',target:'planimetry:navigation',value:'sheet:2'},{kind:'object',target:'planimetry:game',value:game},{kind:'object',target:'planimetry:quiz:2:1',value:{answers:[true],review:true,startedAt:1}}]);
 const a=createPlanimetryTasAdapter({channel:f.channel,pageCount:4,cardIds:[0,1],chapters:['Треугольники']});
 assert.equal(a.read().page,2);assert.deepEqual(a.read().game,game);assert.deepEqual(a.read().quizzes['2:1'].answers,[true]);
 await assert.rejects(a.game({...game,cardId:99}));await assert.rejects(a.quiz(2,2,{answers:[true],review:true,startedAt:1}));await assert.rejects(a.navigate(5));
 await a.selfcheck('free_2_1',true);assert.equal(f.sent[0].stream,'personal');a.dispose();
});


test('paired planimetry uses the same server slot contract, private quiz and teacher reveals',async()=>{
 const listeners=new Map(),sent=[];
 const channel={session:{id:scope,materialId:'ege-task17-geometry-freehand-v2',mode:'shared',participantCount:2,participantSlot:2},role:'student',
  subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},
  async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 const changes=[],a=createPlanimetryTasAdapter({channel,pageCount:4,cardIds:[0,1],chapters:[],onChange:x=>changes.push(x)});
 assert.equal(a.slot,2);assert.equal(a.limit,2);
 await assert.rejects(a.navigate(2));await assert.rejects(a.game(game));
 await assert.rejects(a.quiz(2,1,{answers:[true],review:true,startedAt:1}));
 await a.quiz(2,2,{answers:[true],review:true,startedAt:1});
 await a.selfcheck('free_2_2',true);assert.ok(sent.every(x=>x.stream==='personal'));
 listeners.get('shared')({kind:'page',target:'planimetry:navigation',value:'sheet:2'});
 listeners.get('shared')({kind:'reveal',target:'planimetry:reveal:free_2_2',value:true});
 assert.equal(a.read().page,2);assert.equal(a.read().sharedReveals.free_2_2,true);
 listeners.get('shared')({kind:'object',target:'planimetry:quiz:2:2',value:{answers:[true],review:true,startedAt:1}});
 assert.deepEqual(a.read().quizzes,{});assert.equal(changes.length,2);a.dispose();
 const t=createPlanimetryTasAdapter({channel:{...channel,role:'teacher',session:{...channel.session,participantSlot:0}},pageCount:4,cardIds:[0,1],chapters:[]});
 await t.navigate(2);await t.reveal('free_2_2',true);assert.deepEqual(sent.slice(-2).map(x=>[x.stream,x.kind]),[['shared','page'],['shared','reveal']]);t.dispose();
});


test('teacher live paired projection sees private quizzes per seat without accepting forged slot',()=>{
 const listeners=new Map(),channel={role:'teacher',session:{id:scope,materialId:'ege-task17-geometry-freehand-v2',mode:'shared',participantCount:2,participantSlot:0},
  capabilities:{streams:['shared','participant:1','participant:2']},subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);}};
 const a=createPlanimetryTasAdapter({channel,pageCount:4,cardIds:[0,1],chapters:[]});
 const e={kind:'object',target:'planimetry:quiz:2:2',value:{answers:[true],review:true,startedAt:1}};
 listeners.get('participant:1')(e);assert.deepEqual(a.read().quizzes,{});
 listeners.get('participant:2')(e);assert.deepEqual(a.read().quizzes['2:2'].answers,[true]);a.dispose();
});


test('shared game publishes only presentation and current-seat private attempt',async()=>{
 const publicGame={...game,attempted:[],first:[],mistakes:[],done:[],streak:0,selected:null,turn:2,nonce:1};
 const listeners=new Map(),sent=[],channel={role:'student',session:{id:scope,materialId:'ege-task17-geometry-freehand-v2',mode:'shared',participantCount:2,participantSlot:2},
  subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},async send(...args){sent.push(args);return {revision:1};}};
 const a=createPlanimetryTasAdapter({channel,pageCount:4,cardIds:[0,1],chapters:[]});
 listeners.get('shared')({kind:'object',target:'planimetry:game-public',value:publicGame});
 await a.attempt({roundId,nonce:1,cardId:0,selected:2});assert.equal(sent[0][0],'personal');
 await assert.rejects(a.attempt({roundId,nonce:2,cardId:0,selected:2}));
 await assert.rejects(a.publicGame(publicGame));a.dispose();
 const teacher=createPlanimetryTasAdapter({channel:{...channel,role:'teacher',session:{...channel.session,participantSlot:0}},pageCount:4,cardIds:[0,1],chapters:[]});
 await teacher.publicGame(publicGame);assert.equal(sent.at(-1)[0],'shared');
 await assert.rejects(teacher.publicGame({...publicGame,selected:2}));teacher.dispose();
});


test('formula material shares the typed adapter without crossing material identity',async()=>{
 const f=fixture([{kind:'page',target:'planimetry:navigation',value:'sheet:2'},{kind:'object',target:'planimetry:game',value:game}]);
 const config={channel:f.channel,pageCount:4,cardIds:[0,1],chapters:[]};
 assert.throws(()=>createFormulaTasAdapter(config),/Wrong lesson/);
 f.channel.session.materialId='ege-task17-planimetry-kitchen-v1';
 assert.throws(()=>createPlanimetryTasAdapter(config),/Wrong lesson/);
 const a=createFormulaTasAdapter(config);assert.equal(a.read().page,2);assert.deepEqual(a.read().game,game);
 await a.game({...game,open:false});assert.equal(f.sent[0].stream,'personal');await assert.rejects(a.game({...game,cardId:99}));a.dispose();
});

test('workbook accepts only its own lesson, follows teacher navigation, and shares page-specific ink',async()=>{
 const f=fixture(),options={channel:f.channel,pageCount:157};
 assert.throws(()=>createTasksTasAdapter(options),/Wrong lesson/);
 Object.assign(f.channel.session,{materialId:'ege-task17-planimetry-tasks-v1',materialVersion:1,mode:'shared',participantCount:2,participantSlot:2});
 assert.throws(()=>createPlanimetryTasAdapter(options),/Wrong lesson/);
 const handlers=new Map();
 f.channel.subscribe=(name,fn)=>{handlers.set(name,fn);return()=>handlers.delete(name);};
 const a=createTasksTasAdapter(options);
 handlers.get('shared')({kind:'page',target:'planimetry:navigation',value:'sheet:157'});
 handlers.get('shared')({kind:'page',target:'planimetry:navigation',value:'sheet:158'});
 assert.equal(a.read().page,157);assert.equal(a.slot,2);
 await assert.rejects(a.navigate(2));
 const mark={surface:'p157',rev:1,meta:{kind:'page',page:157},author:'student-B',width:2,color:'#222222',count:1,'points/0':[12,7]};
 await a.ink.update('ink-v2/'+scope+'/'+roundId,mark);
 assert.deepEqual(f.sent,[{stream:'shared',kind:'ink',target:'stroke:'+roundId,value:mark}]);
 a.dispose();assert.equal(handlers.size,0);
});
