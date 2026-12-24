import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentLoadingTask,PDFDocumentProxy,PDFPageProxy,RenderTask} from 'pdfjs-dist';

const readerName='pdf-preview-6-2-108.mjs',workerName='pdf-preview-worker-6-2-108.mjs';
function asset(name:string){
 // Exact published, manifest-verified assets alongside the teacher module.
 const url=new URL(name,import.meta.url);
 if(url.origin!==location.origin)throw Error('Viewer origin');
 return url.href;
}
export async function pdfReader(){
 const readerUrl=asset(readerName);
 const pdf:typeof import('pdfjs-dist')=await import(/* @vite-ignore */ readerUrl);
 if(pdf.version!=='6.2.108')throw Error('Viewer version');
 pdf.GlobalWorkerOptions.workerSrc=asset(workerName);
 return pdf;
}
export const pdfWorkerUrl=()=>asset(workerName);
type State={kind:'closed'|'loading'|'ready'|'error';pages?:number};
type Session={doc:PDFDocumentProxy;fileId:string;retry:number};
export function PdfPreview({fileId,read}:{fileId:string;read:(id:string,signal?:AbortSignal)=>Promise<Blob>}){
 const [state,setState]=useState<State>({kind:'closed'});
 const [active,setActive]=useState(false),[retry,setRetry]=useState(0),[number,setNumber]=useState(1);
 const [session,setSession]=useState<Session|null>(null);
 const ref=useRef<HTMLCanvasElement>(null);
 // The protected file is fetched once per explicit open/retry, and released when the reader closes.
 useEffect(()=>{
  if(!active)return;
  const aborter=new AbortController(),signal=aborter.signal;
  let load:PDFDocumentLoadingTask|undefined;
  const canvas=ref.current;
  if(!canvas)return;
  canvas.width=0;canvas.height=0;
  setSession(null);setNumber(1);setState({kind:'loading'});
  function release(){const pending=load;load=undefined;if(pending)void pending.destroy().catch(()=>{});}
  async function open(){
   try{
    if(!canvas?.getContext('2d'))throw Error('Canvas unavailable');
    const blob=await read(fileId,signal);signal.throwIfAborted();
    if(blob.type.toLowerCase().split(';')[0]!=='application/pdf'||!blob.size||blob.size>5*1024*1024)throw Error('Unsupported PDF');
    const data=new Uint8Array(await blob.arrayBuffer());signal.throwIfAborted();
    if(new TextDecoder().decode(data.slice(0,5))!=='%PDF-')throw Error('Invalid PDF');
    const pdf=await pdfReader();signal.throwIfAborted();
    // Nothing from the PDF is loaded as DOM, JS, a link, XFA or a remote URL.
    load=pdf.getDocument({data,enableXfa:false,useWasm:false,disableFontFace:true,
      disableAutoFetch:true,disableStream:true,disableRange:true,maxImageSize:8_000_000,stopAtErrors:true});
    const doc=await load.promise;signal.throwIfAborted();
    if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1)throw Error('Invalid page count');
    setSession({doc,fileId,retry});
   }catch{release();if(!signal.aborted)setState({kind:'error'});}
  }
  const timeout=window.setTimeout(()=>{if(!signal.aborted){aborter.abort();release();setState({kind:'error'});}},20000);
  void open().finally(()=>window.clearTimeout(timeout));
  return()=>{window.clearTimeout(timeout);aborter.abort();release();canvas.width=0;canvas.height=0;};
 },[active,fileId,read,retry]);
 // Each page gets the same bounded, cancellable canvas renderer. An in-flight page
 // can never paint after changing the selection, closing the reader or changing page.
 useEffect(()=>{
  if(!active||!session||session.fileId!==fileId||session.retry!==retry||number<1||number>session.doc.numPages)return;
  const {doc}=session,canvas=ref.current;if(!canvas)return;
  const aborter=new AbortController(),signal=aborter.signal;
  let render:RenderTask|undefined,page:PDFPageProxy|undefined;
  canvas.width=0;canvas.height=0;setState({kind:'loading',pages:doc.numPages});
  const release=()=>{render?.cancel();render=undefined;};
  async function show(){
   try{
    page=await doc.getPage(number);signal.throwIfAborted();
    const original=page.getViewport({scale:1});
    if(!Number.isFinite(original.width)||!Number.isFinite(original.height)||original.width<=0||original.height<=0)throw Error('Invalid page size');
    const viewport=page.getViewport({scale:Math.min(1.3,900/original.width,1200/original.height)});
    canvas!.width=Math.ceil(viewport.width);canvas!.height=Math.ceil(viewport.height);
    if(!canvas!.width||!canvas!.height)throw Error('Empty page');
    render=page.render({canvas:canvas!,viewport,annotationMode:0});
    await render.promise;signal.throwIfAborted();
    render=undefined;setState({kind:'ready',pages:doc.numPages});
   }catch{if(!signal.aborted){canvas!.width=0;canvas!.height=0;setState({kind:'error'});}}
   finally{release();try{page?.cleanup();}catch{/* cancelled/destroyed document */}}
  }
  const timeout=window.setTimeout(()=>{if(!signal.aborted){aborter.abort();release();canvas.width=0;canvas.height=0;setState({kind:'error'});}},20000);
  void show().finally(()=>window.clearTimeout(timeout));
  return()=>{window.clearTimeout(timeout);aborter.abort();release();canvas.width=0;canvas.height=0;};
 },[active,session,fileId,retry,number]);
 const close=()=>{setActive(false);setSession(null);setNumber(1);setState({kind:'closed'});};
 const flip=(delta:number)=>{if(state.kind!=='ready'||!session)return;const next=number+delta;if(next<1||next>session.doc.numPages)return;setState({kind:'loading',pages:session.doc.numPages});setNumber(next);};
 return <section className="tas-lib-pdf" aria-label="Предпросмотр PDF">
   {!active?<button type="button" onClick={()=>setActive(true)}>Предпросмотр PDF</button>:<>
    <canvas ref={ref} role="img" aria-label={number===1?'Первая страница PDF':`Страница ${number} PDF`} style={{display:state.kind==='ready'?'block':'none'}}/>
    <div className="tlib-page">
     {state.pages!==undefined&&<button type="button" aria-label="Предыдущая страница PDF" title="Предыдущая страница PDF" aria-disabled={state.kind!=='ready'||number<=1} onClick={()=>flip(-1)}>‹</button>}
     <p role="status" data-tas-read-state={state.kind==='loading'?'loading':state.kind==='error'?'error':undefined}>{state.kind==='loading'?'Загружаем страницу…':state.kind==='ready'?`Страница ${number} из ${state.pages}`:state.kind==='error'?'Предпросмотр недоступен. Полный PDF можно скачать.':''}</p>
     {state.pages!==undefined&&<button type="button" aria-label="Следующая страница PDF" title="Следующая страница PDF" aria-disabled={state.kind!=='ready'||number>=state.pages} onClick={()=>flip(1)}>›</button>}
    </div>
    <div className="tlib-pdf-actions">{state.kind==='error'&&<button type="button" onClick={()=>setRetry(n=>n+1)}>Повторить предпросмотр</button>}<button type="button" onClick={close}>Закрыть PDF</button></div>
   </>}
  </section>;
}
