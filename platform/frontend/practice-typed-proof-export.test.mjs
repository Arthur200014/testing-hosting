import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTypedProofSelection,readTypedProofResponse} from './src/cabinet/shared/practice/practice-typed-proof-export.ts';
const id='00000000-0000-4000-8000-000000000001',ws='00000000-0000-4000-8000-000000000002',digest='a'.repeat(64),signal=new AbortController().signal;
const line=id+' 1 '+digest,tasks=parseTypedProofSelection(line);
const row={taskId:id,provider:'bank-zadach-pdf',sourceId:'pdf:'+digest+':1',revision:1,contentDigest:digest,sourceUrl:'https://bank-zadach.ru/tasks/fixture',
 currentStoredContent:{statement:[],answer:{kind:'exact',accepted:['fixture']},solutions:[],classifications:[],assetIds:[]}};
const payload={version:'tas-owner-current-typed-proof-v1',workspaceId:ws,count:1,rows:[row]};
const good={headers:{'content-type':'application/json','cache-control':'no-store'}};
const response=(body=payload,init=good)=>new Response(JSON.stringify(body),init);
test('explicit selection rejects malformed, duplicate, 26 tasks and invalid revision',()=>{
 assert.deepEqual(tasks,[{taskId:id,expectedRevision:1,expectedDigest:digest}]);
 for(const x of ['',line+'\n'+line,id+' 0 '+digest,id+' 2147483647 '+digest,id+' 1 bad',line+' anything',Array.from({length:26},(_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')+' 1 '+digest).join('\n')])assert.throws(()=>parseTypedProofSelection(x));
});
test('exact requested owner result can be downloaded opaque',async()=>{
 const b=await readTypedProofResponse(response(),ws,signal,tasks);assert.deepEqual(JSON.parse(await b.text()),payload);
});
test('rejects unauthorized, foreign, truncated, revision/digest, counts and headers',async()=>{
 for(const r of [response(payload,{...good,status:403}),response({...payload,workspaceId:id}),response({...payload,count:2}),
 response({...payload,rows:[]}),response({...payload,rows:[{...row,revision:2}]}),response({...payload,rows:[{...row,contentDigest:'b'.repeat(64)}]}),
 response(payload,{headers:{'content-type':'application/json'}}),response(payload,{headers:{'content-type':'text/plain','cache-control':'no-store'}}),
 new Response('{"version":',good),new Response('x'.repeat(2*1024*1024+1),good)])await assert.rejects(readTypedProofResponse(r,ws,signal,tasks));
});
test('abort denies response before delivery',async()=>{
 const ctrl=new AbortController();ctrl.abort();await assert.rejects(readTypedProofResponse(response(),ws,ctrl.signal,tasks));
});
