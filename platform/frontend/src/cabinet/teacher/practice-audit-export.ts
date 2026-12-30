const maxBytes=32*1024*1024,mime='application/x-ndjson';
/** Only bounded JSONL from the fixed owner audit route. No credentials in the
 * file or URL; incomplete exports (no matching final marker) are never saved. */
export async function readPracticeAuditResponse(response:Response,workspace:string,signal:AbortSignal,fingerprints=false,quality=false,profileNotation=false):Promise<Blob>{
 const fail=()=>Error(profileNotation?'Профильные отпечатки не подтверждены.':quality?'Аудит качества не подтверждён.':'Аудит источников не подтверждён.');
 const limit=profileNotation?maxBytes/4:quality?maxBytes/2:maxBytes;
 const header=response.headers.get('content-length'),length=header===null?null:Number(header),encoding=response.headers.get('content-encoding');
 if((Number(fingerprints)+Number(quality)+Number(profileNotation)>1)||!response.ok||response.headers.get('content-type')?.split(';')[0].trim()!==mime||!response.body||length!==null&&(!Number.isSafeInteger(length)||length<1||length>limit)){
  void response.body?.cancel().catch(()=>{});throw fail();
 }
 const reader=response.body.getReader(),chunks:BlobPart[]=[];let size=0,lines=0;
 try{while(true){signal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>limit)throw fail();for(let i=part.value.indexOf(10);i!==-1;i=part.value.indexOf(10,i+1))lines++;chunks.push(part.value.slice().buffer as ArrayBuffer);}}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
 signal.throwIfAborted();if(size<1||length!==null&&(!encoding||encoding.toLowerCase()==='identity')&&size!==length)throw fail();
 const blob=new Blob(chunks,{type:mime}),tail=await blob.slice(Math.max(0,size-2048)).text();signal.throwIfAborted();
 if(!tail.endsWith('\n'))throw fail();const line=tail.slice(tail.lastIndexOf('\n',tail.length-2)+1).trimEnd();let marker;
 try{marker=JSON.parse(line);}catch{throw fail();}
 if(profileNotation){
  const text=await blob.text();signal.throwIfAborted();
  if(!validProfileNotation(text,workspace))throw fail();
  return blob;
 }
 if(marker?.kind!=='complete'||marker.audit!==(quality?'practiceQualityV1':fingerprints?'practiceAliasFingerprints':'practiceBankAudit')||fingerprints&&marker.fingerprintVersion!=='tas-alias-fingerprint-v1'||marker.workspaceId!==workspace||(quality?Object.keys(marker).length!==4:marker.exam!=='')||!Number.isSafeInteger(marker.rows)||marker.rows<(quality||fingerprints?1:2)||marker.rows>(quality?10000:50000)||lines!==marker.rows+1)throw fail();
 return blob;
}

const profileVersion='tas-profile-public-notation-v2',profileAudit='practiceProfileNotationCandidates';
function validProfileNotation(text:string,workspace:string):boolean{
 const hex=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 const guid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const fields=(v:object,keys:string[],wire:string)=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k))&&!(/"[^"\n]*\\[^"\n]*"\s*:/).test(wire)&&Array.from(wire.matchAll(/"([a-zA-Z]+)"\s*:/g),m=>m[1]).join('|')===keys.join('|');
 try{
  const rows=text.split('\n');if(rows.pop()!==''||rows.length<1||rows.length>25001)return false;
  const footerWire=rows.pop()!,footer=JSON.parse(footerWire);if(!footer||!fields(footer,['kind','audit','fingerprintVersion','workspaceId','exam','rows','ready','unsupported','heldRoutesExcluded','candidateOnly','globalUniquenessVerified'],footerWire)||footer.kind!=='complete'||footer.audit!==profileAudit||footer.fingerprintVersion!==profileVersion||footer.workspaceId!==workspace||footer.exam!=='ЕГЭ (профильный уровень)'||footer.rows!==rows.length||!Number.isSafeInteger(footer.ready)||footer.ready<0||!Number.isSafeInteger(footer.unsupported)||footer.unsupported<0||footer.ready+footer.unsupported!==rows.length||footer.heldRoutesExcluded!==true||footer.candidateOnly!==true||footer.globalUniquenessVerified!==false)return false;
  const seen=new Set<string>();let ready=0;
  for(const line of rows){const r=JSON.parse(line);if(!r||!fields(r,['kind','audit','taskId','revision','contentDigest','fingerprintVersion','state','notationDigest'],line)||r.kind!=='taskFingerprint'||r.audit!==profileAudit||r.fingerprintVersion!==profileVersion||!guid(r.taskId)||seen.has(r.taskId)||!Number.isSafeInteger(r.revision)||r.revision<1||!hex(r.contentDigest))return false;seen.add(r.taskId);if(r.state==='ready'&&hex(r.notationDigest))ready++;else if(r.state!=='unsupported'||r.notationDigest!==null)return false;}
  return ready===footer.ready;
 }catch{return false;}
}
