// Protected video cabinet: read-only discovery, no credentials or media grants in links.
const lessonId=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const zero='00000000-0000-0000-0000-000000000000';
const interval=20000;

function lessonsOf(wire) {
  if(!Array.isArray(wire)||wire.length>3)return [];
  const seen=new Set(),out=[];
  for(const item of wire){
    if(!item||typeof item.lessonId!=='string'||!lessonId.test(item.lessonId)||
       typeof item.title!=='string'||item.title.length>120||typeof item.lessonAt!=='string')return [];
    const id=item.lessonId.toLowerCase(),at=new Date(item.lessonAt);
    if(id===zero||seen.has(id)||!Number.isFinite(at.getTime()))return [];
    seen.add(id);out.push({id,title:item.title.trim()||'Занятие',at:at.toISOString()});
  }
  return out;
}

export function createStudentLiveLessons({root,load,doc=root.ownerDocument}) {
  const format=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
  let current=null,last='';
  function draw(rows){
    const signature=JSON.stringify(rows);
    if(signature===last)return;
    last=signature;
    const items=rows.map(({id,title,at})=>{
      const section=doc.createElement('section');section.className='card student-live-lesson';section.dataset.liveLessonBanner='';
      const copy=doc.createElement('div'),label=doc.createElement('p'),heading=doc.createElement('h2'),time=doc.createElement('time');
      label.className='student-live-lesson-badge';label.textContent='Урок начался';
      heading.textContent=title;
      time.dateTime=at;time.textContent=format.format(new Date(at));
      copy.append(label,heading,time);
      const join=doc.createElement('a');join.className='invite-primary';join.dataset.liveLessonJoin='';
      join.href='#lesson-call='+id;join.textContent='Подключиться';
      section.append(copy,join);return section;
    });
    root.replaceChildren(...items);root.hidden=items.length===0;
  }
  function stop(t){
    if(!t)return;
    clearTimeout(t.timer);t.timer=null;
    const request=t.request;t.request=null;request?.abort();
  }
  function clear(){
    const t=current;current=null;stop(t);draw([]);
  }
  async function poll(t){
    if(current!==t||doc.hidden||t.request)return;
    const request=new AbortController();t.request=request;
    try{
      const data=await load(t.instance,request.signal);
      if(current===t&&t.request===request&&!doc.hidden)draw(lessonsOf(data));
    }catch{
      if(current===t&&t.request===request&&!doc.hidden)draw([]);
    }finally{
      if(current===t&&t.request===request){
        t.request=null;
        if(!doc.hidden)t.timer=setTimeout(()=>{t.timer=null;void poll(t);},interval);
      }
    }
  }
  function sync(instance){
    if(current&&Object.is(current.instance,instance))return;
    clear();
    current={instance,request:null,timer:null};
    if(!doc.hidden)void poll(current);
  }
  doc.addEventListener('visibilitychange',()=>{
    if(!current)return;
    if(doc.hidden){stop(current);draw([]);}
    else if(!current.request){clearTimeout(current.timer);current.timer=null;void poll(current);}
  });
  return {sync,clear};
}
