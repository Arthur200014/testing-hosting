/* A small companion for the existing OGE assignment URLs. The worksheet
   still owns its questions, draft, identity, assignment ID and transport. */
(() => {
  'use strict';
  const self = document.currentScript;
  const exam = Number(self.dataset.exam);
  const formulaUrl = new URL('./oge-reference.js', self.src).href;
  const needAnswer = 'Введи хотя бы один ответ в нужном формате. Пустые ответы считаются неверными.';
  const skipped = 'Можно отправить работу. Пустые ответы считаются неверными.';
  const ready = 'Все ответы заполнены. Проверка откроется после отправки.';
  const clean = value => String(value ?? '').trim().replace(/\s+/g,'').replaceAll('−','-').replaceAll(',','.');
  function decimal(value){
    const text=clean(value);
    if(!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text))return null;
    const parsed=Number(text);
    return Number.isFinite(parsed)?parsed:null;
  }
  function choice(value){
    const text=clean(value);
    return /^[1-4]$/.test(text)?Number(text):null;
  }
  function match(value){
    const text=String(value??'').trim().replace(/[\s,;]+/g,'');
    return /^[1-3]{3}$/.test(text)&&new Set(text).size===3?text:'';
  }
  const meaningful = exam === 7 || exam === 13 ? value => choice(value)!==null :
     exam===11 ? value => !!match(value) : value => decimal(value)!==null;
  const answers=()=>Array.from(document.querySelectorAll('#work .answer-input, #workScreen :is(.answer-input,.answer)'));
  function notice(){
    return document.getElementById('submitStatus') ??
      document.getElementById('submissionStatus') ?? document.getElementById('progressLabel');
  }
  function allow(){
    if(answers().some(x=>meaningful(x.value)))return true;
    const message=notice();
    if(message)message.textContent=needAnswer;
    answers()[0]?.focus({preventScroll:true});
    return false;
  }
  function progress({submitted,total,already=false}){
    const fields=answers();
    const count=fields.reduce((n,field)=>{
      const filled=meaningful(field.value);
      field.closest('.task')?.classList.toggle('answered',filled);
      return n+Number(filled);
    },0);
    const button=document.getElementById('submitButton') ?? document.getElementById('submitBtn');
    if(button)button.disabled=submitted||deliveryLocked||count===0;
    const summary=document.getElementById('progressText') ?? document.getElementById('counter');
    if(summary)summary.textContent='Ответы: '+count+' из '+total;
    const legacyLabel=document.getElementById('progressLabel');
    if(legacyLabel&&legacyLabel!==notice())legacyLabel.textContent='Заполнение работы';
    const fill=document.getElementById('progressFill') ?? document.getElementById('progressBar') ?? document.getElementById('progress');
    if(fill)fill.style.width=(total?100*count/total:0)+'%';
    const message=notice();
    if(message){
      message.setAttribute('role','status');
      message.textContent=submitted?'Работа завершена.':
        count===total&&total>0?ready:count>0?skipped:needAnswer;
    }
  }


  const currentUrl = new URL(location.href);
  document.documentElement.setAttribute('data-oge-student-form','');
  const sessionUrl = new URL('./oge-homework-session.js?rev=assigned-1',self.src).href;
  const submitButton=()=>document.getElementById('submitButton')??document.getElementById('submitBtn');
  let deliveryLocked=false;
  let deliveryMessage=null;
  function assignmentForm({meta,student,start,measure,complete,legacyDraft,prepare}){
    const button=submitButton();
    if(!button)return;
    const mount=button.closest('.submit-zone,.submit-row,.submit-panel')??button.parentElement;
    button.textContent='Отправить ответы';
    mount.classList.add('legacy-submit-area');
    const feedback=document.createElement('p');
    feedback.className='legacy-delivery-notice';
    feedback.setAttribute('role','status');
    feedback.hidden=true;
    mount.append(feedback);
    const startButton=document.getElementById('startButton')??document.getElementById('startBtn');
    const work=document.getElementById('workScreen')??document.getElementById('work');
    const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'});
    const root=document.documentElement;
    const login=document.getElementById('login')??document.getElementById('authScreen')??document.getElementById('loginScreen');
    const loginStatus=document.getElementById('loginError')??document.getElementById('loginStatus');
    const changeStudent=document.getElementById('changeStudent')??document.getElementById('changeStudentBtn');
    changeStudent?.addEventListener('click',async event=>{
      if(!verifiedId)return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if(deliveryLocked)return;
      const code=student()?.code;
      const {createOgeHomeworkLoginMemory}=await import(sessionUrl);
      if(code!==student()?.code||deliveryLocked)return;
      createOgeHomeworkLoginMemory().forgetVerified(code);
      const url=new URL(location.href);
      url.searchParams.delete('code');
      location.replace(url.pathname+url.search+url.hash);
    },true);
    let verifiedId=null;
    const storedKey=()=>verifiedId?'oge-legacy-draft:v1:'+meta.assignmentId+':'+encodeURIComponent(verifiedId)+':'+month.format(Date.now()):'';
    const read=()=>{try{return JSON.parse(localStorage.getItem(storedKey()));}catch{return null;}};
    function snapshot(answers,locked=false,scoreData=null,confirmed=null,eventId=null,completedAt=null){
      const key=storedKey();
      if(!key)return;
      const body=JSON.stringify({answers,locked,scoreData,confirmed,eventId,completedAt});
      try{
        localStorage.setItem(key,body);
        if(locked && localStorage.getItem(key)!==body)throw Error();
      }catch{if(locked)throw Error('Не удалось сохранить ответы для отправки. Проверьте доступ к хранилищу браузера.');}
    }
    function inform(message,type='neutral'){
      feedback.textContent=message;
      feedback.dataset.state=type;
      if(feedback.hidden!==!message)feedback.hidden=!message;
      deliveryMessage=message;
    }
    let openedCode=null,posted=false;
    const makeSession=async (eventId,completedAt)=>{
      const {createOgeHomeworkSession}=await import(sessionUrl);
      return createOgeHomeworkSession({homeworkId:meta.assignmentId,number:meta.taskNumber,
        topicName:meta.topicName,homeworkName:document.title,
        homeworkUrl:currentUrl.origin+currentUrl.pathname,
        ...(eventId?{uuid:()=>eventId,migratedCompletedAt:completedAt}:{})});
    };
    function worksheetRandom(){
      // Re-create the same generated worksheet for a given verified student's
      // draft and result, without persisting rendered HTML in browser storage.
      let seed=2166136261;
      for(const ch of storedKey())seed=Math.imul(seed^ch.charCodeAt(0),16777619);
      return ()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return (seed>>>0)/4294967296;};
    }
    async function autoOpen(){
      const code=student()?.code;
      if(!code){
        if(openedCode!==null){openedCode=null;verifiedId=null;posted=false;inform('');root.removeAttribute('data-homework-verified');}
        return;
      }
      if(code===openedCode||!startButton||startButton.disabled)return;
      if(login && login.getClientRects().length && getComputedStyle(login).visibility!=='hidden')return;
      openedCode=code;posted=false;verifiedId=null;root.removeAttribute('data-homework-verified');
      try{
        const session=await makeSession();
        const identity=await session.authenticate(code);
        if(openedCode!==code||student()?.code!==code)return;
        verifiedId=identity.id;
        prepare?.(worksheetRandom());
        root.setAttribute('data-homework-verified','');
        if(!work?.getClientRects().length)start();
        if(changeStudent){
          changeStudent.disabled=false;
          if(changeStudent.closest('#startCard'))work?.querySelector('.legacy-materials')?.prepend(changeStudent);
        }
        const saved=read()??legacyDraft?.();
        if(saved?.answers?.length){
          answers().forEach((input,i)=>input.value=saved.answers[i]??'');
          if(saved.locked && !read())snapshot(saved.answers,true,saved.scoreData,null,saved.eventId,saved.completedAt);
          answers()[0]?.dispatchEvent(new Event('input',{bubbles:true}));
          if(saved.locked && !saved.confirmed){
            answers().forEach(x=>x.readOnly=true);
            inform('Ответы этой попытки сохранены. Отправьте работу, чтобы проверить её статус.');
          }
          if(saved.confirmed){
            posted=true;
            complete(saved.confirmed);
            button.disabled=true;
          }
        }
      }catch(error){
        if(openedCode!==code||student()?.code!==code)return;
        if(login?.id==='login'){login.classList.remove('hidden');login.closest('#startCard')?.classList.remove('hidden');}
        else if(login)document.querySelectorAll('.screen').forEach(screen=>screen.classList.toggle('on',screen===login));
        if(loginStatus)loginStatus.textContent=error?.message||'Войдите по действующему коду ученика.';
      }
    }
    document.getElementById('loginForm')?.addEventListener('submit',()=>{
      if(!verifiedId)openedCode=null;
    },true);
    async function send(event){
      event.preventDefault();
      event.stopImmediatePropagation();
      if(deliveryLocked||posted||!verifiedId||!student()?.code||!allow())return;
      const code=student().code;
      const fields=answers();
      const previous=read()??legacyDraft?.();
      const input=previous?.locked?previous.answers:fields.map(el=>el.value);
      fields.forEach((field,i)=>field.value=input[i]??'');
      deliveryLocked=true;button.disabled=true;if(changeStudent)changeStudent.disabled=true;button.setAttribute('aria-busy','true');
      fields.forEach(field=>field.readOnly=true);
      inform('Отправляем работу…');
      try{
        const values=previous?.locked?previous.scoreData:measure();
        snapshot(input,true,values,null,previous?.eventId,previous?.completedAt);
        const session=await makeSession(previous?.eventId,previous?.completedAt);
        const latest=await session.authenticate(code);
        if(latest.id!==verifiedId)throw Error('Код больше не принадлежит этому ученику. Войдите заново.');
        if(student()?.code!==code)return;
        const result=await session.submit(values);
        if(student()?.code!==code)return;
        if(result.outcome!=='saved'){
          inform('Эта работа уже сдана. Новая попытка не записана.','notice');
          posted=true;
          return;
        }
        posted=true;
        const confirmed={...result,...values,answers:input};
        snapshot(input,true,values,confirmed);
        const review=complete(confirmed);
        inform('Работа отправлена.');
        if(review)review.tabIndex=-1,review.focus({preventScroll:true});
      }catch(error){
        if(student()?.code!==code)return;
        if(error?.code==='HOMEWORK_NOT_ASSIGNED'||/ещё не назначена|не найдено назначение/i.test(error?.message||'')){
          inform('Эта работа вам не назначена. Попросите учителя прислать ссылку на назначенную работу. Ответы сохранены на этом устройстве.','error');
        }else inform(error?.message||'Отправку не подтвердили. Попробуйте ещё раз.','error');
      }finally{
        deliveryLocked=false;button.removeAttribute('aria-busy');if(changeStudent)changeStudent.disabled=false;
        fields.forEach(field=>field.readOnly=!!read()?.locked);
        button.disabled=posted;
      }
    }
    if(button.form){
      button.form.addEventListener('keydown',event=>{
        if(event.key==='Enter'&&!event.isComposing&&event.target.matches('input:not([type="radio"]):not([type="checkbox"])')){
          event.preventDefault();
        }
      });
      button.form.addEventListener('submit',send,true);
    }
    else button.addEventListener('click',send,true);
    work?.addEventListener('input',()=>{
      if(posted||deliveryLocked)return;
      const saved=read();
      if(!saved?.locked)snapshot(answers().map(el=>el.value));
      if(deliveryMessage)inform('');
    },true);
    function boot(){
      new MutationObserver(autoOpen).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class','hidden','disabled','style']});
      autoOpen();
    }
    document.addEventListener('DOMContentLoaded',boot,{once:true});
  }

  window.ogeLegacyHomework=Object.freeze({decimal,choice,match,allow,progress,assignmentForm});

  function startReference(){
    const work=document.getElementById('workScreen') ?? document.getElementById('work');
    if(!work)return;
    const row=document.createElement('div');
    row.className='legacy-materials';
    const trigger=document.createElement('button');
    trigger.id='legacyHomeworkReference';
    trigger.type='button';
    trigger.textContent='Материалы';
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-controls','legacyHomeworkReferenceDialog');
    row.append(trigger);
    const insertion=work.querySelector('.sticky-progress,.progress-wrap,.progress,.work-head');
    if(insertion)insertion.after(row);
    else work.prepend(row);

    const scope=document.createElement('div');
    scope.className='oge-guide legacy-reference-surface';
    const dialog=document.createElement('dialog');
    dialog.id='legacyHomeworkReferenceDialog';
    dialog.className='oge-reference';
    dialog.setAttribute('aria-label','Справочные материалы ОГЭ');
    scope.append(dialog);document.body.append(scope);

    let controller=null,loading=false;
    dialog.addEventListener('close',()=>{
      controller?.destroy();
      controller=null;
      dialog.replaceChildren();
      if(trigger.isConnected)trigger.focus({preventScroll:true});
    });
    function unsupported(){
      const link=document.createElement('a');
      link.href=new URL('./oge-reference-pages/'+(exam>=15?'geometry':'algebra')+'.svg',self.src).href;
      link.target='_blank';link.rel='noopener noreferrer';
      link.textContent='Открыть справочный лист';
      link.className='legacy-materials-fallback';row.append(link);
    }
    trigger.addEventListener('click',async ()=>{
      if(loading||dialog.open)return;
      if(typeof dialog.showModal!=='function'){
        if(!row.querySelector('a'))unsupported();
        row.querySelector('a').focus();return;
      }
      loading=true;trigger.setAttribute('aria-busy','true');
      try{
        const {createGeometryReference}=await import(formulaUrl);
        if(!trigger.isConnected||!trigger.getClientRects().length)return;
        dialog.showModal();
        controller=createGeometryReference({host:dialog,onClose:()=>dialog.close()});
        if(exam>=15)controller.applySync({page:2,zoom:100});
      }catch{
        if(!dialog.open)dialog.showModal();
        const body=document.createElement('div');
        body.className='legacy-materials-error';
        const text=document.createElement('p');
        text.textContent='Не удалось загрузить материалы. Закрой окно и попробуй снова.';
        const close=document.createElement('button');
        close.type='button';close.textContent='Закрыть';close.onclick=()=>dialog.close();
        body.append(text,close);dialog.replaceChildren(body);close.focus();
      }finally{
        loading=false;trigger.removeAttribute('aria-busy');
      }
    });
  }
  document.addEventListener('DOMContentLoaded',startReference,{once:true});
})();
