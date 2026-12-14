import test from 'node:test';
import assert from 'node:assert/strict';
import {ROSTER} from './scale07-split40-contract.mjs';
import {buildSplit40Map} from './scale07-split40-map.mjs';
import {PHASES,REQUIRED_BUDGET_EVIDENCE,preparationPlan,verifyPreparation} from './scale07-split40-preparation.mjs';
const id=n=>n.toString(16).padStart(32,'0');
const workspace=s=>id(s==='north'?1:2),program=s=>id(s==='north'?3:4),side=s=>s<20?'north':'south';
const member=s=>({slot:s,role:s===0||s===20?'teacher':'student',subject:id(200+s),membership:id(300+s)});
const rows=ROSTER.map(r=>({index:r.index,workspace:workspace(r.side),board:'lesson-'+id(100+r.index),members:r.members.map(m=>member(m.slot))}));
const a=buildSplit40Map(rows,'a'),b=buildSplit40Map(rows,'b');
const exit=n=>({instance:id(n),exitCode:0,childCount:0,backendCount:0,listenerClosed:true});
function fixture(){return preparationPlan().map(([kind,slot])=>{
  let data;const r=ROSTER[slot];
  switch(kind){
    case 'migration-exit':data=exit(500);break;
    case 'workspace-seed':data=['north','south'].map(side=>({side,workspace:workspace(side),program:program(side)}));break;
    case 'bootstrap-exit':data=exit(slot==='north'?501:502);break;
    case 'journal-setup-closed':data={setupClientClosedBeforePool:true,poolClosed:true,backendCount:0};break;
    case 'writer-fence':data={mode:'signalr',committed:true,clientClosed:true};break;
    case 'setup-start':data={instance:id(503),routingDisabled:true,permitsIssued:0};break;
    case 'teacher-session':case 'student-session':{const {role,subject,membership}=member(slot);data={status:200,workspace:workspace(side(slot)),role,subject,membership};break;}
    case 'program':data={status:200,workspace:workspace(slot),program:program(slot)};break;
    case 'student-created':data={status:201,workspace:workspace(side(slot)),program:program(side(slot)),membership:member(slot).membership};break;
    case 'group-created':case 'lesson-created':data={status:201,workspace:workspace(r.side),group:id(400+slot),members:r.members.filter(m=>m.role==='student').map(m=>member(m.slot).membership),...(kind==='lesson-created'?{lesson:id(100+slot)}:{})};break;
    case 'setup-exit':data={process:exit(503),permitsIssued:0};break;
    case 'ownership-committed':data={beforeCount:0,committed:true,clientClosed:true,rows:a.assignments.map(r=>({...r,generation:1,state:'active',targetOwner:null,transferId:null,cutoverHead:null}))};break;
    case 'maps-verified':data={a:{...a.settings},b:{...b.settings}};break;
  }
  return {kind,slot:slot??null,data};
});}
test('closed offline preparation sequence and separate budget evidence',()=>{
  const trace=fixture(),ok=verifyPreparation(trace);
  assert.equal(ok.status,'PASS_DECLARED_PREPARATION_TRACE');assert.equal(ok.runtimeAdmission,'BLOCKED');assert.equal(ok.poolCeiling,'NOT_PROVEN');assert.equal(ok.authorization,'NOT_RUN');assert.equal(ok.profile,'NOT_RUN');
  assert.equal(ok.ownershipRows.length,10);assert.equal(ok.revision,a.revision);
  assert.equal(trace.filter(x=>x.kind==='student-created').length,38);assert.equal(trace.filter(x=>x.kind.endsWith('-session')).length,40);
  assert.equal(trace.filter(x=>x.kind==='lesson-created').length,10);
  const mutations=[
    [t=>t.pop(),'STEP_COUNT'],[t=>[t[0],t[1]]=[t[1],t[0]],'STEP_ORDER'],
    [t=>t.find(x=>x.kind==='journal-setup-closed').data.setupClientClosedBeforePool=false,'JOURNAL_OVERLAP'],
    [t=>t.find(x=>x.kind==='student-session').data.membership=id(999),'STUDENT_MEMBERSHIP'],
    [t=>t.find(x=>x.kind==='lesson-created').data.members.pop(),'CLASS_SCOPE'],
    [t=>t.filter(x=>x.kind==='lesson-created')[9].data.lesson=id(100),'LESSON_ID'],
    [t=>t.find(x=>x.kind==='setup-exit').data.process.backendCount=1,'SETUP_EXIT'],
    [t=>t.find(x=>x.kind==='setup-exit').data.process.instance=id(500),'SETUP_EXIT'],
    [t=>t.find(x=>x.kind==='setup-exit').data.permitsIssued=1,'SETUP_EXIT'],
    [t=>t.find(x=>x.kind==='ownership-committed').data.rows.pop(),'OWNERSHIP_ROWS'],
    [t=>t.find(x=>x.kind==='ownership-committed').data.rows[0].generation=2,'OWNERSHIP_ROWS'],
    [t=>t.find(x=>x.kind==='ownership-committed').data.beforeCount=1,'OWNERSHIP_ROWS'],
    [t=>t.find(x=>x.kind==='maps-verified').data.b['BoardSignalR:Split40RoomRouting:Rooms:0:Owner']='b','MAP_MISMATCH']
  ];
  for(const [mutate,code] of mutations){const t=fixture();mutate(t);assert.throws(()=>verifyPreparation(t),{message:code});}
  const demand=Object.fromEntries(PHASES);
  assert.deepEqual(demand['ownership-seed'],['ownership:direct-client']);assert.deepEqual(demand['map-proof'],[]);
  assert.deepEqual(demand['future-workload'],['a:ef','a:direct','a:nonpool','b:ef','b:direct','b:nonpool','journal:pool','metrics:observer']);
  assert.ok(demand.migration.includes('migration:provider-admin'));assert.equal(REQUIRED_BUDGET_EVIDENCE.length,6);
});
