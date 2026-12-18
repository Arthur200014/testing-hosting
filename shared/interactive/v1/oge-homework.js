import {rich,diagram} from './oge-homework-math.js';
import {createGeometryReference} from './oge-reference.js';
import {createOgeHomeworkSession,createOgeHomeworkLoginMemory,isRejectedOgeHomeworkLogin} from './oge-homework-session.js?rev=assigned-1';

const el=(tag,label,cls)=>{const node=document.createElement(tag);if(label!=null)node.textContent=label;if(cls)node.className=cls;return node;};
const named=(tag,id,label,cls)=>{const node=el(tag,label,cls);node.id=id;return node;};
const btn=(id,label,primary=false)=>named('button',id,label,primary?'homework-primary':null);
const format=(tag,value,cls)=>{const node=el(tag,null,cls);rich(node,value);return node;};
const status=(node,message,tone='')=>{node.textContent=message;node.dataset.tone=tone;};
const safeGet=(key)=>{try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}};
const safeSet=(key,value)=>{try{sessionStorage.setItem(key,JSON.stringify(value));}catch{/* Draft is kept in memory. */}};
const readPositive=(s)=>/^\d+$/.test(s)?Number(s):NaN;
const hasMatch=t=>Array.isArray(t.matchLabels)&&t.matchLabels.length&&Array.isArray(t.matchOptions);
const normalize=(value)=>String(value??'').trim().replaceAll('−','-').replaceAll(',','.');
function ratio(value){
 const s=normalize(value);
 if(s.length>36)return null;
 const frac=s.match(/^([+-]?\d+)\s*\/\s*(\d+)$/);
 if(frac){const q=BigInt(frac[2]);return q?[BigInt(frac[1]),q]:null;}
 const dec=s.match(/^([+-]?)(\d*)(?:\.(\d+))?$/);
 if(!dec||!(dec[2]||dec[3]))return null;
 const digits=dec[3]||'',valueInt=BigInt((dec[2]||'0')+digits);
 return [dec[1]==='-'?-valueInt:valueInt,10n**BigInt(digits.length)];
}
const claimKey=value=>{
 const s=String(value??'').trim().replace(/[\s,;]/g,'');
 return /^[1-3]{1,3}$/.test(s)&&new Set(s).size===s.length?[...s].sort().join(''):'';
};
export function gradeHomeworkAnswer(task,value,number){
 let valid=false,isMatch=hasMatch(task);
 if(isMatch){
  valid=Array.isArray(value)&&value.length===task.matchLabels.length&&value.every(v=>task.matchOptions.map(String).includes(v));
  return {valid,correct:valid&&task.answers.some(a=>String(a)===value.join(''))};
 }
 if(number===19){
  const key=claimKey(value);return {valid:!!key,correct:!!key&&task.answers.some(a=>claimKey(a)===key)};
 }
 if(task.choices?.length){
  const v=String(value??'');
  valid=task.choices.map((_,i)=>String(task.choiceValues?.[i]??i+1)).includes(v);
  return {valid,correct:valid&&task.answers.some(a=>String(a)===v)};
 }
 const x=ratio(value);
 return {valid:!!x,correct:!!x&&task.answers.some(a=>{const y=ratio(a);return !!y&&x[0]*y[1]===y[0]*x[1];})};
}
const answered=value=>Array.isArray(value)?value.some(Boolean):Boolean(value);

export function assessHomeworkAnswers(tasks,values,number){
 const checks=tasks.map((task,i)=>gradeHomeworkAnswer(task,values[i],task.examNumber??number));
 const correctCount=checks.filter(check=>check.correct).length,totalCount=checks.length;
 // An incomplete matching item is a skipped task, not invalid input. A
 // malformed nonempty number still lets the learner correct its format.
 const malformed=checks.findIndex((check,i)=>!Array.isArray(values[i])&&answered(values[i])&&!check.valid);
 return {checks,correctCount,totalCount,malformed,hasAnswer:values.some(answered),
  scorePercent:totalCount?Math.round(100*correctCount/totalCount):0};
}

export function restoreHomeworkDraft(draft,taskIds,previousTaskIds=[]){
 if(draft?.version===2&&draft.values&&typeof draft.values==='object'&&!Array.isArray(draft.values)){
  return taskIds.map(id=>Object.hasOwn(draft.values,id)?draft.values[id]:undefined);
 }
 if(draft?.version!==1||!Array.isArray(draft.answers))return [];
 const source=draft.answers.length===previousTaskIds.length?previousTaskIds:taskIds;
 if(source.length!==draft.answers.length)return [];
 const values=new Map(source.map((id,i)=>[id,draft.answers[i]]));
 return taskIds.map(id=>values.get(id));
}

function referenceButton(){
 const trigger=document.getElementById('homeworkReference');
 if(!trigger)return;
 const dialog=el('dialog',null,'oge-reference');
 dialog.setAttribute('aria-label','Справочные материалы ОГЭ');
 const view=el('div',null,'oge-guide homework-reference-view');view.append(dialog);document.body.append(view);
 let controller;
 trigger.addEventListener('click',()=>{
  if(dialog.open)return;
  dialog.showModal();
  controller=createGeometryReference({host:dialog,onClose:()=>dialog.close()});
 });
 dialog.addEventListener('close',()=>{
  controller?.destroy();
  controller=null;
  trigger.focus({preventScroll:true});
 });
}

function renderTable(rows){
 if(!rows?.length)return null;
 const wrap=el('div',null,'homework-table'),table=el('table');wrap.tabIndex=0;
 wrap.setAttribute('role','region');wrap.setAttribute('aria-label','Таблица из условия');
 for(const [i,row] of rows.entries()){
  const tr=el('tr');
  for(const col of row){const cell=format(i?'td':'th',col);if(!i)cell.scope='col';tr.append(cell);}
  table.append(tr);
 }
 wrap.append(table);return wrap;
}
function renderFigure(source,key){
 const picture=diagram(source,key);
 if(!picture)return null;
 const fig=el('figure',null,'homework-figure'),button=el('button','Увеличить чертёж');
 button.type='button';
 fig.append(picture,button);
 button.onclick=()=>{
  const dialog=el('dialog',null,'homework-zoom');
  dialog.setAttribute('aria-label','Увеличенный чертёж');
  const controls=el('div',null,'homework-zoom-controls'),close=el('button','Закрыть'),area=el('div',null,'homework-zoom-area');
  close.type='button';close.onclick=()=>dialog.close();
  area.tabIndex=0;area.setAttribute('role','region');area.setAttribute('aria-label','Чертёж с прокруткой');
  area.append(diagram(source,key+'-zoom'));
  controls.append(close);dialog.append(controls,area);document.body.append(dialog);
  dialog.addEventListener('close',()=>{dialog.remove();button.focus();},{once:true});
  dialog.showModal();close.focus();
 };
 return fig;
}
function renderContext(context,key,caption='Общее условие'){
 const details=el('details',null,'homework-context'), body=el('div');
 details.open=true;details.append(el('summary',caption));
 if(context.title)body.append(el('h3',context.title));
 if(context.text)body.append(format('p',context.text));
 const shape=renderFigure(context.svg,'ctx-'+key),table=renderTable(context.table);
 if(shape)body.append(shape);if(table)body.append(table);
 details.append(body);return details;
}
function question(task,index,number,onInput,displayNumber=index+1){
 const card=el('article',null,'homework-question');card.dataset.taskId=task.id;
 card.setAttribute('aria-labelledby','homework-q-'+index);
 const title=named('h3','homework-q-'+index,displayNumber+'. '+(task.prototypeLabel||'Задание'));
 const prompt=format('div',task.statement,'homework-statement');
 card.append(title,prompt);
 const shape=renderFigure(task.svg,'q-'+index),table=renderTable(task.table);
 if(shape)card.append(shape);if(table)card.append(table);
 const fields=[];let read,write;
 if(hasMatch(task)){
  const group=el('fieldset');group.append(el('legend','Установи соответствие по порядку'));
  for(const name of task.matchLabels){
   const label=el('label',null,'homework-match'),select=el('select');select.dataset.answer='';
   const caption=format('span',name);select.setAttribute('aria-label',caption.textContent);
   select.append(new Option('Выбери вариант',''));
   for(const v of task.matchOptions)select.append(new Option(String(v),String(v)));
   label.append(caption,select);group.append(label);fields.push(select);
  }
  read=()=>fields.map(f=>f.value);write=v=>fields.forEach((f,i)=>{f.value=Array.isArray(v)?v[i]??'':'';});card.append(group);
 }else if(task.choices?.length){
  const group=el('fieldset');group.append(el('legend','Выбери один вариант'));
  for(const [i,choice] of task.choices.entries()){
   const label=el('label',null,'homework-choice'),field=el('input');field.type='radio';field.name='homework-answer-'+index;
   field.dataset.answer='';field.value=String(task.choiceValues?.[i]??i+1);
   const answer=el('span'),graph=diagram(task.choiceSvgs?.[i],'q-'+index+'-choice-'+i);
   if(graph){answer.append(format('span',(i+1)+') '+choice),graph);}else rich(answer,(i+1)+') '+choice);
   label.append(field,answer);group.append(label);fields.push(field);
  }
  read=()=>fields.find(f=>f.checked)?.value??'';write=v=>fields.forEach(f=>{f.checked=v===f.value;});card.append(group);
 }else{
  const label=el('label','Ответ','homework-answer'),field=el('input');
  field.type='text';field.maxLength=36;field.autocomplete='off';field.spellcheck=false;field.inputMode='decimal';field.dataset.answer='';
  const hint=el('span',number===19?'Номера верных утверждений, без повторов.':'Число или дробь, например 0,5 или 1/2.');
  label.append(field,hint);card.append(label);fields.push(field);
  read=()=>field.value.trim();write=v=>{field.value=typeof v==='string'?v.slice(0,36):'';};
 }
 for(const field of fields)field.addEventListener('input',onInput);
 return {card,read,write,focus:()=>fields[0].focus(),lock:v=>fields.forEach(f=>{f.disabled=v;}),mark:isCorrect=>{
  const accepted=task.answers.map(v=>{
   if(!hasMatch(task))return v;
   const code=String(v),options=task.matchOptions.map(String);
   const find=(prefix,left)=>!left?(!prefix?[]:null):options.reduce((found,x)=>found||
    (prefix.startsWith(x)?(()=>{const rest=find(prefix.slice(x.length),left-1);return rest&&[x,...rest];})():null),null);
   return find(code,task.matchLabels.length)?.join(' → ')??code;
  });
  card.querySelector('.homework-review')?.remove();
  const review=el('section',null,'homework-review');
  if(typeof isCorrect==='boolean'){
   const label=el('p',isCorrect?'Верно':'Неверно. Ответ: '+accepted.join(' или '),'homework-mark');
   label.dataset.correct=String(isCorrect);review.append(label);
  }
  const solution=el('details',null,'homework-solution');solution.dataset.homeworkSolution='';
  solution.open=isCorrect===false;
  solution.append(el('summary','Разбор задания'));
  const method=el('div',null,'homework-solution-body');
  method.append(format('p',task.solution.rule,'homework-rule'));
  const steps=el('ol',null,'homework-steps');
  for(const step of task.solution.steps)steps.append(format('li',step));
  method.append(steps,el('p','Ответ: '+accepted.join(' или '),'homework-solution-answer'));
  solution.append(method);review.append(solution);card.append(review);
 }};
}
function boot(){
 const data=JSON.parse(document.getElementById('homeworkData').textContent);
 const query=new URLSearchParams(location.search),thematic=data.thematic===true;
 const raw=query.get(thematic?'theme':'form');
 const slot=thematic?(raw==null?1:data.forms.findIndex(form=>form.slug===raw)+1):(raw==null?1:readPositive(raw));
 const selected=data.forms[slot-1], host=document.getElementById('homeworkHost');
 document.getElementById('homeworkParts')?.remove();
 document.getElementById('homeworkGuide')?.remove();
 document.querySelectorAll('.homework-header a[href*="homework"]').forEach(link=>link.remove());
 if(!selected){host.append(el('p','Эта домашняя работа не найдена. Открой ссылку из назначения преподавателя.'));return;}
 referenceButton();
 const map=new Map(data.tasks.map(t=>[t.id,t])),tasks=selected.taskIds.map(id=>map.get(id));
 if(tasks.some(x=>!x))throw Error('Карточки формы не загрузились.');
 const heading=thematic?selected.title:'ДЗ '+slot+'. '+selected.title;
 const title=document.getElementById('homeworkTitle');
 if(title)title.textContent=(thematic?'ОГЭ №1–5 · ':'ОГЭ №'+data.number+' · ')+heading;
 const homeworkName=thematic?'ОГЭ №1–5 · '+heading:'ОГЭ №'+data.number+' · '+heading;
 const homeworkUrl=location.origin+location.pathname+(thematic?'?theme='+selected.slug:'?form='+slot);
 const session=createOgeHomeworkSession({homeworkId:selected.id,number:data.number,
  topicName:thematic?'№1–5 · '+heading:data.title,homeworkName,homeworkUrl});
 const loginMemory=createOgeHomeworkLoginMemory();
 const intro=el('section',null,'homework-panel');intro.append(el('h2','Вход ученика'),
  el('p',tasks.length+' заданий. Войди по личному коду. Разборы откроются после сдачи.'),
  el('p','Для записи в журнал преподаватель должен назначить эту работу.','homework-small'));
 if(thematic)intro.append(el('p','Два комплекта: в каждом одно общее условие и задания №1–5.','homework-small'));
 const login=named('form','loginForm',null,'homework-login-line'),code=named('input','studentCode');
 code.type='password';code.autocomplete='off';code.maxLength=96;code.placeholder='Личный код';code.required=true;
 code.setAttribute('aria-label','Личный код ученика');const go=btn('loginButton','Войти',true);go.type='submit';login.append(code,go);
 const loginStatus=named('p','loginStatus',null,'homework-status');loginStatus.setAttribute('role','status');
 intro.append(login,loginStatus);host.append(intro);
 const flow=el('section');flow.hidden=true;
 const top=el('div',null,'homework-student'),studentName=named('h2','studentName'),change=btn('changeStudent','Выйти');change.type='button';top.append(studentName,change);
 const dashboard=el('div',null,'homework-dashboard');
 const meter=named('progress','homeworkProgress',null,'homework-progress');meter.max=tasks.length;meter.value=0;meter.setAttribute('aria-label','Заданий с ответом');
 const count=named('p','homeworkProgressText');dashboard.append(count,meter);
 const form=named('form','homeworkForm'),taskHost=el('div',null,'homework-tasks');form.noValidate=true;
 const bottom=el('section',null,'homework-bottom'),actions=el('div',null,'homework-actions');
 const send=btn('submitButton','Отправить ответы',true);send.type='submit';actions.append(send);
 const instruction=el('p','Пропущенные задания не засчитываются. Разбор откроется после сдачи.','homework-small');
 const summary=el('section',null,'homework-result');summary.hidden=true;
 const summaryTitle=el('h2','Результат домашней работы');summaryTitle.tabIndex=-1;
 const scoreLine=el('p',null,'homework-result-score');
 const reviewLink=btn('jumpToReview','К разбору решений');reviewLink.type='button';
 reviewLink.addEventListener('click',()=>{
  const first=taskHost.querySelector('.homework-solution summary');first?.focus();first?.scrollIntoView({block:'center'});
 });
 summary.append(summaryTitle,scoreLine,reviewLink);
 const result=named('p','resultStatus',null,'homework-status');result.setAttribute('role','status');
 bottom.append(instruction,actions,result,summary);form.append(taskHost,bottom);flow.append(top,dashboard,form);host.append(flow);
 let widgets=[],verified=null,activeCode='',phase='idle',busy=false,started=0,grade=null,attemptIssue='',assignmentNeeded=false;
 const moscowMonth=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format(new Date());
 const draftKey=()=>JSON.stringify(['oge.homework.draft',selected.id,verified?.id,moscowMonth()]);
 const answers=()=>widgets.map(v=>v.read());
 function progress(){const n=answers().filter(answered).length;meter.value=n;count.textContent='Ответы: '+n+' из '+tasks.length;}
 function remember(){
  if(verified)safeSet(draftKey(),{version:2,started,values:Object.fromEntries(widgets.map((w,i)=>[tasks[i].id,w.read()]))});
 }
 function evaluate(values){
  return {...assessHomeworkAnswers(tasks,values,data.number),durationSeconds:Math.max(1,Math.round((Date.now()-started)/1000))};
 }
 function readyButtons(){
  widgets.forEach(w=>w.lock(phase!=='answering'||busy));
  send.hidden=phase!=='answering'&&phase!=='pending';
  instruction.hidden=phase!=='answering';
  send.textContent=assignmentNeeded?'Отправить после назначения':phase==='pending'?'Повторить отправку':'Отправить ответы';
  send.disabled=busy||Boolean(attemptIssue);change.disabled=busy;
 }
 function renderQuestions(){
  taskHost.replaceChildren();let last=null,caseNumber=0,caseHost=taskHost;
  widgets=tasks.map((task,i)=>{
   const context=task.contextId?data.contexts[task.contextId]:null;
   if(context&&last!==task.contextId){
    if(thematic){
     caseNumber+=1;caseHost=el('section',null,'homework-case');
     const label=named('h2','homework-case-'+caseNumber,'Вариант '+caseNumber+' из '+(tasks.length/5)+' · '+context.title);
     caseHost.setAttribute('aria-labelledby',label.id);caseHost.dataset.practiceCase=task.contextId;
     caseHost.append(label);taskHost.append(caseHost);
    }
    const material=renderContext(context,i);
    material.querySelector('summary').textContent=thematic?'Общее условие к заданиям №1–5':
     'Общее условие к заданию '+(i+1)+(tasks[i+1]?.contextId===task.contextId?' и следующим в комплекте':'');
    caseHost.append(material);
   }
   last=task.contextId;
   const control=question(task,i,task.examNumber??data.number,()=>{progress();remember();},thematic?task.examNumber:i+1);
   if(thematic)control.card.dataset.examNumber=String(task.examNumber);
   caseHost.append(control.card);return control;
  });
  const draft=safeGet(draftKey());
  const cached=restoreHomeworkDraft(draft,selected.taskIds,selected.previousTaskIds);
  started=cached.length&&Number.isFinite(draft.started)&&draft.started>0&&draft.started<=Date.now()?draft.started:Date.now();
  cached.forEach((value,i)=>widgets[i].write(value));
  progress();
 }
 function official(receipt,showReview){
  phase='saved';
  const score=receipt.scorePercent;
  const prior=receipt.outcome==='previous';
  const label=prior?'Эта работа уже сдана: журнал подтверждает наличие записи.':'Результат записан в журнал.';
  status(result,label,'success');
  scoreLine.textContent=Number.isFinite(score)?'Итог: '+score+'%':'';
  if(showReview&&grade?.checks)scoreLine.textContent+=(scoreLine.textContent?' · ':'')+grade.correctCount+' из '+grade.totalCount+' верно';
  scoreLine.hidden=!scoreLine.textContent;
  widgets.forEach((w,i)=>w.mark(showReview?grade?.checks?.[i]?.correct:undefined));
  summary.hidden=false;
  readyButtons();
  if(showReview)summaryTitle.focus();
 }
 async function signIn(rawCode,{automatic=false}={}){
  if(busy)return;
  const candidate=String(rawCode).trim().toUpperCase();
  busy=true;go.disabled=true;assignmentNeeded=false;
  status(loginStatus,automatic?'Проверяем сохранённый вход…':'Проверяем код ученика…');
  try{
   verified=await session.authenticate(candidate);
   if(automatic&&loginMemory.saved()!==candidate)throw Error('Сохранённый вход изменился. Войди по личному коду.');
   loginMemory.remember(candidate);activeCode=candidate;
   code.value='';studentName.textContent=verified.name;
   intro.hidden=true;flow.hidden=false;phase='answering';renderQuestions();
   let pending;
   try{pending=session.pending();}catch(err){attemptIssue=err.message;}
   readyButtons();
   if(pending){
    grade={...evaluate(answers()),...pending};phase='pending';
    if(pending.totalCount!==tasks.length){
     grade.checks=null;
     status(result,'В браузере сохранена прежняя попытка на '+pending.totalCount+' заданий. Повтор отправит тот же итог без пересчёта.');
    }else status(result,'Предыдущая отправка ещё не подтверждена. Повтори отправку: черновик не изменится.');
   }else{
    status(result,attemptIssue,attemptIssue?'bad':'');
    try{const receipt=await session.check();if(receipt.submitted)official({...receipt,outcome:'previous'},false);}catch{
     if(!attemptIssue)status(result,'Не удалось проверить прошлую сдачу. Перед отправкой проверим снова.');
    }
   }
   studentName.tabIndex=-1;studentName.focus();
  }catch(err){
   verified=null;activeCode='';session.reset();intro.hidden=false;flow.hidden=true;phase='idle';
   if(isRejectedOgeHomeworkLogin(err))loginMemory.discardRejected(candidate);
   status(loginStatus,err?.message||'Код не подтверждён. Попробуй ещё раз.','bad');
  }finally{busy=false;go.disabled=false;readyButtons();}
 }
 login.addEventListener('submit',e=>{e.preventDefault();void signIn(code.value);});
 change.addEventListener('click',()=>{
  if(busy)return;
  loginMemory.forgetVerified(activeCode);activeCode='';attemptIssue='';
  session.reset();verified=null;
  taskHost.replaceChildren();widgets=[];grade=null;phase='idle';
  flow.hidden=true;intro.hidden=false;summary.hidden=true;status(loginStatus,'');status(result,'');code.focus();
 });
 form.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.target.matches('input:not([type="radio"]):not([type="checkbox"])'))e.preventDefault();
 });
 form.addEventListener('submit',async e=>{
  e.preventDefault();if((phase!=='answering'&&phase!=='pending')||busy||attemptIssue)return;
  if(phase==='answering'){
   const checked=evaluate(answers());
   if(!checked.hasAnswer){status(result,'Введи хотя бы один ответ. Остальное можно пропустить.','bad');widgets[0].focus();return;}
   if(checked.malformed>=0){
    status(result,'Проверь формат ответа в задании '+(checked.malformed+1)+'.','bad');widgets[checked.malformed].focus();return;
   }
   remember();grade=checked;
  }
  if(!grade)return;
  busy=true;readyButtons();status(result,'Отправляем и ждём подтверждения журнала…');
  try{
   const receipt=await session.submit({correctCount:grade.correctCount,totalCount:grade.totalCount,durationSeconds:grade.durationSeconds});
   official(receipt,receipt.outcome!=='previous');
  }catch(err){
   phase='answering';
   assignmentNeeded=err?.code==='HOMEWORK_NOT_ASSIGNED';
   try{if(session.pending())phase='pending';}catch(storageError){attemptIssue=storageError.message;}
   status(result,err?.message||'Результат ещё не подтверждён.','bad');
  }finally{busy=false;readyButtons();}
 });
 const previousCode=loginMemory.saved();
 if(previousCode)void signIn(previousCode,{automatic:true});
}
if(typeof document!=='undefined'){
 try{boot();}catch(e){const host=document.getElementById('homeworkHost');host?.append(el('p','Не удалось открыть форму. Обнови страницу или снова открой ссылку из назначения преподавателя.'));console.error(e.message);}
}
