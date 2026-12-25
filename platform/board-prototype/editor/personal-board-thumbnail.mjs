import {boardApiPath,hostedBoardPrefix} from '../../lesson-board-ui.mjs';

export const THUMBNAIL_WIDTH=320,THUMBNAIL_HEIGHT=180,THUMBNAIL_MAX_BYTES=48*1024;
const MAX_ELEMENTS=3500,MAX_POINTS=150000,MAX_IMAGE_BYTES=16*1024*1024;
const boardIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const b64=bytes=>{let base='';for(let i=0;i<bytes.length;i+=8192)base+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(base);};
const jpeg=(canvas,quality)=>new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));

/** Derive a small raster from the immutable, confirmed scene, not the editor viewport. */
export async function renderPersonalThumbnail(elements,confirmedFile,exportToCanvas){
  const active=elements.filter(element=>!element.isDeleted);
  if(active.length>MAX_ELEMENTS||active.reduce((count,element)=>count+(element.points?.length??0),0)>MAX_POINTS)
    return null; // No partial/fake thumbnail for an unusually large scene.
  const canvas=document.createElement('canvas');
  canvas.width=THUMBNAIL_WIDTH;canvas.height=THUMBNAIL_HEIGHT;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)return null;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  if(active.length){
    const files=Object.create(null),images=new Map();let total=0;
    for(const element of active){
      if(element.type!=='image'||images.has(element.fileId))continue;
      const file=confirmedFile(element.fileId);
      if(!file?.data?.length||!(file.mimeType==='image/png'||file.mimeType==='image/jpeg'))return null;
      total+=file.data.length;if(total>MAX_IMAGE_BYTES)return null;
      images.set(element.fileId,file);
    }
    for(const [id,file] of images)files[id]={id,mimeType:file.mimeType,
      dataURL:`data:${file.mimeType};base64,${b64(file.data)}`,created:0};
    const output=await exportToCanvas({elements:structuredClone(active),files,exportPadding:8,
      appState:{exportBackground:true,exportWithDarkMode:false,exportEmbedScene:false,viewBackgroundColor:'#fff'},
      getDimensions(width,height){
        if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)throw Error('Invalid preview bounds');
        const scale=Math.min((THUMBNAIL_WIDTH-16)/width,(THUMBNAIL_HEIGHT-16)/height,2);
        return {width:Math.max(1,Math.ceil(width*scale)),height:Math.max(1,Math.ceil(height*scale)),scale};
      }});
    if(!output?.width||!output.height||output.width>canvas.width||output.height>canvas.height)return null;
    ctx.drawImage(output,(canvas.width-output.width)/2,(canvas.height-output.height)/2);
  }
  for(const quality of [.84,.66,.48]){
    const blob=await jpeg(canvas,quality);
    if(blob?.type==='image/jpeg'&&blob.size>0&&blob.size<=THUMBNAIL_MAX_BYTES)return blob;
  }
  return null;
}

/**
 * Stage latest confirmed revision only. Failures are non-blocking; opening old
 * boards can generate a missing preview without editing or re-saving the scene.
 */
export function createPersonalThumbnailPublisher(session,exportToCanvas){
  if(session?.personalPreview!==true||session.role!=='teacher'||!boardIdPattern.test(session.boardId)||
    session.classId||session.lessonId||session.apiBase!==location.origin||!hostedBoardPrefix())return null;
  const boardId=session.boardId;
  const url=location.origin+boardApiPath(`teacher/board-prototype/boards/${boardId}/preview`);
  let pending,timer,busy=false,closed=false,handled=0,persisted=0,renderedAt=0,attempt=0;
  const waiters=new Set();
  function settle(revision){
    for(const entry of waiters)if(entry.revision<=revision){
      waiters.delete(entry);clearTimeout(entry.timeout);entry.resolve(!closed&&persisted>=entry.revision);
    }
  }
  function schedule(delay=0){
    clearTimeout(timer);
    if(closed||busy||!pending||pending.revision<=handled)return;
    if(waiters.size&&[...waiters].every(entry=>entry.revision>pending.revision))return;
    timer=setTimeout(run,waiters.size?0:Math.max(delay,renderedAt+1200-Date.now()));
  }
  async function run(){
    if(closed||busy||!pending||pending.revision<=handled)return;
    const job=pending;busy=true;renderedAt=Date.now();let completed=false;
    try{
      const blob=await renderPersonalThumbnail(job.elements,job.confirmedFile,exportToCanvas);
      if(!blob){completed=true;return;}
      if(closed||job!==pending)return;
      const token=session.accessToken;
      if(typeof token!=='string'||!token)return;
      // A prepared image can complete its bounded request after Back. This
      // separate metadata write never triggers another scene mutation.
      const response=await fetch(url+'?revision='+job.revision,{method:'PUT',body:blob,
        credentials:'same-origin',cache:'no-store',redirect:'error',keepalive:true,
        headers:{Authorization:'Bearer '+token,'Content-Type':'image/jpeg'},signal:AbortSignal.timeout(7000)});
      if(response.ok){
        completed=true;persisted=Math.max(persisted,job.revision);
        if(!closed&&window.parent!==window)
          window.parent.postMessage({type:'tas:personal-board-preview-saved',boardId,revision:job.revision},location.origin);
      }else if(response.status!==401&&response.status<500)completed=true;
    }catch{ /* Readability aid only: never interfere with a durable scene save. */ }
    finally{
      busy=false;
      if(job===pending&&(completed||++attempt>=2||[...waiters].some(entry=>entry.revision<=job.revision))){
        handled=job.revision;settle(handled);
      }
      if(!closed)schedule(job===pending?700:0);
    }
  }
  return {
    offer(revision,elements,confirmedFile){
      if(closed||!Number.isSafeInteger(revision)||revision<1||revision<=(pending?.revision??handled))return;
      pending={revision,elements,confirmedFile};attempt=0;
      // The first restored edit begins immediately; rapid later commits are
      // coalesced and cannot queue one render per frame.
      schedule(handled?180:0);
    },
    flush(revision){
      // A quick Back must not throw away the most recent confirmed preview.
      const target=Math.max(revision??0,pending?.revision??0);
      if(!Number.isSafeInteger(target)||closed)return Promise.resolve(false);
      if(target<=handled)return Promise.resolve(target<=persisted);
      const confirmation=new Promise(resolve=>{
        const entry={revision:target,resolve,timeout:setTimeout(()=>{waiters.delete(entry);resolve(false);schedule();},850)};
        waiters.add(entry);
      });
      schedule();
      return confirmation;
    },
    close(){closed=true;pending=undefined;clearTimeout(timer);settle(Infinity);},
  };
}
