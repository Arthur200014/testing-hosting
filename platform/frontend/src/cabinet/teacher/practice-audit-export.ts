const maxBytes=32*1024*1024,mime='application/x-ndjson';
/** Only bounded JSONL from the fixed owner audit route. No credentials in the
 * file or URL; incomplete exports (no matching final marker) are never saved. */
export async function readPracticeAuditResponse(response:Response,workspace:string,signal:AbortSignal,fingerprints=false,quality=false,sourceRecovery=false):Promise<Blob>{
 const fail=()=>Error(quality?'Аудит качества не подтверждён.':'Аудит источников не подтверждён.');
 const limit=quality?maxBytes/2:maxBytes;
 const header=response.headers.get('content-length'),length=header===null?null:Number(header),encoding=response.headers.get('content-encoding');
 if(Number(fingerprints)+Number(quality)+Number(sourceRecovery)>1||!response.ok||response.headers.get('content-type')?.split(';')[0].trim()!==mime||!response.body||length!==null&&(!Number.isSafeInteger(length)||length<1||length>limit)){
  void response.body?.cancel().catch(()=>{});throw fail();
 }
 const reader=response.body.getReader(),chunks:BlobPart[]=[];let size=0,lines=0;
 try{while(true){signal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>limit)throw fail();for(let i=part.value.indexOf(10);i!==-1;i=part.value.indexOf(10,i+1))lines++;chunks.push(part.value.slice().buffer as ArrayBuffer);}}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
 signal.throwIfAborted();if(size<1||length!==null&&(!encoding||encoding.toLowerCase()==='identity')&&size!==length)throw fail();
 const blob=new Blob(chunks,{type:mime}),tail=await blob.slice(Math.max(0,size-2048)).text();signal.throwIfAborted();
 if(!tail.endsWith('\n'))throw fail();const line=tail.slice(tail.lastIndexOf('\n',tail.length-2)+1).trimEnd();let marker;
 try{marker=JSON.parse(line);}catch{throw fail();}
 if(marker?.kind!=='complete'||marker.audit!==(quality?'practiceQualityV1':fingerprints?'practiceAliasFingerprints':sourceRecovery?'practiceSourceRecovery':'practiceBankAudit')||fingerprints&&marker.fingerprintVersion!=='tas-alias-fingerprint-v1'||marker.workspaceId!==workspace||(quality?Object.keys(marker).length!==4:marker.exam!=='')||!Number.isSafeInteger(marker.rows)||marker.rows<(sourceRecovery?0:quality||fingerprints?1:2)||marker.rows>(quality?10000:50000)||lines!==marker.rows+1)throw fail();
 return blob;
}
