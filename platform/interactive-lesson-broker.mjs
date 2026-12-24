// The trusted cabinet owns the SignalR client. A lesson module receives a
// dedicated MessagePort, never bearer credentials, origin-wide API access,
// storage paths, or access to teacher inspection/private notes.
const catalog=Object.freeze({
  'ege-task17-geometry-freehand-v2':'EGA/17/picture.html',
  'ege-task17-planimetry-tasks-v1':'EGA/17/tasks.html',
  'ege-task14-stereo-mini-v1':'EGA/14/stereo-mini.html',
  'ege-task17-planimetry-kitchen-v1':'EGA/17/formula.html',
  'ege13-trig-diary-shared-guide-v1':'EGA/6/триг-теория.html',
  'ege07-mud-academy-trig-any-angle-guide':'EGA/7/привидение.html',
  'ege06-log-academy-shrek-guide':'EGA/7/лог-теория.html',
  'ege9-algebra-bikini-bottom-guide-v2':'EGA/9/алгебра.html',
  'ege05-probability-minion-guide-v3':'EGA/5/gaid.html',
  'ege10-minecraft-guide-v15-stable-ui-systems':'EGA/10/gaid.html',
  'ege13-guide-corporation-equations-v9':'EGA/13/gaid.html',
  'ege07-swamp-guide-shrek-scroll-v3':'EGA/7/gaid.html',
  'ege-task12-derivatives-guide-v1':'EGA/12/gaid.html',
  'ege-task02-vector-worksheets-v1':'EGA/2/prototip.html',
  'ege-task16-finance-worksheets-v1':'EGA/16/prot.html',
  'ege16-simpsons-guide-v5-realbank':'EGA/16/gaid.html',
  'ege9-spongebob-guide-current-v1':'EGA/9/gaid.html'
});
const lessonOrigin='https://arthur200014.github.io';
const targetPattern=/^[A-Za-z0-9_:.\-]{1,128}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objectKinds=new Set(['object','ink','camera']);
const publicKinds=new Set(['page','reveal','object','ink','camera']);
const privateKinds=new Set(['answer','progress','object','ink','camera','page']);
const knownErrors=new Set(['ACCESS_DENIED','INVALID_EVENT','OPERATION_CONFLICT','REVISION_CONFLICT','STREAM_QUOTA','OUTBOX_FULL','CLOSED','DISCONNECTED','UNSUBSCRIBED']);
const safeError=e=>knownErrors.has(e?.code)?e.code:'REQUEST_FAILED';
const exact=(object,keys)=>object&&typeof object==='object'&&!Array.isArray(object)&&Object.keys(object).length===keys.length&&keys.every(k=>Object.hasOwn(object,k));
export function interactiveLessonUrl(materialId,version=1){
  if(version!==1||!Object.hasOwn(catalog,materialId))throw new Error('Unsupported lesson material');
  return lessonOrigin+'/testing-hosting/'+catalog[materialId];
}
export function interactiveCapabilities(role,mode){
  if(!['teacher','student'].includes(role)||!['teacher-led','shared','personal'].includes(mode))throw new Error('Invalid interactive role or mode');
  if(role==='teacher')return Object.freeze({streams:['shared'],writable:{shared:[...publicKinds]}});
  if(mode==='shared')return Object.freeze({streams:['shared','personal'],writable:{shared:[...objectKinds],personal:[...privateKinds]}});
  // Teacher-led permits private answers/working, not writes to the shared scene.
  // Personal learners have their own scene; teacher's shared stream is not
  // exposed through this iframe capability.
  if(mode==='teacher-led')return Object.freeze({streams:['shared','personal'],writable:{personal:[...privateKinds]}});
  return Object.freeze({streams:['personal'],writable:{personal:[...privateKinds]}});
}
export function createInteractiveLessonBroker({client,session,role,port,now=()=>Date.now(),onClose=()=>{},onPdf=null,inspection=null,teacherRoster=null}){
  if(!uuid.test(session?.id||'')||!port||typeof port.postMessage!=='function')throw new Error('Invalid interactive session');
  interactiveLessonUrl(session.materialId,session.materialVersion);
  const {participantCount,participantSlot}=session;
  const sponge=session.materialId==='ege9-spongebob-guide-current-v1';
  if(!Number.isSafeInteger(participantCount)||participantCount<1||participantCount>100||sponge&&participantCount>8||
    ['ege13-trig-diary-shared-guide-v1','ege07-mud-academy-trig-any-angle-guide','ege06-log-academy-shrek-guide','ege9-algebra-bikini-bottom-guide-v2','ege05-probability-minion-guide-v3','ege10-minecraft-guide-v15-stable-ui-systems','ege13-guide-corporation-equations-v9','ege07-swamp-guide-shrek-scroll-v3','ege-task12-derivatives-guide-v1','ege-task02-vector-worksheets-v1','ege-task16-finance-worksheets-v1','ege16-simpsons-guide-v5-realbank'].includes(session.materialId)&&participantCount>2||
    !Number.isSafeInteger(participantSlot)||(role==='teacher'?participantSlot!==0:participantSlot<1||participantSlot>participantCount))
    throw new Error('Invalid participant slot');
  if(inspection!==null&&(role!=='teacher'||!uuid.test(inspection.membershipId||'')||
     !Number.isSafeInteger(inspection.slot)||inspection.slot<1||inspection.slot>participantCount))
    throw new Error('Invalid teacher inspection');
  const childRole=inspection?'student':role,childSlot=inspection?inspection.slot:participantSlot;
  const standard=interactiveCapabilities(childRole,session.mode);
  const privateSources=new Map();
  if(teacherRoster!==null){
    if(role!=='teacher'||inspection||session.mode==='personal'||!Array.isArray(teacherRoster)||
      teacherRoster.length!==participantCount||participantCount>(sponge?8:2)||
      new Set(teacherRoster.map(x=>x.membershipId)).size!==participantCount||
      new Set(teacherRoster.map(x=>x.slot)).size!==participantCount||
      teacherRoster.some(x=>!uuid.test(x.membershipId||'')||!Number.isSafeInteger(x.slot)||x.slot<1||x.slot>participantCount))
      throw new Error('Invalid teacher roster');
    // The ungraded trigonometry diary has explicit private inspection only.
    // Do not feed unused pupil streams into the live teacher iframe backlog.
    if(!sponge&&!['ege13-trig-diary-shared-guide-v1','ege07-mud-academy-trig-any-angle-guide','ege06-log-academy-shrek-guide','ege9-algebra-bikini-bottom-guide-v2','ege05-probability-minion-guide-v3','ege10-minecraft-guide-v15-stable-ui-systems','ege13-guide-corporation-equations-v9','ege07-swamp-guide-shrek-scroll-v3','ege-task12-derivatives-guide-v1','ege-task02-vector-worksheets-v1','ege-task16-finance-worksheets-v1','ege16-simpsons-guide-v5-realbank'].includes(session.materialId))
      for(const member of teacherRoster)privateSources.set('participant:'+member.slot,'student/'+member.membershipId.replaceAll('-','').toLowerCase());
  }
  const capabilities=inspection?{streams:standard.streams,writable:{}}:{streams:[...standard.streams,...privateSources.keys()],writable:standard.writable};
  let closed=false,started=false,windowStart=now(),count=0,pdfPending=false;
  const releases=[],pending=new Set();
  const post=message=>{if(!closed)try{port.postMessage(message);}catch{close();}};
  function close(){
    if(closed)return;closed=true;port.onmessage=null;port.onmessageerror=null;
    for(const release of releases.splice(0))release();
    pending.clear();port.close();client.leave();onClose();
  }
  function status(state){
    if(!['ready','pending','offline','blocked','conflict','closed','syncing'].includes(state?.state))return;
    post({type:'status',state:state.state,pending:Number.isSafeInteger(state.pending)?state.pending:0});
    if(state.state==='blocked'||state.state==='closed')close();
  }
  function start(){
    if(closed||started)throw new Error('Broker already used');started=true;
    port.onmessageerror=close;
    port.onmessage=({data})=>{
      if(closed)return;
      if(now()-windowStart>=1000){windowStart=now();count=0;}
      if(++count>40){close();return;}
      if(data?.type==='pdf'){
        const {id,mode,blob}=data;
        const fail=()=>{if(uuid.test(id||''))post({type:'pdf-result',id,ok:false,error:'INVALID_PDF'});};
        if(!onPdf||pdfPending||!exact(data,['type','id','mode','blob'])||!uuid.test(id||'')||
          !['notes','all'].includes(mode)||mode==='all'&&childRole!=='teacher'||
          !(blob instanceof Blob)||blob.type!=='application/pdf'||blob.size<16||blob.size>32*1024*1024){fail();return;}
        pdfPending=true;
        Promise.all([blob.slice(0,5).text(),blob.slice(-32).text()]).then(async([header,tail])=>{
          if(header!=='%PDF-'||!tail.includes('%%EOF')||closed)throw Error('Invalid PDF');
          // The trusted cabinet offers an explicit download; do not auto-open
          // or auto-download an arbitrary blob supplied by a lesson iframe.
          await onPdf(blob,mode);
          post({type:'pdf-result',id,ok:true});
        }).catch(fail).finally(()=>{pdfPending=false;});
        return;
      }
      if(!exact(data,['type','id','stream','kind','target','value'])||data.type!=='send'||
        !uuid.test(data.id||'')||typeof data.stream!=='string'||typeof data.kind!=='string'||typeof data.target!=='string'||
        !Object.hasOwn(capabilities.writable,data.stream)||!capabilities.writable[data.stream].includes(data.kind)||
        !targetPattern.test(data.target)||pending.has(data.id)||pending.size>=32){
        if(uuid.test(data?.id||''))post({type:'result',id:data.id,ok:false,error:'INVALID_EVENT'});
        return;
      }
      let json;try{json=JSON.stringify(data.value);}catch{}
      if(typeof json!=='string'||new TextEncoder().encode(json).length>16384){post({type:'result',id:data.id,ok:false,error:'INVALID_EVENT'});return;}
      const id=data.id;pending.add(id);
      // A child correlation ID is not a storage operation ID.
      Promise.resolve().then(()=>client.send(data.stream,data.kind,data.target,JSON.parse(json))).then(ack=>{
        post({type:'result',id,ok:true,revision:ack.revision});
      },e=>post({type:'result',id,ok:false,error:safeError(e)})).finally(()=>pending.delete(id));
    };
    port.start?.();
    post({type:'init',protocolVersion:1,session:{id:session.id,materialId:session.materialId,materialVersion:session.materialVersion,mode:session.mode,participantCount,participantSlot:childSlot},role:childRole,
      capabilities:{streams:[...capabilities.streams],writable:capabilities.writable,pdf:typeof onPdf==='function',readOnly:!!inspection}});
    try{
      for(const stream of capabilities.streams){
        const source=inspection&&stream==='personal'?'student/'+inspection.membershipId.replaceAll('-','').toLowerCase():(privateSources.get(stream)||stream);
        releases.push(client.subscribe(source,event=>{
        // Actor is useful in trusted cabinet inspection but not required by the
        // existing HTML content. Do not send membership/workspace identifiers.
        post({type:'event',stream,event:{revision:event.revision,kind:event.kind,target:event.target,value:event.value}});
      },{checkpoint:true}));}
    }catch(error){close();throw error;}
  }
  return {start,status,close,get closed(){return closed;}};
}

// Construct a fresh opaque-origin iframe. No same-origin, forms, popups,
// top navigation, storage-access or credential delegation. Load once, revoke
// the channel on navigation. Caller must attach before inserting the frame.
export function createSandboxedInteractiveFrame({document:doc=globalThis.document,session,client,role,MessageChannelImpl=globalThis.MessageChannel,onClose=()=>{},onPdf=null,inspection=null,teacherRoster=null}){
  const source=interactiveLessonUrl(session.materialId,session.materialVersion);
  const frame=doc.createElement('iframe');
  frame.setAttribute('sandbox','allow-scripts');
  frame.referrerPolicy='no-referrer';
  frame.title='Интерактивный урок';
  let broker,disposed=false,loaded=false;
  function close(){
    if(disposed)return;disposed=true;frame.removeEventListener('load',load);
    if(broker)broker.close();else client.leave();
    frame.remove();onClose();
  }
  function load(){
    if(disposed)return;
    if(loaded){close();return;}loaded=true;
    if(!frame.contentWindow){close();return;}
    const channel=new MessageChannelImpl();
    try{
      broker=createInteractiveLessonBroker({client,session,role,port:channel.port1,onClose:close,onPdf,inspection,teacherRoster});
      // Opaque sandbox requires "*"; exact frame window and one transferred
      // capability are the boundary. Never transfer an access token.
      frame.contentWindow.postMessage({type:'tas:interactive-channel',protocolVersion:1},'*',[channel.port2]);
      broker.start();
    }catch{channel.port2.close();close();}
  }
  frame.addEventListener('load',load);
  frame.src=source+'?tas=1';
  return {frame,close,status:s=>broker?.status(s),get closed(){return disposed;}};
}
