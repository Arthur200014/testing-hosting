// Idempotent targeted correction of the already integrated exam review.
// Exam questions, submission, and teacher scoring are not changed.
const fs=require('node:fs');
const root='EGA/config/probnic-assets/v1/forms/';
function once(s,a,b){if(s.split(a).length!==2)throw Error('Missing/ambiguous anchor: '+a);return s.replace(a,()=>b)}
function patch(s,type){
 const e=type==='ege', marker=e?' if(isBundled&&pack)root.innerHTML+=app.secondPart.map(':' if(isBundled&&pack)root.innerHTML+=variant.secondPart.map(';
 const lines=s.split('\n'), hits=lines.filter(l=>l.startsWith(marker));
 if(hits.length===0){
  if(!s.includes(e?'Разбор первой части</h2>':'Разбор первой части</b>'))throw Error('Missing review correction '+type);
  return s;
 }
 if(hits.length!==1)throw Error('Ambiguous second part review '+type);
 s=once(s,hits[0]+'\n','');
 if(e){
  s=once(s,"const original=q.task<=TASK_COUNT?snapshot.questions[q.task-1]:snapshot.secondPart[q.task-TASK_COUNT-1],entry=entries.get(q.task);","const original=snapshot.questions[q.task-1],entry=entries.get(q.task);");
  s=once(s,"const same=original&&entry&&q.text===original.text&&(q.task<=TASK_COUNT?q.prototypeId===original.prototypeId&&Number(q.numeric)===Number(original.numeric):String(q.source||'')===String(original.source||''));","const same=original&&entry&&q.text===original.text&&q.prototypeId===original.prototypeId&&Number(q.numeric)===Number(original.numeric);");
  s=once(s,"b.textContent='Разобрать задания';b.onclick=openSolutionReviewV13;","b.textContent='Разобрать задания 1–12';b.onclick=openSolutionReviewV13;");
  s=once(s,'Разбор пробника</h2><p>Условия, ответы, пошаговые решения; вторая часть проверяется учителем','Разбор первой части</h2><p>Условия, рисунки, ваши ответы и пошаговые решения заданий 1–12');
 }else{
  s=once(s,'const entry=entries.get(q.task),original=q.task<=19?snapshot.questions[q.task-1]:snapshot.secondPart[q.task-20];','const entry=entries.get(q.task),original=snapshot.questions[q.task-1];');
  s=once(s,'const key=original?.prototypeId||String(original?.source||\'\').replace(/^oge-bank:/,\'\');','const key=original?.prototypeId;');
  s=once(s,'id="reviewOpen">Разобрать задания','id="reviewOpen">Разобрать задания 1–19');
  s=once(s,'Разбор пробника</b><div class="teacher-state">Условие → ответ → пошаговое решение; вторая часть проверяется учителем','Разбор первой части</b><div class="teacher-state">Условие → ваш ответ → правильный ответ → решение по кнопке');
 }
 return s;
}
for(const type of ['ege','oge']){
 const path=root+type+'.html',before=fs.readFileSync(path,'utf8'),after=patch(before,type);
 if(after!==before){fs.writeFileSync(path,after);console.log('First part only:',type);}
 else console.log('Already corrected:',type);
}
