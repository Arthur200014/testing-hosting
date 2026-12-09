import test from 'node:test';
import assert from 'node:assert/strict';
import {appendPreviewPoint,validPreview,scenePoint,previewPath,ACTIVE_PREVIEW_MS,IDLE_PREVIEW_MS,publishDueAt,publishWakeAction,shouldPrewarmPreviewPublisher} from './transient-preview.mjs';
import {classifyPreviewCadence} from '../preview-cadence-metrics.mjs';
test('preview points are bounded, finite and preserve endpoints',()=>{
 const points=[];for(let i=0;i<1000;i++)appendPreviewPoint(points,i,i/2);
 assert.ok(points.length<=96);assert.deepEqual(points[0],[0,0]);assert.deepEqual(points.at(-1),[999,499.5]);
 const size=points.length;appendPreviewPoint(points,Infinity,0);assert.equal(points.length,size);
 assert.deepEqual(scenePoint({zoom:{value:2},offsetLeft:10,offsetTop:20,scrollX:-3,scrollY:4},{clientX:110,clientY:120}),[53,46]);
 assert.equal(scenePoint({zoom:{value:0}},{clientX:0,clientY:0}),null);
});
test('untrusted decrypted preview has a strict bounded geometry shape',()=>{
 const value={points:[[0,1],[2,3]],color:'#242631',width:2,opacity:100,elementId:null};
 assert.ok(validPreview(value));assert.ok(!validPreview({...value,points:[[Infinity,0]]}));assert.ok(!validPreview({...value,color:'url(example)'}));
 assert.ok(!validPreview({...value,points:Array(97).fill([0,0])}));assert.ok(!validPreview({...value,width:100}));assert.ok(!validPreview({...value,elementId:'<invalid>'}));
});

test('preview cadence is bounded and paths use only received geometry',()=>{
 assert.equal(ACTIVE_PREVIEW_MS,40);assert.equal(IDLE_PREVIEW_MS,80);
 assert.equal(previewPath([]),'');assert.equal(previewPath([[1,2]]),'M1 2 l0.01 0');
 assert.equal(previewPath([[1,2],[8,9]]),'M1 2 L8 9');
 assert.equal(previewPath([[0,0],[10,0],[10,10]]),'M0 0 L8 0 Q10 0 10 2 L10 10');
 assert.equal(previewPath([[0,0],[0,0],[1,1]]),'M0 0 L0 0 L1 1');
});

test('new geometry wakes a stationary heartbeat without shifting the last actual send',()=>{
 assert.equal(publishDueAt(110,100,400),500);
 assert.equal(publishDueAt(145,100,40),145);
 assert.equal(publishDueAt(110,100,40),140);
 assert.equal(publishDueAt(110,100,40,500),600);
 assert.equal(publishDueAt(25,-Infinity,40),25);
});

test('cadence distinguishes held stationary leases, late input, and stalled active publishing without dropping wire gaps',()=>{
 const samples=[{revision:1,at:0},{revision:2,at:10},{revision:3,at:540},{revision:4,at:550},{revision:5,at:660}];
 const sends=[{seq:1,at:5},{seq:2,at:105},{seq:2,at:505},{seq:3,at:645}];
 const dispatches=[{seq:1,at:5,revision:1},{seq:2,at:105,revision:2},{seq:2,at:505,revision:2,lease:true},{seq:3,at:645,revision:4}];
 const result=classifyPreviewCadence({samples,dispatches,sends,started:0,observedAt:710});
 assert.deepEqual(result.gaps.map(g=>[g.classification,g.gapMs,g.idleMs,g.pendingMs]),[['active',100,5,95],['stationary',400,400,0],['active',140,35,105]]);
 assert.equal(result.unsentRevisions,1);assert.equal(result.tailPendingMs,50);
 const late=classifyPreviewCadence({samples:[{revision:1,at:0},{revision:2,at:100}],dispatches:[{seq:1,at:1,revision:1},{seq:2,at:110,revision:2}],sends:[{seq:1,at:1},{seq:2,at:110}],started:0,observedAt:110});
 assert.equal(late.gaps[0].classification,'late-input');assert.equal(late.gaps[0].pendingMs,10);
 assert.throws(()=>classifyPreviewCadence({samples,dispatches:dispatches.slice(1),sends,started:0,observedAt:710}),/Incomplete/);
});

 test('fresh input consumes only an eligible slot and cancels an overdue timer without a burst',()=>{
 const decide=(now,last,queued,input=true,backoff=40)=>publishWakeAction(now,publishDueAt(now,last,40,backoff),queued,input);
 assert.equal(decide(140,100,140),'dispatch');
 assert.equal(decide(165,100,140),'dispatch');
 assert.equal(decide(139,100,140),'keep');
 assert.equal(decide(141,140,Infinity),'schedule');
 assert.equal(decide(165,100,140,false),'keep');
 assert.equal(decide(165,100,500,true,500),'keep');
 assert.equal(decide(165,100,Infinity,true,500),'schedule');
 assert.equal(decide(600,100,600,true,500),'dispatch');
 });

test('authorized editors prewarm the isolated publisher before the first pointer gesture',()=>{
 assert.equal(shouldPrewarmPreviewPublisher(true,'editor'),true);
 assert.equal(shouldPrewarmPreviewPublisher(false,'editor'),false);
 assert.equal(shouldPrewarmPreviewPublisher(true,'viewer'),false);
 assert.equal(shouldPrewarmPreviewPublisher(true,'student'),false);
});
