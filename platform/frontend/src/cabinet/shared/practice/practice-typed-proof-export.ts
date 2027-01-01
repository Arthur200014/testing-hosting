// Explicit owner selection, no task body rendered or persisted in the browser app.
export type TypedProofTask={taskId:string;expectedRevision:number;expectedDigest:string};
export type TypedProofReader=(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[])=>Promise<Blob>;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const version='tas-owner-current-typed-proof-v1',limit=2*1024*1024,imageLimit=10*1024*1024,rawImageLimit=6*1024*1024,maxImageBytes=5*1024*1024,maxImages=50;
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
export async function readStatementImagesProofResponse(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[]):Promise<Blob>{return readProof(response,workspaceId,signal,tasks,true,true);}
async function readProof(response:Response,workspaceId:string,signal:AbortSignal,tasks:TypedProofTask[],statements:boolean,images=false):Promise<Blob>{
 const cap=images?imageLimit:limit;
 const type=response.headers.get('content-type')?.split(';')[0].trim();
 const cache=response.headers.get('cache-control')??'';
 if(!response.ok||type!=='application/json'||!/(?:^|,)\s*no-store\s*(?:,|$)/i.test(cache)||Number(response.headers.get('content-length'))>cap||
    !validTypedProofSelection(tasks)){void response.body?.cancel().catch(()=>{});throw invalid();}
 const read=response.body?.getReader();if(!read)throw invalid();
 const bytes=new Uint8Array(cap);let size=0;
 try{while(true){signal.throwIfAborted();const part=await read.read();if(part.done)break;if(size+part.value.byteLength>cap)throw invalid();bytes.set(part.value,size);size+=part.value.byteLength;}}
 finally{void read.cancel().catch(()=>{});read.releaseLock();}
 signal.throwIfAborted();
 const payload=bytes.slice(0,size);
 const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(payload));
 if(!v||v.version!==(images?'tas-owner-current-statements-images-v1':statements?'tas-owner-current-statements-v1':version)||v.workspaceId!==workspaceId||v.count!==tasks.length||!Array.isArray(v.rows)||v.rows.length!==tasks.length||
   v.rows.some((r:any,i:number)=>!r||r.taskId!==tasks[i].taskId||r.revision!==tasks[i].expectedRevision||r.contentDigest!==tasks[i].expectedDigest||
      (statements?typeof r.provider!=='string'||typeof r.sourceId!=='string'||!Array.isArray(r.statement)||Object.keys(r).some(k=>!['taskId','provider','sourceId','revision','contentDigest','statement','exam','subject','number','assetIds'].includes(k)):r.provider!=='bank-zadach-pdf'||!/^pdf:[a-f0-9]{64}:[1-9]\d{0,8}$/.test(r.sourceId)||typeof r.sourceUrl!=='string'||
      !r.currentStoredContent||!Array.isArray(r.currentStoredContent.statement)||!r.currentStoredContent.answer||
      !Array.isArray(r.currentStoredContent.solutions)||!Array.isArray(r.currentStoredContent.classifications)||!Array.isArray(r.currentStoredContent.assetIds))))throw invalid();
 if(images){if(Object.keys(v).some(k=>!['version','workspaceId','count','rows','images'].includes(k))||!Array.isArray(v.images)||v.images.length>maxImages)throw invalid();const expected=new Set<string>();for(const row of v.rows)for(const b of row.statement){if(b?.type!=='image')continue;if(typeof b.assetId!=='string'||!digest.test(b.assetId)||!Array.isArray(row.assetIds)||!row.assetIds.includes(b.assetId))throw invalid();expected.add(b.assetId);}
 const found=new Set<string>();let rawSize=0;for(const image of v.images){signal.throwIfAborted();if(!image||Object.keys(image).some(k=>!['assetId','sha256','mediaType','sizeBytes','bytes'].includes(k))||!expected.has(image.assetId)||found.has(image.assetId)||image.sha256!==image.assetId||!['image/png','image/jpeg'].includes(image.mediaType)||!Number.isSafeInteger(image.sizeBytes)||image.sizeBytes<1||image.sizeBytes>maxImageBytes||typeof image.bytes!=='string'||image.bytes.length!==Math.ceil(image.sizeBytes/3)*4)throw invalid();rawSize+=image.sizeBytes;if(rawSize>rawImageLimit)throw invalid();let decoded:string;try{decoded=atob(image.bytes);}catch{throw invalid();}if(decoded.length!==image.sizeBytes)throw invalid();const b=new Uint8Array(decoded.length);for(let i=0;i<decoded.length;i++)b[i]=decoded.charCodeAt(i);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b.buffer as ArrayBuffer))).map(x=>x.toString(16).padStart(2,'0')).join('');if(hash!==image.sha256)throw invalid();found.add(image.assetId);}
 if(found.size!==expected.size)throw invalid();signal.throwIfAborted();}
 // Opaque Blob download. Never return parsed proof material to component state.
 return new Blob([payload],{type:'application/json'});
}
