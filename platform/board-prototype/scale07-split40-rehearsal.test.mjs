import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {ROSTER} from './scale07-split40-contract.mjs';
import {PHASES} from './scale07-split40-preparation.mjs';
import {rehearseSplit40} from './scale07-split40-rehearsal.mjs';

const id=n=>n.toString(16).padStart(32,'0');
function fixture(){
  const tuple=(poolMax,testAdmission)=>({poolMax,testAdmission});
  const byRole={setup:tuple(3,false),a:tuple(4,false),b:tuple(5,true)};
  const roster=ROSTER.map(r=>({index:r.index,workspace:id(r.index<5?2:1),board:'lesson-'+id(r.index+100),
    members:r.members.map(m=>({...m,subject:id(200+m.slot),membership:id(300+m.slot)}))}));
  const ownershipReadback=roster.map((r,i)=>({board:r.board,workspace:r.workspace,owner:ROSTER[i].owner,
    state:'active',generation:'1',target_owner:null,transfer_id:null,cutover_head:null}));
  let seq=0;const durable=new Map();
  const phases=PHASES.map(([name,labels])=>{
    const allocations=[],excluded=[];
    for(const l of labels){
      const [role,kind]=l.split(':'),host=byRole[role];
      if(host&&kind==='direct')continue;
      if(kind==='nonpool'&&!host?.testAdmission){excluded.push(l);continue;}
      const n=(name.startsWith('future-')&&durable.get(l))||++seq;
      if(name.startsWith('future-'))durable.set(l,n);
      const pool=kind==='ef'||l==='journal:pool';
      const r={id:n,process:kind==='nonpool'&&host?durable.get(role+':ef'):n,
        max:pool?(host?.poolMax??2):1,role:1,database:1,kind:pool?'pool':'nonpool',labels:[l]};
      if(host&&kind==='ef'){r.labels.push(role+':direct');r.sharedPool={process:n,efPool:n,directPool:n,
        efKey:n,directKey:n,configurationFrozen:true,poolingEnabled:true,effectiveMax:r.max};}
      allocations.push(r);
    }
    return {name,allocations,excluded};
  });
  const plan={limits:{capacity:100,reserved:0,superuserReserved:3,safetyMargin:20,
    roles:[{id:1,limit:66}],databases:[{id:1,limit:67}]},background:[],phases};
  const launchBase={fixture:createFixture(),privateRoot:'/tmp/synth',dotnet:'/usr/bin/dotnet',dll:'/tmp/synth/pub/Platform.Api.dll'};
  return {plan,launchBase,byRole,roster,ownershipReadback};
}
// The fake worker updates a separate synthetic backend census; the observer
// reads it. It does NOT derive a zero observation from an expected retirement.
function simulator(input,fault){
  const visits=[],observed=[],hosts=[],backends=new Map();
  let ix=0;const phases=input.plan.phases;
  const simulate=async({phase,mode,startingHost})=>{
    assert.equal(mode,'SIMULATION_ONLY');
    assert.equal(phase,phases[ix].name);visits.push(phase);
    if(startingHost){hosts.push(startingHost);assert.deepEqual(Object.keys(startingHost).sort(),
      ['role','revision','declaredPoolMax','declaredMaintenanceLease','status','runtimeAdmission','effectiveRuntimeKey'].sort());}
    const next=new Set(phases[ix+1]?.allocations.map(x=>x.id)??[]);
    for(const x of phases[ix].allocations){backends.set(x.id,next.has(x.id)||phase===fault?1:0);}
    ix++;return {phase,completed:true};
  };
  const observe=async({phase,challenge,retiring})=>{
    assert.equal(visits.at(-1),phase);observed.push(phase);
    return {phase,challenge,observations:retiring.map(id=>({id,closed:backends.get(id)===0,remainingBackends:backends.get(id)}))};
  };
  return {visits,observed,hosts,callbacks:{simulate,observe}};
}
test('dry entry validates all launch/budget inputs before callbacks; fresh backend receipts gate each step',async()=>{
  const input=fixture(),ok=simulator(input);
  const r=await rehearseSplit40(input,ok.callbacks);
  assert.equal(r.completed,PHASES.length);assert.equal(r.runtimeAdmission,'BLOCKED');assert.equal(r.profile,'NOT_RUN');
  assert.equal(r.status,'COMPLETED_SIMULATION_ONLY');assert.deepEqual(ok.visits,ok.observed);
  assert.deepEqual(ok.hosts.map(x=>[x.role,x.declaredPoolMax,x.declaredMaintenanceLease]),[['setup',3,0],['a',4,0],['b',5,1]]);
  assert.equal(ok.hosts[1].revision,ok.hosts[2].revision);assert.equal(ok.hosts[0].revision,null);
  for(const [mutate,code] of [
    [x=>x.plan.phases.at(-1).allocations.pop(),'MISSING_CONSUMER'],
    [x=>x.byRole.b.poolMax++,'LAUNCH_POOL_PLAN'],
    [x=>x.byRole.b.testAdmission=false,'LAUNCH_LEASE_PLAN'],
    [x=>x.ownershipReadback.pop(),'READBACK_COUNT']]){
    const bad=fixture();mutate(bad);const s=simulator(bad);
    await assert.rejects(rehearseSplit40(bad,s.callbacks),{message:code});assert.deepEqual(s.visits,[]);assert.deepEqual(s.observed,[]);
  }
  const residual=fixture(),broken=simulator(residual,'ordinary-setup');
  await assert.rejects(rehearseSplit40(residual,broken.callbacks),{message:'CLOSURE'});
  assert.equal(broken.visits.at(-1),'ordinary-setup');assert.ok(!broken.visits.includes('setup-exit-proof'));
  assert.ok(!broken.visits.includes('ownership-seed'));assert.deepEqual(broken.hosts.map(x=>x.role),['setup']);
});
