import {homeworkAttachmentMaxBytes,type HomeworkAttachment} from '../../shared/homework/attachments';

export const printedOcrVersion='7.0.0-fast4.1.0-r2';
export type PrintedOcrResult=Readonly<{text:string;confidence:number|null}>;
export const printedOcrLimits={pixels:4_000_000,dimension:4096,characters:20_000,timeoutMs:15_000} as const;
type ImageMime='image/png'|'image/jpeg';
const allowedDimension=(width:number,height:number)=>width>0&&height>0&&width<=printedOcrLimits.dimension&&height<=printedOcrLimits.dimension&&width*height<=printedOcrLimits.pixels;
export function isPrintedOcrAvailable(){
 const memory=(navigator as Navigator&{deviceMemory?:number}).deviceMemory;
 return document.querySelectorAll('meta[name="tas-homework-printed-ocr"]').length===1
  &&document.querySelector<HTMLMetaElement>('meta[name="tas-homework-printed-ocr"]')?.content===printedOcrVersion
  &&typeof Worker==='function'&&typeof WebAssembly==='object'&&typeof globalThis.crypto?.subtle?.digest==='function'
  &&(memory===undefined||memory>2);
}
// Bound the compressed image before any new decoder or OCR engine sees it.
// Reject animated/multi-frame input, unsupported JPEG codecs and truncated data.
export function validPrintedImage(data:ArrayBuffer,mime:ImageMime){
 if(data.byteLength<16||data.byteLength>homeworkAttachmentMaxBytes)return false;
 const bytes=new Uint8Array(data),view=new DataView(data);
 if(mime==='image/png'){
  if(bytes.length<45||![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)||view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||!allowedDimension(view.getUint32(16),view.getUint32(20)))return false;
  const depth=bytes[24],color=bytes[25];
  const depths:Record<number,number[]>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
  if(!depths[color]?.includes(depth)||bytes[26]!==0||bytes[27]!==0||bytes[28]>1)return false;
  let image=false,offset=8;
  while(offset+12<=bytes.length){
   const length=view.getUint32(offset),kind=view.getUint32(offset+4);
   if(length>bytes.length-offset-12||kind===0x6163544c||kind===0x6663544c||kind===0x66644154||kind===0x49484452&&offset!==8)return false; // acTL, fcTL, fdAT, repeated IHDR
   const critical=(bytes[offset+4]&32)===0;
   offset+=length+12;
   if(kind===0x49444154)image=true;
   else if(kind===0x49454e44)return image&&length===0&&offset===bytes.length;
   else if(critical&&kind!==0x49484452&&kind!==0x504c5445)return false;
  }
  return false;
 }
 if(mime!=='image/jpeg'||bytes.length<12||bytes[0]!==255||bytes[1]!==216)return false;
 let offset=2,frame=false,scan=false,entropy=false;
 while(offset<bytes.length){
  if(entropy){while(offset<bytes.length&&bytes[offset]!==255)offset++;}else if(bytes[offset]!==255)return false;
  if(bytes[offset++]!==255)return false;
  while(offset<bytes.length&&bytes[offset]===255)offset++;
  const marker=bytes[offset++];
  if(entropy&&(marker===0||marker>=0xd0&&marker<=0xd7))continue;
  entropy=false;
  if(marker===0xd9)return frame&&scan&&offset===bytes.length;
  if(marker===0||marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7||offset+2>bytes.length)return false;
  const length=view.getUint16(offset);
  if(length<2||offset+length>bytes.length)return false;
  if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){
   if(frame||![0xc0,0xc1,0xc2].includes(marker)||length<11||bytes[offset+2]!==8||![1,3,4].includes(bytes[offset+7])||length!==8+3*bytes[offset+7]||!allowedDimension(view.getUint16(offset+5),view.getUint16(offset+3)))return false;
   frame=true;
  }
  // No DNL or hierarchical expansion; a single fixed-size image only.
  if(marker===0xc8||marker===0xdc||marker===0xde||marker===0xdf)return false;
  if(marker===0xda){if(!frame||length<6)return false;scan=true;entropy=true;}
  offset+=length;
 }
 return false;
}
type OcrFailureCode='unavailable'|'busy'|'image'|'timeout'|'recognition';
class PrintedOcrError extends Error{constructor(readonly code:OcrFailureCode){super(code);}}
export function printedOcrError(caught:unknown){
 switch(caught instanceof PrintedOcrError?caught.code:'recognition'){
  case 'unavailable':return 'Локальное распознавание недоступно на этом устройстве.';
  case 'busy':return 'Дождитесь завершения другого распознавания.';
  case 'image':return 'Поддерживаются одиночные изображения PNG или JPEG до 5 МБ, 4 Мп и 4096 пикселей по стороне.';
  case 'timeout':return 'Не удалось распознать изображение за 15 секунд. Проверьте файл вручную.';
  default:return 'Не удалось распознать текст. Проверьте изображение вручную.';
 }
}
/** Treat the engine index as optional evidence, never score/probability. */
export function parsePrintedOcrResult(value:unknown):PrintedOcrResult{
 const raw=value&&typeof value==='object'?value as {text?:unknown;confidence?:unknown}:{};
 if(typeof raw.text!=='string'||raw.text.length>printedOcrLimits.characters)throw new PrintedOcrError('recognition');
 const text=raw.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim();
 const confidence=text&&typeof raw.confidence==='number'&&Number.isFinite(raw.confidence)&&raw.confidence>=0&&raw.confidence<=100?raw.confidence:null;
 return {text,confidence};
}
function abortable<T>(operation:Promise<T>,signal:AbortSignal):Promise<T>{
 return new Promise((resolve,reject)=>{
  const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason);};
  if(signal.aborted){void operation.catch(()=>{});reject(signal.reason);return;}
  signal.addEventListener('abort',abort,{once:true});
  operation.then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
 });
}
let active=false,nextId=0;
/** Explicit teacher-only, single local worker operation. No grade or saved transcription. */
export async function recognizePrintedImage(read:(signal:AbortSignal)=>Promise<Blob>,attachment:HomeworkAttachment,external:AbortSignal):Promise<PrintedOcrResult>{
 if(!isPrintedOcrAvailable())throw new PrintedOcrError('unavailable');
 if(active)throw new PrintedOcrError('busy');
 const mime=attachment.contentType;
 if(attachment.state!=='sealed'||mime!=='image/png'&&mime!=='image/jpeg'||attachment.sizeBytes>homeworkAttachmentMaxBytes)throw new PrintedOcrError('image');
 active=true;
 const controller=new AbortController(),signal=controller.signal;
 const cancel=()=>controller.abort(external.reason);
 if(external.aborted)cancel();else external.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(()=>controller.abort(new PrintedOcrError('timeout')),printedOcrLimits.timeoutMs);
 let worker:Worker|undefined;
 try{
  signal.throwIfAborted();const blob=await abortable(read(signal),signal);
  if(blob.type!==mime||blob.size!==attachment.sizeBytes)throw new PrintedOcrError('image');
  const bytes=await abortable(blob.arrayBuffer(),signal);
  if(!validPrintedImage(bytes,mime))throw new PrintedOcrError('image');
  // The scoped reader verifies SHA-256; re-check the exact returned bytes before transfer.
  const digest=new Uint8Array(await abortable(crypto.subtle.digest('SHA-256',bytes),signal));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==attachment.sha256)throw new PrintedOcrError('image');
  signal.throwIfAborted();
  const id=++nextId,port=new Worker('/board-pilot/cabinet/ocr/'+printedOcrVersion+'/runner.js',{name:'tas-homework-printed-ocr'});
  worker=port;
  const result=new Promise<PrintedOcrResult>((resolve,reject)=>{
   const failed=()=>reject(new PrintedOcrError('recognition'));
   port.addEventListener('error',failed,{once:true});port.addEventListener('messageerror',failed,{once:true});
   port.onmessage=event=>{
    const value=event.data;
    if(!value||value.id!==id)return failed();
    if(value.phase==='recognizing')return;
    if(value.phase!=='result')return failed();
    try{resolve(parsePrintedOcrResult(value));}catch{failed();}
   };
   port.postMessage({id,bytes,mime,language:'rus+eng'},[bytes]);
  });
  const value=await abortable(result,signal);signal.throwIfAborted();return value;
 }finally{
  worker?.terminate();clearTimeout(timer);external.removeEventListener('abort',cancel);active=false;
 }
}
