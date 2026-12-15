// Exercises the shared lesson UI in isolation, then the #18 result flow
// using only a mock student profile and a mock result provider.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const source = await readFile(new URL('../shared/interactive/v1/interactive-lesson-ui.js', import.meta.url), 'utf8');
const worksheet = await readFile(new URL('../shared/interactive/v1/worksheet-pdf.js', import.meta.url), 'utf8');
const origin = 'http://127.0.0.1:8767';
const browser = await chromium.launch({ executablePath: process.env.GUIDE_CHROMIUM || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><html lang="ru"><meta charset="utf-8"><body><input id="host"></body></html>' });
    if (url === origin + '/worksheet-pdf.js') return route.fulfill({ contentType: 'text/javascript', body: worksheet });
    if (url === origin + '/ui.js') return route.fulfill({ contentType: 'text/javascript', body: source });
    return route.abort();
  });
  await page.goto(origin);
  const name = '<b>Тест</b>';
  await page.evaluate(async name => {
    const { createInteractiveLessonUI } = await import('/ui.js');
    window.events = [];
    window.ui = createInteractiveLessonUI({
      callbacks: {
        onTeacherCode(code) { window.events.push(code); window.ui.showTeacherActions(); },
        onRestoreLesson() {
          window.ui.closeModal();
          window.ui.showJoin(false);
          window.ui.setSession({ role: 'teacher', name: 'Учитель', joined: true });
          window.ui.setStatus('online');
          const participant = { online: true, role: 'student', userId: 'demo', name };
          window.ui.setMembers({ a: participant, b: participant, c: { ...participant, userId: 'offline', online: false } });
        },
        onUndo() { window.events.push('undo'); },
        onLeave() { window.events.push('leave'); },
        onClear() { window.events.push('clear'); }
      }
    });
  }, name);
  await page.click('#joinFab');
  assert.equal(await page.locator('#lessonActions button').count(), 1);
  await page.click('#lessonActions button');
  await page.fill('#teacherCode', '  test  ');
  await page.press('#teacherCode', 'Enter');
  await page.click('#lessonActions button');
  for (const id of ['boardToolbar', 'boardClear', 'sessionPanel', 'sessionMembers', 'sessionCount']) {
    await page.waitForSelector('#' + id, { state: 'visible' });
    const rect = await page.locator('#' + id).boundingBox();
    assert(rect.x >= 0 && rect.x + rect.width <= 320 && rect.y >= 0 && rect.y + rect.height <= 568, id);
  }
  assert.equal(await page.textContent('#sessionMembers'), name);
  assert.equal(await page.locator('#sessionMembers b').count(), 0);
  assert.equal(await page.textContent('#sessionCount'), '1/2 учеников');
  await page.evaluate(() => window.ui.setSession({ role:'teacher', joined:true, studentLimit:1 }));
  assert.equal(await page.textContent('#sessionCount'), '1/1 учеников');
  assert.equal(await page.getByRole('button',{name:'Выйти из урока'}).isVisible(),true);
  await page.getByRole('button',{name:'Выйти из урока'}).click();
  await page.click('#boardClear');
  await page.focus('#host');
  await page.keyboard.press('Control+z');
  await page.click('[data-board-tool="pen"]');
  await page.keyboard.press('Control+z');
  await page.evaluate(() => {
    window.ui.setSession({ role: 'student', joined: true, name: 'Тест' });
    document.getElementById('boardClear').click();
    window.ui.setStatus('offline', 'Нет связи');
    window.ui.setVerification('Проверено');
  });
  assert.equal(await page.textContent('#sessionStatus'), 'Нет связи');
  assert.equal(await page.isVisible('#boardClear'), false);
  await page.evaluate(() => window.ui.setStatus('online'));
  assert.equal(await page.textContent('#sessionStatus'), 'Проверено');
  await page.evaluate(() => { window.ui.dispose(); window.ui.dispose(); });
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('.interactive-lesson-ui').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.events), ['test', 'leave', 'clear', 'undo']);
  await page.evaluate(async () => {
    const {createInteractiveLessonUI}=await import('/ui.js');
    window.formUI=createInteractiveLessonUI({maskStudentCode:true,widthMax:10,theme:{layerToolbar:10010},callbacks:{onStudentCode(){}}});
  });
  await page.click('#joinFab');
  await page.getByRole('button',{name:'Войти как ученик'}).click();
  assert.equal(await page.locator('#studentCode').getAttribute('type'),'password');
  assert.equal(await page.locator('#studentCode').getAttribute('placeholder'),'ЛИЧНЫЙ КОД');
  assert.equal(await page.locator('#boardWidth').getAttribute('max'),'10');
  assert.equal(await page.locator('#boardToolbar').evaluate(node=>getComputedStyle(node).zIndex),'10010');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.formUI.dispose());
  // A standalone sheet may draw before any session exists. This grants no
  // teacher-only session actions, and a joined student must lose clear access.
  await page.evaluate(async () => {
    const {createInteractiveLessonUI} = await import('/ui.js');
    window.events = [];
    window.sheet = createInteractiveLessonUI({
      standaloneTools: true,
      callbacks: {
        onCreateLesson(limit) { window.events.push(limit); window.sheet.closeModal(); },
        onRestoreLesson() { window.events.push('restore'); window.sheet.closeModal(); },
        onTool(tool) { window.events.push(tool); },
        onUndo() { window.events.push('undo'); },
        onClear() { window.events.push('clear'); },
        onPull() { window.events.push('pull'); }
      }
    });
  });
  assert.equal(await page.isVisible('#boardToolbar'), true);
  assert.equal(await page.isVisible('#sessionPanel'), false);
  assert.equal(await page.isVisible('#boardPull'), false);
  await page.click('[data-board-tool="pen"]');
  await page.keyboard.press('Control+z');
  await page.getByRole('button', {name:'Очистить записи листа'}).click();
  for (const create of [false, true]) {
    await page.click('#joinFab');
    await page.getByRole('button', {name:'Войти как учитель'}).click();
    assert.equal(await page.locator('#roomLimit').inputValue(), '1');
    assert.equal(await page.locator('#teacherCode').count(), 0);
    await page.selectOption('#roomLimit', '2');
    await page.getByRole('button', {name:create ? 'Создать урок' : 'Восстановить урок'}).click();
  }
  await page.evaluate(() => {
    window.sheet.setSession({ role:'student', joined:true });
    document.getElementById('boardClear').click();
    document.getElementById('boardPull').click();
  });
  assert.equal(await page.isVisible('#boardClear'), false);
  await page.evaluate(() => window.sheet.setSession({role:'', joined:false, visible:false}));
  await page.click('#boardClear');
  await page.evaluate(() => window.sheet.dispose());
  assert.deepEqual(await page.evaluate(() => window.events), ['pen', 'undo', 'clear', 'restore', 2, 'clear']);
  assert.deepEqual(errors, []);
  console.log('PASS: standalone lesson UI, names, access by role, connectivity, scoped undo and disposal');
  // Open the real #18 guide without loading Firebase or writing to GAS.
  const quizPage = await browser.newPage({ viewport: { width: 390, height: 810 }, reducedMotion: 'reduce' });
  quizPage.setDefaultTimeout(7500);
  const guidePath = '/testing-hosting/EGA/18/gaid.html';
  const guide = await readFile(new URL('../EGA/18/gaid.html', import.meta.url), 'utf8');
  const results = [], remote = [], guideErrors = [];
  let validations = 0;
  quizPage.on('pageerror', e => guideErrors.push(e.name));
  quizPage.on('websocket', () => remote.push('websocket'));
  await quizPage.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin) {
      if (url.pathname === guidePath) return route.fulfill({ contentType: 'text/html;charset=UTF-8', body: guide });
      const module = /^\/testing-hosting\/(shared\/interactive\/v1\/[a-z0-9-]+\.js)$/.exec(url.pathname);
      if (module) return route.fulfill({
        contentType: 'text/javascript;charset=UTF-8',
        body: await readFile(new URL('../' + module[1], import.meta.url), 'utf8')
      });
    }
    if (url.hostname === 'script.google.com') {
      if (request.method() === 'GET') {
        const callback = url.searchParams.get('callback');
        assert.equal(url.searchParams.get('action'), 'validateStudent');
        assert.equal(url.searchParams.get('code'), 'SYN18');
        assert.match(callback, /^[a-zA-Z0-9_]+$/);
        validations++;
        return route.fulfill({ contentType: 'text/javascript', body:
          callback + '({"ok":true,"student":{"studentId":"qa18","studentName":"Тестовый профиль"}});' });
      }
      if (request.method() === 'POST') {
        const row = request.postDataJSON();
        results.push(row);
        return route.fulfill({ json: { ok: true, saved: true, eventId: row.eventId },
          headers: { 'Access-Control-Allow-Origin': origin } });
      }
    }
    if (['document','script','fetch','xhr'].includes(request.resourceType()))
      remote.push(url.hostname);
    return route.abort();
  });
  await quizPage.goto(origin + guidePath, { waitUntil: 'domcontentloaded' });
  await quizPage.locator('#guideResultSolo').click();
  await quizPage.locator('#guideResultCode').fill('SYN18');
  await quizPage.locator('#guideResultSignIn').click();
  const answerKey = [2,0,3,1,1,2,0,1,2,1,0,2,1,0,1,0,2,1,0,1,1,2,1,0,1,1,1,1,1,1,1,2];
  const send = quizPage.locator('#guideResultSend');
  const selectAnswer = i => quizPage.locator(
    '#guideResultDialog input[data-result-question="' + (5 + Math.floor(i / 4)) + ':' + (i % 4) + '"][value="' + answerKey[i] + '"]'
  ).check();
  for (let i = 0; i < 32; i++) {
    await selectAnswer(i);
    await quizPage.waitForFunction(count =>
      document.querySelector('#guideResultStatus')?.textContent?.startsWith('Отвечено: ' + count + '/32.'), i + 1);
    if (i === 30) {
      assert.equal(await send.isDisabled(), true);
      assert.equal(results.length, 0);
    }
  }
  assert.equal(await send.isEnabled(), true);
  assert.equal(results.length, 0);
  const receipt = quizPage.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).hostname === 'script.google.com');
  await send.evaluate(button => { button.click(); button.click(); });
  await receipt;
  await quizPage.locator('#guideResultNew').waitFor();
  assert.ok(validations >= 2, 'Verify the owner again before sending grade');
  assert.equal(results.length, 1);
  const expected = { action:'submitTest', studentCode:'SYN18', studentId:'qa18', testId:'EGE-18-GUIDE-PARAMETERS-01',
    programId:'EGE_MATH', topicId:'task-18', correct:32, total:32, score:32, maxScore:32, percent:100,
    correctCount:32, totalCount:32, scorePercent:100 };
  for (const [k,v] of Object.entries(expected)) assert.equal(results[0][k],v,k);
  assert.equal(Number(results[0].taskNumber),18);
  assert.match(results[0].eventId,/^[a-zA-Z0-9._:-]{8,120}$/);
  assert.deepEqual(remote,[]);
  assert.deepEqual(guideErrors,[]);
  console.log('PASS: EGE 18 standalone 32-question result, one verified score, no Firebase');
  // The #18 bank contains cross-origin images. Inspect the document actually
  // handed to print, with fixture images and a local-only room transport.
  await quizPage.locator('#guideResultClose').click();
  await quizPage.route('https://www.mathm.ru/**',route=>route.fulfill({
    contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="62"><text y="23">Test condition</text></svg>'
  }));
  await quizPage.route('**/interactive-lesson-runtime.js',route=>route.fulfill({
    contentType:'text/javascript',body:`
      export function createInteractiveLessonRuntime() {
        return {
          data:{identity:{save(){},load(){return {code:'SYN18',name:'Тест'};}},
            validateStudentCode:async()=>({code:'SYN18',name:'Тест',studentId:'qa18'})},
          realtime:{transport:{subscribeConnection(){return ()=>{};},set:async()=>{}},
            createDrawing(){return {subscribe(){return ()=>{};}};}}
        };
      }`
  }));
  await quizPage.addInitScript(snapshotPdf=>{
    if(window!==window.top)return;
    const desc=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow');
    window.prints=[];
    Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{...desc,get(){
      const child=desc.get.call(this);
      if(child && this.hasAttribute('data-guide-pdf')){
        child.print=()=>{
          const doc=child.document;
          // Retain a test-only raster copy of each live canvas when local
          // visual QA requests a PDF. No artifact is generated by CI.
          if(snapshotPdf){
            const copy=doc.documentElement.cloneNode(true),canvases=doc.querySelectorAll('canvas');
            copy.querySelectorAll('canvas').forEach((el,i)=>{
              const img=doc.createElement('img');
              for(const attr of el.attributes)img.setAttribute(attr.name,attr.value);
              img.src=canvases[i].toDataURL();el.replaceWith(img);
            });
            window.paperForQA=copy.outerHTML;
          }
          window.prints.push({
            mode:this.dataset.guidePdf,
            sections:Array.from(doc.querySelectorAll('[data-pdf-section]'),el=>el.dataset.pdfSection),
            tasks:Array.from(doc.querySelectorAll('[data-pdf-task]'),el=>el.dataset.pdfTask),
            notes:doc.body.textContent.includes('PDF_TEST_NOTE'),
            ink:!!doc.querySelector('#pageInkSvg path'),
            bankInk:doc.querySelectorAll('#bankSection #pageInkSvg path').length,
            privateData:!!doc.querySelector('script,#guideResultDialog,#sessionPanel,input[type=password]')||
              doc.body.textContent.includes('SYN18')
          });
          child.dispatchEvent(new Event('afterprint'));
        };
      }
      return child;
    }});
  },!!process.env.GUIDE_PDF_QA_DIR);
  const clickPdf=async(id)=>{
    await quizPage.locator('#paramPdfMenu > summary').click();
    await quizPage.locator(id).click({timeout:60000});
  };
  const snapshots=()=>quizPage.evaluate(()=>window.prints);
  const printed=async ()=>{
    await quizPage.waitForFunction(()=>window.prints.length>0,undefined,{timeout:100000});
    const [snapshot]=await snapshots();
    assert.equal(snapshot.privateData,false);
    if(process.env.GUIDE_PDF_QA_DIR){
      const review=await browser.newPage({viewport:{width:1190,height:850}});
      await review.route('**/*',r=>r.request().resourceType()==='image'
        ? r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="62"><text y="23">Test condition</text></svg>'})
        : r.abort());
      await review.setContent(await quizPage.evaluate(()=>window.paperForQA));
      const bytes=await review.pdf({path:process.env.GUIDE_PDF_QA_DIR+'/parameters-'+snapshot.mode+'.pdf',
        format:'A4',printBackground:true,preferCSSPageSize:true,timeout:60000});
      assert.ok(bytes.subarray(0,5).toString()==='%PDF-');
      await review.close();
    }
    return snapshot;
  };
  await quizPage.reload({waitUntil:'domcontentloaded'});
  await clickPdf('#pdfNotes');
  await quizPage.locator('#toast').filter({hasText:'нет листов с записями'}).waitFor();
  assert.deepEqual(await snapshots(),[]);
  const workbook={lesson:5,notes:{5:'PDF_TEST_NOTE',6:'   '},
    ink:{'-1':[{id:'test1',color:'#bb1122',space:'page',w:5,points:[{x:0.1,y:0.1},{x:0.2,y:0.2}]}]}};
  workbook.ink.bank=[{...workbook.ink['-1'][0],id:'bank-test',points:[{x:0.1,y:0.005},{x:0.2,y:0.006}]}];
  for (const teacher of [false,true]) {
    await quizPage.evaluate(({teacher,workbook})=>{
      const role=teacher?'Учитель':'Ученик';
      sessionStorage.setItem('param-guide-room',JSON.stringify({room:'CURRENT',role,person:role}));
      localStorage.setItem('egeStudentCode','SYN18');
      localStorage.setItem('PARAMETERS_GUIDE_V3_CURRENT',JSON.stringify(workbook));
    },{teacher,workbook});
    await quizPage.reload({waitUntil:'domcontentloaded'});
    await quizPage.locator('#sessionPanel').waitFor();
    assert.equal(await quizPage.locator('#pdfAll').evaluate(el=>el.hidden),!teacher);
    await quizPage.locator('#lessonRoot[data-rendered-lesson="5"]').waitFor();
    if(!teacher){
      await quizPage.locator('#pdfAll').evaluate(el=>el.click());
      await quizPage.waitForFunction(()=>!document.querySelector('#pdfNotes').disabled);
      assert.deepEqual(await snapshots(),[]);
    }
    await quizPage.locator('#lessonMenu [data-bank-nav]').evaluate(button=>button.click());
    const liveBankInk=quizPage.locator('#bankSection #pageInkSvg path');
    await liveBankInk.waitFor({state:'attached'});
    await clickPdf(teacher?'#pdfAll':'#pdfNotes');
    const snapshot=await printed();
    assert.equal(snapshot.mode,teacher?'all':'notes');
    assert.equal(snapshot.notes,!teacher);
    assert.equal(snapshot.ink,!teacher);
    assert.equal(snapshot.bankInk,teacher?0:1,'Active bank ink must be printed once in notes, never in the clean workbook');
    assert.equal(await liveBankInk.count(),1);
    assert.equal(await quizPage.locator('#bankSection').isVisible(),true);
    if(teacher){
      assert.deepEqual(snapshot.sections,['-1','0','0.5','5','6','7','8','9','10','11','12','bank']);
      assert.equal(new Set(snapshot.tasks).size,93);
    }else assert.deepEqual(snapshot.sections,['-1','5','bank']);
    assert.equal(await quizPage.locator('#lessonRoot').getAttribute('data-rendered-lesson'),'5');
    assert.equal(await quizPage.locator('#workNotes').inputValue(),'PDF_TEST_NOTE');
  }
  assert.equal(results.length,1);
  assert.deepEqual(remote,[]);
  assert.deepEqual(guideErrors,[]);
  console.log('PASS: EGE 18 print snapshot, 93 conditions, 11 sections, private data excluded, student notes only');
} finally {
  await browser.close();
}
