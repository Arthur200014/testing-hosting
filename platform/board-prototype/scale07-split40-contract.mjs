// Pure test-only contract. No launcher, credentials, network or environment reads.
// IDs below are ordinals until the ordinary isolated setup returns real identities.
import {checkConnectionBudgetPlan} from './scale06-connection-budget-plan.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)&&s!=='0'.repeat(32);
const keys=(v,k)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const freeze=v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};

function makeShape(size){
  const rooms=size/4,north=Math.ceil(rooms/2);
  const profile=freeze({name:'scale06-'+size,participants:size,rooms,workspaces:2,browser:8,protocol:size-8,
  minSteadyMs:180000,minRounds:8,deadlineMs:240000,roundCadenceMs:10000,peerUpdates:2,heldGateMs:5000,
  leaves:rooms,rejoins:rooms,permitDenials:2*rooms});
  const roster=freeze(Array.from({length:rooms},(_,index)=>{const control=index===0||index===north;return {index,side:index<north?'north':'south',owner:index<north?'a':'b',
    kind:control?'browser':'protocol',members:Array.from({length:4},(_,j)=>({slot:index*4+j,role:control&&j===0?'teacher':'student'}))};}));
  return freeze({size,profile,roster,north,section:'BoardSignalR:Split'+size+'RoomRouting'});
}
const fixed40=makeShape(40),fixed100=makeShape(100);
export const splitShape=(size=40)=>{need(size===40||size===100,'UNSUPPORTED_SPLIT_SHAPE');return size===40?fixed40:fixed100;};
export const PROFILE=fixed40.profile,ROSTER=fixed40.roster;

// Bind only projected identities from future ordinary setup; a caller-supplied
// valid census is not proof of authentication, isolated origin or writer ownership.
// The two-room fixture and its parser are deliberately not imported or changed.
export function bindRoster(rows,size=40){
  const {profile,roster:specs,north}=splitShape(size);
  need(Array.isArray(rows)&&rows.length===profile.rooms,'ROOM_COUNT');
  const indexes=new Set(),rooms=new Set(),actors=new Set(),memberships=new Set(),workspaces=new Map();
  const out=[];
  for(const r of rows){
    need(keys(r,['index','workspace','board','members'])&&Number.isInteger(r.index)&&r.index>=0&&r.index<profile.rooms&&!indexes.has(r.index),'ROOM_SLOT');
    const spec=specs[r.index];indexes.add(r.index);
    need(id(r.workspace)&&typeof r.board==='string'&&r.board.startsWith('lesson-')&&id(r.board.slice(7)),'ROOM_ID');
    need(!rooms.has(r.board),'DUPLICATE_ROOM');rooms.add(r.board);
    if(workspaces.has(spec.side))need(workspaces.get(spec.side)===r.workspace,'WORKSPACE_BINDING');
    else{need(![...workspaces.values()].includes(r.workspace),'WORKSPACE_BINDING');workspaces.set(spec.side,r.workspace);}
    need(Array.isArray(r.members)&&r.members.length===4,'ROOM_MEMBER_COUNT');
    const slots=new Set(),members=[];
    for(const m of r.members){
      need(keys(m,['slot','role','subject','membership'])&&spec.members.some(s=>s.slot===m.slot&&s.role===m.role)&&!slots.has(m.slot),'MEMBER_SLOT_OR_ROLE');
      need(id(m.subject)&&id(m.membership)&&!actors.has(m.subject)&&!memberships.has(m.membership),'DUPLICATE_OR_INVALID_IDENTITY');
      slots.add(m.slot);actors.add(m.subject);memberships.add(m.membership);members.push({...m});
    }
    out.push({...spec,workspace:r.workspace,board:r.board,members:members.sort((a,b)=>a.slot-b.slot)});
  }
  need(actors.size===size&&memberships.size===size&&workspaces.size===2,'CENSUS');
  return freeze({status:'PASS_DECLARED_ROSTER',runtimeAdmission:'BLOCKED',authorization:'NOT_RUN',singleWriter:'NOT_PROVEN',
    rooms:out.sort((a,b)=>a.index-b.index),assignment:{a:{rooms:north,participants:north*4,browser:4,protocol:north*4-4},b:{rooms:profile.rooms-north,participants:size-north*4,browser:4,protocol:size-north*4-4}}});
}

// The exact historical split fixture uses two independent .NET pools of 30
// per process. 12 is only the prior native functional fixture's comparison
// candidate; this module never changes either configuration. Inventory is
// deliberately closed, no caller-supplied counts or claims of live admission.
export function connectionContract(poolMax){
  need(poolMax===30||poolMax===12,'UNSUPPORTED_POOL_CANDIDATE');
  const limits={capacity:100,superuserReserved:3,reserved:0,safetyMargin:20,roleLimit:66,databaseLimit:67};
  const phases=[
    ['migration',1,false,false],['ordinary-seed-setup',1,false,false],['start-a',1,false,false],
    ['start-b',2,false,false],['journal-setup',2,true,false],['ordinary',2,true,false],
    ['ordinary-extra-coordinator-overlap',2,true,true],['stop',2,true,false]
  ].map(([phase,apiCount,journal,extra])=>{
    const processGroups=Array.from({length:apiCount},(_,i)=>({processCount:1,processSlots:[i+1],pools:[{allocation:10+2*i,maxConnections:poolMax},{allocation:11+2*i,maxConnections:poolMax}]}));
    if(journal)processGroups.push({processCount:1,processSlots:[99],pools:[{allocation:30,maxConnections:12}]});
    // Observer/admin/coordinator must serialize with each other for allocation
    // 50; charge a second slot explicitly if that exclusion is not established.
    // Journal setup direct client must close before its one pool of 12 opens.
    const allocations=Array.from({length:apiCount},(_,i)=>({allocation:40+i,maxConnections:3}));
    allocations.push({allocation:50,maxConnections:1});if(extra)allocations.push({allocation:51,maxConnections:1});
    const b=checkConnectionBudgetPlan({capacity:limits.capacity,superuserReserved:limits.superuserReserved,reserved:limits.reserved,safetyMargin:limits.safetyMargin,processGroups,
      nonPool:{maxConnections:allocations.reduce((n,x)=>n+x.maxConnections,0),allocations},otherClients:{maxConnections:1,allocations:[{allocation:60,maxConnections:1}]}});
    need(Number.isSafeInteger(b.allocatedOrdinarySlots),'BUDGET_ARITHMETIC_UNPROVEN');
    const demand=b.allocatedOrdinarySlots-limits.safetyMargin;
    return {phase,apiCount,journal,extraCoordinator:extra,poolCeiling:b.aggregatePoolCeiling,clientCeiling:demand,reserve:b.ordinarySlots-demand,
      globalBudget:b.status,roleDemandUpper:demand,databaseDemandUpper:demand,
      roleBudget:demand<=limits.roleLimit?'PASS_DECLARED':'UNPROVEN_ROLE_HEADROOM',databaseBudget:demand<=limits.databaseLimit?'PASS_DECLARED':'UNPROVEN_DATABASE_HEADROOM'};
  });
  return freeze({poolMax,limits,phases,runtimeAdmission:'BLOCKED',livePoolInventory:'NOT_PROVEN',capacityAcceptance:'NOT_RUN'});
}
