import assert from 'node:assert/strict';
import test from 'node:test';
import {changeLessonScene,readCelebrationEvent,readLessonScene,writeLessonScene} from './oge-lesson-scene.js';

const teacher={epoch:'lesson1',page:'OGE-18.1.1',turn:0,client:'t1',member:'tm'};
const pupil={...teacher,client:'a1',member:'am'};
const send=(prior,scope,change)=>{
 const next=changeLessonScene(prior,scope,change);
 return next?writeLessonScene(next):undefined;
};

test('a participant opens materials from the worksheet and a peer closes it',()=>{
 const first=send(null,teacher,{type:'reference',id:'ref1',value:{state:{tab:'geometry',tens:1}}});
 assert.equal(readLessonScene(first,pupil).reference.state.tab,'geometry');
 const next=send(first,pupil,{type:'reference',id:'ref1',value:{state:{tab:'squares',tens:2}}});
 assert.equal(readLessonScene(next,teacher).rev,2);
 assert.equal(readLessonScene(next,teacher).reference.state.tens,2);
 const closed=send(next,pupil,{type:'reference',id:'ref1',value:null});
 assert.equal(readLessonScene(closed,teacher).reference,null);
 assert.equal(send(closed,teacher,{type:'reference',id:'different',value:null}),undefined);
});

test('old page turns and closed activity snapshots cannot be replayed',()=>{
 const scene=send(null,teacher,{type:'open',id:'q1',kind:'quest',state:{queue:[],items:[]}});
 assert.deepEqual(readLessonScene(scene,pupil).state,{queue:[],items:[]});
 assert.equal(readLessonScene(scene,{...pupil,turn:1}),null);
 assert.equal(readLessonScene(scene,{...pupil,epoch:'lesson2'}),null);
 const ref=send(scene,{...pupil,turn:1},{type:'reference',id:'ref2',value:{state:{tab:'trig'}}});
 assert.equal(readLessonScene(ref,{...teacher,turn:1}).kind,'sheet');
 const close=send(scene,pupil,{type:'close',id:'q1'});
 assert.equal(send(close,teacher,{type:'state',id:'q1',state:{queue:[0]}}),undefined);
 assert.equal(readLessonScene({...scene,member:55},pupil),null);
});

test('the previous driver cannot overwrite a takeover or a completed checkpoint',()=>{
 const scene=send(null,teacher,{type:'open',id:'r1',kind:'race',state:{station:0}});
 const b=send(scene,pupil,{type:'state',id:'r1',takeover:true,state:{station:1,mode:'driving'}});
 assert.equal(readLessonScene(b,teacher).driver,'a1');
 assert.equal(send(b,teacher,{type:'state',id:'r1',state:{station:0,mode:'driving'}}),undefined);
 assert.equal(send(b,teacher,{type:'state',id:'r1',takeover:true,state:{station:0,mode:'question'}}),undefined);
 assert.equal(send(b,teacher,{type:'state',id:'r1',takeover:true,state:{station:0,mode:'ready'}}),undefined);
 assert.equal(readLessonScene(send(b,teacher,{type:'state',id:'r1',takeover:true,restart:true,state:{station:0,mode:'ready'}}),pupil).driver,'t1');
});

test('celebration belongs to its exact visible page and activity and expires quickly',()=>{
 const scope={epoch:'lesson',page:'OGE-17.29',turn:5,scene:'activity-1'};
 const event={...scope,id:'result-1',client:'browser-1',member:'pupil-1',at:10_000};
 assert.deepEqual(readCelebrationEvent(event,scope,10_240),{id:event.id,client:event.client,member:event.member});
 for(const wrong of [{turn:6},{scene:''},{page:'OGE-17.30'},{epoch:'another-lesson'}])
  assert.equal(readCelebrationEvent(event,{...scope,...wrong},10_240),null);
 assert.equal(readCelebrationEvent(event,scope,12_501),null);
 assert.equal(readCelebrationEvent(event,scope,8_999),null);
});
