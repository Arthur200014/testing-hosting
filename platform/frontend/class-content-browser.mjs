import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountMaterialRows,mountProgramRows,mountLessonTopics}=await import('/platform/sa06-agenda-bundle.mjs');
  const {materialRowModel}=await import('/platform/material-file.mjs');
  const root=document.createElement('div');document.body.append(root);
  const hostile='<img src=x onerror=alert(1)>',rows=[materialRowModel({title:hostile,url:'https://example.org/x'}),materialRowModel({title:'Файл',fileId:'f',fileName:'notes.pdf'}),materialRowModel({title:'Небезопасный',url:'javascript:alert(1)'})];
  let downloads=0;root.addEventListener('click',e=>{if(e.target.closest('[data-file-download="f"]'))downloads++});
  const m=mountMaterialRows(root,{rows,empty:'Нет материалов'});
  root.querySelector('[data-file-download]').click();
  const materials={links:root.querySelectorAll('a').length,rel:root.querySelector('a').rel,unsafe:root.querySelectorAll('img,script').length,title:root.querySelector('strong').textContent};
  m();const materialCleared=!root.childElementCount&&!root.hasAttribute('data-sa06-materials');
  const topic={id:'t',index:1,title:hostile,plan:'План',completed:false,revision:7,first:true,last:true,writable:true,lessons:[{id:'l',title:'Урок'}],tasks:[{title:'ДЗ',prompt:'1 + 1'}],materials:rows};
  const p=mountProgramRows(root,{rows:[topic],empty:'Нет тем'});
  const program={revision:root.querySelector('[data-complete-topic]').dataset.revision,disabled:root.querySelectorAll('[data-move-topic]:disabled').length,unlink:root.querySelector('[data-unlink-lesson-topic]').dataset.lessonId,links:root.querySelectorAll('a').length,unsafe:root.querySelectorAll('img,script').length};p();
  const t=mountLessonTopics(root,{rows:[topic]});
  const lesson={title:root.querySelector('h3').textContent,task:root.querySelector('p[style]').textContent,actions:root.querySelectorAll('[data-complete-topic],[data-unlink-lesson-topic]').length};t();
  return {materials,materialCleared,downloads,program,lesson,cleared:!root.childElementCount&&!root.hasAttribute('data-sa06-lesson-topics')};
 });
 assert.deepEqual(result,{materials:{links:1,rel:'noopener noreferrer',unsafe:0,title:'<img src=x onerror=alert(1)>'},materialCleared:true,downloads:1,program:{revision:'7',disabled:2,unlink:'l',links:1,unsafe:0},lesson:{title:'<img src=x onerror=alert(1)>',task:'1 + 1',actions:0},cleared:true});
 console.log('PASS class material protocol, protected file action, topic revision, linked lesson and escaping');
}finally{await browser.close();}
