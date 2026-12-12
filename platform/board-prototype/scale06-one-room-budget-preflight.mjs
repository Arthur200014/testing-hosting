// Separate one-room PRELAUNCH route. No container, DB, or network access.
// This module is not imported by the application or the existing launch script.
import {checkConnectionBudgetPlan} from './scale06-connection-budget-plan.mjs';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const PHASES=Object.freeze(['migration','bootstrap','ordinary','cleanup']);
export const PROOFS=Object.freeze(['databaseSettings','poolInventory','nonPoolAndOtherBounds','overlapBounds','safetyMargin','ordinarySmokeEntry']);

// The injected continuation is used in offline tests only at present. The
// actual audited inventory below is incomplete, so no real continuation is wired.
// A synthetic admissible plan is NOT accepted as evidence for the real fixture.
export async function guardedOneRoomPreflight({plans,verified}={},start){
  const out={schema:1,scope:'ONE_ROOM_TWO_SYNTHETIC_PARTICIPANTS',status:'BLOCKED',
    smoke:'NOT_RUN',startInvocations:0,phases:[],missingProofs:[],reasons:[]};
  const found=Array.isArray(plans)&&plans.length===PHASES.length&&
    PHASES.every(name=>plans.filter(p=>p?.phase===name).length===1);
  if(!found){out.reasons.push('missing-or-duplicate-phase');return out;}
  for(const name of PHASES){
    const row=plans.find(p=>p.phase===name);
    const result=checkConnectionBudgetPlan(row.plan);
    out.phases.push({phase:name,budget:result});
  }
  out.missingProofs=PROOFS.filter(k=>verified?.[k]!==true);
  if(out.phases.some(p=>p.budget.status!=='PASS_DECLARED_BUDGET_PLAN'))out.reasons.push('declared-budget-rejected');
  if(out.missingProofs.length)out.reasons.push('inventory-or-entry-unverified');
  if(out.reasons.length)return out;
  if(typeof start!=='function'){out.reasons.push('ordinary-smoke-continuation-unavailable');return out;}
  // Exactly one call, after all phases and evidence requirements pass.
  // Never retry. An exception is not a successful smoke or authorization.
  out.startInvocations++;
  try{await start();out.status='PASS_DECLARED_ONE_ROOM_PREFLIGHT';}
  catch{out.reasons.push('continuation-failed');}
  return out;
}

// Blob fingerprints bind these facts to the audited fixture source, not a
// mutable Docker tag, a future runtime, or a claim that the inventory is complete.
const AUDITED=Object.freeze({
  'compose.yaml':'b677866048b68f2afcc6ca763533d126847d4368',
  'platform/scripts/calendar-real-browser.sh':'3466c096ef17a09d300c2095ef35c299876b26f2',
  'platform/scripts/runtime-entrypoint.sh':'8d467eeb4794bd7e99c744df4495d9fb2a3fa2a1',
  'platform/board-prototype/postgres.mjs':'a49f9a078c0beb1efdbc2e5c41a04fc60aaf09b6',
  'platform/board-prototype/scale06-browser-recovery-contract.mjs':'277c294aa48768492ccc0aa39bb4ace1e7bd7d16',
  'platform/src/Platform.Api/Program.cs':'725c657013f3b04287b17c23a852ae6e4ba1724f',
  'platform/src/Platform.Api/IdentityAccess/WorkspaceMaintenanceAdmission.cs':'97b2c745ca03b5095d59d13b318261f2258f5a2f',
  'platform/src/Platform.Api/Platform.Api.csproj':'9218d6a31d24802dfb16a986fd5a9a42031628b1',
  'platform/board-prototype/editor/scene-client.mjs':'c85431ecd2e24a5afb27ce17ddfdd93e17efc3e7',
  'platform/src/Platform.Api/Boards/SignalRLegacyBoardReader.cs':'1263fda91a5fc6ecfdb2942424f3319b4b8a0ff2',
  'platform/src/Platform.Api/Boards/SignalRLegacyBoardWriter.cs':'ab84f3de967b9315c20d44539f2cfd2d686aff80',
  'platform/src/Platform.Api/Boards/SignalRBoardJournal.cs':'9058a2dea4eb6a8720eb62e127c58503091dcee6'
});
// Alternate pins only for the reaudited single-API 1000 profile.
const SCALE1000_AUDITED=Object.freeze({...AUDITED,
  'platform/board-prototype/scale06-browser-recovery-contract.mjs':'4620e852da7ab6adc3373547bc12995fcd774215',
  'platform/src/Platform.Api/Program.cs':'396aeb7e4a8f0af58eaaefab577d40e29d2f28ba',
  'platform/board-prototype/editor/scene-client.mjs':'b81be57a075024fc78015fac34ce61641e1fcbe3',
  'platform/src/Platform.Api/Boards/SignalRLegacyBoardReader.cs':'d7ae8b711e966684b4471cd80bce31a2aaafc2b5',
  'platform/src/Platform.Api/Boards/SignalRLegacyBoardWriter.cs':'cc4ccf5663ecb71315929f78b561db387ebe9780'
});
const blobHash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export async function auditCurrentOneRoom(root=process.cwd(),{scale1000=false}={}){
  const pins=scale1000?SCALE1000_AUDITED:AUDITED;
  let matched=0;
  for(const [path,sha] of Object.entries(pins)){
    try{if(blobHash(await readFile(resolve(root,path)))===sha)matched++;}catch{}
  }
  const sourcesMatch=matched===Object.keys(pins).length;
  // Unknown numeric fields are explicitly null. Prior CI measurements cannot
  // become a current pre-start configuration assertion. Do not set 96 or
  // any other pool limit, or substitute zero for unverified consumers.
  const plans=PHASES.map(phase=>({phase,plan:{
    capacity:null,superuserReserved:null,reserved:null,safetyMargin:null,
    processGroups:null,nonPool:{maxConnections:null,allocations:null},
    otherClients:{maxConnections:null,allocations:null}
  }}));
  const result=await guardedOneRoomPreflight({plans,verified:Object.fromEntries(PROOFS.map(k=>[k,false]))});
  return {...result,sourceAudit:{matched,required:Object.keys(pins).length,status:sourcesMatch?'MATCHED':'STALE_OR_MISSING'},
    facts:sourcesMatch?{
      configuredApiReplicas:1,journalPoolCeiling:12,observerConnections:1,
      dbHealthProbeIntervalSeconds:3,sequentialMigrationInvocations:2,sequentialBootstrapInvocations:2,
      historicalOnly:{sourceRun:48498213797,maxConnections:100,superuserReserved:3,reserved:0}
    }:null,
    blockers:sourcesMatch?[
      'db-image-tag-not-pinned-and-slot-settings-not-declared',
      'effective-npgsql-pool-inventory-and-auxiliary-migration-pools-unverified',
      'startup-bootstrap-cleanup-overlap-and-nonpool-other-client-bounds-incomplete',
      'operational-margin-not-approved',
      'existing-recovery-runner-forces-disconnect-not-ordinary-renewal-smoke'
    ]:['audited-fixture-source-changed'],
    dbAccess:'NOT_ATTEMPTED_BY_PREFLIGHT',containerLaunch:'NOT_ATTEMPTED_BY_PREFLIGHT',
    capacityAcceptance:'NOT_EVALUATED'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=await auditCurrentOneRoom();
  const path='test-results/r207-one-room-budget-preflight.json';
  await mkdir('test-results',{recursive:true});await writeFile(path+'.tmp',JSON.stringify(result,null,2));await rename(path+'.tmp',path);
  console.log('ONE_ROOM_BUDGET_PREFLIGHT '+JSON.stringify(result));
  // This real entry is intentionally preflight-only. It cannot consume a
  // supplied synthetic plan or launch a container on an arithmetic PASS.
  process.exitCode=2;
}
