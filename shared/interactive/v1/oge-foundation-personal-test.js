// A distinct personal attempt. Worksheet practice, collaborative answers,
// formula cards, quest and race never populate this score or submit a result.
const total=3;
const iso=date=>new Date(date).toISOString();
const moods=new Set(['saved','duplicate','keptBest']);
const dateInMoscow=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
const element=(name,value)=>{
  const node=document.createElement(name);
  if(value!=null)node.textContent=String(value);
  return node;
};
const named=(name,key,value)=>{
  const node=element(name,value);node.dataset.personal=key;
  if(name==='button')node.type='button';
  return node;
};
const isTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=Date.now()+60000;
const normalizedCode=code=>String(code??'').trim().toUpperCase();

export function buildFoundationResultPayload({exam,title}, attempt, studentId, studentCode){
  if(!Number.isInteger(exam)||exam<1||exam>14||attempt?.correct?.length!==total||!attempt.finishedAt||
      !isTime(attempt.startedAt)||!isTime(attempt.finishedAt)||attempt.finishedAt<attempt.startedAt||
      typeof attempt.eventId!=='string'||!attempt.eventId||!studentId||!studentCode||
      !attempt.correct.every(x=>typeof x==='boolean'))throw new TypeError('Неполная личная попытка');
  const label=String(exam).padStart(2,'0'),correctCount=attempt.correct.filter(Boolean).length;
  const scorePercent=Math.round(100*correctCount/total);
  const startedAt=iso(attempt.startedAt),finishedAt=iso(attempt.finishedAt);
  const durationSeconds=Math.max(1,Math.min(86400,Math.round((attempt.finishedAt-attempt.startedAt)/1000)));
  return {
    action:'submitTest',eventId:attempt.eventId,studentId,studentCode,programId:'OGE_MATH',
    testId:'OGE-'+label+'-GUIDE-PRACTICE-01',testName:'Личный мини-тест · ОГЭ №'+exam,
    topicId:'oge-task-'+label,topicName:title,taskNumber:exam,testDate:dateInMoscow.format(attempt.finishedAt),
    correctCount,totalCount:total,scorePercent,startedAt,finishedAt,durationSeconds,schemaVersion:1,
    // Existing GAS deployments read some counters under the earlier aliases.
    correct:correctCount,total,score:correctCount,maxScore:total,percent:scorePercent,
    durationSec:durationSeconds,completedAt:finishedAt,answeredCount:total,attemptCount:total,
  };
}

function receiptKind(receipt,id){
  const special=receipt?.keptBest===true?'keptBest':receipt?.duplicate===true?'duplicate':null;
  if(receipt?.ok!==true||receipt.success===false||
     (receipt.eventId!=null&&receipt.eventId!==id)||
     (special&&receipt.eventId!==id)||(receipt.saved===false&&!special))return null;
  return special||'saved';
}
const digest=async id=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))),
  b=>b.toString(16).padStart(2,'0')).join('');

export function createFoundationPersonalTest({exam,title,appId,tasks,renderQuestion,validAnswer,correctAnswer,
  canUse,loadResults,progressHost,progressText}){
  const pool=tasks.filter(t=>!t.ungraded&&Array.isArray(t.answers)&&t.answers.some(validAnswer));
  const byId=new Map(pool.map(t=>[t.id,t]));
  const key=appId+':personal-3:v1';
  const launch=element('button');
  launch.type='button';launch.id='ogePersonalTest';
  launch.setAttribute('aria-label','Личный мини-тест');
  launch.setAttribute('aria-haspopup','dialog');
  launch.append(element('strong','Тест'));
  progressHost.append(launch);
  const dialog=element('dialog');
  dialog.className='of-personal';
  dialog.dataset.kind='personal-test';
  dialog.setAttribute('aria-labelledby','ogePersonalTitle');
  document.body.append(dialog);
  const styles=element('style',`
    .oge-guide #ogePersonalTest { color:white;background:#ffffff16;border-color:#ffffff75; min-height:44px;
      padding:3px 7px;display:inline-grid;gap:2px;justify-items:center;align-content:center;line-height:1.04;
      white-space:nowrap; min-width:44px;max-width:100%; }
    .oge-guide #ogePersonalTest strong { font-size:13px }
    .oge-guide #ogePersonalTest #ogeProgressText { font-size:10px;display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
    .oge-guide #ogePersonalTest:hover { background:#ffffff31 }
    .oge-guide .of-personal { width:min(820px,calc(100vw - 20px));max-width:none;max-height:calc(100dvh - 16px);
      margin:auto;padding:clamp(12px,3vw,24px);border:1px solid var(--lines);border-radius:16px;
      background:var(--paper);color:var(--ink);box-shadow:0 12px 40px #173a4f30; }
    .oge-guide .of-personal::backdrop { background:#051e30a8 }
    .oge-guide .of-personal header { display:flex;align-items:center;justify-content:space-between;gap:8px; }
    .oge-guide .of-personal h2 { font:700 clamp(20px,4vw,27px)/1.1 var(--font-display) }
    .oge-guide .of-personal .of-stage { display:grid;gap:9px;margin-top:8px;min-width:0; }
    .oge-guide .of-personal .of-personal-question { max-height:min(46dvh,410px);overflow:auto;
      border:var(--line);border-radius:8px;padding:8px;overscroll-behavior:contain; }
    .oge-guide .of-personal .of-personal-question svg { display:block;max-inline-size:100%;max-block-size:220px; }
    .oge-guide .of-personal form { display:flex;flex-wrap:wrap;gap:7px;align-items:end; }
    .oge-guide .of-personal form label { display:grid;gap:4px;flex:1 1 120px;font-size:14px;min-width:0; }
    .oge-guide .of-personal form input { width:100%; }
    .oge-guide .of-personal .of-actions { display:flex;flex-wrap:wrap;gap:7px;margin-top:4px; }
    .oge-guide .of-personal [data-personal=status] { min-height:1.35em;font-size:14px; }
    .oge-guide .of-personal :is([data-personal=send],[data-personal=submit],[data-personal=start],[data-personal=check]) {
      background:var(--action);color:var(--on-action);border-color:transparent;
    }
  `);
  document.head.append(styles);
  const heading=element('h2','Личный мини-тест · №'+exam);heading.id='ogePersonalTitle';
  const hide=named('button','close','×');hide.setAttribute('aria-label','Закрыть личный мини-тест');
  const header=element('header');header.append(heading,hide);
  const stage=element('div');stage.className='of-stage';
  const status=named('p','status');status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');stage.setAttribute('aria-labelledby',heading.id);
  dialog.append(header,stage,status);

  let attempt=read(),busy=false,asking=false,message='',run=0;
  function read(){
    try{
      const data=JSON.parse(sessionStorage.getItem(key)??'null');
      if(!data||data.v!==1||typeof data.eventId!=='string'||!/^[\w-]{12,90}$/.test(data.eventId)||
         !Array.isArray(data.ids)||data.ids.length!==total||new Set(data.ids).size!==total||
         !data.ids.every(id=>byId.has(id))||!Array.isArray(data.correct)||data.correct.length>total||
         !data.correct.every(x=>typeof x==='boolean')||!isTime(data.startedAt)||!data.startedAt||!isTime(data.finishedAt)||
         (data.correct.length===total)!==Boolean(data.finishedAt)||
         (data.finishedAt&&data.finishedAt<data.startedAt)||(data.receipt&&!moods.has(data.receipt))||
         (data.receipt&&!data.finishedAt)||(data.owner&&!/^[a-f0-9]{64}$/.test(data.owner)))return null;
      return data;
    }catch{return null;}
  }
  function save(){
    try{if(attempt)sessionStorage.setItem(key,JSON.stringify(attempt));else sessionStorage.removeItem(key);}
    catch{/* Same-tab memory still works if browser disables storage. */}
  }
  function start(){
    if(!canUse()||busy||pool.length<total||attempt)return;
    const available=pool.slice(),ids=[];
    while(ids.length<total){
      const seen=new Set(ids.map(id=>byId.get(id).prototypeId));
      const variants=available.filter(t=>!seen.has(t.prototypeId));
      const options=variants.length?variants:available;
      const task=options[Math.floor(Math.random()*options.length)];
      ids.push(task.id);
      available.splice(available.indexOf(task),1);
    }
    attempt={v:1,eventId:crypto.randomUUID(),ids,correct:[],startedAt:Date.now(),finishedAt:0,owner:'',receipt:''};
    message='';save();render(true);
  }
  function close(){
    if(dialog.open)dialog.close();
  }
  hide.onclick=close;
  dialog.addEventListener('close',()=>{
    run++;asking=false;
    stage.querySelector('[data-personal=code]')?.form?.reset();
    if(canUse()&&launch.isConnected&&!launch.hidden)launch.focus({preventScroll:true});
  });
  const put=(state,notice='')=>{dialog.dataset.personalState=state;status.textContent=notice;};
  function render(focus=false){
    if(!dialog.open)return;
    stage.replaceChildren();
    if(!attempt){
      put('ready');
      const body=element('p','Три задачи из банка. По каждой засчитывается первый ответ в допустимом формате. До конца нет подсказок и оценок. В журнал результат попадёт только после вашей команды.');
      const button=named('button','start','Начать');button.onclick=start;stage.append(body,button);
      if(focus)button.focus({preventScroll:true});
      return;
    }
    if(!attempt.finishedAt){
      put('question',message);
      const i=attempt.correct.length, task=byId.get(attempt.ids[i]);
      const caption=element('p','Задание '+(i+1)+' из '+total);
      const card=element('div');card.className='of-personal-question';
      card.dataset.personalTaskId=task.id;
      card.tabIndex=0;card.setAttribute('role','region');card.setAttribute('aria-label','Условие задания');
      renderQuestion(card,task);
      const form=element('form'),label=element('label','Ответ'),input=named('input','answer');
      input.type='text';input.inputMode='decimal';input.maxLength=40;input.autocomplete='off';
      const check=named('button','check','Подтвердить ответ');check.type='submit';
      label.append(input);form.append(label,check);stage.append(caption,card,form);
      form.onsubmit=e=>{
        e.preventDefault();
        if(!canUse()||attempt?.finishedAt||attempt?.correct.length!==i||attempt.ids[i]!==task.id)return;
        if(!validAnswer(input.value)){
          put('question',input.value.trim()?'Введите число или дробь.':'Введите ответ.');
          input.focus({preventScroll:true});return;
        }
        attempt.correct.push(!!correctAnswer(task,input.value));
        if(attempt.correct.length===total)attempt.finishedAt=Math.max(Date.now(),attempt.startedAt);
        message='';save();render(true);
      };
      if(focus)(matchMedia('(pointer:coarse)').matches?card:input).focus({preventScroll:true});
      return;
    }
    const correct=attempt.correct.filter(Boolean).length;
    const summary=named('p','score','Верно: '+correct+' из '+total+' ('+Math.round(100*correct/total)+'%)');
    summary.dataset.correctCount=String(correct);summary.dataset.totalCount=String(total);
    stage.append(summary);
    if(attempt.receipt){
      put('saved',attempt.receipt==='keptBest'?'Результат принят. В журнале оставлен лучший результат месяца.':
        attempt.receipt==='duplicate'?'Этот результат уже принят.':'Результат принят в журнал.');
      const next=named('button','new','Новый мини-тест');
      next.onclick=()=>{attempt=null;asking=false;message='';save();render(true);};
      stage.append(next);
      if(focus)next.focus({preventScroll:true});
      return;
    }
    if(busy){put('sending','Проверяем профиль ученика и отправляем результат…');return;}
    put(message?'failed':'done',message||'Проверенные ответы зафиксированы. Отправка добровольная.');
    if(asking){
      const form=element('form'),label=element('label','Код ученика'),input=named('input','code');
      input.type='password';input.maxLength=80;input.autocomplete='off';input.required=true;
      const button=named('button','submit','Подтвердить отправку');button.type='submit';
      label.append(input);form.append(label,button);stage.append(form);
      form.onsubmit=e=>{
        e.preventDefault();
        const code=normalizedCode(input.value);input.value='';
        if(code)void submit(code);
      };
      if(focus)input.focus({preventScroll:true});
    }else{
      const send=named('button','send',message?'Повторить отправку':'Отправить результат');
      send.onclick=()=>{asking=true;render(true);};
      stage.append(send);
      if(!attempt.owner){
        const redo=named('button','new','Начать заново без отправки');
        redo.onclick=()=>{attempt=null;asking=false;message='';save();render(true);};
        stage.append(redo);
      }
      if(focus)send.focus({preventScroll:true});
    }
  }
  async function submit(code){
    if(!canUse()||busy||!attempt?.finishedAt||attempt.receipt)return;
    if(navigator.onLine===false){
      asking=false;message='Нет интернета. Ответы сохранены, повторите отправку после подключения.';render(true);return;
    }
    const current=attempt,ticket=++run;
    let api;
    busy=true;asking=false;message='';render();
    const active=()=>ticket===run&&dialog.open&&canUse()&&attempt===current&&!current.receipt;
    try{
      api=await loadResults(false);
      if(!active())return;
      // This call is repeated even after a timeout/reload. A teacher code or
      // any identity other than the verified student cannot produce a write.
      const student=await api.data.validateStudentCode(code);
      const id=String(student?.studentId??'').trim();
      if(!id)throw Error('Профиль ученика не подтверждён.');
      const owner=await digest(id);
      if(!active())return;
      if(current.owner&&current.owner!==owner){
        message='Этот результат уже привязан к другому ученику. Повторите с прежним кодом.';
        return;
      }
      current.owner=owner;save();
      const payload=buildFoundationResultPayload({exam,title},current,id,code);
      const receipt=await api.data.submitResult(payload);
      if(attempt!==current)return;
      const confirmed=receiptKind(receipt,current.eventId);
      if(!confirmed)throw Error('Нет подтверждения записи.');
      current.receipt=confirmed;save();
    }catch{
      if(attempt===current&&!current.receipt&&ticket===run)message='Не удалось подтвердить отправку. Проверьте код или интернет и повторите.';
    }finally{
      api?.dispose();
      busy=false;
      if(attempt===current&&!current.receipt&&!message&&ticket!==run)message='Отправка не подтверждена. Можно повторить.';
      render();
    }
  }
  function refresh(){
    const available=canUse()&&pool.length>=total;
    launch.hidden=!available;
    if(available){if(progressText.parentElement!==launch)launch.append(progressText);}
    else if(progressText.parentElement===launch)launch.before(progressText);
    if(!available&&dialog.open)close();
  }
  launch.onclick=()=>{
    if(!canUse()||pool.length<total||document.querySelector('dialog[open]'))return;
    dialog.showModal();render(true);
  };
  refresh();
  return {refresh};
}
