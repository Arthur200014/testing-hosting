import assert from 'node:assert/strict';
export async function auditTasSelects(page,label,shot=async()=>{}){
  const fields=await page.locator('select:not([multiple]):not([size])').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length&&n.closest('[hidden]')===null).map(n=>({enhanced:n.classList.contains('tas-native-select'),name:n.name||n.id})));
  assert.ok(fields.every(x=>x.enhanced),label+': '+JSON.stringify(fields));
  const trigger=page.locator('.tas-select-trigger[aria-disabled=false]:visible').first();
  if(await trigger.count()){
    await trigger.click();
    const popup=page.locator('.tas-select-popup');
    await popup.waitFor({state:'visible'});
    const box=await popup.boundingBox(),v=page.viewportSize();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=v.width+1&&box.y+box.height<=v.height+1,label+' menu fits viewport');
    assert.equal(await popup.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
    assert.ok(await popup.locator('[role=option]').evaluateAll(ns=>ns.every(n=>n.getBoundingClientRect().height>=44)));
    await shot(label+'-select-open');
    await page.keyboard.press('Escape');await popup.waitFor({state:'detached'});
  }
  console.log('SELECT AUDIT',label,fields.length);
}
export async function verifySelectFixture(page){
  await page.evaluate(()=>{
    const form=document.createElement('form');form.id='tas-select-fixture';
    form.style.cssText='position:fixed;top:20px;left:20px;width:min(260px,80vw);background:white;padding:10px;z-index:99999';
    form.innerHTML='<label>Пример<select name="test" required><option value="">Не выбрано</option><option value="b">Бета</option><option disabled value="c">Скрыто для выбора</option><optgroup label="Дополнительно"><option value="d">Длинное название для проверки переноса в раскрытом меню без горизонтальной прокрутки</option></optgroup></select></label><button type="reset">Сбросить</button>';
    document.body.append(form);window.tasSelectEvents=[];form.addEventListener('change',e=>window.tasSelectEvents.push(e.target.value));
  });
  const form=page.locator('#tas-select-fixture'),select=form.locator('select'),trigger=form.locator('.tas-select-trigger');
  await trigger.waitFor();assert.equal(await select.inputValue(),'');
  await trigger.press('Enter');await trigger.press('ArrowDown');await trigger.press('Enter');
  assert.equal(await select.inputValue(),'b');assert.deepEqual(await page.evaluate(()=>window.tasSelectEvents),['b']);
  assert.equal(await form.evaluate(f=>new FormData(f).get('test')),'b');
  await trigger.click();await page.locator('.tas-select-popup [aria-disabled=true]').click({force:true});assert.equal(await select.inputValue(),'b');
  await trigger.press('End');await trigger.press('Enter');assert.equal(await select.inputValue(),'d');
  await trigger.click();await page.keyboard.press('Escape');assert.equal(await select.inputValue(),'d');
  await form.locator('button').click();await page.waitForFunction(()=>document.querySelector('#tas-select-fixture .tas-select-value')?.textContent==='Не выбрано');
  await form.evaluate(f=>f.reportValidity());assert.equal(await trigger.getAttribute('aria-invalid'),'true');assert.equal(await form.locator('.tas-select-error').isVisible(),true);
  await select.selectOption('b');assert.equal(await trigger.locator('.tas-select-value').textContent(),'Бета');
  await select.evaluate(n=>n.disabled=true);await page.waitForFunction(()=>document.querySelector('#tas-select-fixture .tas-select-trigger')?.getAttribute('aria-disabled')==='true');
  await select.evaluate(n=>n.disabled=false);await trigger.click();await page.locator('.tas-select-popup [role=option]').last().click();assert.equal(await select.inputValue(),'d');
  await form.evaluate(n=>n.remove());assert.equal(await page.locator('.tas-select-popup').count(),0);
}
