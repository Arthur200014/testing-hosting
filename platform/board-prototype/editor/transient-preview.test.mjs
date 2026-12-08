import test from 'node:test';
import assert from 'node:assert/strict';
import {appendPreviewPoint,validPreview,scenePoint} from './transient-preview.mjs';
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
