// No guide, host CSS, accounts, remote assets or backend. Exercises the optional
// UI in isolation, including mounting and tearing it down on another page.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const source = await readFile(new URL('../shared/interactive/v1/interactive-lesson-ui.js', import.meta.url), 'utf8');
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
  assert.deepEqual(errors, []);
  console.log('PASS: standalone lesson UI, names, access by role, connectivity, scoped undo and disposal');
} finally {
  await browser.close();
}
