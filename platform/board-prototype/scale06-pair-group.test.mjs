import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {requireCalendarFixture,selectLessons,verifyJournal,verifyScenes} from './scale06-pair-group.mjs';

const env={
  TAS_BOARD_TEST_ONLY:'1',TAS_SIGNALR_RT02_TEST_ONLY:'1',TAS_SCALE06_PAIR_GROUP_ONLY:'1',
  TAS_REAL_COMPOSE_PROJECT:'tas-calendar-browser-local-12ab34cd',
  TAS_REAL_API:'http://127.0.0.1:18081',TAS_REAL_SITE:'http://127.0.0.1:8767',
  POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests'
};

test('Reject incompatible modes and non-local calendar targets',()=>{
  requireCalendarFixture(env);
  for(const override of [{TAS_REAL_API:'https://example.invalid'},{POSTGRES_DB:'other'},
    {TAS_REAL_COMPOSE_PROJECT:'tas-calendar-browser-1-12ab34cd'},
    {TAS_SIGNALR_HOSTED_TEST_ONLY:'1'},{TAS_BOARD_GROUP_TEST_ONLY:'1'},
    {TAS_SIGNALR_RT03_LOAD:'1'},{TAS_SIGNALR_RT02_TEST_ONLY:'0'},{CI:'true'},{GITHUB_ACTIONS:'true'}])
    assert.throws(()=>requireCalendarFixture({...env,...override}));
});

test('A standalone job requires a reviewed source checkout, exact project and first attempt only',()=>{
  const sha='a'.repeat(40);
  const job={...env,CI:'true',GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'Arthur200014/testing-hosting',
    GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',TAS_PAIR_GROUP_REVIEWED_SHA:sha,
    TAS_REAL_COMPOSE_PROJECT:'tas-calendar-browser-123-deadbeef',GITHUB_REF:'refs/heads/ci/scale06-pair-group-'+sha};
  requireCalendarFixture(job,()=>sha);
  assert.throws(()=>requireCalendarFixture(job,()=>'b'.repeat(40)));
  for(const override of [{GITHUB_REF:'refs/heads/other'},{GITHUB_EVENT_NAME:'pull_request'},
    {GITHUB_RUN_ATTEMPT:'2'},{GITHUB_RUN_ID:'456'},{GITHUB_REPOSITORY:'example/other'}])
    assert.throws(()=>requireCalendarFixture({...job,...override},()=>sha));
});

function roster(){
  const south={workspace:'tas-calendar-south',item:{id:randomUUID()},students:[{membershipId:randomUUID()}]};
  const north={workspace:'tas-calendar-north',students:[{membershipId:randomUUID()},{membershipId:randomUUID()}]};
  const group={id:randomUUID(),members:north.students.map(s=>({...s,isApproved:true}))};
  const solo={id:randomUUID(),individualClassId:south.item.id,groupClassId:null,participants:south.students.slice()};
  const shared={id:randomUUID(),individualClassId:null,groupClassId:group.id,participants:north.students.slice().reverse()};
  return [{accounts:{south,north},group,beforeLessons:[{id:randomUUID(),groupClassId:null},shared]},[solo]];
}
test('Real individualClassId 1+1 and groupClassId 1+2 are distinct; group member order does not matter',()=>{
  const [input,lessons]=roster();
  assert.deepEqual(selectLessons(input,lessons),[lessons[0].id,input.beforeLessons[1].id]);
});
test('Reject a mislabeled group, duplicate participant, wrong lesson or extra observer',()=>{
  for(const mutate of [
    (i,[p])=>{p.groupClassId=i.group.id;},
    (i,[p])=>{p.individualClassId=null;},
    (i,[p])=>{p.id=i.beforeLessons[1].id;},
    i=>{i.group.members[0].isApproved=false;},
    i=>{i.beforeLessons[1].participants.pop();},
    i=>{i.accounts.north.students.push({membershipId:randomUUID()});},
    i=>{i.accounts.north.students[0].membershipId=i.accounts.south.students[0].membershipId;}
  ]){
    const inputs=roster();mutate(...inputs);assert.throws(()=>selectLessons(...inputs));
  }
});
test('Journal requires contiguous revisions from two authors on the intended lesson',()=>{
  const scope={board:'solo',workspace:'south'};
  const frames=['a','b'].map((user,i)=>({...scope,user,messageId:randomUUID(),seq:i+1}));
  const view={head:2,frames,more:false};verifyJournal(view,scope,2);
  for(const patch of [{board:'group'},{workspace:'north'},{seq:1},{user:'a'},{messageId:null}])
    assert.throws(()=>verifyJournal({...view,frames:[frames[0],{...frames[1],...patch}]},scope,2));
  for(const patch of [{more:true},{head:3},{checkpoint:{}},{frames:frames.slice(0,1)}])
    assert.throws(()=>verifyJournal({...view,...patch},scope,2));
});

function actors(index,n,count){
  const strokes=Array.from({length:count},(_,i)=>({id:index+'-'+i,type:'freedraw',color:['#242631','#dc2626'][index]}));
  return Array.from({length:n},()=>structuredClone({hash:String(index).repeat(64),strokes,active:count,
    deleted:0,status:'Сохранено'}));
}
test('Fresh rejoin must match both committed scenes; divergent student, mixed colour or duplicate fails',()=>{
  const initial=verifyScenes([actors(0,1,1),actors(1,2,1)],1,false);
  const reopened=[actors(0,2,1),actors(1,3,1)];
  assert.deepEqual(verifyScenes(reopened,1,true),initial);
  const rooms=[actors(0,2,2),actors(1,3,2)];
  verifyScenes(rooms,2,true);
  for(const mutate of [
    r=>r[0].pop(), r=>r[1].pop(),
    r=>{r[1][2].hash='a'.repeat(64);},
    r=>{r[0][0].deleted=1;},
    r=>r[0].forEach(m=>{m.strokes[0].color='#dc2626';}),
    r=>r[1].forEach(m=>{m.strokes[1].id='0-0';}),
    r=>r[0].forEach(m=>{m.strokes[1].id='0-0';})
  ]){
    const variant=structuredClone(rooms);mutate(variant);assert.throws(()=>verifyScenes(variant,2,true));
  }
});
