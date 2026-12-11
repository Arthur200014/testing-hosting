import test from 'node:test';
import assert from 'node:assert/strict';
import {PHASES} from './scale07-split40-preparation.mjs';
import {checkSplit40Phases} from './scale07-split40-phase-budget.mjs';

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
