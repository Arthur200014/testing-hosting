import test from 'node:test';
import assert from 'node:assert/strict';
import {createStereoTasAdapter} from './stereo-tas-adapter.mjs';
const scope='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
function fixture(history=[]){
 const listeners=new Set(),sent=[];
 const channel={session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'personal'},role:'student',subscribe(stream,fn){assert.equal(stream,'personal');listeners.add(fn);for(const e of history)fn(e);return()=>listeners.delete(fn);},onStatus(fn){fn({state:'ready'});return()=>{};},async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 return {channel,sent,receive:e=>{for(const fn of listeners)fn(e);}};
}
test('real stereo adapter keeps navigation and learner work in personal stream; rejects other paths',async()=>{
 const f=fixture(),a=createStereoTasAdapter({channel:f.channel,initialPage:1});
 await a.transport.update('state',{page:2,section:0});
 await a.transport.set('state/cameras/2A',{angle:33,tilt:0});
 await assert.rejects(a.transport.set('state/players/a',{}));
 assert.deepEqual(f.sent.map(x=>[x.stream,x.kind,x.target]),[['personal','page','stereo:navigation'],['personal','camera','stereo:camera:2A']]);
 f.receive({kind:'page',target:'stereo:navigation',value:'task:2:section:0'});
 assert.equal(a.initialState().page,2);a.dispose();
});
test('cold replay delivers ink and navigation before existing drawing engine subscribes',()=>{
 const f=fixture([{kind:'page',target:'stereo:navigation',value:'task:2:section:0'},
 {kind:'ink',target:'stroke:'+id,value:{id,scope,surface:'task-2-A-sheet',author:'student-A',color:'#123456',width:4,at:1,rev:1,done:false,count:1,'points/0':[12,13]}},
 {kind:'ink',target:'stroke:'+id,value:{rev:2,done:true,count:2,'points/1':[20,30]}}]);
 const a=createStereoTasAdapter({channel:f.channel,initialPage:1});
 const received=[];a.transport.subscribeChildAdded('ink-v2/'+scope,s=>received.push(s.val()));
 assert.equal(a.initialState().page,2);assert.equal(received.length,1);assert.equal(received[0].done,true);assert.deepEqual(received[0].points['1'],[20,30]);
 f.receive({kind:'ink',target:'stroke:'+id,value:{rev:3,id,scope,surface:'task-2-A-sheet',deleted:true}});
 const after=[];a.transport.subscribeChildAdded('ink-v2/'+scope,s=>after.push(s.val()));assert.equal(after[0].deleted,true);a.dispose();
});


test('shared paired stereo uses server slots; navigation and reveal are teacher controlled, learner work private',async()=>{
 const sent=[],listeners=new Map();
 const channel={session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'shared',participantCount:2,participantSlot:2},role:'student',
  subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},
  onStatus(fn){fn({state:'ready'});return()=>{};},
  async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 const a=createStereoTasAdapter({channel,initialPage:1});
 assert.equal(a.slot,2);assert.equal(a.member,'student-B');assert.equal(a.initialState().limit,2);
 await assert.rejects(a.transport.update('state',{page:2}),/Teacher controls/);
 await assert.rejects(a.transport.update('state/reveals',{'1B':true}));
 await a.transport.set('state/work/1B',{task:1,revision:'r',selected:0,chain:[],points:{}});
 assert.equal(sent[0].stream,'personal');
 await a.transport.set('state/cameras/1B',{angle:17,tilt:2});assert.equal(sent[1].stream,'shared');
 listeners.get('shared')({kind:'page',target:'stereo:navigation',value:'task:2:section:all'});
 listeners.get('shared')({kind:'reveal',target:'stereo:reveal:2B',value:true});
 assert.equal(a.initialState().page,2);assert.equal(a.initialState().reveals['2B'],true);
 listeners.get('shared')({kind:'object',target:'stereo:work:2A',value:{task:2,revision:'r',selected:0,chain:[],points:{}}});
 assert.deepEqual(a.initialState().work,{});
 a.dispose();
});

test('teacher-led stereo routes own drawings privately and teacher demonstrations to shared stream',async()=>{
 const sent=[],listeners=new Map();
 const channel={session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'teacher-led',participantCount:1,participantSlot:1},role:'student',
  subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},onStatus(){return()=>{};},
  async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:1};}};
 const student=createStereoTasAdapter({channel,initialPage:1});
 await student.transport.set('state/cameras/1A',{angle:17,tilt:2});assert.equal(sent[0].stream,'personal');
 await assert.rejects(student.transport.set('state/method',{page:1,open:true,phase:0,height:.5}));student.dispose();
 const teacher=createStereoTasAdapter({channel:{...channel,role:'teacher',session:{...channel.session,participantSlot:0}},initialPage:1});
 await teacher.transport.update('state',{page:2});await teacher.transport.update('state/reveals',{'2A':true});
 assert.deepEqual(sent.slice(1).map(x=>[x.stream,x.kind]),[['shared','page'],['shared','reveal']]);
 teacher.dispose();
});


test('teacher live paired projection attributes private work to the correct seat',()=>{
 const listeners=new Map(),channel={role:'teacher',session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'shared',participantCount:2,participantSlot:0},
  capabilities:{streams:['shared','participant:1','participant:2']},subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},onStatus(){return()=>{};}};
 const a=createStereoTasAdapter({channel,initialPage:1});
 const event={kind:'object',target:'stereo:work:1B',value:{task:2,revision:'r',selected:0,chain:[],points:{}}};
 listeners.get('participant:1')(event);assert.deepEqual(a.initialState().work,{});
 listeners.get('participant:2')(event);assert.equal(a.initialState().work['1B'].actor,'student-B');a.dispose();
});
