import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {studentAssetsModel,renderStudentAssets}=await import('/platform/student-cabinet-view.mjs');
  const {mountStudentAssets}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root=document.createElement('div'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  const examples={files:[{fileId:'f',title:hostile,fileName:'notes.txt',sizeBytes:12},{id:'u',title:'Unsafe',fileName:'x',sizeBytes:12,url:'javascript:alert(1)'}],recordings:[{id:'r',title:hostile,classTitle:'Класс',lessonAt:'2026-12-01T10:00:00Z',accessUntil:'2026-12-30T12:00:00Z',sourceUrl:'https://example.invalid/secret'}],announcements:[{id:'a',title:hostile,classTitle:'Класс',body:hostile,publishedAt:'2026-12-01T10:00:00Z'}],boards:[{id:'b',kind:'individual',title:hostile}]};
  const checks=[];let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-file-download],[data-recording-open],[data-open-class-board]'))actions++;});
  for(const [kind,rows] of Object.entries(examples))for(const data of [rows,[]]){const m=studentAssetsModel(kind,data,{date:x=>String(x)});old.innerHTML=renderStudentAssets(m,safe);const stop=mountStudentAssets(root,m);checks.push(sig(root)===sig(old)&&!root.querySelector('img,script,a[href^="javascript:"]')&&!JSON.stringify(m).includes('secret'));root.querySelector('button')?.click();stop();}
  return {checks,actions,cleared:!root.childNodes.length};
 });
 assert.deepEqual(result,{checks:Array(8).fill(true),actions:3,cleared:true});console.log('PASS student assets parity, protected actions, escaped announcements, no recording source in projection');
}finally{await browser.close();}
