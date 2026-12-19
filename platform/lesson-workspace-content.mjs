// The caller loads only lesson-scoped, preauthorized data. This component
// never creates a room, starts media, or navigates the containing cabinet.
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isId=value=>typeof value==='string'&&guid.test(value)&&value!=='00000000-0000-0000-0000-000000000000';
const normalize=value=>value.trim().toLowerCase();
function https(value){
  if(typeof value!=='string'||value.length>2048)return null;
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}
  catch{return null;}
}
function message(error,fallback){return typeof error?.publicMessage==='string'?error.publicMessage:fallback;}

export function createLessonWorkspaceContent({doc=document,load,download,submit,manage}) {
  const format=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
  const el=(tag,copy)=>{
    const node=doc.createElement(tag);if(copy!==undefined)node.textContent=copy;return node;
  };
  function action(copy,handler,className='secondary'){
    const button=el('button',copy);button.type='button';button.className=className;button.addEventListener('click',handler);return button;
  }
  return (lessonId,host,requestClose)=>{
    if(!isId(lessonId))return null;
    const id=normalize(lessonId), abort=new AbortController();
    const panels=new Map(),drafts=new Map();
    const labels={materials:'Материалы',tasks:'Задания'};
    let selected=null,ready=false,loading=false,submitting=0;
    for(const [kind,label] of Object.entries(labels)){
      const section=el('section');section.dataset.lessonContentPanel=kind;section.setAttribute('aria-label',label);
      const heading=el('h2',label),status=el('p'),rows=el('div');status.setAttribute('role','status');
      const update=action('Обновить',()=>void refresh(true));update.hidden=true;
      section.append(heading,update,status,rows);section.hidden=true;host.append(section);panels.set(kind,{section,status,rows,update});
    }
    function renderMaterials(rows){
      const target=panels.get('materials').rows;
      for(const row of rows.slice(0,100)){
        if(typeof row?.title!=='string')continue;
        const isFile=typeof download==='function'&&isId(row.fileId),link=typeof manage==='function'?https(row.url):null;
        if(!isFile&&!link)continue;
        const card=el('article');card.className='tas-workspace-content-row';card.dataset.lessonMaterial='';
        card.append(el('strong',row.title.slice(0,250)));
        if(isFile){
          const status=el('p');status.setAttribute('role','status');
          const get=action('Скачать',async()=>{
            if(get.disabled||abort.signal.aborted)return;
            get.disabled=true;status.textContent='';
            try{await download(id,{fileId:normalize(row.fileId),fileName:String(row.fileName||'Файл').slice(0,180)});}
            catch(error){if(!abort.signal.aborted)status.textContent=message(error,'Не удалось скачать. Попробуйте ещё раз.');}
            finally{get.disabled=false;}
          });
          card.append(get,status);
        }else{
          const open=el('a','Открыть материал');open.href=link;open.target='_blank';open.rel='noopener noreferrer';card.append(open);
        }
        target.append(card);
      }
      if(!target.children.length)target.append(el('p','К этому занятию пока нет материалов.'));
    }
    function renderTasks(rows){
      const target=panels.get('tasks').rows;
      for(const row of rows.slice(0,100)){
        if(!isId(row?.id)||typeof row.title!=='string')continue;
        const card=el('article');card.dataset.lessonWorkspaceAssignment=normalize(row.id);card.className='tas-workspace-content-row';
        card.append(el('strong',row.title.slice(0,250)));
        if(typeof row.recipient==='string'&&row.recipient)card.append(el('span',row.recipient.slice(0,200)));
        const due=new Date(row.deadlineAt);
        if(Number.isFinite(due.getTime()))card.append(el('span','Срок: '+format.format(due)));
        const state=el('p',row.graded?'Проверено':row.submitted?'Сдано':Number.isFinite(due.getTime())&&due.getTime()<Date.now()?'Срок прошёл':'Ожидает сдачи');
        state.setAttribute('role','status');card.append(state);
        if(typeof submit==='function'&&!row.submitted&&!row.graded){
          const details=el('details'),summary=el('summary','Открыть задание'),prompt=el('p',String(row.prompt??'').slice(0,10000));
          const form=el('form'),label=el('label','Ваш ответ'),answer=el('textarea'),send=el('button','Отправить ответ'),notice=el('p');
          prompt.className='tas-workspace-task-prompt';answer.name='answer';answer.required=true;answer.maxLength=10000;
          const assignment=normalize(row.id);
          answer.value=drafts.get(assignment)??'';
          answer.addEventListener('input',()=>drafts.set(assignment,answer.value));
          notice.setAttribute('role','status');send.type='submit';label.append(answer);form.append(label,send,notice);
          details.open=answer.value.length>0;
          details.append(summary,prompt,form);card.append(details);
          form.addEventListener('submit',async event=>{
            event.preventDefault();
            const value=answer.value.trim();
            if(send.disabled||abort.signal.aborted||!value)return;
            send.disabled=true;answer.readOnly=true;submitting++;notice.textContent='Отправляем ответ…';
            for(const {update} of panels.values())update.disabled=true;
            try{
              await submit(id,assignment,value);
              if(!abort.signal.aborted){
                const restoreFocus=form.contains(doc.activeElement);
                drafts.delete(assignment);state.textContent='Сдано';form.remove();summary.textContent='Условие задания';
                if(restoreFocus)summary.focus();
              }
            }catch(error){if(!abort.signal.aborted)notice.textContent=message(error,'Не удалось подтвердить отправку. Попробуйте ещё раз.');}
            finally{
              send.disabled=false;answer.readOnly=false;submitting--;
              if(!submitting&&!abort.signal.aborted)for(const {update} of panels.values())update.disabled=false;
            }
          });
        }
        target.append(card);
      }
      if(!target.children.length)target.append(el('p','К этому занятию пока нет заданий.'));
    }
    async function refresh(force=false){
      if(loading||submitting||ready&&!force||abort.signal.aborted)return;
      loading=true;ready=false;
      for(const {status,rows,update} of panels.values()){
        status.textContent='Загружаем данные занятия…';update.hidden=true;rows.replaceChildren();
      }
      try{
        const model=await load(id,abort.signal,force);
        if(abort.signal.aborted)return;
        if(!isId(model?.lessonId)||normalize(model.lessonId)!==id||
          !Array.isArray(model.materials)||!Array.isArray(model.assignments))throw new Error();
        renderMaterials(model.materials);renderTasks(model.assignments);
        for(const [kind,{rows,status,update}] of panels){
          status.textContent='';update.hidden=false;
          if(typeof manage==='function')rows.append(action('Управлять в карточке занятия',()=>{
            if(abort.signal.aborted)return;
            try{manage(id,kind,requestClose);}
            catch(error){status.textContent=message(error,'Карточка занятия больше недоступна.');}
          }));
        }
        ready=true;
      }catch(error){
        if(!abort.signal.aborted)for(const {status,rows} of panels.values()){
          status.textContent=message(error,'Не удалось загрузить данные этого занятия.');
          rows.replaceChildren(action('Повторить',()=>void refresh(true)));
        }
      }finally{loading=false;}
    }
    return {
      select(kind){
        if(abort.signal.aborted||selected===kind)return;
        selected=kind;
        for(const [name,{section}] of panels)section.hidden=name!==kind;
        if(panels.has(kind))void refresh();
      },
      dispose(){abort.abort();host.replaceChildren();}
    };
  };
}
