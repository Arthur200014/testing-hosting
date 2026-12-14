import test from 'node:test';
import assert from 'node:assert/strict';
import {appendPreviewPoint,previewPacket,previewBytes,previewBrush,stitchInk,validPreview,scenePoint,previewPath,ACTIVE_PREVIEW_MS,IDLE_PREVIEW_MS,publishDueAt,publishWakeAction,shouldPrewarmPreviewPublisher} from './transient-preview.mjs';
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

for(const simulatePressure of [false,true])test('native '+(simulatePressure?'mouse':'pen')+' keeps every sample beyond both preview caps',()=>{
  const stroke={points:[],color:'#1864ab',width:4,opacity:58};
  const element={type:'freedraw',id:'native',x:12.25,y:-7.5,simulatePressure,points:[],pressures:[]};
  let previous;
  for(let i=0;i<650;i++){
    element.points.push([i,i%17]);
    if(!simulatePressure)element.pressures.push(i%10/10);
    appendPreviewPoint(stroke.points,element.x+i,element.y+i%17);
    if(i%13!==0&&![95,96,97,128,184,383,384,649].includes(i))continue;
    const bytes=previewBytes(stroke,element);assert.ok(bytes.byteLength+16<=8192);
    const row=previewPacket(bytes);assert.ok(row);
    const {ink,...legacy}=row;
    assert.ok(validPreview(legacy));assert.ok(legacy.points.length<=96);
    if(i===184)assert.equal(ink.start,0,'ordinary strokes are independent of previous source');
    if(i===649)assert.equal(ink.start,0,'long stroke fully reconstructed without prior source');
    row.ink=stitchInk(row,previous);
    assert.ok(row.ink);
    const brush=previewBrush(row);
    assert.deepEqual(brush.points,element.points);
    assert.deepEqual(brush.pressures,element.pressures);
    assert.equal(brush.simulatePressure,simulatePressure);
    assert.equal(brush.strokeWidth,4);
    assert.deepEqual([brush.x,brush.y],[element.x,element.y]);
    assert.deepEqual([row.color,row.opacity],[stroke.color,stroke.opacity]);
    previous=row;
  }
});
test('native preview fits GCM budget with worst case coordinates and rejects malformed geometry',()=>{
  const max=-9999999.99;
  const stroke={points:Array(96).fill([max,max]),color:'#1864ab',width:16,opacity:99};
  const element={type:'freedraw',id:'n'.repeat(128),x:max,y:max,simulatePressure:false,
    points:Array.from({length:2048},(_,i)=>i%2?[max,max]:[-max,-max]),pressures:Array(2048).fill(.9876)};
  const bytes=previewBytes(stroke,element);assert.ok(bytes.byteLength+16<=8192);
  const row=previewPacket(bytes);
  assert.ok(row);assert.ok(row.ink.points.length>=128);assert.ok(row.ink.start>0);
  for(const patch of [{points:[]},{points:[[0,1,1.1]]},{points:[[Infinity,0,1]]},{points:[[1,2]]},
      {simulatePressure:1},{start:-1},{start:4096},{points:Array(385).fill([0,0,0])}]){
    assert.ok(!validPreview({...row,ink:{...row.ink,...patch}}));
  }
  assert.equal(stitchInk(row,{...row,elementId:'different'}),undefined);
  assert.equal(stitchInk(row,undefined),undefined,'no artificial prefix on late join');
  assert.deepEqual(row.ink.points,element.points.slice(row.ink.start).map(([x,y])=>[x,y,.9876]));
  const raw=JSON.parse(new TextDecoder().decode(bytes));
  for(const packed of ['!','',btoa('x'),btoa(String.fromCharCode(255,255,255,255,128)),btoa('x'.repeat(8200))]){
    raw.ink.packed=packed;
    assert.equal(previewPacket(new TextEncoder().encode(JSON.stringify(raw))),null);
  }
});
test('capture includes the newest observed point without waiting for editor RAF; no duplicate at rest',()=>{
  const stroke={points:[[10,10],[11,12]],color:'#1864ab',width:1,opacity:100,lastInput:{pressure:.75}};
  const element={type:'freedraw',id:'native',x:10,y:10,simulatePressure:false,points:[[0,0]],pressures:[.1]};
  const read=()=>JSON.parse(new TextDecoder().decode(previewBytes(stroke,element))).ink.points;
  assert.deepEqual(read(),[[0,0,.1],[1,2,.75]]);
  assert.deepEqual(element.points,[[0,0]]);
  element.points.push([1,2]);element.pressures.push(.75);
  assert.deepEqual(read(),[[0,0,.1],[1,2,.75]]);
});

test('same-source overlap preserves a longer-than-packet prefix; no cross-element splice',()=>{
  const stroke={points:[[10,10],[11,12]],color:'#1864ab',width:1,opacity:100};
  const element={type:'freedraw',id:'native',x:10,y:10,simulatePressure:false,points:[],pressures:[]};
  let prior;
  for(let j=0;j<20;j++){
    for(let i=0;i<130;i++){element.points.push([i*2,j*2]);element.pressures.push(.73);}
    const bytes=previewBytes(stroke,element);assert.ok(bytes.byteLength+16<=8192);
    const row=previewPacket(bytes);assert.ok(row);
    if(j===19){
      assert.ok(row.ink.start>0);
      assert.equal(stitchInk(row,{...prior,elementId:'different'}),undefined);
    }
    row.ink=stitchInk(row,prior);
    assert.deepEqual(previewBrush(row).points,element.points);
    prior=row;
  }
});
test('650 moves with varying pressure survive a new source at samples 433 and 488',()=>{
  const stroke={points:[],width:4,color:'#2563eb',opacity:100};
  const element={id:'isolated-long-ink',type:'freedraw',x:240,y:720,
    simulatePressure:false,points:[],pressures:[]};
  const expected=[];
  for(let i=0;i<=650;i++){
    const dx=552*i/650,dy=Math.round(21*Math.sin(i/9)+13*Math.sin(i/3.15)),pressure=.47+.30*Math.sin(i/11);
    appendPreviewPoint(stroke.points,element.x+dx,element.y+dy);
    element.points.push([dx,dy]);element.pressures.push(pressure);
    expected.push([Math.round(dx*100)/100,dy+0,Math.round(pressure*10000)/10000]);
    if(i%11!==0&&![383,384,385,433,488,650].includes(i))continue;
    const bytes=previewBytes(stroke,element);assert.ok(bytes.byteLength+16<=8192);
    const row=previewPacket(bytes);assert.ok(row);
    assert.deepEqual(stitchInk(row,undefined).points,expected);
    const {ink,...legacy}=JSON.parse(new TextDecoder().decode(bytes));assert.ok(validPreview(legacy));
  }
});
