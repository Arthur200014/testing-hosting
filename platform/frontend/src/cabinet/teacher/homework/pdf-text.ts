import {pdfReader,pdfWorkerUrl} from '../library/pdf-preview';
import type {PDFDocumentLoadingTask,PDFWorker} from 'pdfjs-dist';
import {homeworkAttachmentMaxBytes} from '../../shared/homework/attachments';
export const pdfTextLimits={pages:8,characters:20_000,items:12_000,timeoutMs:15_000} as const;
export type PdfTextResult=Readonly<{text:string;pages:number;totalPages:number;limited:boolean}>;
function abortable<T>(operation:Promise<T>,signal:AbortSignal):Promise<T>{
 return new Promise((resolve,reject)=>{
  const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason);};
  if(signal.aborted){void operation.catch(()=>{});reject(signal.reason);return;}
  signal.addEventListener('abort',abort,{once:true});
  operation.then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
 });
}
/** Local embedded text only; fixed verified worker port, never OCR or an evaluator. */
export async function extractPdfText(read:(signal:AbortSignal)=>Promise<Blob>,external:AbortSignal):Promise<PdfTextResult>{
 const controller=new AbortController(),signal=controller.signal;
 const cancelled=()=>controller.abort(external.reason);
 if(external.aborted)cancelled();else external.addEventListener('abort',cancelled,{once:true});
 const timeout=setTimeout(()=>controller.abort(Error('PDF text timeout')),pdfTextLimits.timeoutMs);
 let port:Worker|undefined,worker:PDFWorker|undefined,load:PDFDocumentLoadingTask|undefined;
 try{
  signal.throwIfAborted();const blob=await abortable(read(signal),signal);
  if(blob.type!=='application/pdf'||blob.size<5||blob.size>homeworkAttachmentMaxBytes)throw Error('Invalid PDF');
  const data=new Uint8Array(await abortable(blob.arrayBuffer(),signal));
  if(String.fromCharCode(...data.slice(0,5))!=='%PDF-')throw Error('Invalid PDF');
  const pdf=await abortable(pdfReader(),signal);
  // Supply an explicit dedicated main-origin worker. Never permit the library's
  // main-thread fake worker fallback for untrusted homework documents.
  port=new Worker(pdfWorkerUrl(),{type:'module',name:'tas-homework-pdf-text'});
  const workerFailed=()=>controller.abort(Error('PDF worker failed'));
  port.addEventListener('error',workerFailed,{once:true});port.addEventListener('messageerror',workerFailed,{once:true});
  worker=pdf.PDFWorker.create({port});
  load=pdf.getDocument({data,worker,isEvalSupported:false,enableXfa:false,useWasm:false,disableFontFace:true,useSystemFonts:false,
   useWorkerFetch:false,disableAutoFetch:true,disableStream:true,disableRange:true,maxImageSize:8_000_000,stopAtErrors:true,
   isOffscreenCanvasSupported:false,isImageDecoderSupported:false});
  const doc=await abortable(load.promise,signal);
  if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1)throw Error('Invalid PDF pages');
  const totalPages=doc.numPages,parts:string[]=[];let characters=0,items=0,pages=0,limited=totalPages>pdfTextLimits.pages;
  const append=(value:string)=>{const rest=pdfTextLimits.characters-characters;if(value.length>rest)limited=true;const slice=value.slice(0,rest);parts.push(slice);characters+=slice.length;};
  outer:for(let index=1;index<=Math.min(totalPages,pdfTextLimits.pages);index++){
   const page=await abortable(doc.getPage(index),signal);pages=index;
   if(index>1)append('\n\n');
   const reader=page.streamTextContent({includeMarkedContent:false}).getReader() as ReadableStreamDefaultReader<{items:Array<{str?:string;hasEOL?:boolean}>}>;
   try{
    while(true){
     const next=await abortable(reader.read(),signal);if(next.done)break;
     for(const item of next.value.items){
      if(++items>pdfTextLimits.items||characters>=pdfTextLimits.characters){limited=true;break outer;}
      if('str' in item&&typeof item.str==='string'){
       // Text stays inert and ephemeral. Strip controls but preserve line spacing.
       append(item.str.slice(0,pdfTextLimits.characters+1).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,''));
       if(item.str.length>pdfTextLimits.characters)limited=true;
       append(item.hasEOL?'\n':' ');
      }
     }
    }
   }finally{void reader.cancel().catch(()=>{});reader.releaseLock();page.cleanup();}
  }
  signal.throwIfAborted();return {text:parts.join('').trim(),pages,totalPages,limited};
 }finally{
  clearTimeout(timeout);external.removeEventListener('abort',cancelled);
  // Worker ownership is explicit: even a parser that will not answer Terminate
  // cannot keep running after timeout, cancellation or teacher route disposal.
  if(load)void load.destroy().catch(()=>{});worker?.destroy();port?.terminate();
 }
}
