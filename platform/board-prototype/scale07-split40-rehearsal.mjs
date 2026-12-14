// Split40 dry-run entry point. The caller supplies simulation callbacks, not a
// subprocess launcher. No private spawn arguments or credentials cross this seam.
// Injected receipts are evidence about the simulated state only.
import {createSplit40LaunchBuilder} from './scale07-split40-launch.mjs';
import {createSplit40PhaseGate} from './scale07-split40-phase-budget.mjs';
import {PHASES} from './scale07-split40-preparation.mjs';

const need=(v,code)=>{if(!v)throw Error(code);};
const keys=(o,ks)=>o&&Object.getPrototypeOf(o)===Object.prototype&&
  Reflect.ownKeys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const roles=['setup','a','b'];
const starts=new Map([['ordinary-setup','setup'],['future-start-a','a'],['future-start-b','b']]);

// Join the three launch receipts to the actual per-phase allocations instead
// of permitting a large launch P and a different small manifest P. A/B are
// distinct processes even when their canonical strings and map are identical.
function bindPolicies(phases,policies){
  const identities=new Map(),processes=new Set();let target;
  for(const [i,s] of phases.entries()){
    for(const role of roles){
      const label=suffix=>role+':'+suffix;
      if(!PHASES[i][1].includes(label('ef')))continue;
      const p=policies[role], pools=s.allocations.filter(x=>x.labels.includes(label('ef'))||x.labels.includes(label('direct')));
      need(pools.length===1&&pools[0].kind==='pool'&&pools[0].labels.length===2&&
        pools[0].labels.includes(label('ef'))&&pools[0].labels.includes(label('direct'))&&
        pools[0].max===p.declaredPoolMax,'LAUNCH_POOL_PLAN');
      const pool=pools[0],key=pool.role+':'+pool.database;
      if(target===undefined)target=key;
      need(key===target,'LAUNCH_TARGET_PLAN');
      if(!identities.has(role)){
        need(!processes.has(pool.process),'LAUNCH_PROCESS_ALIAS');
        processes.add(pool.process);identities.set(role,[pool.process,pool.id]);
      }
      const [process,id]=identities.get(role);
      need(pool.process===process&&pool.id===id,'LAUNCH_PROCESS_CHANGED');
      const leases=s.allocations.filter(x=>x.labels.includes(label('nonpool')));
      need(p.declaredMaintenanceLease===0
        ? leases.length===0&&s.excluded.includes(label('nonpool'))
        : leases.length===1&&!s.excluded.includes(label('nonpool'))&&leases[0].kind==='nonpool'&&
          leases[0].max===1&&leases[0].process===process&&leases[0].role===pool.role&&leases[0].database===pool.database,
      'LAUNCH_LEASE_PLAN');
    }
  }
}

export async function rehearseSplit40(input,simulation){
  need(keys(input,['plan','launchBase','byRole','roster','ownershipReadback']),'REHEARSAL_INPUT');
  need(keys(simulation,['simulate','observe'])&&typeof simulation.simulate==='function'&&
    typeof simulation.observe==='function'&&simulation.simulate!==simulation.observe,'SIMULATION_CALLBACKS');
  const {simulate,observe}=simulation;
  const plan=structuredClone(input.plan);
  const gate=createSplit40PhaseGate(plan,observe); // checks all 15 phases, before callbacks
  const prepare=createSplit40LaunchBuilder(input.launchBase),policies={};
  need(keys(input.byRole,roles),'LAUNCH_ROLES');
  for(const role of roles){
    const settings=input.byRole[role];
    need(keys(settings,['poolMax','testAdmission']),'LAUNCH_SETTINGS');
    const req={role,...settings};
    if(role!=='setup')Object.assign(req,{roster:input.roster,ownershipReadback:input.ownershipReadback});
    policies[role]=prepare(req).receipt; // DO NOT expose privateSpawnArguments()
  }
  Object.freeze(policies);
  need(policies.a.revision===policies.b.revision&&policies.setup.revision===null,'LAUNCH_MAP_PLAN');
  bindPolicies(plan.phases,policies);
  for(const s of plan.phases){
    await gate.advance(s.name,({phase})=>simulate(Object.freeze({phase,mode:'SIMULATION_ONLY',
      startingHost:starts.has(phase)?policies[starts.get(phase)]:null})));
  }
  const done=gate.status();
  need(done.state==='COMPLETE','REHEARSAL_INCOMPLETE');
  return Object.freeze({status:'COMPLETED_SIMULATION_ONLY',completed:done.completed,policies,
    runtimeAdmission:'BLOCKED',profile:'NOT_RUN'});
}
