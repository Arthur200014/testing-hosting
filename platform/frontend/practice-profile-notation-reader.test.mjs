import assert from 'node:assert/strict';
import test from 'node:test';
import {readPracticeAuditResponse} from './src/cabinet/teacher/practice-audit-export.ts';
const w='00000000-0000-4000-8000-000000000001',version='tas-profile-public-notation-v2',audit='practiceProfileNotationCandidates';
const ready={kind:'taskFingerprint',audit,taskId:'00000000-0000-4000-8000-000000000021',revision:1,contentDigest:'a'.repeat(64),fingerprintVersion:version,state:'ready',notationDigest:'b'.repeat(64)};
const unsupported={...ready,taskId:'00000000-0000-4000-8000-000000000022',revision:2,state:'unsupported',notationDigest:null};
const footer={kind:'complete',audit,fingerprintVersion:version,workspaceId:w,exam:'ЕГЭ (профильный уровень)',rows:2,ready:1,unsupported:1,heldRoutesExcluded:true,candidateOnly:true,globalUniquenessVerified:false};
const wire=(...xs)=>xs.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+'\n';
const read=(text,profile=true,fp=false,quality=false)=>readPracticeAuditResponse(new Response(text,{headers:{'content-type':'application/x-ndjson'}}),w,new AbortController().signal,fp,quality,profile);
test('profile V2 digest-only exact download and null unsupported; legacy bytes unchanged',async()=>{
 const raw=wire(ready,unsupported,footer);assert.equal(await (await read(raw)).text(),raw);
 const empty=wire({...footer,rows:0,ready:0,unsupported:0});assert.equal(await(await read(empty)).text(),empty);
 const v1='tas-alias-fingerprint-v1',legacy=wire({kind:'taskFingerprint',audit:'practiceAliasFingerprints',fingerprintVersion:v1},{kind:'complete',audit:'practiceAliasFingerprints',fingerprintVersion:v1,workspaceId:w,exam:'',rows:1});assert.equal(await(await read(legacy,false,true)).text(),legacy);
});
test('rejects foreign, truncated, wrong versions, mixed modes, malformed counts or raw values',async()=>{
 for(const text of [wire(ready,unsupported,{...footer,workspaceId:'other'}),wire(ready,unsupported),wire(ready,unsupported,{...footer,rows:3}),wire(ready,unsupported,{...footer,globalUniquenessVerified:true}),wire(ready,unsupported,{...footer,fingerprintVersion:'v1'}),wire({...ready,statement:'private'},unsupported,footer),wire(ready,{...unsupported,notationDigest:'b'.repeat(64)},footer),wire(ready,{...unsupported,taskId:ready.taskId},footer),wire(JSON.stringify(ready).replace('"state":"ready"','"state":"bad","state":"ready"'),unsupported,footer),wire(JSON.stringify(ready).replace('"state":"ready"','"\\u0073tate":"bad","state":"ready"'),unsupported,footer)])await assert.rejects(read(text));
 await assert.rejects(read(wire(ready,unsupported,footer),true,true));
});
