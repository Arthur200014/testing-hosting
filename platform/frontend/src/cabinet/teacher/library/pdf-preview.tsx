import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentLoadingTask,RenderTask} from 'pdfjs-dist';

const readerName='pdf-preview-5-6-205.mjs',workerName='pdf-preview-worker-5-6-205.mjs';
function asset(name:string){
 // Exact published, manifest-verified assets alongside the teacher module.
 const url=new URL(name,import.meta.url);
 if(url.origin!==location.origin)throw Error('Viewer origin');
 return url.href;
}
export async function pdfReader(){
 const readerUrl=asset(readerName);
 const pdf:typeof import('pdfjs-dist')=await import(/* @vite-ignore */ readerUrl);
 if(pdf.version!=='5.6.205')throw Error('Viewer version');
 pdf.GlobalWorkerOptions.workerSrc=asset(workerName);
 return pdf;
}
export const pdfWorkerUrl=()=>asset(workerName);
type State={kind:'closed'|'loading'|'ready'|'error';pages?:number};
export function PdfPreview({fileId,read}:{fileId:string;read:(id:string,signal?:AbortSignal)=>Promise<Blob>}){
 const [state,setState]=useState<State>({kind:'closed'});
 const [active,setActive]=useState(false),[retry,setRetry]=useState(0);
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  if(!active)return;
  const aborter=new AbortController(),signal=aborter.signal;
  let load:PDFDocumentLoadingTask|undefined,render:RenderTask|undefined;
  const node=ref.current;
  if(!node)return;
  const canvas:HTMLCanvasElement=node;
  canvas.width=0;canvas.height=0;
  setState({kind:'loading'});
  function release(){
   render?.cancel();render=undefined;
   const pending=load;load=undefined;
   if(pending)void pending.destroy().catch(()=>{});
  }
  async function show(){
   try{
    if(!canvas?.getContext('2d'))throw Error('Canvas unavailable');
    const blob=await read(fileId,signal);signal.throwIfAborted();
    if(blob.type.toLowerCase().split(';')[0]!=='application/pdf'||!blob.size||blob.size>5*1024*1024)throw Error('Unsupported PDF');
    const data=new Uint8Array(await blob.arrayBuffer());signal.throwIfAborted();
    if(new TextDecoder().decode(data.slice(0,5))!=='%PDF-')throw Error('Invalid PDF');
    const pdf=await pdfReader();signal.throwIfAborted();
    // Nothing from the PDF is loaded as DOM, JS, a link, XFA or a remote URL.
    load=pdf.getDocument({data,isEvalSupported:false,enableXfa:false,useWasm:false,disableFontFace:true,
      disableAutoFetch:true,disableStream:true,disableRange:true,maxImageSize:8_000_000,stopAtErrors:true});
    const doc=await load.promise;signal.throwIfAborted();
    const page=await doc.getPage(1);signal.throwIfAborted();
    const original=page.getViewport({scale:1});
    if(!Number.isFinite(original.width)||!Number.isFinite(original.height)||original.width<=0||original.height<=0)throw Error('Invalid page size');
    const viewport=page.getViewport({scale:Math.min(1.3,900/original.width,1200/original.height)});
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    if(!canvas.width||!canvas.height)throw Error('Empty page');
    render=page.render({canvas,viewport,annotationMode:0});
    await render.promise;signal.throwIfAborted();
    render=undefined;setState({kind:'ready',pages:doc.numPages});
   }catch{
    if(!signal.aborted){canvas.width=0;canvas.height=0;setState({kind:'error'});}
   }finally{release();}
  }
  const timeout=window.setTimeout(()=>{if(!signal.aborted){aborter.abort();release();canvas.width=0;canvas.height=0;setState({kind:'error'});}},20000);
  void show().finally(()=>window.clearTimeout(timeout));
  return()=>{window.clearTimeout(timeout);aborter.abort();release();canvas.width=0;canvas.height=0;};
 },[active,fileId,read,retry]);
 return <section className="tas-lib-pdf" aria-label="Предпросмотр PDF">
   {!active?<button type="button" onClick={()=>setActive(true)}>Предпросмотр PDF</button>:<>
    <div className="tas-lib-pdf-tools"><button type="button" onClick={()=>{setActive(false);setState({kind:'closed'});}}>Закрыть PDF</button></div>
    <p role="status" data-tas-read-state={state.kind==='loading'?'loading':state.kind==='error'?'error':undefined}>{state.kind==='loading'?'Загружаем первую страницу…':state.kind==='ready'?'Страница 1 из '+state.pages:state.kind==='error'?'Предпросмотр недоступен. Полный PDF можно скачать.':''}</p>
    <canvas ref={ref} role="img" aria-label="Первая страница PDF" style={{display:state.kind==='ready'?'block':'none'}}/>
    {state.kind==='error'&&<button type="button" onClick={()=>setRetry(n=>n+1)}>Повторить предпросмотр</button>}
    {state.kind==='ready'&&<p>Предпросмотр первой страницы. Для чтения полного документа скачайте файл.</p>}
   </>}
  </section>;
}
