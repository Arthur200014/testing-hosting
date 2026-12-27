/** Practice-only download contract. Never add ODS to the Studio/homework media types. */
export const practiceOdsMime='application/vnd.oasis.opendocument.spreadsheet';
export const practiceAttachmentMaxBytes=1024*1024;
const unavailable=(status=503)=>Object.assign(Error('Материал недоступен.'),{status});

// Cheap ODF signature guard only: the authenticated server already verifies the
// complete package. Do not parse, decompress, preview or execute spreadsheet data.
function hasOdsMimetype(bytes:Uint8Array){
 const name='mimetype',mime=practiceOdsMime;
 if(bytes.length<30+name.length+mime.length)return false;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint32(0,true)!==0x04034b50||
    (view.getUint16(6,true)&9)!==0||view.getUint16(8,true)!==0||
    view.getUint32(18,true)!==mime.length||view.getUint32(22,true)!==mime.length||
    view.getUint16(26,true)!==name.length||view.getUint16(28,true)!==0)return false;
 for(let i=0;i<name.length;i++)if(bytes[30+i]!==name.charCodeAt(i))return false;
 for(let i=0;i<mime.length;i++)if(bytes[30+name.length+i]!==mime.charCodeAt(i))return false;
 return true;
}
export async function readPracticeOdsResponse(response:Response,signal:AbortSignal,hash:string):Promise<Blob>{
 const rawLength=response.headers.get('content-length'),length=rawLength===null?null:Number(rawLength);
 if(!/^[a-f0-9]{64}$/.test(hash)||!response.ok||
    response.headers.get('content-type')?.split(';')[0].trim()!==practiceOdsMime||
    length!==null&&(!Number.isSafeInteger(length)||length<=0||length>practiceAttachmentMaxBytes)||
    !response.body){void response.body?.cancel().catch(()=>{});throw unavailable(response.ok?503:response.status);}
 const reader=response.body.getReader(),chunks:ArrayBuffer[]=[];
 let total=0;
 try{
  while(true){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>practiceAttachmentMaxBytes)throw unavailable();
   const copy=new Uint8Array(value.length);copy.set(value);chunks.push(copy.buffer);
  }
  signal.throwIfAborted();if(total===0||length!==null&&total!==length)throw unavailable();
 }catch(error){void reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
 const blob=new Blob(chunks,{type:practiceOdsMime}),bytes=new Uint8Array(await blob.arrayBuffer());
 signal.throwIfAborted();
 if(!hasOdsMimetype(bytes))throw unavailable();
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 const actual=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
 if(actual!==hash)throw unavailable();
 signal.throwIfAborted();return blob;
}
