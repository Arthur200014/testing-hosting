import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const groups=[
 {track:{exam:'ОГЭ',subject:'Математика'},numbers:[1,2,3,4,5],label:'1–5'},
 {track:{exam:'ЕГЭ',subject:'Информатика'},numbers:[19,20,21],label:'19–21'}
];
const json=(r,body,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
test('shared stimulus conflict actions and selection preservation in teacher/student constructors', {timeout:300000},async()=>{
 const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const screenshots=process.env.TAS_STIMULUS_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});
 try{for(const role of ['teacher','student'])for(const {track,numbers,label} of groups){
  const width=role==='teacher'?1440:390,context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  try{
   await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
   let mode='ambiguous_selections';const requests=[],unexpected=[],errors=[],external=[],code='insufficient_stimulus_group',topics=numbers.map(number=>({...track,number,topic:'Тема '+number,subtopic:null,count:10}));
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==fixture.origin){external.push(u.origin);return r.abort();}
    if(u.pathname.endsWith('/practice/catalog'))return json(r,{tracks:[track],topics,banks:[],difficulties:[],variantCollections:[],skillCategories:[]});
    if(u.pathname.endsWith('/practice/variants')&&r.request().method()==='POST'){
     requests.push({body:r.request().postDataJSON(),authorized:!!r.request().headers().authorization,role:u.pathname.includes('/teacher/')?'teacher':'student'});
     if(mode==='legacy')return json(r,{code},409);
     if(mode==='malformed')return json(r,{code,reason:'SENSITIVE_RAW_REASON',numbers:['<script>UNTRUSTED</script>',Infinity],message:'SENSITIVE_RAW_MESSAGE'},409);
     return json(r,{code,reason:mode,numbers:[...numbers].reverse(),message:'SENSITIVE_RAW_MESSAGE'},409);
    }
    if(r.request().method()==='POST'&&/\/practice\//.test(u.pathname)){unexpected.push(u.pathname);return r.abort();}
    return r.continue();
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
   if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
   if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
   const root=page.locator('[data-practice-role='+role+']');await root.waitFor();
   const first=root.locator('[data-practice-number="'+numbers[0]+'"]'),second=root.locator('[data-practice-number="'+numbers[1]+'"]');
   await first.waitFor();
   const add=row=>row.getByRole('button',{name:/^Добавить/}).first(),remove=row=>row.getByRole('button',{name:/^Убрать/}).first(),count=row=>row.locator('strong[aria-live=polite]').first();
   await add(first).click();await add(first).click();await add(second).click();
   const create=root.getByRole('button',{name:'Создать вариант'}),alert=root.getByRole('alert');
   await create.click();await alert.filter({hasText:'не повторяя номер'}).waitFor();
   assert.match(await alert.textContent(),new RegExp('№ '+label));assert.equal(await count(first).textContent(),'2');assert.equal(await count(second).textContent(),'1');
   assert.deepEqual(requests[0].body.selections,[{number:numbers[0],count:2},{number:numbers[1],count:1}]);
   assert.equal(await create.isEnabled(),true);
   mode='no_compatible_family';await remove(first).click();await create.click();
   await alert.filter({hasText:'Измените банк, тему или сложность'}).waitFor();
   assert.match(await alert.textContent(),new RegExp('№ '+label));
   assert.match(await alert.textContent(),/оставьте один номер/);
   assert.equal(await count(first).textContent(),'1');assert.equal(await count(second).textContent(),'1');
   assert.deepEqual(requests[1].body.selections,[{number:numbers[1],count:1},{number:numbers[0],count:1}]);
   assert.notEqual(requests[0].body.id,requests[1].body.id);
   if(screenshots)await page.screenshot({path:screenshots+'/'+role+'-'+label+'.png'});
   mode='legacy';await create.click();await alert.filter({hasText:'Проверьте выбранные номера'}).waitFor();
   assert.doesNotMatch(await alert.textContent(),/№|ОГЭ|1–5/);
   assert.deepEqual(requests[2].body,requests[1].body,'same retry ID and unchanged selections');
   mode='malformed';await create.click();await alert.filter({hasText:'Проверьте выбранные номера'}).waitFor();
   assert.doesNotMatch(await alert.textContent(),/SENSITIVE|UNTRUSTED|script|№|insufficient_stimulus_group/);
   assert.deepEqual(requests[3].body,requests[1].body);
   assert.equal(await count(first).textContent(),'1');assert.equal(await count(second).textContent(),'1');
   assert.ok(requests.every(x=>x.authorized&&x.role===role));assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   console.log('PASS',role,label,'ambiguous + no family + legacy + malformed; selections and retry preserved; mock 409 only');
  }finally{await context.close();}
 }}finally{await browser.close();await fixture.close();}
});
