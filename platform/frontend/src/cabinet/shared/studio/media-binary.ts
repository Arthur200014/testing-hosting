import type {StudioMediaType} from './document';

const maxBytes=5*1024*1024;
export const validStudioMediaId=(value:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)&&!/^0{8}(?:-0{4}){3}-0{12}$/.test(value);
export const validStudioMediaBlock=(value:string)=>/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
const unavailable=(status=503)=>Object.assign(Error('Материал недоступен.'),{status});
const dimensionsAllowed=(w:number,h:number)=>w>0&&h>0&&w<=8192&&h<=8192&&w*h<=24_000_000;
function safeImageDimensions(bytes:Uint8Array,type:StudioMediaType){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(type==='image/png')return bytes.length>=24&&view.getUint32(8)===13&&view.getUint32(12)===0x49484452&&dimensionsAllowed(view.getUint32(16),view.getUint32(20));
 // JPEG size resides in a SOF marker; reject malformed segments and dimensions
 // before assigning an object URL to an img (bound decoded size as well).
 if(type==='image/jpeg'){
  let offset=2;
  while(offset+4<bytes.length){
   if(bytes[offset++]!==255)return false;
   while(bytes[offset]===255)offset++;
   const marker=bytes[offset++];
   if(offset+2>bytes.length||marker===0xda||marker===0xd9)return false;
   const length=view.getUint16(offset);
   if(length<2||offset+length>bytes.length)return false;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))
    return length>=8&&dimensionsAllowed(view.getUint16(offset+5),view.getUint16(offset+3));
   offset+=length;
  }
  return false;
 }
 return true;
}

export function readStudioMediaResponse(response:Response,contentType:StudioMediaType,signal:AbortSignal,hash?:string):Promise<Blob>{return readVerifiedMediaResponse(response,contentType,signal,hash);}
// All cabinet binary reads remain bounded, scoped and hash-checked. Plain text
// is download-only and cannot enter the Studio document-media contract.
export async function readVerifiedMediaResponse(response:Response,contentType:StudioMediaType|'text/plain',signal:AbortSignal,hash?:string):Promise<Blob>{
 const cap=contentType==='text/plain'?1024*1024:maxBytes;
 if(contentType==='text/plain'&&(hash===undefined||!/^[a-f0-9]{64}$/.test(hash))){void response.body?.cancel().catch(()=>{});throw unavailable();}
 const rawLength=response.headers.get('content-length'),length=rawLength===null?null:Number(rawLength);
 if(!response.ok||response.headers.get('content-type')?.split(';')[0].trim()!==contentType||length!==null&&(!Number.isSafeInteger(length)||length<=0||length>cap)||!response.body){
  void response.body?.cancel().catch(()=>{});throw unavailable(response.ok?503:response.status);
 }
 const reader=response.body.getReader(),chunks:ArrayBuffer[]=[];
 let total=0;
 try{
  while(true){
   signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>cap)throw unavailable();
   const copy=new Uint8Array(value.length);copy.set(value);chunks.push(copy.buffer);
  }
  signal.throwIfAborted();if(total===0||length!==null&&total!==length)throw unavailable();
 }catch(error){void reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
 const blob=new Blob(chunks,{type:contentType}),bytes=new Uint8Array(await blob.arrayBuffer());
 signal.throwIfAborted();
 if(contentType==='text/plain'){
  let value:string;try{value=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw unavailable();}
  if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(value))throw unavailable();
 }else{
  const signature=contentType==='application/pdf'?[37,80,68,70,45]:contentType==='image/png'?[137,80,78,71,13,10,26,10]:[255,216,255];
  if(!signature.every((n,i)=>bytes[i]===n)||!safeImageDimensions(bytes,contentType))throw unavailable();
 }
 if(hash!==undefined){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const actual=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw unavailable();
 }
 signal.throwIfAborted();return blob;
}
