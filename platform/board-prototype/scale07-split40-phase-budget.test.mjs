import test from 'node:test';
import assert from 'node:assert/strict';
import {PHASES} from './scale07-split40-preparation.mjs';
import {checkSplit40Phases,checkSplit40Plan,createSplit40PhaseGate} from './scale07-split40-phase-budget.mjs';

// Deliberately small synthetic numbers, not capacity settings for a server.
function fixture(){
  let next=1;const persistent=new Map();
  const phases=PHASES.map(([name,labels])=>{
    const allocations=[],excluded=[];
    for(const l of labels){
      if(l.endsWith(':nonpool')){excluded.push(l);continue;}
      if(l.endsWith(':direct'))continue; // aliases within the same process, by fixture construction
      const pool=l.endsWith(':ef')||l==='journal:pool';
      const names=[l],direct=l.replace(/:ef$/,':direct');
      if(direct!==l&&labels.includes(direct))names.push(direct);
      const keep=name.startsWith('future-'),key=keep?l:null;
      const id=(keep&&persistent.get(key))||next++;
      if(keep)persistent.set(key,id);
      allocations.push({id,process:id,max:pool?2:1,role:1,database:l==='migration:provider-admin'?2:1,
        kind:pool?'pool':'nonpool',labels:names,...(names.length===2?{sharedPool:{process:id,efPool:id,directPool:id,
          efKey:id,directKey:id,configurationFrozen:true,poolingEnabled:true,effectiveMax:2}}:{})});
    }
    return {name,allocations,excluded,closedBeforeNext:[]};
  });
  for(let i=0;i<phases.length;i++){
    const nextIds=new Set(phases[i+1]?.allocations.map(x=>x.id)??[]);
    phases[i].closedBeforeNext=phases[i].allocations.filter(x=>!nextIds.has(x.id)).map(x=>({id:x.id,closed:true,remainingBackends:0}));
  }
  return {limits:{capacity:31,superuserReserved:2,reserved:1,safetyMargin:20,
    roles:[{id:1,limit:7},{id:2,limit:1}],databases:[{id:1,limit:7},{id:2,limit:2}]},
    background:[{id:1000,max:1,role:2,database:2}],phases};
}
test('Split40 reconciles separate role/database bounds, cluster margin and retired consumers for every phase',()=>{
  const ok=checkSplit40Phases(fixture());
  assert.equal(ok.phases.length,15);assert.equal(ok.runtimeAdmission,'BLOCKED');assert.equal(ok.profile,'NOT_RUN');
  assert.deepEqual(ok.phases[0].roleDemand,{'1':3,'2':1});
  assert.deepEqual(ok.phases[0].databaseDemand,{'1':2,'2':2});
  const busy=ok.phases.find(p=>p.name==='future-workload');assert.equal(busy.remainingAfterMargin,0);
  assert.deepEqual(busy.roleDemand,{'1':7,'2':1});
  const reject=(mutate,msg)=>{const m=fixture();mutate(m);assert.throws(()=>checkSplit40Phases(m),{message:msg});};
  reject(m=>m.limits.capacity--,'CLUSTER_BUDGET');
  reject(m=>m.limits.safetyMargin--,'MARGIN');
  reject(m=>m.limits.roles[0].limit--,'ROLE_BUDGET');
  reject(m=>m.limits.databases[1].limit--,'DATABASE_BUDGET');
  reject(m=>m.phases.reverse(),'PHASE_ORDER');
  reject(m=>m.phases[0].allocations.pop(),'MISSING_CONSUMER');
  reject(m=>m.phases[0].excluded.push('migration:ef'),'EXCLUSION');
  reject(m=>m.phases[0].closedBeforeNext.pop(),'CLOSURE');
  reject(m=>m.phases.at(-1).closedBeforeNext[0].remainingBackends=1,'CLOSURE');
  reject(m=>{const p=m.phases.find(p=>p.name==='future-start-b');p.allocations[0].labels[1]='b:direct';},'ALIAS');
  reject(m=>{const p=m.phases.find(p=>p.name==='future-stop');p.allocations[0].max++;p.allocations[0].sharedPool.effectiveMax++;},'CHANGED_OR_OVERLAPPING');
  reject(m=>{m.phases[7].allocations[0].sharedPool.configurationFrozen=false;},'POOL_BINDING');
  reject(m=>{m.phases[7].allocations[0].sharedPool.directKey++;},'POOL_BINDING');
  reject(m=>{m.phases[7].allocations[0].sharedPool.effectiveMax++;},'POOL_BINDING');
  reject(m=>{m.phases[7].allocations[0].sharedPool.poolingEnabled=false;},'POOL_BINDING');
  reject(m=>{m.phases[3].allocations[0].id=m.phases[2].allocations[0].id;},'CHANGED_OR_OVERLAPPING');
  reject(m=>{m.phases[2].allocations[0].id=m.phases[0].allocations[0].id;},'REUSED_AFTER_CLOSE');
});

test('stepwise Split40 blocks the next callback until fresh closure observations pass',async()=>{
  const all=fixture(),plan=structuredClone(all);
  assert.equal(checkSplit40Phases(all).status,'PASS_DECLARED_PHASE_BUDGETS'); // original end-of-run interface
  for(const p of plan.phases)delete p.closedBeforeNext;
  assert.equal(checkSplit40Plan(plan).status,'PASS_DECLARED_PHASE_PLAN');
  const observed=async({phase,challenge,retiring})=>({phase,challenge,observations:retiring.map(id=>({id,closed:true,remainingBackends:0}))});
  assert.throws(()=>createSplit40PhaseGate(all,observed),{message:'PHASE_ORDER'}); // completed trace is not a plan
  const over=structuredClone(plan);over.limits.capacity--;
  assert.throws(()=>createSplit40PhaseGate(over,observed),{message:'CLUSTER_BUDGET'}); // later busy phase blocks ALL work
  const calls=[],work=async({phase})=>{calls.push(phase);return {phase,completed:true};};
  const gate=createSplit40PhaseGate(plan,async q=>{
    const report=await observed(q);report.observations[0].remainingBackends=1;return report;
  });
  await assert.rejects(gate.advance('workspace-seed',work),{message:'NEXT_PHASE'});
  assert.equal(calls.length,0);
  await assert.rejects(gate.advance('migration',work),{message:'CLOSURE'});
  assert.equal(gate.status().state,'BLOCKED');
  await assert.rejects(gate.advance('workspace-seed',work),{message:'GATE_NOT_READY'});
  assert.deepEqual(calls,['migration']);
  const stale=createSplit40PhaseGate(plan,async q=>({...await observed(q),challenge:'old-run'}));
  await assert.rejects(stale.advance('migration',work),{message:'OBSERVATION_MISMATCH'});
  let release,inspectionStarted;const waiting=new Promise(r=>{inspectionStarted=r;});
  const ready=createSplit40PhaseGate(plan,async q=>{
    if(q.phase==='migration'){inspectionStarted();await new Promise(r=>{release=r;});}
    return observed(q);
  });
  const first=ready.advance('migration',work);await waiting;
  await assert.rejects(ready.advance('workspace-seed',work),{message:'GATE_NOT_READY'});
  release();assert.equal((await first).next,'workspace-seed');
  // Caller mutation cannot rewrite the already preflighted execution order.
  plan.phases[1].name='changed';
  for(const p of PHASES.slice(1))await ready.advance(p[0],work);
  assert.deepEqual(ready.status(),{state:'COMPLETE',completed:15,next:null,runtimeAdmission:'BLOCKED',profile:'NOT_RUN'});
  await assert.rejects(ready.advance('future-stop',work),{message:'GATE_NOT_READY'});
});
