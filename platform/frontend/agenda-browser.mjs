import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:320,height:844},reducedMotion:'reduce'});
 await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {homeAgendaModel,renderTeacherHome}=await import('/platform/teacher-home.mjs');
  const {mountAgenda}=await import('/platform/sa06-agenda-bundle.mjs');
  const now=new Date('2030-06-02T10:00:00Z');
  const name=()=>'<script>unsafe</script>';
  const scenarios=[{lessons:[]},{lessons:[{id:'one',lessonAt:'2030-06-02T09:00:00Z',participants:[{membershipId:'x',durationMinutes:45}]}]}];
  const output=[];
  for(const data of scenarios){
   const shell=document.createElement('div');
   shell.innerHTML=renderTeacherHome(data,name,now,false);
   const target=shell.querySelector('.home-agenda > .home-agenda-column');
   document.body.append(target);
   const signature=el=>Array.from(el.querySelectorAll('h2, strong, small, .home-empty span, button')).map(node=>[node.tagName,node.textContent,node.className,node.getAttribute('aria-label'),node.getAttribute('data-home-action'),node.getAttribute('data-home-lesson')]);
   const before=signature(target);
   const dispose=mountAgenda(target,homeAgendaModel(data,name,now));
   const after=signature(target);
   const escaped=target.querySelectorAll('script,img').length===0;
   let actions=0;
   target.addEventListener('click',e=>{if(e.target.closest('[data-home-action]')) actions++;});
   target.querySelector('[data-home-action="add-lesson"]').click();
   dispose();
   output.push({before,after,escaped,actions,cleared:target.childElementCount===0&&!target.hasAttribute('data-sa06-agenda')});
   target.remove();
  }
  return output;
 });
 for(const x of result){
  assert.deepEqual(x.after,x.before);
  assert.equal(x.escaped,true);
  assert.equal(x.actions,1);
  assert.equal(x.cleared,true);
 }
 console.log('PASS: React and legacy DOM/labels/actions parity, empty state, escaped text, unmount');
} finally {await browser.close();}
