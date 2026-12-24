import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export * from './src/cabinet/teacher/reminders/reminders-api';",loader:'ts'},format:'esm',bundle:true,platform:'node',write:false});
const {parseReminderPage,createReminderApi}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const lesson={id:'a'.repeat(64),kind:'lesson',sourceId:uid(1),title:'Группа',scheduledAt:'2026-12-24T00:30:00Z',dueOn:null,readAt:null,classKind:'group',classId:uid(2)};
const invoice={id:'b'.repeat(64),kind:'overdue_invoice',sourceId:uid(3),title:'Ученик',scheduledAt:null,dueOn:'2026-12-23',readAt:'2026-12-24T00:10:00Z',classKind:null,classId:null};
const page={items:[lesson,invoice],nextOffset:null,lessonReminders:true,overdueInvoiceReminders:true,financeAvailable:true};
test('typed reminder projection admits only own visible settings, classes, dates and finance flag',()=>{
 assert.deepEqual(parseReminderPage(page,0),page);
 for(const invalid of [{...page,financeAvailable:false},{...page,lessonReminders:false},{...page,items:[{...lesson,classId:null}]},{...page,items:[{...invoice,dueOn:'2026-02-31'}]},{...page,items:[{...invoice,classId:uid(4)}]},{...page,items:[lesson,lesson]},{...page,nextOffset:1000}])assert.throws(()=>parseReminderPage(invalid,0));
});
test('mark read uses exact opaque ID, kind and source on one authorization path',async()=>{
 const calls=[];const api=createReminderApi(async(path,options)=>{calls.push({path,method:options?.method,body:options?.body});return options?.method==='PUT'?null:page;});
 assert.equal((await api.list()).items.length,2);await api.markRead(lesson);
 assert.deepEqual(calls,[{path:'reminders?offset=0',method:undefined,body:undefined},{path:'reminders/'+lesson.id+'/read',method:'PUT',body:{kind:'lesson',sourceId:lesson.sourceId}}]);
 await assert.rejects(api.markRead({...lesson,id:'../foreign'}));assert.equal(calls.length,2);
});
