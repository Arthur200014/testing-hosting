import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {prepare,dispose,start,call,run,origin,ids,password,event,finish,fingerprint,dbIdentity,sql,withBlockedHistory} from './isolated-runtime.mjs';
import {open,chooseAndSave,showDenied,wire,materialId,isSave} from './browser-contract.mjs';

const teacherPath='teacher/interactive-lessons/',studentPath='student/interactive-lessons/';
async function seed(side){
 await call('teacher-signups',201,{data:{email:side+'@example.invalid',password}});
 const auth=await call('teacher-sessions',200,{data:{email:side+'@example.invalid',password}});
 const token=auth.accessToken;
 const programs=await call('teacher/programs',200,{token});
 const pupil=await call('teacher/students',201,{token,data:{requestId:randomUUID(),programId:programs[0].id,studentName:'Synthetic '+side}});
 const klass=await call('teacher/classes',201,{token,data:{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title:'Synthetic '+side}});
 const student=await call('student-sessions',200,{data:{workspace:auth.workspace,code:pupil.inviteCode}});
 return {token,student:student.accessToken,workspace:auth.workspaceId,klass:{id:klass.id,kind:'individual',title:klass.title,members:[{membershipId:pupil.membershipId,studentName:pupil.studentName,isApproved:true}]}};
}
function assignment(a,overrides={}){return {requestId:randomUUID(),materialId,materialVersion:1,mode:'shared',classKind:'individual',classId:a.klass.id,participantIds:[a.klass.members[0].membershipId],...overrides};}
async function practice(a,enabled){const p=await call(teacherPath+'practice-results',200,{token:a.token});assert.equal(p.enabled,enabled);if(!enabled)assert.deepEqual(p.rows,[]);}
async function denied(a){
 await practice(a,false);
 for(const [token,path] of [[a.token,teacherPath],[a.student,studentPath]]){
  await call(path+'catalog',404,{token});
  await call(path+'sessions?classKind=individual&classId='+a.klass.id,404,{token});
 }
 await call(teacherPath+'sessions',404,{token:a.token,data:assignment(a)});
}
const scoped={InteractiveLessons__Enabled:'true',InteractiveLessons__CanaryMode:'true'};
let releaseEvidence;
function approval(workspace,sha=ids.next.sha,source=ids.next.source){
 return {...scoped,InteractiveLessons__CanaryApproved:'true',InteractiveLessons__CanaryWorkspaceId:workspace,
 InteractiveLessons__CanaryExpectedCommit:sha,InteractiveLessons__CanaryExpectedSource:source,InteractiveLessons__CanaryReleaseGateEvidence:JSON.stringify(releaseEvidence)};
}
let browser;
async function main(){
 await prepare();
 const dbId=dbIdentity();
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 await start('old',{InteractiveLessons__Enabled:'true'});
 const north=await seed('north'),south=await seed('south');
 const saved=[];
 for(const ui of ['old','next']){
  const v=await open(browser,ui,north);
  saved.push(await chooseAndSave(v));await v.context.close();
  event('compatibility-pass',{ui,api:'old',contract:'catalog/list/create v1'});
 }
 const southSession=await call(teacherPath+'sessions',200,{token:south.token,data:assignment(south)});
 const oldv=await open(browser,'old',north);
 const initial={protocolVersion:1,operationId:randomUUID(),baseRevision:0,stream:'shared',kind:'object',target:'canary-point',value:{x:1,y:2}};
 const oldEvent=await wire(oldv,north.token,saved[0].saved.id,initial,'write');assert.equal(oldEvent.ack.revision,1);await oldv.context.close();
 const baseline=fingerprint();
 await start('next');
 await denied(north);await denied(south);
 await showDenied(browser,'old',north);await showDenied(browser,'next',north);
 assert.equal(fingerprint(),baseline);event('default-off-pass',{bothWorkspaces:true,unchanged:true});
 await start('next',{...scoped,InteractiveLessons__CanaryWorkspaceId:north.workspace});
 await denied(north);await denied(south);
 const gate=JSON.parse(run('python3',['platform/scripts/verify-release.py','--origin',origin,'--isolated-hosted-contract','--commit',ids.next.sha,'--source',ids.next.source]));
 assert.equal(gate.result,'PASS');releaseEvidence=gate;
 await denied(north);event('no-auto-promotion-pass',{releaseGate:gate.result,stillDenied:true});
 await start('next',{...approval(north.workspace),InteractiveLessons__CanaryReleaseGateEvidence:JSON.stringify({...gate,result:'FAIL'})});
 await denied(north);event('failed-release-gate-denied');
 await start('next',{...approval(north.workspace),InteractiveLessons__CanaryReleaseGateEvidence:JSON.stringify({...gate,checks:gate.checks.slice(0,-1)})});
 await denied(north);event('incomplete-release-evidence-denied');
 await start('next',{...approval(north.workspace),InteractiveLessons__CanaryReleaseGateEvidence:''});
 await denied(north);event('missing-release-evidence-denied');
 await start('next',approval(north.workspace,ids.old.sha));
 await denied(north);event('wrong-build-approval-denied');
 await start('next',approval(north.workspace,ids.next.sha,ids.old.source));
 await denied(north);event('wrong-source-approval-denied');
 await start('next',{InteractiveLessons__Enabled:'true'});
 await practice(north,true);await practice(south,true);
 await call(teacherPath+'catalog',200,{token:south.token});
 event('legacy-global-flag-preserved');
 await start('next',approval(north.workspace));
 await practice(north,true);await call(teacherPath+'catalog',200,{token:north.token});await call(studentPath+'catalog',200,{token:north.student});
 await denied(south);await showDenied(browser,'next',south);await showDenied(browser,'old',south,'student');
 await call(teacherPath+'sessions',404,{token:north.token,data:assignment(south)});
 await call(teacherPath+'sessions',400,{token:north.token,data:assignment(north,{materialVersion:999})});
 assert.equal(fingerprint(),baseline);
 const stale=[];
 for(const ui of ['old','next']){
  const v=await open(browser,ui,north);
  saved.push(await chooseAndSave(v));stale.push(v);
  event('compatibility-pass',{ui,api:'next',contract:'catalog/list/create v1'});
 }
 const pupil=await open(browser,'next',north,'student');
 await pupil.page.locator('article').first().waitFor();
 assert.equal(pupil.errors.length,0);await pupil.context.close();
 const v=stale[1],session=saved[3].saved.id;
 const op={...initial,operationId:randomUUID(),value:{x:7,y:9}};
 const invalid=await wire(v,north.token,session,{...op,protocolVersion:99},'write');
 assert.equal(invalid.error,'INVALID_EVENT');
 const nextEvent=await wire(v,north.token,session,op,'write');
 assert.equal(nextEvent.ack.revision,1);assert.equal(nextEvent.replay.events.length,1);
 const existing=await wire(stale[0],north.token,saved[0].saved.id,null,'read');
 assert.equal(existing.replay.events[0].operationId,initial.operationId);
 assert.equal((await wire(v,south.token,southSession.id,null,'deny')).error,'ACCESS_DENIED');
 assert.equal((await wire(v,south.student,session,null,'deny')).error,'ACCESS_DENIED');
 const savedFingerprint=fingerprint();
 event('scope-and-wire-pass',{northTeacher:true,northStudent:true,southDenied:true,unsupportedMaterialDenied:true,unsupportedProtocolDenied:true});
 await withBlockedHistory(async()=>{
  assert.equal((await fetch(origin+'/health/migrations',{signal:AbortSignal.timeout(8000)})).status,503);
  await call(teacherPath+'catalog',404,{token:north.token});
 });
 assert.equal(fingerprint(),savedFingerprint);
 event('incomplete-readiness-denied',{healthMigrations:503,catalog:404,unchanged:true});
 await start('next',{...scoped,InteractiveLessons__CanaryWorkspaceId:north.workspace});
 await denied(north);await denied(south);
 const oldPage=stale[0].page;
 const rejected=oldPage.waitForResponse(isSave);
 await oldPage.getByRole('button',{name:'Создать назначение'}).click();
 assert.equal((await rejected).status(),404);
 await oldPage.locator('[data-interactive-status][role=alert]').waitFor();
 const newPage=stale[1].page;
 await newPage.getByRole('button',{name:'Обновить'}).click();
 await newPage.locator('[data-interactive-status][role=alert]').waitFor();
 assert.equal(await newPage.getByRole('button',{name:'Создать назначение'}).count(),0);
 assert.equal((await wire(v,north.token,session,null,'deny')).error,'ACCESS_DENIED');
 assert.equal(fingerprint(),savedFingerprint);
 event('disable-preserves-data',{oldCachedWriteRejected:true,newCachedFormRemoved:true,hubDenied:true,fingerprint:savedFingerprint});
 await start('next',approval(north.workspace));
 const retry=await call(teacherPath+'sessions',200,{token:north.token,data:saved[3].request});
 assert.equal(retry.id,session);
 const resumed=await wire(v,north.token,session,op,'write');
 assert.equal(resumed.ack.revision,1);assert.equal(resumed.replay.events.length,1);assert.deepEqual(resumed.replay.events[0].value,op.value);
 assert.equal(fingerprint(),savedFingerprint);
 assert.equal(dbIdentity(),dbId);
 assert.equal(sql('SELECT count(*) FROM platform."WorkspaceAccessModes";'),'0');
 event('explicit-reenable-pass',{sameDatabase:true,sameFingerprint:true,sameSession:true,oneEvent:true,noAccessModeChanges:true});
 finish();
}
try{await main();}
finally{await browser?.close();dispose();}
