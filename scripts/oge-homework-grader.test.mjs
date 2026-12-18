import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';

const root=resolve(process.env.OGE_HW_REPO||'.');
const {gradeHomeworkAnswer,assessHomeworkAnswers,restoreHomeworkDraft}=await import(pathToFileURL(resolve(root,'shared/interactive/v1/oge-homework.js')));
const decode=(options,key,left)=>{
 if(left===0)return key===''?[]:null;
 for(const option of options){
  if(key.startsWith(option)){
   const tail=decode(options,key.slice(option.length),left-1);
   if(tail)return [option,...tail];
  }
 }
 return null;
};

test('numeric answers use exact rational equivalence, not a floating-point threshold',()=>{
 const task={answers:['0.5']};
 for(const value of ['0.5','0,5','1/2','+2 / 4','.50'])assert.deepEqual(gradeHomeworkAnswer(task,value,6),{valid:true,correct:true});
 for(const value of ['','1/0','-1/-2','1e-1','1,2,3','слово'])assert.deepEqual(gradeHomeworkAnswer(task,value,6),{valid:false,correct:false});
 assert.deepEqual(gradeHomeworkAnswer(task,'0.500000001',6),{valid:true,correct:false});
});

test('selection forms accept exactly visible choice IDs, and №19 can reorder claims without duplicates',()=>{
 assert.deepEqual(gradeHomeworkAnswer({choices:['A','B'],choiceValues:['3','11'],answers:['3']},'11',7),{valid:true,correct:false});
 assert.deepEqual(gradeHomeworkAnswer({choices:['A','B'],choiceValues:['3','11'],answers:['3']},'2',7),{valid:false,correct:false});
 assert.deepEqual(gradeHomeworkAnswer({answers:['12']},'2, 1',19),{valid:true,correct:true});
 assert.deepEqual(gradeHomeworkAnswer({answers:['12']},'1;1',19),{valid:false,correct:false});
});

test('all eligible source keys in №1–19 can be submitted through the real grader',async()=>{
 let count=0,matches=0;
 for(let n=1;n<=19;n++){
  const source=await readFile(resolve(root,'OGA',n<=5?'1':String(n),n<=5?'temy.html':'gaid.html'),'utf8');
  const raw=source.match(/<script id="ogeData" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(raw,'missing original guide bank №'+n);
  const data=JSON.parse(raw);
  for(const task of data.tasks.filter(t=>(n>5||t.examPosition===n)&&!t.ungraded&&!t.sourceIssue&&t.statement&&t.answers?.length)){
   for(const answer of task.answers){
    let value=String(answer);
    if(task.matchLabels?.length){
     value=decode(task.matchOptions.map(String).sort((a,b)=>b.length-a.length),value,task.matchLabels.length);
     assert.ok(value,'cannot reconstruct visible matching choices on '+task.id);
     matches++;
     if(task.id==='OGE-1.8.2')assert.deepEqual(value,['3','12','4','2']);
    }
    assert.deepEqual(gradeHomeworkAnswer(task,value,n),{valid:true,correct:true},'grader rejects source key '+task.id);
    count++;
   }
  }
 }
 assert.ok(count>=2700,'unexpected loss of original gradeable keys');
 assert.ok(matches>=145,'matching forms missing from original coverage');
});

test('skipped and incomplete matching answers cost zero without reducing the denominator',()=>{
 const tasks=[
  {answers:['31242'],matchLabels:['март','декабрь','апрель','февраль'],
   matchOptions:Array.from({length:12},(_,i)=>String(i+1))},
  {answers:['35']},{answers:['12']},
 ];
 const a=assessHomeworkAnswers(tasks,[['3','12','',''],'35',''],1);
 assert.equal(a.hasAnswer,true);
 assert.equal(a.malformed,-1);
 assert.equal(a.correctCount,1);
 assert.equal(a.totalCount,3);
 assert.equal(a.scorePercent,33);
 assert.equal(assessHomeworkAnswers(tasks,[['','','',''],'',''],1).hasAnswer,false);
 assert.equal(assessHomeworkAnswers(tasks,[['','','',''],'текст',''],1).malformed,1);
 const b=assessHomeworkAnswers(tasks,[['3','12','',''],'',''],1);
 assert.equal(b.hasAnswer,true);
 assert.equal(b.correctCount,0);
 assert.equal(b.malformed,-1);
});

test('obsolete route drafts recover only answers bound to retained source task IDs',()=>{
 const previous=Array.from({length:20},(_,i)=>'id-'+i);
 const current=[...previous.slice(0,5),...previous.slice(15)];
 assert.deepEqual(restoreHomeworkDraft({version:1,answers:previous},current,previous),current);
 assert.deepEqual(restoreHomeworkDraft({version:1,answers:['old-only']},current,previous),[]);
 const values=Object.fromEntries(current.map(id=>[id,'answer:'+id]));
 const different=[...current].reverse().concat('new');
 assert.deepEqual(restoreHomeworkDraft({version:2,values},different),different.map(id=>values[id]));
});
