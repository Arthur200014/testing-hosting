// Test-only connection-budget observation. No traffic generation or DB settings.
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
const count=v=>Number.isSafeInteger(v)&&v>=0;
export const ROUND_COUNT=8, MAX_SKEW_MS=2500, MAX_SAMPLE_AGE_MS=4000;
export function budget40Mode(env){
  if(env.TAS_SCALE06_BUDGET!=='1')return false;
  if(env.TAS_SCALE05_PROFILE!=='scale06-40'||env.TAS_SCALE06_DIAGNOSTIC!=='0'||env.GITHUB_RUN_ATTEMPT!=='1')throw Error('budget40-profile-blocked');
  return true;
}
export function budgetReason(latest,now){
  const p=latest?.pg;
  if(!p||!count(now)||!count(p.sampleAt)||now<p.sampleAt||now-p.sampleAt>MAX_SAMPLE_AGE_MS||
     !['maxConnections','superuserReserved','reserved','clientBackends','walSenders'].every(k=>count(p[k]))||p.maxConnections<1||p.reserved+p.superuserReserved>=p.maxConnections)return 'budget-sample-unavailable';
  // Experiment stop threshold only. Preserve all reserve, even for the fixture superuser.
  return p.maxConnections-p.superuserReserved-p.reserved-p.clientBackends-p.walSenders<=Math.ceil(p.maxConnections*.4)?'reserve-threshold':null;
}
export function createBudgetGuard(){
  let stop=null;
  return {get stop(){return stop;},fail(reason){stop??=reason;},observe(latest,now){stop??=budgetReason(latest,now);return stop;},check(){if(stop)throw Error(stop);}};
}
export function poolValid(q){
  return !!q&&['at','poolUsed','poolIdle','poolMax','poolUsedMeasurements','poolIdleMeasurements','poolMaxMeasurements'].every(k=>count(q[k]))&&q.poolMax>0&&q.poolUsed+q.poolIdle<=q.poolMax&&q.poolUsedMeasurements>0&&q.poolIdleMeasurements>0&&q.poolMaxMeasurements>0;
}
export function pairSamples(pools,pgs,from,to){
  return pools.filter(q=>poolValid(q)&&q.at>=from&&q.at<=to).flatMap(q=>{
    const nearest=pgs.filter(p=>Math.abs(p.sampleAt-q.at)<=MAX_SKEW_MS).sort((a,b)=>Math.abs(a.sampleAt-q.at)-Math.abs(b.sampleAt-q.at))[0];
    return nearest?[{poolAt:q.at,pgAt:nearest.sampleAt}]:[];
  });
}
// Counts-only projection of the existing observer and gauge artifacts.
// No additional SQL, DB connection, pool tags, names, per-request identity or
// inferred physical-open/return counters. An aligned sample is not atomic.
const PG_SOURCE_CAP=3000, POOL_SOURCE_CAP=1200, ACCOUNTING_ROW_CAP=128, PHASE_PAIR_CAP=16;
const OWNERS=['observer','fixture-role','other-db','other-role'];
const KINDS=['client','walsender','background'];
const STATES=['active','idle','idle in transaction','idle in transaction (aborted)','disabled','other'];
const AGE_FIELDS=['maxStateAgeMs','maxTransactionAgeMs','maxBackendAgeMs'];
function projectPg(p){
  if(!p||!['sampleAt','maxConnections','reserved','superuserReserved','clientBackends','walSenders','backgroundBackends'].every(k=>count(p[k]))||
     p.maxConnections<1||p.reserved+p.superuserReserved>=p.maxConnections||
     !['roleSuperuser','roleCanUseReserved'].every(k=>typeof p[k]==='boolean')||
     !['roleConnectionLimit','databaseConnectionLimit'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=-1)||
     !Array.isArray(p.groups)||p.groups.length>72)return null;
  const seen=new Set(),totals={client:0,walsender:0,background:0};
  const categories=Object.fromEntries(OWNERS.map(k=>[k,0]));
  const states=Object.fromEntries(STATES.map(k=>[k,0]));
  const groups=[];
  for(const g of p.groups){
    if(!g||!KINDS.includes(g.kind)||!OWNERS.includes(g.owner)||!STATES.includes(g.state)||
       !count(g.count)||g.count===0||!AGE_FIELDS.every(k=>count(g[k])))return null;
    const key=g.kind+'/'+g.owner+'/'+g.state;
    if(seen.has(key)||g.owner==='observer'&&g.kind!=='client')return null;seen.add(key);
    totals[g.kind]+=g.count;
    if(g.kind==='client'){categories[g.owner]+=g.count;states[g.state]+=g.count;}
    groups.push({kind:g.kind,owner:g.owner,state:g.state,count:g.count,...Object.fromEntries(AGE_FIELDS.map(k=>[k,g[k]]))});
  }
  if(totals.client!==p.clientBackends||totals.walsender!==p.walSenders||totals.background!==p.backgroundBackends||categories.observer!==1)return null;
  const fields=['sampleAt','maxConnections','reserved','superuserReserved','clientBackends','walSenders','backgroundBackends','roleSuperuser','roleCanUseReserved','roleConnectionLimit','databaseConnectionLimit'];
  return {...Object.fromEntries(fields.map(k=>[k,p[k]])),groups,categories,states,
    conservativeHeadroom:p.maxConnections-p.reserved-p.superuserReserved-p.clientBackends-p.walSenders};
}
function projectPair(p,q){
  const poolTotal=q.poolUsed+q.poolIdle;
  const other=p.categories['other-db']+p.categories['other-role'];
  const residual=p.categories['fixture-role']-poolTotal;
  return {pgAt:p.sampleAt,poolAt:q.at,deltaMs:Math.abs(p.sampleAt-q.at),
    clientBackends:p.clientBackends,observer:p.categories.observer,
    fixtureRoleUnclassified:p.categories['fixture-role'],otherDatabase:p.categories['other-db'],otherRoleSameDatabase:p.categories['other-role'],
    walSenders:p.walSenders,backgroundBackends:p.backgroundBackends,clientStates:p.states,
    poolUsed:q.poolUsed,poolIdle:q.poolIdle,poolTotal,poolMax:q.poolMax,
    poolMeasurements:q.poolMaxMeasurements,poolUsedMeasurements:q.poolUsedMeasurements,poolIdleMeasurements:q.poolIdleMeasurements,
    unattributedDifference:p.clientBackends-poolTotal,fixtureRoleResidual:residual,
    observedOtherRoleOrDatabase:other,
    residualStatus:residual===0?'BALANCED_COUNTS_ONLY':residual>0?'UNATTRIBUTED_POSITIVE':'NEGATIVE_RESIDUAL_NONATOMIC',
    conservativeHeadroom:p.conservativeHeadroom,maxConnections:p.maxConnections,reserved:p.reserved,superuserReserved:p.superuserReserved,
    roleSuperuser:p.roleSuperuser,roleCanUseReserved:p.roleCanUseReserved,roleConnectionLimit:p.roleConnectionLimit,databaseConnectionLimit:p.databaseConnectionLimit};
}
export function connectionAccounting(sb,pools){
  const out={schema:1,status:'INCOMPLETE',scope:'RETAINED_SAMPLES_ONLY',poolIdentity:'UNRESOLVED',
    poolMeasurementMeaning:'GAUGE_MEASUREMENTS_NOT_DISTINCT_POOLS',
    poolUsedMeaning:'CHECKED_OUT_AT_SAMPLE_NOT_LOGICAL_CHECKOUT_COUNT_OR_ACTIVE_SQL',
    physicalOpenClose:'NOT_OBSERVED',logicalCheckoutReturn:'NOT_OBSERVED',
    processAttribution:'FIXTURE_ROLE_UNCLASSIFIED',timeRelation:'NEAREST_NONATOMIC',maxSkewMs:MAX_SKEW_MS,
    rowLimit:ACCOUNTING_ROW_CAP,pgObserved:0,poolObserved:0,pgValid:0,poolValid:0,invalidPg:0,invalidPool:0,
    paired:0,unpairedPool:0,pgWithoutPairedPool:0,retained:0,omitted:0,rows:[],
    balanced:0,positiveResidual:0,negativeResidual:0,maxObservedPoolTotal:null,maxPairDeltaMs:null};
  if(!Array.isArray(sb?.samples)||!Array.isArray(pools))return out;
  out.pgObserved=sb.samples.length;out.poolObserved=pools.length;
  // A full client retention buffer has no omission counter in the current
  // runner. Treat reaching its cap as potentially incomplete, not zero loss.
  if(sb.samples.length>PG_SOURCE_CAP||pools.length>POOL_SOURCE_CAP){out.sourceLimitExceeded=true;return out;}
  const pg=new Map(),validPools=new Map();
  for(const row of sb.samples){
    const p=projectPg(row?.pg);
    if(!p||pg.has(p.sampleAt)||!count(row?.finishedAt)||row.finishedAt<p.sampleAt||row.finishedAt-p.sampleAt>MAX_SAMPLE_AGE_MS){out.invalidPg++;continue;}
    pg.set(p.sampleAt,p);
  }
  for(const q of pools){if(!poolValid(q)||validPools.has(q.at)){out.invalidPool++;continue;}validPools.set(q.at,q);}
  out.pgValid=pg.size;out.poolValid=validPools.size;
  const pgRows=[...pg.values()],matchedPg=new Set();
  for(const q of [...validPools.values()].sort((a,b)=>a.at-b.at)){
    out.maxObservedPoolTotal=Math.max(out.maxObservedPoolTotal??0,q.poolUsed+q.poolIdle);
    let p=null,d=Infinity;
    for(const candidate of pgRows){const delta=Math.abs(candidate.sampleAt-q.at);if(delta<d){p=candidate;d=delta;}}
    if(!p||d>MAX_SKEW_MS){out.unpairedPool++;continue;}
    const r=projectPair(p,q);matchedPg.add(p.sampleAt);out.paired++;
    out.maxPairDeltaMs=Math.max(out.maxPairDeltaMs??0,d);
    if(r.fixtureRoleResidual===0)out.balanced++;else if(r.fixtureRoleResidual>0)out.positiveResidual++;else out.negativeResidual++;
    if(out.rows.length<ACCOUNTING_ROW_CAP)out.rows.push(r);else out.omitted++;
  }
  out.retained=out.rows.length;out.pgWithoutPairedPool=pg.size-matchedPg.size;
  out.sourceCoverage=sb.observed===sb.samples.length&&Array.isArray(sb.failures)&&sb.failures.length===0&&sb.omitted===0&&pools.length<POOL_SOURCE_CAP?
    'NO_REPORTED_GAPS_BELOW_SOURCE_CAPS':'INCOMPLETE_OR_SOURCE_CAP';
  // PG-only samples during startup/exit are expected; do not fabricate pool
  // values for them. A missing pool-side counterpart is a coverage gap.
  if(out.sourceCoverage==='NO_REPORTED_GAPS_BELOW_SOURCE_CAPS'&&pg.size&&validPools.size&&!out.invalidPg&&!out.invalidPool&&!out.unpairedPool)
    out.status=out.positiveResidual||out.negativeResidual?'UNATTRIBUTED_OR_SKEWED':'BALANCED_COUNTS_ONLY';
  return out;
}
const STOP_CODES=['reserve-threshold','sample-cap','sample-failure','budget-sample-unavailable','budget-observation-unavailable','poll-cap','unpaired-boundary','unpaired-round'];
function safeStop(value){return value==null?null:STOP_CODES.includes(value)?value:'unknown-stop';}

const need=(ok,reason)=>{if(!ok)throw Error(reason);};
export function verifyBudgetReport(c,s,e,cleanup){
  const out={status:'INCOMPLETE',capacityAcceptance:'NOT_EVALUATED'};
  try{
    const b=c?.budgetEvidence,sb=s?.connectionBudget;
    out.clientStatus=['PASS_BUDGET_40','FAIL'].includes(c?.status)?c.status:null;out.stop=safeStop(b?.stop??sb?.stop);
    out.accounting=connectionAccounting(sb,c?.dbSnapshots);
    if(out.stop){out.status='STOPPED';return out;}
    need(c?.status==='PASS_BUDGET_40'&&c.smallBudget===true&&!c.diagnostic&&!c.partial&&c.production==='NOT_RUN','client-incomplete');
    need(c.profile.participants===40&&c.profile.uniqueSubjects===40&&c.profile.rooms===10&&c.profile.rounds===ROUND_COUNT,'wrong-scope');
    need(b&&sb&&Array.isArray(sb.samples)&&Array.isArray(sb.failures)&&!sb.failures.length&&!sb.omitted&&sb.observed===sb.samples.length&&!b.pollOmitted,'budget-incomplete');
    need(s.profile==='scale06-40'&&s.relay.live===0&&s.relay.opened===s.relay.closed&&s.relay.opened>0&&cleanup?.complete===true,'cleanup-incomplete');
    need(e?.source==='structured-api-failures'&&!e.collectionFailed&&e.lines>0&&e.eventCount===0&&e.failedPermitHttpCount===0&&e.malformed===0&&!e.samplesTruncated&&!e.failedPermitHttpTruncated,'api-evidence-incomplete');
    need(['http','operations','replay'].every(k=>c.failureEvidence[k].observed===0)&&!c.errors.length&&!c.diagnosticErrors.length,'unexpected-error');
    need(out.accounting.status!=='INCOMPLETE','connection-accounting-incomplete');
    const pg=new Map(sb.samples.map(v=>{const p=projectPg(v.pg);return [p.sampleAt,p];}));const pools=new Map(c.dbSnapshots.map(q=>[q.at,q]));
    need(pg.size>0&&pools.size>0&&pg.size===sb.samples.length&&pools.size===c.dbSnapshots.length,'missing-or-duplicate-samples');
    need(sb.samples.every(v=>budgetReason(v,v.finishedAt)===null),'unsafe-budget-sample');
    const pair=x=>{const p=pg.get(x?.pgAt),q=pools.get(x?.poolAt);need(p&&poolValid(q)&&Math.abs(p.sampleAt-q.at)<=MAX_SKEW_MS,'invalid-pair');return {...projectPair(p,q),groups:p.groups};};
    const before=pair(b.baseline),after=pair(b.after);
    need(Array.isArray(b.rounds)&&b.rounds.length===ROUND_COUNT,'missing-round');
    const rounds=b.rounds.map((x,i)=>{need(x.round===i+1&&count(x.startAt)&&count(x.endAt)&&x.endAt>=x.startAt&&Array.isArray(x.pairs)&&x.pairs.length>0&&x.pairs.length<=POOL_SOURCE_CAP&&x.pairs.every(m=>m.poolAt>=x.startAt&&m.poolAt<=x.endAt),'missing-round-pair');
      const all=x.pairs.map(pair);return {round:x.round,startAt:x.startAt,endAt:x.endAt,pairObserved:all.length,pairOmitted:Math.max(0,all.length-PHASE_PAIR_CAP),pairs:all.slice(0,PHASE_PAIR_CAP)};});
    need(before.poolAt<=rounds[0].startAt&&after.poolAt>=rounds.at(-1).endAt-MAX_SKEW_MS&&pg.has(b.afterExit?.pgAt)&&b.afterExit.pgAt>=after.pgAt,'missing-phase-order');
    const renewals=c.sessionStats['mixed active and idle rooms with simultaneous real drawing|renew']?.ok;
    need(renewals>0&&c.counts.commits===48&&c.counts.activeRounds===48&&c.counts.idleRoomChecks===32,'ordinary-work-incomplete');
    Object.assign(out,{status:'PASS_BUDGET_MEASUREMENT_40',before,rounds,after,afterExit:pg.get(b.afterExit.pgAt),pgSamples:pg.size,poolSamples:pools.size,maxClientBackends:Math.max(...[...pg.values()].map(p=>p.clientBackends)),maxPoolUsed:Math.max(...[...pools.values()].map(q=>q.poolUsed)),maxPoolIdle:Math.max(...[...pools.values()].map(q=>q.poolIdle)),commits:c.counts.commits,renewals});
  }catch(e){out.reason=/^[a-z0-9-]{1,80}$/.test(e?.message??'')?e.message:'missing-or-invalid-artifact';}
  return out;
}
export async function writeBudgetReport(paths){
  let out;try{const [c,s,e,cleanup]=await Promise.all(paths.slice(0,4).map(async p=>JSON.parse(await readFile(p,'utf8'))));out=verifyBudgetReport(c,s,e,cleanup);}catch{out={status:'INCOMPLETE',capacityAcceptance:'NOT_EVALUATED',reason:'missing-or-invalid-artifact',accounting:connectionAccounting(null,null)};}
  const path=paths[4];await mkdir(dirname(path),{recursive:true});await writeFile(path+'.tmp',JSON.stringify(out,null,2));await rename(path+'.tmp',path);return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const out=await writeBudgetReport(process.argv.slice(2));console.log('SCALE06_BUDGET40 '+JSON.stringify({status:out.status,reason:out.reason,stop:out.stop,pgSamples:out.pgSamples,poolSamples:out.poolSamples,maxClientBackends:out.maxClientBackends,maxPoolUsed:out.maxPoolUsed,maxPoolIdle:out.maxPoolIdle}));process.exitCode=out.status==='PASS_BUDGET_MEASUREMENT_40'?0:2;
}
