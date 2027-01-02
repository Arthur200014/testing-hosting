import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherPassword} from '../../../../react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
// Synthetic two-page letter PDF, link and opening action must never execute.
const stream='BT /F1 28 Tf 40 700 Td (Synthetic math PDF) Tj ET\n0 0 1 RG 2 w 70 500 m 170 400 l 260 500 l S\n';
const stream2='BT /F1 28 Tf 90 650 Td (Second page) Tj ET\n1 0 0 RG 3 w 40 400 m 300 500 l S\n';
const objs=['<< /Type /Catalog /Pages 2 0 R /OpenAction 8 0 R >>','<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R /Annots [7 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 9 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream','<< /Type /Annot /Subtype /Link /Rect [20 600 400 750] /A << /S /URI /URI (https://invalid.example/should-not-fetch) >> >>','<< /S /JavaScript /JS (app.alert\\(Synthetic PDF scripting must not run\\)) >>','<< /Length '+Buffer.byteLength(stream2)+' >>\nstream\n'+stream2+'endstream'];
let body='%PDF-1.7\n',offsets=[0];for(const [i,obj] of objs.entries()){offsets.push(Buffer.byteLength(body));body+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
const xref=Buffer.byteLength(body);body+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
const bytes=Buffer.from(body);
const fixture=await makeIntegrationFixture({pdfSamples:[{title:'Synthetic good PDF',bytes},{title:'Synthetic denied PDF',bytes,status:403},{title:'Synthetic empty PDF',bytes:Buffer.alloc(0)},{title:'Synthetic invalid PDF',bytes:Buffer.from('not pdf')},{title:'Synthetic slow PDF',bytes,delay:600}]});
assert.equal(fixture.manifest.schema,11);assert.equal(fixture.manifest.files.length,38);
for(const [name,size,hash] of [['pdf-preview-6-2-108.mjs',454669,'e0be3863c23c8af2305b16548febd58e7f8874a460253317d7771cddbc1c0f6d'],['pdf-preview-worker-6-2-108.mjs',1262398,'0613f41490dd6aaceed7a93fbbd38c85e6d6aa60474b6588c6e7709cfbe18cb3'],['pdf-preview-license-6-2-108.txt',10174,'0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594']]){
 const row=fixture.manifest.files.find(f=>f.fileName===name);assert.equal(row.bytes,size);assert.equal(row.sha256,hash);
 const value=await readFile(new URL('../../../../react-cabinets-dist/'+name,import.meta.url));assert.equal(createHash('sha256').update(value).digest('hex'),hash);
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
const requests=[],dialogs=[],errors=[];await ctx.route('**/*',r=>{
 requests.push(r.request().url());const url=new URL(r.request().url());
 if(url.origin!==fixture.origin)return r.abort('blockedbyclient');
 // This PDF-only fixture intentionally keeps Telegram disabled; explicitly
 // answer the exact same-origin public status read without hiding failures.
 if(url.pathname==='/api/v1/telegram/auth/status'&&r.request().method()==='GET')return r.fulfill({json:{enabled:false}});
 return r.continue();
});
const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));p.on('dialog',d=>{dialogs.push(d.message());void d.dismiss()});
const out=process.env.SCREENSHOT_DIR||'/tmp/tas-pdf-slice/screenshots';await mkdir(out,{recursive:true});
try{
 await p.goto(fixture.url+'teacher.html');
 await p.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();await p.getByRole('button',{name:'Повторить',exact:true}).click();
 await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await p.getByRole('button',{name:'Войти',exact:true}).click();
 await chooseSelect(p.getByRole('combobox',{name:'Выберите кабинет'}), 'north');await p.getByRole('button',{name:'Войти',exact:true}).click();
 await p.locator('.tas-cab-frame[data-cabinet-role="teacher"]').waitFor();await p.locator('[data-cabinet-nav=library]').click();
 await p.setViewportSize({width:1363,height:900});
 const emptyPane=p.getByRole('complementary',{name:'Область предпросмотра'});await emptyPane.waitFor();
 const firstCatalog=await p.getByRole('region',{name:'Каталог материалов'}).boundingBox(),firstPane=await emptyPane.boundingBox();
 assert.ok(firstPane.x>firstCatalog.x+firstCatalog.width-3,'Permanent preview is on the right at 1363');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await p.screenshot({path:join(out,'media-catalog-1363.png')});
 const choose=async title=>p.getByRole('button',{name:new RegExp(title)}).click();
 const preview=async()=>p.getByRole('button',{name:'Предпросмотр PDF',exact:true}).click();
 await choose('Synthetic good PDF');
 assert.equal(requests.filter(u=>u.includes('pdf-preview-')||u.endsWith('/content')).length,0,'lazy until explicit user action');
 await preview();await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
 const canvas=p.getByRole('img',{name:'Первая страница PDF'});await canvas.waitFor();
 const pixels=await canvas.evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]<30&&d[i+1]<30&&d[i+2]<30&&d[i+3]>100)n++;return n});assert.ok(pixels>200,pixels);
 const protectedCalls=requests.filter(u=>u.endsWith('/content')).length;
 const firstImage=await canvas.evaluate(c=>c.toDataURL());
 const next=p.getByRole('button',{name:'Следующая страница PDF',exact:true});
 const prev=p.getByRole('button',{name:'Предыдущая страница PDF',exact:true});
 assert.equal(await prev.getAttribute('aria-disabled'),'true');
 await next.click();await p.getByText('Страница 2 из 2',{exact:true}).waitFor();
 const second=p.getByRole('img',{name:'Страница 2 PDF',exact:true});await second.waitFor();
 assert.notEqual(await second.evaluate(c=>c.toDataURL()),firstImage,'second actual page differs from first');
 assert.equal(await next.getAttribute('aria-disabled'),'true');
 await prev.click();await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
 assert.equal(await canvas.evaluate(c=>c.toDataURL()),firstImage);
 assert.equal(requests.filter(u=>u.endsWith('/content')).length,protectedCalls,'page flips never refetch source bytes');

 assert.equal(await p.locator('.tas-lib-pdf iframe,.tas-lib-pdf a,.tas-lib-pdf script').count(),0);
 await p.setViewportSize({width:1440,height:900});
 const detailPane=p.getByRole('complementary',{name:'Сведения о материале'});assert.ok((await detailPane.boundingBox()).x>(await p.getByRole('region',{name:'Каталог материалов'}).boundingBox()).x);
 await canvas.scrollIntoViewIfNeeded();await p.screenshot({path:join(out,'pdf-desktop.png')});
 await p.setViewportSize({width:390,height:844});await canvas.scrollIntoViewIfNeeded();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.screenshot({path:join(out,'pdf-mobile.png')});
 await p.setViewportSize({width:1440,height:900});
 await p.getByRole('button',{name:'Закрыть PDF'}).click();assert.equal(await p.locator('.tas-lib-pdf canvas').count(),0);
 await p.setViewportSize({width:390,height:844});
 // Unavailable canvas/WebView must fall back, without attempting a protected fetch.
 const countBefore=requests.filter(u=>u.endsWith('/content')).length;
 await p.evaluate(()=>{window.originalGetContext=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(){return null;};});
 await preview();await p.getByText('Предпросмотр недоступен. Полный PDF можно скачать.',{exact:true}).waitFor();assert.equal(requests.filter(u=>u.endsWith('/content')).length,countBefore);
 await p.evaluate(()=>{HTMLCanvasElement.prototype.getContext=window.originalGetContext;delete window.originalGetContext;});
 await p.setViewportSize({width:1440,height:900});await p.getByRole('button',{name:'Закрыть PDF'}).click();

 for(const title of ['Synthetic denied PDF','Synthetic empty PDF','Synthetic invalid PDF']){
  await choose(title);await preview();await p.getByText('Предпросмотр недоступен. Полный PDF можно скачать.',{exact:true}).waitFor();
  assert.equal(await p.getByRole('img',{name:'Первая страница PDF'}).count(),0);
  assert.equal(await p.getByRole('button',{name:'Скачать файл'}).isEnabled(),true);
 }
 await choose('Synthetic slow PDF');await preview();await choose('Synthetic denied PDF');await preview();
 await p.getByText('Предпросмотр недоступен. Полный PDF можно скачать.',{exact:true}).waitFor();await p.waitForTimeout(800);
 assert.equal(await p.getByRole('img',{name:'Первая страница PDF'}).count(),0);
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 assert.ok(!requests.some(u=>u.includes('invalid.example')));
 assert.ok(!requests.some(u=>u.includes('pdf.sandbox')));
 console.log('PASS actual built strict-manifest PDF: integrity, lazy load, authentic protected read, first-page canvas '+pixels+' ink pixels, desktop/mobile, 403/empty/invalid, selection cancellation, download fallback, no scripting/link/external requests');
}finally{await ctx.close();await browser.close();await fixture.close();}
