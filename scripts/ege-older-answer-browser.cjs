const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');
// Native answer controls and exact oscillator start frequencies; no network.
(async()=>{
 const b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{
 for(const n of [4,7,11,16]){
   const c=await b.newContext(),u='https://ege-preview.test/EGA/'+n+'/gaid.html',errs=[];
   await c.route('**/*',async r=>r.request().url()===u?r.fulfill({contentType:'text/html',body:await fs.readFile('EGA/'+n+'/gaid.html')}):r.abort());
   await c.addInitScript(()=>{
    window.tones=[];const param=(isFreq=false)=>({value:0,setValueAtTime(v){this.value=v;},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}});
    window.AudioContext=class {constructor(){this.state='running';this.destination={};this.currentTime=1;}resume(){return Promise.resolve();}createOscillator(){let frequency=param();return{frequency,connect(dst){return dst},start(){tones.push(frequency.value);},stop(){},disconnect(){}};}createGain(){return{gain:param(),connect(dst){return dst},disconnect(){}}}createBiquadFilter(){return{frequency:param(),connect(dst){return dst}}}};
    HTMLMediaElement.prototype.play=()=>Promise.resolve();
   });
   const p=await c.newPage(); p.on('pageerror',e=>errs.push(e.message));
   await p.goto(u); const outcome=await p.evaluate(n=>{
    const collect=()=>window.tones.splice(0); collect();
    if(n===4){
     const id='ratio-1',inp=()=>document.querySelector('[data-answer-input="'+id+'"]'),click=()=>document.querySelector('[data-check-task="'+id+'"]').click(),draft=v=>GuideApp.applyInteraction('answer-draft-'+id,v,true);
     let emitted=[];window.addEventListener('guide:interaction',e=>emitted.push(e.detail));const original=GuideApp.getResult().correct;
     inp().value='−3,';inp().dispatchEvent(new Event('input',{bubbles:true})); if(!emitted.some(e=>e.id==='answer-draft-ratio-1'&&e.value==='−3,'))throw Error('not emitted');
     draft('0,05');if(inp().value!=='0,05'||GuideApp.getResult().correct!==original)throw Error('wrong projection or score');
     draft('');if(inp().value!=='')throw Error('clear not seen');draft('0,05');click();const bad=collect();draft('0,2');click();return{bad,good:collect()};
    }
    if(n===7){
     const container=document.querySelector('[data-pair-slot]'),id=container.dataset.pairSlot,task=GuidePair.active[id],input=container.querySelector('input'),draft=value=>GuidePair.receiveInput(id,{tex:task.tex,text:value});
     draft(String(task.answer+1));if(input.value!==String(task.answer+1))throw Error('pair draft absent'); GuidePair.verify(container);const bad=collect();draft(String(task.answer));GuidePair.verify(container);const good=collect();
     const row=document.querySelector('.ct-exercise'),formula=row.dataset.ctFormula;row.querySelector('input').value=formula;row.querySelector('.ct-check').click();const trig=collect();
     document.getElementById('sfx')?.click();collect();GuidePair.verify(container);return{bad,good,trig,muted:collect()};
    }
    if(n===11){
     const id='linear',field=document.querySelector('#answer-'+id);if(!field)throw Error('missing field');field.focus();const pth='practice/'+id+'/answerText';
     localPatch(pth,'343');if(field.value!=='343')throw Error('focused field not updated');checkTask(id);const bad=collect();localPatch(pth,String(pairState(id).task.answer));checkTask(id);return{bad,good:collect()};
    }
    if(n===16){
     const btn=document.querySelector('.check-practice'),pid=btn.dataset.practice,selectors=[...document.querySelectorAll('#'+pid+'-practice input[data-answer]')];
     btn.click();const bad=collect();const vals=Object.fromEntries(selectors.map(i=>[i.id,i.dataset.answer.split('||')[0]]));applyDoc({forms:vals});
     if(selectors.some(i=>i.value!==vals[i.id]))throw Error('wrong target fields');
     btn.click();return{bad,good:collect()};
    }
   },n);
   assert.deepEqual(errs,[],'no script errors in EGE '+n);
   console.log('EGE '+n+' native answer field / correct and wrong tones',outcome);
   assert.ok(outcome.bad.length>=2&&outcome.good.length>=3,JSON.stringify(outcome));
   assert.notDeepEqual(outcome.bad,outcome.good);
   if(n===7){assert.equal(outcome.trig.length,3); assert.equal(outcome.muted.length,0);}
   await c.close();
 }
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
