import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const dir=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:dir,loader:'ts',contents:`
 export {createStudioRealtime} from './src/cabinet/shared/studio/realtime-state';
 export {annotationSurface,annotationSurfaceParts,annotationRoleCanWrite,studioAnnotationPrefix} from './src/cabinet/shared/studio/annotation-model';
 export {createStudioMaze} from './src/cabinet/shared/studio/maze-model';
`},write:false,bundle:true,format:'esm'});
const {createStudioRealtime,annotationSurface,annotationSurfaceParts,annotationRoleCanWrite,studioAnnotationPrefix,createStudioMaze}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const own='aabbccdd-1111-2222-3333-444455556666',other='aabbccdd-1111-2222-3333-444455557777';
const actor=id=>id.replaceAll('-',''),target=(surface,id)=>studioAnnotationPrefix+surface+':'+actor(id);
const maze=createStudioMaze('maze');delete maze.rubric;
const doc={schemaVersion:1,title:'Annotation',pages:[{id:'p',blocks:[{id:'theory',type:'theory',version:1,config:{text:'Example'}},maze]}]};
const stroke=[[[0,0],[1000,600]]];
test('surface ordinal is canonical and pinned to actual block/scene, not an arbitrary storage key',()=>{
 assert.equal(annotationSurface(0,1,2),'p0.b1.s2');
 assert.deepEqual(annotationSurfaceParts(doc,'p0.b1.s2'),{pageIndex:0,blockIndex:1,sceneIndex:2});
 for(const key of ['p1.b0','p0.b2','p00.b0','p0.b0.s0','p0.b1.s99','p0.b1','p0.b1.s01','__proto__'])assert.equal(annotationSurfaceParts(doc,key),null,key);
 assert.equal(annotationRoleCanWrite(doc,'p0.b1.s1','student','shared','shared'),false);
 assert.equal(annotationRoleCanWrite(doc,'p0.b1.s1','student','personal','teacher-led'),true);
 assert.equal(annotationRoleCanWrite(doc,'p0.b1.s1','teacher','shared','teacher-led'),true);
 assert.equal(annotationRoleCanWrite(doc,'p0.b0','student','shared','shared'),true);
 assert.equal(annotationRoleCanWrite(doc,'p0.b0','student','shared','teacher-led'),false);
});
function runtime(role,mode){
 const handlers=new Map(),events=[];let revisions={shared:0,personal:0},status;
 const controller=createStudioRealtime({document:doc,role,mode,validateJoin:()=>true,transport:onStatus=>{
  status=onStatus;
  return {memberId:own,connect:async()=>({}),leave:()=>{},subscribe:(stream,fn)=>{handlers.set(stream,fn);return()=>handlers.delete(stream);},flush:async()=>status({state:'ready'}),
   send:async(stream,kind,target,value)=>{events.push({stream,kind,target,value});return {revision:++revisions[stream]};}};
 }});
 return {controller,events,handlers,advance:(stream,rev)=>{revisions[stream]=rev;},status:state=>status({state})};
}
async function until(check){for(let i=0;i<100&&!check();i++)await delay(2);assert.ok(check());}
test('same SignalR ink stream, exact actor, separate own/peer, page-scene and private scopes; no local echo',async()=>{
 const x=runtime('student','shared');await x.controller.start();
 assert.equal(x.controller.getSnapshot().annotationAvailable,true);
 assert.equal(x.controller.setAnnotation('p0.b1.s1',stroke,'shared'),false);
 assert.equal(x.controller.setAnnotation('p0.b2',stroke,'personal'),false);
 assert.equal(x.controller.setAnnotation('p0.b0',stroke,'shared'),true);await until(()=>x.events.length===1&&x.controller.canDispose());
 assert.deepEqual(x.events[0],{stream:'shared',kind:'ink',target:target('p0.b0',own),value:{strokes:stroke}});
 x.advance('shared',2);x.handlers.get('shared')({revision:2,kind:'ink',target:target('p0.b0',other),actor:other,value:{strokes:stroke}});
 assert.equal(x.controller.getSnapshot().sharedAnnotations['p0.b0'].peers.length,1);
 assert.equal(x.controller.setAnnotation('p0.b0',[],'shared'),true);await until(()=>x.events.length===2&&x.controller.canDispose());
 assert.deepEqual(x.controller.getSnapshot().sharedAnnotations['p0.b0'].own,[]);
 assert.equal(x.controller.getSnapshot().sharedAnnotations['p0.b0'].peers.length,1,'peer ink not cleared');
 assert.equal(x.controller.setAnnotation('p0.b1.s1',stroke,'personal'),true);await until(()=>x.events.length===3&&x.controller.canDispose());
 assert.deepEqual(x.controller.getSnapshot().personalAnnotations['p0.b1.s1'].own,stroke);
 assert.equal(x.controller.getSnapshot().sharedAnnotations['p0.b1.s1'],undefined);
 assert.equal(x.controller.getSnapshot().personalAnnotations['p0.b1.s0'],undefined);
 assert.throws(()=>x.handlers.get('personal')({revision:10,kind:'ink',target:target('p0.b1.s1',other),actor:other,value:{strokes:stroke}}),/Invalid Studio event/);
 assert.throws(()=>x.handlers.get('shared')({revision:10,kind:'ink',target:target('p0.b2',other),actor:other,value:{strokes:stroke}}),/Invalid Studio event/);
 x.controller.dispose();
});

test('private detective progress must resolve an authenticated bounded scene before ink',()=>{
 const detective={pages:[{blocks:[{type:'error-detective',config:{caseCount:2}}]}]};
 assert.equal(annotationSurfaceParts(detective,'p0.b0'),null);
 assert.equal(annotationSurfaceParts(detective,'p0.b0.s0')?.sceneIndex,0);
 assert.equal(annotationSurfaceParts(detective,'p0.b0.s2'),null);
 assert.equal(annotationRoleCanWrite(detective,'p0.b0.s1','student','shared','shared'),false);
 assert.equal(annotationRoleCanWrite(detective,'p0.b0.s1','student','personal','shared'),true);
});

test('safe pocket scenes split primary, remediation and earned, plus opened scene, only in private learner stream',()=>{
 const safe={pages:[{blocks:[{type:'safe-quest',config:{pockets:[{},{}]}}]}]};
 assert.equal(annotationSurfaceParts(safe,'p0.b0'),null);
 for(let scene=0;scene<7;scene++){const key=annotationSurface(0,0,scene);assert.equal(annotationSurfaceParts(safe,key)?.sceneIndex,scene);assert.equal(annotationRoleCanWrite(safe,key,'student','shared','shared'),false);assert.equal(annotationRoleCanWrite(safe,key,'student','personal','teacher-led'),true);}
 assert.equal(annotationSurfaceParts(safe,'p0.b0.s7'),null);
});
