import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {libraryResultsModel,renderLibraryFolders,renderLibraryResults}=await import('/platform/teacher-library.mjs');
  const {mountLibraryResults,mountLibraryFolders,mountLibraryFolderHeader}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',data={materials:Array.from({length:9},(_,i)=>({id:'m'+i,title:hostile,url:'https://example.org/'+i,createdAt:'2026-01-01',folderId:null})),nativeTasks:[{id:'t',title:'Шаблон',programId:'p',createdAt:'2026-01-02'}],programs:[{id:'p',displayName:'ЕГЭ'}],libraryFolders:[{id:'f',title:hostile}]};
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const state={kind:'all',folderId:'',sort:'newest'},root=document.createElement('section'),legacy=document.createElement('section');document.body.append(root);
  legacy.innerHTML=renderLibraryResults(data,state,safe,{});
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  let clicks=0;root.addEventListener('click',e=>{if(e.target.closest('[data-library-preview],[data-library-folder]'))clicks++;});
  const stop=mountLibraryResults(root,libraryResultsModel(data,state,{}));const parity=sig(root)===sig(legacy);if(!parity)console.error('Library DOM mismatch',sig(root),sig(legacy));const first=root.querySelectorAll('[data-library-entry]').length,unsafe=root.querySelectorAll('img,script').length;root.querySelector('[data-library-preview]').click();stop();
  const second=mountLibraryResults(root,libraryResultsModel(data,state,{library:2}));legacy.innerHTML=renderLibraryResults(data,state,safe,{library:2});const secondParity=sig(root)===sig(legacy);const count=root.querySelectorAll('[data-library-entry]').length;second();
  let folders;renderLibraryFolders(data,{...state,folderId:'f'},safe,m=>folders=m);
  const nav=mountLibraryFolders(root,folders);root.querySelector('[data-library-folder="f"]').click();const active=root.querySelector('[aria-pressed=true]').textContent;nav();
  const header=mountLibraryFolderHeader(root,folders);const rename=!!root.querySelector('[data-library-folder-rename]');header();
  return {parity,secondParity,first,count,unsafe,active,rename,clicks,cleared:!root.childElementCount};
 });
 assert.deepEqual(result,{parity:true,secondParity:true,first:8,count:2,unsafe:0,active:'<img src=x onerror=alert(1)> · 0',rename:true,clicks:2,cleared:true});
 console.log('PASS library local pagination, DOM parity, escaped text, folder state and delegated actions');
}finally{await browser.close();}
