// Offline receipt contract only: no process, network, DB, token or environment access.
import {isDeepStrictEqual as same} from 'node:util';
import {ROSTER,bindRoster} from './scale07-split40-contract.mjs';
import {SECTION,buildSplit40Map} from './scale07-split40-map.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)&&s!=='0'.repeat(32);
const keys=(v,k)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const freeze=v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};
const sides=['north','south'];
// Every phase is serialized except the explicitly declared A/B/observer overlaps.
// Direct and EF pools are separate UNKNOWN allocations, not a shared-string proof.
export const PHASES=freeze([
  ['migration',['migration:ef','migration:provider-admin','migration:nonpool']],
  ['workspace-seed',['seed:direct-client']],
  ['bootstrap-north',['bootstrap:ef','bootstrap:nonpool']],
  ['bootstrap-south',['bootstrap:ef','bootstrap:nonpool']],
  ['journal-schema',['journal:setup-client']],['journal-init',['journal:pool']],['writer-fence',['fence:direct-client']],
  ['ordinary-setup',['setup:ef','setup:direct','setup:nonpool']],
  ['setup-exit-proof',['exit:observer']],['ownership-seed',['ownership:direct-client']],['map-proof',[]],
  ['future-start-a',['a:ef','a:direct','a:nonpool','probe:observer']],
  ['future-start-b',['a:ef','a:direct','a:nonpool','b:ef','b:direct','b:nonpool','probe:observer']],
  ['future-workload',['a:ef','a:direct','a:nonpool','b:ef','b:direct','b:nonpool','journal:pool','metrics:observer']],
  ['future-stop',['a:ef','a:direct','a:nonpool','b:ef','b:direct','b:nonpool','journal:pool','metrics:observer']]
]);
export const REQUIRED_BUDGET_EVIDENCE=freeze([
  'pinned resolved Npgsql/EF versions and exact source/config for every phase; count distinct direct pool keys and EF DataSource instances independently',
  'per-process finite effective pool maxima, including migration provider/admin database connections; prove disposal and exclusion of other direct/nonpool paths',
  'exclusive owned process handles and listener/child exit; attribute server backend identities including idle sessions to each process/consumer; prove no previous process or pool survives a phase boundary',
  'journal setup Client closed before its pool; pool closed before fence; one read-only metrics Client; no concurrent extra coordinator/admin/probe or undeclared health connection',
  'effective capacity, both reserved settings, role and database connection limits, reserve privileges and backend census from the same disposable DB; attribute each allocation to role/database or other DB/role, including wal senders',
  'for every overlap sum finite disjoint maxima by cluster, role and DB; cluster demand plus existing margin20 <= ordinary slots, role and database demands <= effective finite caps; same accepted configuration for comparable profiles'
]);
export function preparationPlan(){
  const steps=[['migration-exit'],['workspace-seed'],['bootstrap-exit','north'],['bootstrap-exit','south'],['journal-setup-closed'],['writer-fence'],['setup-start']];
  for(const [sideIndex,side] of sides.entries()){
    const offset=sideIndex*20;
    steps.push(['teacher-session',offset],['program',side]);
    for(let i=1;i<20;i++)steps.push(['student-created',offset+i],['student-session',offset+i]);
    for(let i=sideIndex*5;i<sideIndex*5+5;i++)steps.push(['group-created',i],['lesson-created',i]);
  }
  steps.push(['setup-exit'],['ownership-committed'],['maps-verified']);
  return freeze(steps);
}
// All receipts are synthetic projections for local validation. A valid trace is
// NOT an attestation of real authorization, process exit, commit or pool limits.
export function verifyPreparation(receipts){
  const steps=preparationPlan();need(Array.isArray(receipts)&&receipts.length===steps.length,'STEP_COUNT');
  const workspaces=new Map(),programs=new Map(),members=new Map(),created=new Map(),groups=new Map(),lessons=new Map(),processes=new Set();
  const slots=ROSTER.flatMap(r=>r.members),sideOf=slot=>slot<20?'north':'south';
  const pupils=i=>ROSTER[i].members.filter(m=>m.role==='student').map(m=>members.get(m.slot).membership).sort();
  const processExit=p=>keys(p,['instance','exitCode','childCount','backendCount','listenerClosed'])&&id(p.instance)&&p.exitCode===0&&p.childCount===0&&p.backendCount===0&&p.listenerClosed===true;
  let setup,rows,a,b,owners;
  for(const [n,[kind,slot]] of steps.entries()){
    const e=receipts[n];need(keys(e,['kind','slot','data'])&&e.kind===kind&&e.slot===(slot??null),'STEP_ORDER');const p=e.data;
    if(kind==='migration-exit'||kind==='bootstrap-exit'){
      need(processExit(p)&&!processes.has(p.instance),'COMMAND_EXIT');processes.add(p.instance);
    }else if(kind==='workspace-seed'){
      need(Array.isArray(p)&&p.length===2,'WORKSPACE_SEED');
      for(const w of p){need(keys(w,['side','workspace','program'])&&sides.includes(w.side)&&id(w.workspace)&&id(w.program)&&!workspaces.has(w.side)&&![...workspaces.values()].includes(w.workspace)&&![...programs.values()].includes(w.program),'WORKSPACE_SEED');workspaces.set(w.side,w.workspace);programs.set(w.side,w.program);}
    }else if(kind==='journal-setup-closed'){
      need(same(p,{setupClientClosedBeforePool:true,poolClosed:true,backendCount:0}),'JOURNAL_OVERLAP');
    }else if(kind==='writer-fence'){
      need(same(p,{mode:'signalr',committed:true,clientClosed:true}),'WRITER_FENCE');
    }else if(kind==='setup-start'){
      need(keys(p,['instance','routingDisabled','permitsIssued'])&&id(p.instance)&&!processes.has(p.instance)&&p.routingDisabled===true&&p.permitsIssued===0,'SETUP_START');setup=p.instance;processes.add(setup);
    }else if(kind==='teacher-session'||kind==='student-session'){
      const spec=slots[slot],side=sideOf(slot);
      need(keys(p,['status','workspace','subject','membership','role'])&&p.status===200&&p.workspace===workspaces.get(side)&&p.role===spec.role&&id(p.subject)&&id(p.membership),'SESSION_SCOPE');
      if(kind==='student-session')need(created.get(slot)===p.membership,'STUDENT_MEMBERSHIP');
      members.set(slot,{slot,role:p.role,subject:p.subject,membership:p.membership});
    }else if(kind==='program'){
      need(same(p,{status:200,program:programs.get(slot),workspace:workspaces.get(slot)}),'PROGRAM_SCOPE');
    }else if(kind==='student-created'){
      need(keys(p,['status','workspace','program','membership'])&&p.status===201&&p.workspace===workspaces.get(sideOf(slot))&&p.program===programs.get(sideOf(slot))&&id(p.membership),'STUDENT_CREATE');created.set(slot,p.membership);
    }else if(kind==='group-created'||kind==='lesson-created'){
      const spec=ROSTER[slot],want=pupils(slot),fields=kind==='group-created'?['status','workspace','group','members']:['status','workspace','group','lesson','members'];
      need(keys(p,fields)&&p.status===201&&p.workspace===workspaces.get(spec.side)&&id(p.group)&&Array.isArray(p.members)&&same([...p.members].sort(),want),'CLASS_SCOPE');
      if(kind==='group-created'){need(![...groups.values()].includes(p.group),'DUPLICATE_GROUP');groups.set(slot,p.group);}
      else{need(p.group===groups.get(slot)&&id(p.lesson)&&![...lessons.values()].includes(p.lesson),'LESSON_ID');lessons.set(slot,p.lesson);}
    }else if(kind==='setup-exit'){
      need(keys(p,['process','permitsIssued'])&&processExit(p.process)&&p.process.instance===setup&&p.permitsIssued===0,'SETUP_EXIT');
      rows=ROSTER.map(r=>({index:r.index,workspace:workspaces.get(r.side),board:'lesson-'+lessons.get(r.index),members:r.members.map(m=>members.get(m.slot))}));
      bindRoster(rows);a=buildSplit40Map(rows,'a');b=buildSplit40Map(rows,'b');
      owners=a.assignments.map(r=>({...r,generation:1,state:'active',targetOwner:null,transferId:null,cutoverHead:null}));
    }else if(kind==='ownership-committed'){
      need(keys(p,['beforeCount','committed','clientClosed','rows'])&&p.beforeCount===0&&p.committed===true&&p.clientClosed===true&&Array.isArray(p.rows)&&p.rows.length===10&&same(p.rows,owners),'OWNERSHIP_ROWS');
    }else if(kind==='maps-verified'){
      need(keys(p,['a','b'])&&same(p.a,a.settings)&&same(p.b,b.settings)&&a.revision===b.revision&&same({...p.a,[SECTION+':LocalOwner']:'b'},p.b),'MAP_MISMATCH');
    }
  }
  return freeze({status:'PASS_DECLARED_PREPARATION_TRACE',rooms:10,participants:40,revision:a.revision,ownershipRows:owners,runtimeAdmission:'BLOCKED',poolCeiling:'NOT_PROVEN',authorization:'NOT_RUN',profile:'NOT_RUN'});
}

// Convert the full eight-column room_owners readback to preparation receipt
// order. Pass all rows (no WHERE/LIMIT); absence of extra DB rows is only
// established by a trusted full-table read. This function performs no I/O
// and cannot attest beforeCount, transaction commit or client/process exit.
export function projectOwnershipReadback(rosterRows, dbRows, size=40) {
  const {rooms}=bindRoster(rosterRows,size);
  need(Array.isArray(dbRows)&&dbRows.length===rooms.length,'READBACK_COUNT');
  const columns=['workspace','board','owner','generation','state','target_owner','transfer_id','cutover_head'];
  const slots=new Map(rooms.map(r=>[r.board,r]));
  const ordered=Array(rooms.length);
  for(const row of dbRows){
    need(keys(row,columns),'READBACK_COLUMNS');
    const slot=slots.get(row.board);
    need(slot&&slot.workspace===row.workspace&&!ordered[slot.index],'READBACK_SCOPE');
    // node-postgres returns int8 as text by default; accept only the exact
    // initial value in that encoding, or as an already decoded number/bigint.
    need(row.owner===slot.owner&&[1,'1',1n].includes(row.generation)&&row.state==='active'&&
      row.target_owner===null&&row.transfer_id===null&&row.cutover_head===null,'READBACK_STATE');
    ordered[slot.index]={workspace:row.workspace,board:row.board,owner:row.owner,
      generation:1,state:row.state,targetOwner:row.target_owner,transferId:row.transfer_id,cutoverHead:row.cutover_head};
  }
  return freeze(ordered);
}
