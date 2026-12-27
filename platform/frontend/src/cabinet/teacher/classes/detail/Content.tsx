import {TeacherHomeworkAttachment} from '../../homework/TeacherHomeworkAttachment';
import {TasSelect} from '../../../shared/TasSelect';
import {useState} from 'react';
import type {ReactNode} from 'react';
import type {NativeAssignmentView,NativeGradeReceipt,NativeTaskView,TeacherClassMaterialView,TeacherClassTopicView,TeacherMaterialView,TeacherTopicMaterialView,TeacherTopicTaskView} from '../../../../../../contracts/teacher-read.generated';
import type {ClassCard,ClassTarget} from '../types.js';
import {Sheet} from '../Sheet.js';
import type {ClassDetailTransport,DetailNavigation} from './contract.js';
import {formValue,moscowLabel,owns,validLink} from './contract.js';
import {DetailPanel,refresh,useWrite} from './shared.js';
import type {FormControl} from './shared.js';

type Link=Pick<TeacherClassMaterialView,'id'|'materialId'|'title'|'fileId'|'fileName'|'url'>;
type Refresh=(keys:readonly string[])=>void|Promise<void>;
function MaterialAction({item,download}:{item:Link;download?:DetailNavigation['download']}){
 const writer=useWrite();
 const url=validLink(item.url);
 if(item.fileId&&download)return <><button type="button" disabled={writer.busy} onClick={()=>void writer.run(
  ()=>download(item.fileId!,item.fileName??item.title),()=>{})}>{writer.busy?'Скачиваем…':'Скачать'}</button>
  {writer.error?<span role="alert">{writer.error}</span>:null}</>;
 if(item.fileId)return <span>Файл</span>;
 return url?<a className="tcd-link tcLi" href={url} target="_blank" rel="noopener noreferrer">Открыть ↗</a>:<span>Ссылка недоступна</span>;
}
function MaterialList({rows,download}:{rows:readonly Link[];download?:DetailNavigation['download']}){
 return rows.length?<ul className="tcd-list tcL">{rows.map(item=><li key={item.id}>
  <div><strong>{item.title}</strong>{item.fileName?<span>{item.fileName}</span>:null}</div><MaterialAction item={item} download={download}/>
 </li>)}</ul>:<p>Материалов пока нет.</p>;
}

export function ClassMaterials({item,links,library,writable,transport,download,onRefresh,form}:
 {item:ClassCard;links:readonly TeacherClassMaterialView[];library:readonly TeacherMaterialView[];writable:boolean;transport?:ClassDetailTransport;
  download?:DetailNavigation['download'];onRefresh?:Refresh;form:FormControl}){
 const target=item.target!, [add,setAdd]=useState<'link'|'material'|null>(null),[newLinks,setLinks]=useState<ReadonlyMap<string,TeacherClassMaterialView>>(()=>new Map());
 const [note,setNote]=useState('');
 const writer=useWrite(form.busy), allowed=writable&&!item.archived&&!!transport;
 const merged=new Map([...links.filter(x=>owns(target,x)),...newLinks.values()].map(x=>[x.id,x]));
 const attachedIds=new Set([...merged.values()].map(x=>x.materialId));
 const choices=library.filter(x=>x.canReuse!==false&&!attachedIds.has(x.id));
 const close=()=>{if(form.discard()){setAdd(null);writer.setError('');}};
 return <DetailPanel title="Материалы класса" action={allowed?<div className="tcd-row tcRw">
  <button type="button" onClick={()=>setAdd('material')}>Из библиотеки</button><button type="button" className="tas-class-primary tcB" onClick={()=>setAdd('link')}>Добавить ссылку</button>
 </div>:null}>
  <p>Материалы, прикреплённые именно к этому классу.</p>
  {note?<p role="status">{note}</p>:null}
  <MaterialList rows={[...merged.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))} download={download}/>
  {add&&allowed?<Sheet title={add==='link'?'Добавить ссылку':'Прикрепить из библиотеки'} onClose={close} busy={writer.busy}>
   {add==='material'&&!choices.length?<p>Нет доступных материалов для прикрепления.</p>:null}
   <form className="tas-class-detail-form tcF" onChange={()=>form.dirty(true)} onSubmit={event=>{
    event.preventDefault();
    const d=new FormData(event.currentTarget);
    const title=formValue(d,'title'), rawUrl=formValue(d,'url'), materialId=formValue(d,'materialId');
    if(add==='link'&&(!title||title.length>250||rawUrl.length>2048||!validLink(rawUrl))||add==='material'&&!choices.some(x=>x.id===materialId)){
     writer.setError('Проверьте название, HTTPS-ссылку или выбранный материал.');return;
    }
    const base={classId:target.id,classKind:target.kind};
    void writer.run(()=>transport!.mutation<TeacherClassMaterialView>('classMaterial:'+target.id,'class-materials',
      ()=>add==='link'?{...base,title,url:rawUrl}:{...base,materialId}),result=>{
      if(!owns(target,result))throw new Error('Сервер вернул привязку другого класса.');
      setLinks(current=>new Map(current).set(result.id,result));setAdd(null);setNote('Материал прикреплён.');
      form.dirty(false);refresh(['classMaterialLinks','materials','libraryCatalog'],onRefresh);
    });
   }}>
    <fieldset disabled={writer.busy}>
      {add==='link'?<><label>Название<input name="title" autoFocus maxLength={250} required/></label>
        <label>HTTPS-ссылка<input name="url" type="url" maxLength={2048} required/></label></>
      :<label>Материал<TasSelect name="materialId" defaultValue="" autoFocus required><option value="">Выберите материал</option>
       {choices.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</TasSelect></label>}
      {writer.error?<p role="alert">{writer.error}</p>:null}
      <div className="tcd-row tcRw"><button type="button" onClick={close}>Отмена</button>
        <button type="submit" className="tas-class-primary tcB" disabled={add==='material'&&!choices.length}>Прикрепить</button>
      </div>
    </fieldset>
   </form>
  </Sheet>:null}
 </DetailPanel>;
}

type TopicForm={type:'create'}|{type:'material'|'task';topicId:string};
const rank=(x:TeacherClassTopicView)=>[x.sortOrder,Date.parse(x.createdAt)] as const;
const orderTopics=(a:TeacherClassTopicView,b:TeacherClassTopicView)=>rank(a)[0]-rank(b)[0]||rank(a)[1]-rank(b)[1]||a.id.localeCompare(b.id);
export function ClassCurriculum({item,topics,materials,tasks,library,templates,allowedPrograms,writable,transport,navigation,onRefresh,form}:
 {item:ClassCard;topics:readonly TeacherClassTopicView[];materials:readonly TeacherTopicMaterialView[];tasks:readonly TeacherTopicTaskView[];
  library:readonly TeacherMaterialView[];templates:readonly NativeTaskView[];allowedPrograms:ReadonlySet<string>;writable:boolean;transport?:ClassDetailTransport;
  navigation:DetailNavigation;onRefresh?:Refresh;form:FormControl}){
 const target=item.target!, allowed=writable&&!item.archived&&!!transport;
 const [status,setStatus]=useState<'all'|'active'|'complete'>('all');
 const [draft,setDraft]=useState<TopicForm|null>(null),[created,setCreated]=useState<ReadonlyMap<string,TeacherClassTopicView>>(()=>new Map());
 const [chosen,setChosen]=useState(''),[note,setNote]=useState(''),[order,setOrder]=useState<readonly string[]|null>(null);
 const [newMaterials,setMaterials]=useState<readonly TeacherTopicMaterialView[]>([]),[newTasks,setTasks]=useState<readonly TeacherTopicTaskView[]>([]);
 const writer=useWrite(form.busy);
 const map=new Map(topics.filter(x=>owns(target,x)).map(x=>[x.id,x]));
 for(const [id,value] of created)if(!map.has(id)||map.get(id)!.completionRevision<value.completionRevision)map.set(id,value);
 const all=[...map.values()].sort((a,b)=>order&&order.includes(a.id)&&order.includes(b.id)?order.indexOf(a.id)-order.indexOf(b.id):orderTopics(a,b));
 const filtered=all.filter(x=>status==='all'||(status==='complete'?x.completedAt:!x.completedAt));
 const selected=map.get(chosen);
 const selectedMaterials=[...new Map([...materials,...newMaterials].filter(x=>x.topicId===selected?.id).map(x=>[x.id,x])).values()];
 const selectedTasks=[...new Map([...tasks,...newTasks].filter(x=>x.topicId===selected?.id).map(x=>[x.id,x])).values()];
 const availableFiles=library.filter(x=>x.canReuse!==false&&!selectedMaterials.some(link=>link.materialId===x.id));
 const availableTasks=templates.filter(x=>allowedPrograms.has(x.programId)&&!selectedTasks.some(link=>link.taskId===x.id));
 const saved=(value:TeacherClassTopicView)=>{
   if(!owns(target,value))throw new Error('Получена тема другого класса.');
   setCreated(current=>new Map(current).set(value.id,value));setChosen(value.id);refresh(['classTopics'],onRefresh);
 };
 const close=()=>{if(form.discard())setDraft(null);};
 function shift(topic:TeacherClassTopicView,dir:'up'|'down') {
   const expectedOrder=all.map(x=>x.id), from=expectedOrder.indexOf(topic.id), to=dir==='up'?from-1:from+1;
   if(from<0||to<0||to>=all.length)return;
   void writer.run(()=>transport!.api<TeacherClassTopicView>('teacher/class-topics/move',{method:'POST',
    body:{topicId:topic.id,direction:dir,expectedOrder}}),result=>{
      saved(result);
      const next=[...expectedOrder];[next[from],next[to]]=[next[to],next[from]];setOrder(next);setNote('Порядок обновлён.');
   });
 }
 return <DetailPanel title="Программа класса" action={allowed?<button type="button" className="tas-class-primary tcB" onClick={()=>setDraft({type:'create'})}>+ Добавить тему</button>:null}>
  <div className="tcd-row tcRw"><label>Темы<TasSelect value={status} onChange={e=>setStatus(e.currentTarget.value as typeof status)}>
    <option value="all">Все темы</option><option value="active">В работе</option><option value="complete">Завершённые</option>
  </TasSelect></label></div>
  {note?<p role="status">{note}</p>:null}
  {writer.error&&!draft?<p role="alert">{writer.error}</p>:null}
  {filtered.length?<ul className="tcd-list tcL">{filtered.map(topic=><li key={topic.id}><div>
    <strong>{topic.title}</strong><span>{topic.completedAt?'Завершена':'В работе'}</span>
   </div><button type="button" aria-expanded={chosen===topic.id} onClick={()=>setChosen(x=>x===topic.id?'':topic.id)}>Открыть</button></li>)}</ul>
  :<p>Тем по выбранному фильтру пока нет.</p>}
  {selected?<section className="tcd-topic tcG" aria-label="Выбранная тема">
   <h3>{selected.title}</h3>{selected.plan?<p className="tcd-long tcLg">{selected.plan}</p>:null}
   {allowed?<div className="tcd-row tcRw">
    <button type="button" disabled={writer.busy} onClick={()=>void writer.run(
     ()=>transport!.api<TeacherClassTopicView>('teacher/class-topics/completion',{method:'POST',body:{topicId:selected.id,completed:!selected.completedAt,expectedRevision:selected.completionRevision}}),
     value=>{saved(value);setNote(value.completedAt?'Тема завершена.':'Тема снова в работе.');})}>{selected.completedAt?'Вернуть в работу':'Завершить тему'}</button>
    <button type="button" disabled={writer.busy||all[0]?.id===selected.id} onClick={()=>shift(selected,'up')}>Выше</button>
    <button type="button" disabled={writer.busy||all.at(-1)?.id===selected.id} onClick={()=>shift(selected,'down')}>Ниже</button>
    {navigation.bindTopicLesson?<button type="button" onClick={()=>navigation.bindTopicLesson?.(target,selected.id)}>К занятию ↗</button>:null}
   </div>:null}
   <h4>Материалы темы</h4>
   <MaterialList rows={selectedMaterials} download={navigation.download}/>
   {allowed?<button type="button" onClick={()=>setDraft({type:'material',topicId:selected.id})}>Добавить материал</button>:null}
   <h4>Шаблоны заданий</h4>
   {selectedTasks.length?<ul className="tcd-list tcL">{selectedTasks.map(x=><li key={x.id}><strong>{x.title}</strong>
    {!item.archived&&navigation.assign?<button type="button" onClick={()=>navigation.assign?.(target,x.taskId)}>Назначить ↗</button>:null}
   </li>)}</ul>:<p>Шаблонов пока нет.</p>}
   {allowed?<button type="button" onClick={()=>setDraft({type:'task',topicId:selected.id})}>Добавить шаблон</button>:null}
  </section>:null}
  {draft&&allowed?<Sheet title={draft.type==='create'?'Новая тема':draft.type==='material'?'Материал темы':'Шаблон задания'} onClose={close} busy={writer.busy}>
   <form className="tas-class-detail-form tcF" onChange={()=>form.dirty(true)} onSubmit={e=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget), title=formValue(data,'title'), plan=formValue(data,'plan'), id=formValue(data,'id');
    if(draft.type==='create'){
     if(!title||title.length>200||plan.length>2000){writer.setError('Проверьте название и план темы.');return;}
     void writer.run(()=>transport!.mutation<TeacherClassTopicView>('classTopic:'+target.id,'class-topics',()=>({classId:target.id,classKind:target.kind,title,plan:plan||null})),value=>{
      saved(value);setDraft(null);form.dirty(false);setNote('Тема добавлена.');
     });return;
    }
    const topicId=draft.topicId;
    if(!map.has(topicId))return;
    if(draft.type==='material'&&availableFiles.some(x=>x.id===id)){
     void writer.run(()=>transport!.mutation<TeacherTopicMaterialView>('topicMaterial:'+topicId,'topic-materials',()=>({topicId,materialId:id})),value=>{
      if(value.topicId!==topicId)throw new Error('Получен материал другой темы.');
      setMaterials(old=>[...old,value]);setDraft(null);form.dirty(false);refresh(['topicMaterialLinks'],onRefresh);
     });
    }else if(draft.type==='task'&&availableTasks.some(x=>x.id===id)){
     void writer.run(()=>transport!.mutation<TeacherTopicTaskView>('topicTask:'+topicId,'topic-tasks',()=>({topicId,taskId:id})),value=>{
      if(value.topicId!==topicId)throw new Error('Получено задание другой темы.');
      setTasks(old=>[...old,value]);setDraft(null);form.dirty(false);refresh(['topicTaskLinks'],onRefresh);
     });
    }else writer.setError('Выберите доступный материал или шаблон.');
   }}>
    <fieldset disabled={writer.busy}>
     {draft.type==='create'?<><label>Название<input name="title" maxLength={200} autoFocus required/></label>
      <label>План<textarea name="plan" maxLength={2000} rows={4}/></label></>:<label>{draft.type==='material'?'Материал':'Шаблон'}<TasSelect name="id" autoFocus defaultValue="" required>
      <option value="">Выберите из списка</option>{(draft.type==='material'?availableFiles:availableTasks).map(x=><option key={x.id} value={x.id}>{x.title}</option>)}
     </TasSelect></label>}
     {writer.error?<p role="alert">{writer.error}</p>:null}
     <button className="tas-class-primary tcB" type="submit">Сохранить</button>
    </fieldset>
   </form>
  </Sheet>:null}
 </DetailPanel>;
}

export function ClassHomework({target,rows,names,writable,navigation,reload,transport,form}:{
 target:ClassTarget;rows:readonly NativeAssignmentView[];names:ReadonlyMap<string,string>;writable:boolean;navigation:DetailNavigation;reload:()=>void;
 transport?:ClassDetailTransport;form:FormControl;
}){
 const [limit,setLimit]=useState(12), [selection,setSelection]=useState<string|null>(null),[notes,setNotes]=useState('');
 const [grades,setGrades]=useState<ReadonlyMap<string,NativeGradeReceipt>>(()=>new Map()),writer=useWrite(form.busy);
 const shown=rows.map(row=>{
  const grade=grades.get(row.id);
  return grade&&row.scorePercent===null?{...row,scorePercent:grade.scorePercent,teacherFeedback:grade.teacherFeedback,gradedAt:grade.gradedAt}:row;
 });
 const detail=shown.find(row=>row.id===selection);
 const structured=(row:NativeAssignmentView)=>Boolean((row as NativeAssignmentView&{structured?:boolean}).structured);
 const close=()=>{if(form.discard()){setSelection(null);writer.setError('');}};

 const rendered:ReactNode=navigation.renderScopedHomework?.({target,rows,refresh:reload,writable});
 if(rendered!=null)return <>{rendered}</>;
 return <DetailPanel title="Домашние задания класса" action={writable&&navigation.assign?
  <button className="tas-class-primary tcB" type="button" onClick={()=>navigation.assign?.(target)}>Назначить ДЗ ↗</button>:null}>
   {notes?<p role="status">{notes}</p>:null}
   {shown.length?<ul className="tcd-list tcL">{[...shown].sort((a,b)=>Date.parse(b.assignedAt)-Date.parse(a.assignedAt)).slice(0,limit).map(x=>{
    const status=x.scorePercent!==null?'Проверено':x.submittedAt?'На проверке':Date.parse(x.deadlineAt)<Date.now()?'Просрочено':'Ожидает сдачи';
    return <li key={x.id}><div><strong>{x.title}</strong><span>{names.get(x.membershipId)??'Ученик'} · {status}{x.scorePercent!==null?' · '+x.scorePercent+'%':''}</span></div>
    <button type="button" onClick={()=>{if(structured(x)&&navigation.openHomework&&(navigation.canOpenHomework?.(x)??true)){if(form.discard())navigation.openHomework(target,x);}else{writer.setError('');setSelection(x.id);}}}>Открыть</button></li>;
   })}</ul>:<p>В этом классе пока нет назначенных ДЗ.</p>}
   {rows.length>limit?<button type="button" onClick={()=>setLimit(n=>n+12)}>Показать ещё</button>:null}
   {detail?<Sheet title={detail.title} busy={writer.busy} onClose={close}>
    <p>Дедлайн: {moscowLabel(detail.deadlineAt)}</p><h3>Условие</h3><p className="tcd-long tcLg">{detail.prompt}</p>
    {detail.submittedAt?<><h3>Ответ ученика</h3><p className="tcd-long tcLg">{detail.answer||'Текст ответа не добавлен.'}</p>{transport?.homeworkAttachments&&<TeacherHomeworkAttachment key={detail.id} assignmentId={detail.id} transport={transport.homeworkAttachments}/>}</>:null}
    {detail.scorePercent!==null?<p>Результат: <strong>{detail.scorePercent}%</strong></p>:null}
    {detail.teacherFeedback?<p className="tcd-long tcLg">{detail.teacherFeedback}</p>:null}
    {writable&&transport&&!structured(detail)&&detail.submittedAt&&detail.scorePercent===null?<form className="tas-class-detail-form tcF" onChange={()=>form.dirty(true)}
     onSubmit={event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget), raw=formValue(data,'score'),feedback=formValue(data,'feedback');
      if(!/^(?:0|[1-9][0-9]?|100)$/.test(raw)||feedback.length>2000){writer.setError('Проверьте целый балл от 0 до 100 и комментарий до 2000 символов.');return;}
      if(!owns(target,detail) || !detail.submittedAt || detail.scorePercent!==null)return;
      void writer.run(()=>transport.mutation<NativeGradeReceipt>('nativeGrade:'+detail.id,'homework/native/grades',
       ()=>({assignmentId:detail.id,scorePercent:Number(raw),feedback:feedback||null})),receipt=>{
        if(receipt.id!==detail.id||receipt.scorePercent!==Number(raw))throw new Error('Сервер не подтвердил оценку этой работы.');
        setGrades(current=>new Map(current).set(detail.id,receipt));form.dirty(false);setNotes('Оценка сохранена.');setSelection(null);reload();
       });
     }}><fieldset disabled={writer.busy}>
      <label>Оценка, %<input name="score" type="number" min={0} max={100} step={1} required/></label>
      <label>Комментарий<textarea name="feedback" rows={3} maxLength={2000}/></label>
      {writer.error?<p role="alert">{writer.error}</p>:null}
      <button type="submit" className="tas-class-primary tcB">Оценить ответ</button>
     </fieldset></form>:null}
    {navigation.openHomework&&(navigation.canOpenHomework?.(detail)??true)?<button type="button" onClick={()=>{if(form.discard())navigation.openHomework?.(target,detail);}}>Перейти к работе ↗</button>:null}
   </Sheet>:null}
 </DetailPanel>;
}
