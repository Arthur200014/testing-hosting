import test from 'node:test';
import assert from 'node:assert/strict';
import {classChoices,createAssignment,interactiveLibraryEnabled,lessonInteractiveClass} from './interactive-library.mjs';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
const material={id:'ege-task14-stereo-mini-v1',version:1,launchReady:false};
test('catalog only lists active classes with approved learners',()=>{
 const rows=classChoices({classes:[{id:a,studentMembershipId:b,title:'One'},{id:c,studentMembershipId:a,isArchived:true}],groups:[{id:b,title:'Pair',members:[{membershipId:a,isApproved:true},{membershipId:c,isApproved:false}]}]});
 assert.deepEqual(rows.map(x=>x.kind),['individual','group']);
 assert.deepEqual(createAssignment({material,klass:rows[1],mode:'personal',participantIds:[a],requestId:c}),{requestId:c,materialId:material.id,materialVersion:1,mode:'personal',classKind:'group',classId:b,participantIds:[a]});
 assert.throws(()=>createAssignment({material,klass:rows[1],mode:'personal',participantIds:[c],requestId:a}));
 assert.throws(()=>createAssignment({material,klass:rows[1],mode:'personal',participantIds:[a,a],requestId:c}));
});
test('unhosted cabinet has no interactive UI',()=>assert.equal(interactiveLibraryEnabled('https://tests.invalid',{querySelector:()=>({})}),false));

test('lesson shortcut scopes new assignments to actual approved lesson participants',()=>{
 const data={groups:[{id:b,title:'Pair',members:[{membershipId:a,isApproved:true},{membershipId:c,isApproved:true}]}]};
 const item={id:b,kind:'group',persistent:true},lesson={groupClassId:b,participants:[{membershipId:a}]};
 const context=lessonInteractiveClass(data,item,lesson);
 assert.deepEqual(context.members.map(m=>m.membershipId),[a]);
 assert.throws(()=>createAssignment({material,klass:context,mode:'shared',participantIds:[c],requestId:a}));
 assert.equal(lessonInteractiveClass(data,item,{...lesson,groupClassId:c}),null);
 assert.equal(lessonInteractiveClass(data,{...item,isArchived:true},lesson),null);
 assert.equal(lessonInteractiveClass(data,item,{...lesson,participants:[]}),null);
});

test('formula entry keeps the same one-or-two approved learner boundary as the library',()=>{
 const formula={id:'ege-task17-planimetry-kitchen-v1',version:1,launchReady:true};
 const klass={kind:'group',id:a,members:[a,b,c].map(membershipId=>({membershipId,isApproved:true}))};
 const assign=participantIds=>createAssignment({material:formula,klass,mode:'shared',participantIds,requestId:b});
 assert.deepEqual(assign([a]).participantIds,[a]);
 assert.deepEqual(assign([b,a]).participantIds,[a,b]);
 assert.throws(()=>assign([]));
 assert.throws(()=>assign([a,b,c]),/одного или двух/);
 klass.members[2].isApproved=false;
 assert.throws(()=>assign([c]),/доступных учеников/);
});

test('GitHub Pages cannot activate the trusted lesson parent, even with the pilot marker',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'location');
 try {
  Object.defineProperty(globalThis,'location',{configurable:true,value:{origin:'https://arthur200014.github.io'}});
  assert.equal(interactiveLibraryEnabled('https://arthur200014-testing-hosting-8c4e.twc1.net',{querySelector:()=>({})}),false);
 } finally {
  if(previous)Object.defineProperty(globalThis,'location',previous);
  else delete globalThis.location;
 }
});

test('workbook lesson for a pair has a separate registered worksheet URL and two-seat limit',async()=>{
 const {interactiveLessonUrl}=await import('./interactive-lesson-broker.mjs');
 const workbook={id:'ege-task17-planimetry-tasks-v1',version:1,launchReady:true};
 const klass={kind:'group',id:a,members:[a,b,c].map(membershipId=>({membershipId,isApproved:true}))};
 const assign=participantIds=>createAssignment({material:workbook,klass,mode:'shared',participantIds,requestId:b});
 assert.equal(interactiveLessonUrl(assign([a,b]).materialId,1),'https://arthur200014.github.io/testing-hosting/EGA/17/tasks.html');
 assert.throws(()=>assign([a,b,c]),/одного или двух/);
 assert.throws(()=>interactiveLessonUrl(workbook.id,2));
});
