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
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
export function verifyBudgetReport(c,s,e,cleanup){
  const out={status:'INCOMPLETE',capacityAcceptance:'NOT_EVALUATED'};
  try{
    const b=c?.budgetEvidence,sb=s?.connectionBudget;
    out.clientStatus=c?.status??null;out.stop=b?.stop??sb?.stop??null;
    if(out.stop){out.status='STOPPED';return out;}
    need(c?.status==='PASS_BUDGET_40'&&c.smallBudget===true&&!c.diagnostic&&!c.partial&&c.production==='NOT_RUN','client-incomplete');
    need(c.profile.participants===40&&c.profile.uniqueSubjects===40&&c.profile.rooms===10&&c.profile.rounds===ROUND_COUNT,'wrong-scope');
    need(b&&sb&&Array.isArray(sb.samples)&&Array.isArray(sb.failures)&&!sb.failures.length&&!sb.omitted&&sb.observed===sb.samples.length&&!b.pollOmitted,'budget-incomplete');
    need(s.profile==='scale06-40'&&s.relay.live===0&&s.relay.opened===s.relay.closed&&s.relay.opened>0&&cleanup?.complete===true,'cleanup-incomplete');
    need(e?.source==='structured-api-failures'&&!e.collectionFailed&&e.lines>0&&e.eventCount===0&&e.failedPermitHttpCount===0&&e.malformed===0&&!e.samplesTruncated&&!e.failedPermitHttpTruncated,'api-evidence-incomplete');
    need(['http','operations','replay'].every(k=>c.failureEvidence[k].observed===0)&&!c.errors.length&&!c.diagnosticErrors.length,'unexpected-error');
    const pg=new Map(sb.samples.map(v=>[v.pg.sampleAt,v.pg]));const pools=new Map(c.dbSnapshots.map(q=>[q.at,q]));
    need(pg.size>0&&pools.size>0&&pg.size===sb.samples.length&&pools.size===c.dbSnapshots.length,'missing-or-duplicate-samples');
    need(sb.samples.every(v=>budgetReason(v,v.finishedAt)===null),'unsafe-budget-sample');
    const pair=x=>{const p=pg.get(x?.pgAt),q=pools.get(x?.poolAt);need(p&&poolValid(q)&&Math.abs(p.sampleAt-q.at)<=MAX_SKEW_MS,'invalid-pair');
      return {pgAt:p.sampleAt,poolAt:q.at,deltaMs:Math.abs(p.sampleAt-q.at),clientBackends:p.clientBackends,walSenders:p.walSenders,poolUsed:q.poolUsed,poolIdle:q.poolIdle,poolMax:q.poolMax,poolMeasurements:q.poolMaxMeasurements,unattributedDifference:p.clientBackends-q.poolUsed-q.poolIdle,groups:p.groups,maxConnections:p.maxConnections,reserved:p.reserved,superuserReserved:p.superuserReserved,roleSuperuser:p.roleSuperuser,roleCanUseReserved:p.roleCanUseReserved,roleConnectionLimit:p.roleConnectionLimit,databaseConnectionLimit:p.databaseConnectionLimit};};
    const before=pair(b.baseline),after=pair(b.after);
    need(Array.isArray(b.rounds)&&b.rounds.length===ROUND_COUNT,'missing-round');
    const rounds=b.rounds.map((x,i)=>{need(x.round===i+1&&count(x.startAt)&&count(x.endAt)&&x.endAt>=x.startAt&&x.pairs.length>0&&x.pairs.every(m=>m.poolAt>=x.startAt&&m.poolAt<=x.endAt),'missing-round-pair');return {round:x.round,startAt:x.startAt,endAt:x.endAt,pairs:x.pairs.map(pair)};});
    need(before.poolAt<=rounds[0].startAt&&after.poolAt>=rounds.at(-1).endAt-MAX_SKEW_MS&&pg.has(b.afterExit?.pgAt)&&b.afterExit.pgAt>=after.pgAt,'missing-phase-order');
    const renewals=c.sessionStats['mixed active and idle rooms with simultaneous real drawing|renew']?.ok;
    need(renewals>0&&c.counts.commits===48&&c.counts.activeRounds===48&&c.counts.idleRoomChecks===32,'ordinary-work-incomplete');
    Object.assign(out,{status:'PASS_BUDGET_MEASUREMENT_40',before,rounds,after,afterExit:pg.get(b.afterExit.pgAt),pgSamples:pg.size,poolSamples:pools.size,maxClientBackends:Math.max(...[...pg.values()].map(p=>p.clientBackends)),maxPoolUsed:Math.max(...[...pools.values()].map(q=>q.poolUsed)),maxPoolIdle:Math.max(...[...pools.values()].map(q=>q.poolIdle)),commits:c.counts.commits,renewals});
  }catch(e){out.reason=/^[a-z0-9-]{1,80}$/.test(e?.message??'')?e.message:'missing-or-invalid-artifact';}
  return out;
}
export async function writeBudgetReport(paths){
  let out;try{const [c,s,e,cleanup]=await Promise.all(paths.slice(0,4).map(async p=>JSON.parse(await readFile(p,'utf8'))));out=verifyBudgetReport(c,s,e,cleanup);}catch{out={status:'INCOMPLETE',capacityAcceptance:'NOT_EVALUATED',reason:'missing-or-invalid-artifact'};}
  const path=paths[4];await mkdir(dirname(path),{recursive:true});await writeFile(path+'.tmp',JSON.stringify(out,null,2));await rename(path+'.tmp',path);return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const out=await writeBudgetReport(process.argv.slice(2));console.log('SCALE06_BUDGET40 '+JSON.stringify({status:out.status,reason:out.reason,stop:out.stop,pgSamples:out.pgSamples,poolSamples:out.poolSamples,maxClientBackends:out.maxClientBackends,maxPoolUsed:out.maxPoolUsed,maxPoolIdle:out.maxPoolIdle}));process.exitCode=out.status==='PASS_BUDGET_MEASUREMENT_40'?0:2;
}
