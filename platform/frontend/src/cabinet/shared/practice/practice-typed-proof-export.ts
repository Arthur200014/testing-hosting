// Explicit owner selection, no task body rendered or persisted in the browser app.
export type TypedProofTask={taskId:string;expectedRevision:number;expectedDigest:string};
export type TypedProofReader=(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[])=>Promise<Blob>;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const version='tas-owner-current-typed-proof-v1',limit=2*1024*1024;
const invalid=()=>Error('Выборка не подтверждена.');
export function validTypedProofSelection(tasks:TypedProofTask[]){
 return Array.isArray(tasks)&&tasks.length>=1&&tasks.length<=25&&new Set(tasks.map(t=>t.taskId)).size===tasks.length&&
  tasks.every(t=>uuid.test(t.taskId)&&t.taskId!=='00000000-0000-0000-0000-000000000000'&&
   Number.isSafeInteger(t.expectedRevision)&&t.expectedRevision>0&&t.expectedRevision<2147483647&&digest.test(t.expectedDigest));
}
export function parseTypedProofSelection(input:string):TypedProofTask[]{
 if(input.length>8192||!input.trim())throw invalid();
 const tasks=input.trim().split(/\r?\n/).map(line=>{
  const [taskId,rev,expectedDigest,...other]=line.trim().split(/[ \t]+/);
  if(other.length||!/^\d{1,10}$/.test(rev??'')||!taskId||!expectedDigest)throw invalid();
  return {taskId,expectedRevision:Number(rev),expectedDigest};
 });
 if(!validTypedProofSelection(tasks))throw invalid();return tasks;
}
export async function readTypedProofResponse(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[]):Promise<Blob>{return readProof(response,workspaceId,signal,tasks,false);}
export async function readStatementProofResponse(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[]):Promise<Blob>{return readProof(response,workspaceId,signal,tasks,true);}
async function readProof(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[],statements:boolean):Promise<Blob>{
 const type=response.headers.get('content-type')?.split(';')[0].trim();
 const cache=response.headers.get('cache-control')??'';
 if(!response.ok||type!=='application/json'||!/(?:^|,)\s*no-store\s*(?:,|$)/i.test(cache)||Number(response.headers.get('content-length'))>limit||
    !validTypedProofSelection(tasks)){void response.body?.cancel().catch(()=>{});throw invalid();}
 const read=response.body?.getReader();if(!read)throw invalid();
 const bytes=new Uint8Array(limit);let size=0;
 try{while(true){signal.throwIfAborted();const part=await read.read();if(part.done)break;if(size+part.value.byteLength>limit)throw invalid();bytes.set(part.value,size);size+=part.value.byteLength;}}
 finally{void read.cancel().catch(()=>{});read.releaseLock();}
 signal.throwIfAborted();
 const payload=bytes.slice(0,size);
 const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(payload));
 if(!v||v.version!==(statements?'tas-owner-current-statements-v1':version)||v.workspaceId!==workspaceId||v.count!==tasks.length||!Array.isArray(v.rows)||v.rows.length!==tasks.length||
   v.rows.some((r:any,i:number)=>!r||r.taskId!==tasks[i].taskId||r.revision!==tasks[i].expectedRevision||r.contentDigest!==tasks[i].expectedDigest||
      (statements?typeof r.provider!=='string'||typeof r.sourceId!=='string'||!Array.isArray(r.statement)||Object.keys(r).some(k=>!['taskId','provider','sourceId','revision','contentDigest','statement','exam','subject','number','assetIds'].includes(k)):r.provider!=='bank-zadach-pdf'||!/^pdf:[a-f0-9]{64}:[1-9]\d{0,8}$/.test(r.sourceId)||typeof r.sourceUrl!=='string'||
      !r.currentStoredContent||!Array.isArray(r.currentStoredContent.statement)||!r.currentStoredContent.answer||
      !Array.isArray(r.currentStoredContent.solutions)||!Array.isArray(r.currentStoredContent.classifications)||!Array.isArray(r.currentStoredContent.assetIds))))throw invalid();
 // Opaque Blob download. Never return parsed proof material to component state.
 return new Blob([payload],{type:'application/json'});
}
