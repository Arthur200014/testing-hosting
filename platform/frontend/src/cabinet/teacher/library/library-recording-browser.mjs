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
window.calls=[];window.actions=[];let fail=true;const pending={pending:{}};
const material={id:'m',title:'Материал',url:'https://example.com/material',fileId:null,revision:7,folderId:null,createdAt:'2030-01-01',canManage:true,canReuse:true};
const lesson={id:'l',title:'Урок',lessonAt:'2030-01-01T10:00:00Z',individualClassId:'c',participants:[]},other={...lesson,id:'other'};
const baseline={materials:[material],nativeTasks:[],libraryFolders:[{id:'f',title:'Папка',revision:2}],classes:[{id:'c',kind:'individual',title:'Класс',studentMembershipId:'a',isArchived:false}],lessons:[lesson,other],classMaterialLinks:[{id:'bind',materialId:'m',individualClassId:'c'}],recordings:[{id:'rec',lessonId:'l',title:'Запись текущая',sourceUrl:'https://example.com/recording',revision:3,isAvailable:true,accessUntil:null,lessonAt:lesson.lessonAt,individualClassId:'c'},{id:'outside',lessonId:'other',title:'Чужая запись контекста',sourceUrl:'https://example.com/other',revision:1,isAvailable:true,lessonAt:lesson.lessonAt,individualClassId:'c'}]};
function App(){const [data,setData]=useState(baseline),[section,setSection]=useState('recordings'),[context,setContext]=useState({classId:'c',classKind:'individual',lessonId:'l'}),[filters,setFilters]=useState({query:'',kind:'all',programId:'',sort:'newest',folderId:'',selected:''});
 const write=cmd=>performTeacherMutation(pending,cmd.kind,()=>cmd.body,async payload=>{window.calls.push({path:cmd.path,payload});if(cmd.path.endsWith('/unlink'))setData(d=>({...d,classMaterialLinks:[]}));if(cmd.path.endsWith('/move'))setData(d=>({...d,materials:d.materials.map(m=>({...m,folderId:payload.folderId,revision:m.revision+1}))}));if(cmd.path.endsWith('/delete')){if(fail){fail=false;throw Error('network');}setData(d=>({...d,materials:[]}));}if(cmd.path==='library-folders')setData(d=>({...d,libraryFolders:[...d.libraryFolders,{id:'new-folder',title:payload.title,revision:1}]}));if(cmd.path==='recordings')setData(d=>({...d,recordings:[...d.recordings,{...payload,id:'new-rec',revision:1,lessonAt:lesson.lessonAt,individualClassId:'c'}]}));if(cmd.path==='recordings/rec/edit')setData(d=>({...d,recordings:d.recordings.map(r=>r.id==='rec'?{...r,...payload,revision:4}:r)}));return {id:'saved'};},()=> 'synthetic-request-id');
 return <TeacherLibraryRoute data={data} filters={filters} page={1} section={section} status="ready" interactiveEnabled={false} recordingContext={context} onAction={a=>{window.actions.push(a);if(a.kind==='section'){setSection(a.section);if(a.section==='materials')setContext(null);}if(a.kind==='recording-all')setContext(null);if(a.kind==='select')setFilters(f=>({...f,selected:a.key}));if(a.kind==='filter')setFilters(f=>({...f,...a.patch}));}} write={write} upload={async()=>{}} download={async()=>{}} recordingSource={async id=>{window.calls.push({source:id});return 'https://example.com/recording';}} refresh={async()=>{}}/>;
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
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5000);const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByText('Запись текущая',{exact:true}).waitFor();assert.equal(await page.getByText('Чужая запись контекста',{exact:true}).count(),0);
 await page.getByRole('button',{name:'Получить ссылку'}).click();assert.equal(await page.getByRole('link',{name:/Открыть источник/}).getAttribute('href'),'https://example.com/recording');
 assert.deepEqual((await page.evaluate(()=>window.calls.at(-1))),{source:'rec'});
 await page.getByRole('button',{name:'Добавить ссылку на запись'}).click();
 const create=page.getByRole('dialog',{name:'Ссылка на запись'});
 assert.equal(await selectValue(create.getByRole('combobox')),'l');assert.equal(await create.getByRole('combobox').isDisabled(),true);
 await create.getByLabel('Название').fill('Новая запись');await create.getByLabel('HTTPS-ссылка').fill('https://example.com/new');
 await create.getByRole('button',{name:'Сохранить'}).click();await create.waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).payload.lessonId,'l');
 await page.getByRole('button',{name:'Изменить запись: Запись текущая',exact:true}).first().click();
 const edit=page.getByRole('dialog',{name:'Изменить запись'});
 await edit.getByLabel('Название').fill('Отредактированная запись');
 await edit.getByRole('button',{name:'Сохранить'}).click();await edit.waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).payload.expectedRevision,3);
 await page.getByRole('button',{name:'К занятию',exact:true}).click();
 assert.equal((await page.evaluate(()=>window.actions.at(-1))).kind,'recording-return');
 await page.getByRole('button',{name:'Вся библиотека записей'}).click();await page.getByText('Чужая запись контекста',{exact:true}).waitFor();
 await page.getByRole('tab',{name:'Материалы',exact:true}).click();await page.getByRole('button',{name:/Материал ·/}).count();
 await page.locator('.tas-lib-item').first().click();await page.getByText('Управление материалом').click();
 assert.equal(await page.getByRole('button',{name:'Удалить: Материал',exact:true}).isDisabled(),true);
 const closeBinding=page.getByRole('button',{name:'Снять привязку',exact:true});
 const binding=page.getByRole('dialog',{name:'Снять привязку?',exact:true});
 const beforeUnlink=await page.evaluate(()=>window.calls.length);
 await closeBinding.click();await binding.waitFor();assert(await binding.getByRole('button',{name:'Отмена'}).evaluate(el=>el===document.activeElement));
 await page.keyboard.press('Escape');await binding.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.calls.length),beforeUnlink);
 await closeBinding.click();await binding.getByRole('button',{name:'Снять привязку',exact:true}).click();await binding.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.calls.filter(row=>row.path?.endsWith('/unlink')).length),1);
 await page.getByRole('button',{name:'Переместить'}).click();const move=page.getByRole('dialog',{name:'Переместить материал'});
 await chooseSelect(move.getByRole('combobox'), 'f');await move.getByRole('button',{name:'Сохранить'}).click();await move.waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).payload.folderId,'f');
 await page.getByRole('button',{name:'Создать папку'}).click();const folder=page.getByRole('dialog',{name:'Создать папку'});
 await folder.getByLabel('Название').fill('Новая папка');await folder.getByRole('button',{name:'Сохранить'}).click();await folder.waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).path,'library-folders');
 const deleteOpen=page.getByRole('button',{name:'Удалить: Материал',exact:true}),del=page.getByRole('dialog',{name:'Удалить материал?'});
 const before=await page.evaluate(()=>window.calls.length);
 await deleteOpen.click();await del.waitFor();assert(await del.getByRole('button',{name:'Отмена'}).evaluate(el=>el===document.activeElement));assert(await del.getByText('Материал',{exact:true}).isVisible());
 await page.keyboard.press('Escape');await del.waitFor({state:'hidden'});assert(await deleteOpen.evaluate(el=>el===document.activeElement));
 await deleteOpen.click();await del.getByRole('button',{name:'Отмена'}).click();await del.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.calls.length),before);
 await deleteOpen.click();await del.getByRole('button',{name:'Удалить'}).click();await del.getByRole('alert').waitFor();
 assert.equal(await page.evaluate(()=>window.calls.length),before+1);
 assert.equal(await del.getByRole('button',{name:'Отмена'}).isDisabled(),true);
 await del.getByRole('button',{name:'Повторить'}).click();await del.waitFor({state:'hidden'});
 const deletes=await page.evaluate(()=>window.calls.filter(c=>c.path?.endsWith('/delete')));assert.equal(deletes.length,2);assert.deepEqual(deletes[0],deletes[1]);assert.equal(deletes[0].path,'materials/m/delete');assert.equal(deletes[0].payload.expectedRevision,8);
 await page.getByRole('heading',{name:'Библиотека',exact:true}).waitFor();await page.waitForFunction(()=>document.activeElement?.textContent==='Библиотека');
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
 console.log('PASS: assigned lesson recording isolation, ACL source callback, locked lesson create/edit revision, return/all context, material unlink protection, move/folder create, single delete confirmation, Cancel/Escape zero writes and scoped same-request retry; synthetic memory only.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
