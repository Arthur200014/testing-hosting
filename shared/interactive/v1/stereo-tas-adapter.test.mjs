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
