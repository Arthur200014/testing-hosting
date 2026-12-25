import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {TeacherLibraryRoute} from './index';import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
window.calls=[];window.refreshes=0;let fail=true;const pending={pending:{}};
const material=(id,title,canManage,canReuse)=>({id,title,url:'',fileId:'file-'+id,fileName:id+'.pdf',sizeBytes:199,contentType:'application/pdf',revision:4,folderId:'f',createdAt:'2030-01-01',canManage,canReuse});
const seed={materials:[material('m1','Контрольная',true,true),material('m2','Только чтение',false,false)],nativeTasks:[{id:'task',title:'Шаблон №1',prompt:'Условие',programId:'p1',createdAt:'2030-01-01'}],libraryFolders:[{id:'f',title:'ЕГЭ',revision:3}],programs:[{id:'p1',displayName:'ЕГЭ'}],classes:[{id:'c1',kind:'individual',title:'Класс Анны',studentMembershipId:'a',isArchived:false}],students:[{membershipId:'a',programId:'p1'}],lessons:[{id:'l1',title:'Урок',lessonAt:'2030-01-01T10:00:00Z',individualClassId:'c1',participants:[]}],recordings:[]};
function App(){
 const [data,setData]=useState(seed),[section,setSection]=useState('materials'),[filters,setFilters]=useState({query:'',kind:'all',programId:'',sort:'newest',folderId:'',selected:''});
 const write=cmd=>performTeacherMutation(pending,cmd.kind,()=>cmd.body,async payload=>{window.calls.push({path:cmd.path,payload});if(cmd.path.endsWith('/rename')&&fail){fail=false;throw Error('network');}
  if(cmd.path.endsWith('/rename'))setData(old=>({...old,materials:old.materials.map(m=>m.id==='m1'?{...m,title:payload.title,revision:5}:m)}));return {id:'saved'};},()=> 'idempotent');
 return <TeacherLibraryRoute data={data} filters={filters} page={1} section={section} status="ready" interactiveEnabled={false} onAction={a=>{if(a.kind==='filter')setFilters(f=>({...f,...a.patch}));if(a.kind==='select')setFilters(f=>({...f,selected:a.key}));if(a.kind==='section')setSection(a.section);if(a.kind==='assign')window.calls.push(a);}} write={write} upload={async d=>{window.calls.push({upload:d.file.name,title:d.title,requestId:d.requestId});}} download={async(id,name)=>{window.calls.push({download:id,name});}} recordingSource={async id=>'https://example.com/recording'} refresh={async()=>{window.refreshes++;}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/route.css"><div id="root"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByRole('button',{name:/Контрольная/}).click();
 await page.getByRole('button',{name:'Скачать файл'}).click();
 const aside=page.getByRole('complementary',{name:'Сведения о материале'});
 await aside.getByText('Управление материалом').click();
 await aside.getByRole('button',{name:'Переименовать'}).click();
 const modal=page.getByRole('dialog',{name:'Переименовать материал'});
 await modal.getByLabel('Название').fill('Отмена');
 await modal.getByRole('button',{name:'Отмена'}).click();
 assert.equal(await page.evaluate(()=>window.calls.length),1);
 await aside.getByRole('button',{name:'Переименовать'}).click();
 await modal.getByLabel('Название').fill('Новая контрольная');
 await modal.getByRole('button',{name:'Сохранить'}).click();
 await modal.getByRole('alert').waitFor();
 assert.equal(await modal.getByLabel('Название').isDisabled(),true);
 await modal.getByRole('button',{name:'Повторить'}).click();
 await modal.waitFor({state:'hidden'});
 await page.locator('.tas-lib-item').filter({hasText:'Новая контрольная'}).waitFor();
 const calls=await page.evaluate(()=>window.calls);
 assert.deepEqual(calls[0],{download:'file-m1',name:'m1.pdf'});
 assert.deepEqual(calls[1],calls[2]);assert.equal(calls[1].payload.expectedRevision,4);
 await page.getByRole('button',{name:'Прикрепить',exact:true}).click();
 const attach=page.getByRole('dialog',{name:'Прикрепить материал'});
 await chooseSelect(attach.getByRole('combobox'), 'lesson:l1');
 await attach.getByRole('button',{name:'Сохранить'}).click();await attach.waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).path,'lesson-materials');
 await page.getByRole('button',{name:/Только чтение/}).click();
 assert.equal(await aside.getByRole('button',{name:'Прикрепить',exact:true}).count(),0);
 assert.equal(await aside.getByRole('button',{name:'Переименовать'}).count(),0);
 await page.getByRole('button',{name:'Загрузить файл'}).click();
 const upload=page.getByRole('dialog',{name:'Загрузить файл'});
 await upload.getByLabel('Файл').setInputFiles({name:'one.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.0')});
 await upload.getByRole('button',{name:'Сохранить'}).click();await upload.waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).upload,'one.pdf');
 await page.getByRole('tab',{name:'Записи занятий'}).click();
 await page.getByText('Записей занятий пока нет.').waitFor();
 await page.setViewportSize({width:320,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
 console.log('PASS: protected download delegation, read-only permissions, cancel, rename idempotent retry with expected revision, real attach endpoint selector, upload fixture, recordings tab, 320px layout.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
