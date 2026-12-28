import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {readFileSync,mkdirSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {TeacherFinanceRoute} from './index';import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
window.calls=[];window.actions=[];let failCancel=true;const m={pending:{}};
const today='2030-06-02',now=new Date(today+'T12:00:00+03:00');
const learner={membershipId:'a',studentName:'Учебный пример',programName:'ЕГЭ'},other={membershipId:'b',studentName:'Другой ученик',programName:'ОГЭ'};
const invoice={id:'i',membershipId:'a',studentName:learner.studentName,description:'Синтетический счёт',amount:1000,paid:0,dueOn:'2030-06-01',cancelledAt:null};
function App(){const [route,setRoute]=useState('analytics'),[data,setData]=useState({students:[learner,other],invoices:[invoice,{...invoice,id:'other',membershipId:'b',studentName:'Другой ученик',description:'Посторонний счёт'}],subscriptions:[{membershipId:'a',packageSize:8,lessonPrice:1200,baseLessonCount:1,updatedAt:'observed'}],lessons:[{id:'l',individualClassId:'c',title:'Занятие',participants:[{membershipId:'a'}]}],classes:[{id:'c',title:'Индивидуальный',studentMembershipId:'a',priceCurrency:'RUB',priceBasis:'lesson',priceAmount:1200}],groups:[{id:'g',title:'Учебная группа',members:[{membershipId:'a',isApproved:true},{membershipId:'b',isApproved:false}]}]}),[initialInvoiceId,setInvoice]=useState(''),[createInvoice,setCreate]=useState(false),[context,setContext]=useState(undefined);
 window.openScoped=(next,ctx,create=false)=>{setInvoice('');setRoute(next);setContext(ctx);setCreate(create);};
 const [state,setState]=useState({tab:'wallets',period:'month',date:today,weekDate:today,chartYear:'2030',from:'2030-06-01',to:today,historyFrom:'2030-06-01',historyTo:today});
 const send=async(c,payload)=>{window.calls.push({path:c.path,payload,mode:c.mode});if(c.path==='tuition-invoices'){const newInvoice={...invoice,id:'new',description:payload.description,amount:payload.amount,dueOn:payload.dueOn};setData(d=>({...d,invoices:[...d.invoices,newInvoice]}));return {id:'new'};}if(c.path.endsWith('/cancel')){if(failCancel){failCancel=false;throw Object.assign(Error('unknown'),{retrySameRequest:true});}setData(d=>({...d,invoices:d.invoices.map(i=>i.id==='i'?{...i,cancelledAt:today}:i)}));}if(c.path.startsWith('subscriptions/'))setData(d=>({...d,subscriptions:[{membershipId:'a',...payload,updatedAt:'new-revision'}]}));return {ok:true};};
 const write=c=>c.mode==='mutation'?performTeacherMutation(m,c.kind,()=>c.body,payload=>send(c,payload),()=> 'synthetic-request-id'):send(c,c.body);
 return <TeacherFinanceRoute data={data} route={route} state={state} today={today} now={now} read={true} writeAllowed={true} restricted={false} status="ready" paymentsLoading={false} paymentsError={false} initialInvoiceId={initialInvoiceId} createInvoice={createInvoice} initialLedger={context} onAction={a=>{window.actions.push(a);if(a.kind==='route'){setRoute(a.route);setInvoice(a.invoiceId??'');setCreate(!!a.create);setContext(a.ledger);}if(a.kind==='period')setState(s=>({...s,...a.patch}));if(a.kind==='invoice')setData(d=>({...d,['invoicePayments:'+a.id]:[]}));}} write={write} refresh={async()=>{}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/tokens.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(readFileSync(join(cwd,'../../../../../design-tokens.css')));}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/route.css"><div id="root"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port);
 assert.equal(await page.getByRole('button',{name:'Кошельки',exact:true}).count(),0,'no unsupported wallet tab');assert.equal(await page.getByRole('group',{name:'Вкладки аналитики'}).getByRole('button',{name:'Аналитика',exact:true}).getAttribute('aria-pressed'),'true','legacy wallet state resolves to analytics');
 await page.getByRole('button',{name:'Поступления',exact:true}).click();await page.getByText('Расходы, переводы и банковские остатки не учитываются.',{exact:true}).waitFor();await page.getByRole('button',{name:'Добавить доход'}).click();
 const income=page.getByRole('dialog',{name:'Добавить доход'});
 await income.getByRole('button',{name:/Синтетический счёт/}).click();await income.waitFor({state:'hidden'});
 assert.deepEqual((await page.evaluate(()=>window.actions.at(-1))),{kind:'route',route:'invoices',invoiceId:'i'});
 await page.getByRole('button',{name:'Записать полученную оплату',exact:true}).click();
 const payment=page.getByRole('dialog',{name:'Записать полученную оплату'});
 assert.match(await payment.getByText('Сумма счёта:',{exact:false}).innerText(),/Остаток к оплате: 1\s?000/);
 await payment.getByRole('button',{name:'Отмена',exact:true}).click();await payment.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.calls.length),0);
 const cancelOpen=page.getByRole('button',{name:'Отменить счёт',exact:true});
 const cancel=page.getByRole('dialog',{name:'Отменить счёт?'});
 await cancelOpen.click();await cancel.waitFor();assert(await cancel.getByRole('button',{name:'Отмена'}).evaluate(el=>el===document.activeElement));
 assert(await cancel.getByText(/Синтетический счёт/).isVisible());
 await page.keyboard.press('Escape');await cancel.waitFor({state:'hidden'});assert(await cancelOpen.evaluate(el=>el===document.activeElement));
 await cancelOpen.click();await cancel.getByRole('button',{name:'Отмена'}).click();await cancel.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.calls.length),0);
 await cancelOpen.click();await cancel.getByRole('button',{name:'Отменить счёт'}).click();await cancel.getByRole('alert').waitFor();
 assert.equal(await page.evaluate(()=>window.calls.length),1);assert(await cancel.getByRole('button',{name:'Отмена'}).isDisabled());
 await cancel.getByRole('button',{name:'Повторить'}).click();await cancel.waitFor({state:'hidden'});
 const cancels=await page.evaluate(()=>window.calls);assert.equal(cancels.length,2);assert.deepEqual(cancels[0],cancels[1]);assert.equal(cancels[0].path,'tuition-invoices/i/cancel');
 await page.getByRole('button',{name:'Новый счёт'}).click();
 const create=page.getByRole('dialog',{name:'Новый счёт'});
 await chooseSelect(create.getByRole('combobox'), 'a');await create.getByLabel('Назначение').fill('Новый синтетический счёт');await create.getByLabel('Сумма, ₽').fill('123.45');
 await create.getByRole('button',{name:'Сохранить'}).click();await create.waitFor({state:'hidden'});
 const newCall=await page.evaluate(()=>window.calls.at(-1));assert.equal(newCall.path,'tuition-invoices');assert.equal(newCall.payload.amount,123.45);
 await page.getByRole('button',{name:'Абонементы',exact:true}).click();await page.getByRole('button',{name:'Изменить: Учебный пример',exact:true}).click();
 const sub=page.getByRole('dialog',{name:'Настроить абонемент'});
 assert.match(await sub.getByText('Сохранённый пакет:',{exact:false}).innerText(),/8 занятий · 9\s?600/);
 assert.equal(await sub.getByLabel('Базовое число занятий').inputValue(),'1');
 assert(await sub.getByText('Остаток занятий автоматически не рассчитывается.',{exact:false}).isVisible());
 await sub.getByLabel('Размер пакета').fill('10');await sub.getByLabel('Цена урока, ₽').fill('0');await sub.getByRole('button',{name:'Сохранить'}).click();await sub.waitFor({state:'hidden'});
 const subCall=await page.evaluate(()=>window.calls.at(-1));assert.equal(subCall.path,'subscriptions/a');assert.equal(subCall.mode,'direct');assert.equal(subCall.payload.expectedUpdatedAt,'observed');assert.equal(subCall.payload.lessonPrice,0);assert.equal(subCall.payload.packageSize,10);
 const count=await page.evaluate(()=>window.calls.length);
 await page.evaluate(()=>window.openScoped('invoices',{classId:'g',classKind:'group'}));
 await page.getByText('Участники группы: Учебная группа',{exact:true}).waitFor();assert.equal(await page.getByText('Посторонний счёт',{exact:false}).count(),0);assert.ok(await page.getByText('Синтетический счёт',{exact:false}).count());
 await page.getByRole('button',{name:'Новый счёт'}).click();await create.waitFor();assert.equal(await create.getByRole('combobox').count(),1);await chooseSelect(create.getByRole('combobox'),'a');await create.getByText('Учебный пример',{exact:true}).waitFor();await create.getByRole('button',{name:'Отмена'}).click();await create.waitFor({state:'hidden'});
 await page.evaluate(()=>window.openScoped('invoices',{classId:'c',classKind:'individual',membership:'a',lessonId:'l'},true));
 await create.waitFor();assert.equal(await create.getByRole('combobox').count(),0);assert.equal(await create.getByLabel('Сумма, ₽').inputValue(),'');assert.ok(await create.getByText('Учебный пример',{exact:true}).isVisible());
 await create.getByRole('button',{name:/Тариф за занятие/}).click();assert.equal(await create.getByLabel('Сумма, ₽').inputValue(),'1200');
 if(process.env.TAS_FINANCE_SHOTS){mkdirSync(process.env.TAS_FINANCE_SHOTS,{recursive:true});await page.screenshot({path:join(process.env.TAS_FINANCE_SHOTS,'invoice-context.png')});}
 await create.getByRole('button',{name:'Отмена'}).click();await create.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.calls.length),count);
 await page.evaluate(()=>window.openScoped('subscriptions',{membership:'a'}));await sub.waitFor();assert.equal(await sub.getByRole('combobox').count(),0);await sub.getByRole('button',{name:'Отмена'}).click();await sub.waitFor({state:'hidden'});
 if(process.env.TAS_FINANCE_SHOTS)await page.screenshot({path:join(process.env.TAS_FINANCE_SHOTS,'subscription-context.png')});
 await page.evaluate(()=>window.openScoped('invoices',{membership:'stale'},true));await page.getByText('Выбранная запись недоступна.',{exact:false}).first().waitFor();assert.equal(await create.count(),0);assert.equal(await page.getByRole('button',{name:'Новый счёт'}).count(),0);assert.equal(await page.getByText('Посторонний счёт',{exact:false}).count(),0);
 await page.getByRole('button',{name:'Все ученики',exact:true}).click();await page.getByText('Посторонний счёт',{exact:false}).waitFor();assert.equal(await create.count(),0);await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.equal(await page.evaluate(()=>window.calls.length),count);
 assert.deepEqual(errors,[]);
 console.log('PASS: existing wallet limitations/income invoice route, synthetic single named invoice confirmation, Cancel/Escape zero writes, same-command retry, create invoice exact amount, subscription update expected revision and zero price, inherited group/member/lesson scopes, tariff hint, stale context, no implicit writes and mobile fit; in-memory only, no payment or external account.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
