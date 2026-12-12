// Same private cluster only; never accepts a path to an earlier run's receipts.
// The caller supplies live functions bound by the supervisor and owns outer disposal.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {bindRoster,splitShape} from './scale07-split40-contract.mjs';
import {buildSplit40Map} from './scale07-split40-map.mjs';
import {projectOwnershipReadback} from './scale07-split40-preparation.mjs';
const need=(v,code)=>{if(!v)throw Error(code);},hash=x=>createHash('sha256').update(x).digest('hex');
const ownerSource=new URL('../src/Platform.Api/Boards/PlannedRoomOwnership.cs',import.meta.url);
const table='tas_board_rt02_test.room_owners';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const compact=x=>x.replaceAll('-','');
const columns='workspace,board,owner,generation::text AS generation,state,target_owner,transfer_id,cutover_head';
export async function prepareLiveSeedSql(result,dbStart,size=40){
  const {profile,section:SECTION}=splitShape(size);
  const rr=bindRoster(result.roster,size),lessons=result.lessons;
  need(Array.isArray(lessons)&&lessons.length===profile.rooms&&typeof dbStart==='string'&&/^[0-9T:Z.+-]+$/.test(dbStart)&&Number.isFinite(Date.parse(dbStart)),'OWNERSHIP_LIVE_SOURCE');
  const lookup=new Map(lessons.map(l=>[l.index,l]));need(lookup.size===profile.rooms,'OWNERSHIP_LESSON_COUNT');
  const a=buildSplit40Map(result.roster,'a',size),b=buildSplit40Map(result.roster,'b',size);
  need(a.revision===b.revision&&same(a.assignments,b.assignments)&&same({...a.settings,[SECTION+':LocalOwner']:'b'},b.settings),'MAP_SKEW');
  const ids=rr.rooms.map((r,i)=>{
    const l=lookup.get(i);need(l&&[l.workspace,l.group,l.lesson].every(uuid)&&compact(l.workspace)===r.workspace&&'lesson-'+compact(l.lesson)===r.board,'OWNERSHIP_LESSON_SCOPE');
    return "('"+l.workspace+"'::uuid,'"+l.group+"'::uuid,'"+l.lesson+"'::uuid)";
  });
  // Reuse only the two exact verified fixture SQL literals, not a second schema
  // or changing C# commands. A source change fails closed until reviewed.
  const source=(await readFile(ownerSource,'utf8')).replaceAll('\r\n','\n');
  const literal=(re,pin)=>{const s=source.match(re)?.[1]?.split('\n').map(l=>l.trim()).join('\n');need(s&&hash(s)===pin,'FIXTURE_SQL_CHANGED');return s;};
  const ddl=literal(/internal const string FixtureSchemaSql = """\n([\s\S]*?)\n\s*""";/,'fc37dc993b269f9725eca511355301ad57cc3a04c3c8dd2b61cddb3f120d1eec');
  const seed=literal(/internal static async Task SeedAsync\([\s\S]*?Command\(c,tx,workspace,board,"""\n([\s\S]*?)\n\s*"""\)/,'c7f09e5c0c6a24df4077a59b478c2caca0d3866b9259d7537eb826f98408a704');
  // All dynamic SQL literals are closed canonical IDs / a|b validated by bindRoster;
  // no prompts, credentials, names, arbitrary schema or external addresses.
  const inserts=a.assignments.map(r=>seed.replaceAll('@w',"'"+r.workspace+"'").replaceAll('@b',"'"+r.board+"'").replaceAll('@owner',"'"+r.owner+"'")+';').join('\n');
  const tx=[
    'BEGIN;',"SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='10s';",
    "DO $check$ BEGIN IF current_database()<>'platform_tests' OR current_user<>'platform_tests' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port() IS DISTINCT FROM 15439 OR pg_postmaster_start_time() IS DISTINCT FROM '"+dbStart+"'::timestamptz THEN RAISE EXCEPTION 'FIXTURE_SCOPE'; END IF;"+
    " PERFORM 1 FROM tas_board_rt02_test.writer_fence WHERE singleton AND mode='signalr' FOR SHARE; IF NOT FOUND THEN RAISE EXCEPTION 'WRITER_FENCE'; END IF;"+
    ' IF (SELECT count(*) FROM (VALUES '+ids.join(',')+') AS w(workspace,grp,lesson) JOIN platform."Lessons" l ON l."Id"=w.lesson AND l."WorkspaceId"=w.workspace AND l."GroupClassId"=w.grp)<>'+profile.rooms+' THEN RAISE EXCEPTION \'LIVE_LESSONS\'; END IF; END; $check$;',
    ddl,'LOCK TABLE '+table+' IN EXCLUSIVE MODE;',
    "DO $check$ BEGIN IF EXISTS(SELECT 1 FROM "+table+") THEN RAISE EXCEPTION 'OWNER_ROWS_EXIST'; END IF; END; $check$;",
    inserts,"DO $check$ BEGIN IF (SELECT count(*) FROM "+table+")<>"+profile.rooms+" THEN RAISE EXCEPTION 'SEED_COUNT'; END IF; END; $check$;",'COMMIT;'
  ].join('\n');
  return {tx,a,b,readback:"SELECT COALESCE(json_agg(row_to_json(r) ORDER BY r.workspace,r.board),'[]'::json) FROM (SELECT "+columns+" FROM "+table+") r"};
}
export async function seedLiveOwners({result,teachers,launchBase,signal,dbId,setup,ensureClosed,observeSql,writeSql,census,prepareJournal,afterSeed,size=40}){
  const {profile}=splitShape(size);
  const generation=hash(JSON.stringify(dbId));
  need(setup.dbGenerationSha256===generation&&setup.setupApiExit===0&&setup.remainingClientBackends===0&&setup.dbRows===profile.rooms&&
    typeof result.privateStudentLogin==='function'&&signal instanceof AbortSignal,'OWNERSHIP_HANDOFF');
  signal.throwIfAborted();await ensureClosed();
  await prepareJournal({launchBase,signal,generation});await ensureClosed();
  const {tx,a,b,readback}=await prepareLiveSeedSql(result,dbId[0],size);
  signal.throwIfAborted();await writeSql(tx);await ensureClosed();
  const dbRows=JSON.parse(await observeSql(readback)),owners=projectOwnershipReadback(result.roster,dbRows,size);
  need(owners.length===profile.rooms&&same(owners.map(({workspace,board,owner})=>({workspace,board,owner})),a.assignments),'OWNERSHIP_READBACK');
  await ensureClosed();const snap=await census();
  need(snap.generation===generation&&snap.clients===0&&snap.foreign===0,'OWNERSHIP_PHASE_CLOSED');
  const dbEvidence=Object.freeze({generation,setupExit:true,ownershipCommitted:true,capacity:snap.capacity,superuserReserved:snap.superuserReserved,
    reserved:snap.reserved,roleLimit:snap.roleLimit,databaseLimit:snap.databaseLimit,journalLimit:0});
  const ownership=Object.freeze({generation,rooms:owners.length,revision:a.revision,remainingClientBackends:snap.clients});
  signal.throwIfAborted();
  const workload=await afterSeed({size,roster:result.roster,lessons:result.lessons,ownershipReadback:dbRows,launchBase,setupResult:result,
    privateStudentLogin:result.privateStudentLogin,teachers,signal,dbEvidence,census,maps:Object.freeze({a,b})});
  await ensureClosed();return {setup,ownership,workload};
}
