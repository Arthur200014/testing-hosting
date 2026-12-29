import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readPracticeAuditResponse} from './src/cabinet/teacher/practice-audit-export.ts';
const workspace='00000000-0000-4000-8000-000000000001',foreign='00000000-0000-4000-8000-000000000099';
const mime='application/x-ndjson; charset=utf-8',version='tas-alias-fingerprint-v1';
const data=(audit,rows,footer={})=>[...Array.from({length:rows},()=>JSON.stringify({kind:'summary',audit,latestTasks:2})),JSON.stringify({kind:'complete',audit,workspaceId:workspace,rows,...footer})].join('\n')+'\n';
const quality=data('practiceQualityV1',1),source=data('practiceBankAudit',2,{exam:''}),fingerprints=data('practiceAliasFingerprints',1,{exam:'',fingerprintVersion:version});
const response=(body,headers={})=>new Response(body,{status:200,headers:{'Content-Type':mime,...headers}});
const read=(body,fp=false,q=false,headers={})=>readPracticeAuditResponse(response(body,headers),workspace,new AbortController().signal,fp,q);
const denied=(promise,quality=true)=>assert.rejects(promise,{message:quality?'Аудит качества не подтверждён.':'Аудит источников не подтверждён.'});
test('three independent audit modes preserve exact original JSONL bytes',async()=>{
 for(const [value,fp,q] of [[quality,false,true],[source,false,false],[fingerprints,true,false]])assert.equal(await (await read(value,fp,q)).text(),value);
});
test('quality rejects wrong mode/marker/workspace/count, truncation and extra footer fields',async()=>{
 for(const body of [source,fingerprints,quality.replace(workspace,foreign),quality.replace('"rows":1','"rows":2'),quality.replace('"rows":1','"rows":0'),quality.replace('"rows":1','"rows":10001'),quality.replace('"rows":1','"rows":1,"exam":""'),quality.slice(0,-1),quality.split('\n')[0]+'\n'])await denied(read(body,false,true));
 await denied(read(quality,true,true));await denied(read(quality),false);await denied(read(quality,true),false);
});
test('quality byte bound is 16 MiB and source keeps 32 MiB admission, bad MIME and length rejected',async()=>{
 await denied(read(quality,false,true,{'Content-Length':String(16*1024*1024+1)}));
 await denied(read(quality,false,true,{'Content-Length':String(Buffer.byteLength(quality)+1)}));
 await denied(read(quality,false,true,{'Content-Type':'text/html'}));
 await denied(readPracticeAuditResponse(response(new Uint8Array(16*1024*1024+1)),workspace,new AbortController().signal,false,true));
 const padded=source.replace('latestTasks":2','latestTasks":2,"note":"'+ 'a'.repeat(16*1024*1024)+'"');
 assert((await read(padded)).size>16*1024*1024);
 await denied(read(padded,false,true));
});
test('old source and fingerprint validation remains strict',async()=>{
 await denied(read(source.replace('"rows":2','"rows":3')),false);
 await denied(read(fingerprints.replace(version,'v0'),true),false);
 await denied(read(source,true),false);
});
