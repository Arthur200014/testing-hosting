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
    if(button)button.disabled=submitted||count===0;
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
        already?'Результат за этот месяц уже зарегистрирован. Можно продолжить для тренировки.':
        count===total&&total>0?ready:count>0?skipped:needAnswer;
    }
  }

  window.ogeLegacyHomework=Object.freeze({decimal,choice,match,allow,progress});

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
