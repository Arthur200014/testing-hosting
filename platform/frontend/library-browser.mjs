import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {libraryResultsModel,renderLibraryFolders,renderLibraryResults,renderMaterialManagement}=await import('/platform/teacher-library.mjs');
  const {mountLibraryResults,mountLibraryFolders,mountLibraryFolderHeader,mountLibraryManagement,mountRecordingResults,mountRecordingClasses}=await import('/platform/sa06-agenda-bundle.mjs');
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
  const entry={key:'material:m',id:'m',title:hostile,revision:2,folderId:'f',fileId:'file'};
  let management;legacy.innerHTML=renderMaterialManagement(entry,data,safe,true,m=>management=m);
  const oldManage=legacy.querySelector('[data-material-menu] > .stack'),dispose=mountLibraryManagement(root,management);
  const renameInput=root.querySelector('#libraryRenameForm input'),move=root.querySelector('#libraryMoveForm select');
  const managementOk=renameInput.value===hostile&&move.value==='f'&&root.querySelector('#libraryDeleteForm button').disabled===false&&root.querySelectorAll('img,script').length===0&&root.querySelector('#libraryRenameForm').dataset.revision===oldManage.querySelector('#libraryRenameForm').dataset.revision;
  let submits=0;root.addEventListener('submit',e=>{e.preventDefault();submits++;});root.querySelector('#libraryRenameForm button[type=submit]').click();dispose();
  const readOnly=mountLibraryManagement(root,{...management,manage:false});const restrictedOk=!root.querySelector('#libraryDeleteForm,#libraryRenameForm,#libraryMoveForm');readOnly();
  const linked=mountLibraryManagement(root,{...management,links:[{key:'link',label:hostile}]});const linkedOk=root.querySelector('#libraryDeleteForm button').disabled&&root.querySelector('[data-library-unlink]').dataset.libraryUnlink==='link';linked();
  const {renderRecordingLibrary}=await import('/platform/lesson-recordings.mjs');
  const rd={classes:[{id:'c',title:hostile}],recordings:[{id:'r',individualClassId:'c',title:hostile,lessonAt:'2026-01-01T10:00:00Z',isAvailable:true,sourceUrl:'https://example.org/private'}]};
  let recordings;legacy.innerHTML=renderRecordingLibrary(rd,{},safe,false,(_,m)=>recordings=m);
  const rr=mountRecordingResults(root,recordings);const recordingParity=sig(root)===sig(legacy.querySelector('[data-recording-results]')),noSource=!root.innerHTML.includes('example.org/private')&&root.querySelectorAll('img,script,a').length===0;rr();
  const rc=mountRecordingClasses(root,recordings);const classParity=sig(root)===sig(legacy.querySelector('aside'));rc();
  return {parity,secondParity,first,count,unsafe,active,rename,clicks,managementOk,restrictedOk,linkedOk,submits,recordingParity,classParity,noSource,cleared:!root.childElementCount};
 });
 assert.deepEqual(result,{parity:true,secondParity:true,first:8,count:2,unsafe:0,active:'<img src=x onerror=alert(1)> · 0',rename:true,clicks:2,managementOk:true,restrictedOk:true,linkedOk:true,submits:1,recordingParity:true,classParity:true,noSource:true,cleared:true});
 console.log('PASS library local pagination, DOM parity, escaped text, folder state and delegated actions');
}finally{await browser.close();}
