import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

// Use the real screens and intercepted synthetic API from native-homework-browser.
export async function verifyDesignMotion({teacher, student, loginStudent, browser, base}) {
  const out=process.env.TAS_DESIGN_ARTIFACTS;
  const shot=async(page,name)=>{if(out){await mkdir(out,{recursive:true});await page.screenshot({path:out+'/'+name+'.png',fullPage:true,animations:'disabled'});}};
  const widths=[320,375,390,768,1440];
  const measure=async(page,label)=>{
    for(const width of widths) {
      await page.setViewportSize({width,height:844});
      const result=await page.evaluate(()=>({
        width:innerWidth, scroll:document.documentElement.scrollWidth,
        palette:getComputedStyle(document.documentElement).getPropertyValue('--tas-accent').trim(),
        font:getComputedStyle(document.body).fontFamily,
        panel:getComputedStyle(document.documentElement).getPropertyValue('--tas-radius-panel').trim(),
        offenders:[...document.querySelectorAll('body *')].filter(el=>el.getClientRects().length&&el.getBoundingClientRect().right>innerWidth+1&&!el.closest('.table-wrap,.calendar-week-scroll,.calendar-month-scroll')).slice(0,8).map(el=>[el.tagName,el.id,String(el.className).slice(0,90)])
      }));
      assert.equal(result.palette,'#7957d5',label+' shared design tokens');
      assert.match(result.font,/Montserrat/,label+' shared font');
      assert.equal(result.panel,'24px',label+' panel radius');
      assert.ok(result.scroll<=result.width+1,label+' width '+width+': '+JSON.stringify(result));
      if(width===390||width===1440)await shot(page,label+'-'+width);
    }
    console.log('PASS: shared tokens and five widths '+label);
  };
  const nav=async(view,selector)=>{
    await teacher.setViewportSize({width:1440,height:900});
    await teacher.locator('[data-view="'+view+'"]').click();
    await teacher.locator(selector).first().waitFor();
    await teacher.locator('#notice').waitFor({state:'hidden'});
  };
  await nav('overview','.classes-layout');
  const opener='[data-open-learning]', modal='.learning-modal:not(.count-plan-modal)';
  const openByPointer=async(selector,target)=>{
    return teacher.evaluate(({selector,target})=>{
      const button=document.querySelector(selector);
      button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));
      button.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
      const node=document.querySelector(target);
      return {present:!!node,animated:node?.getAnimations().some(a=>a.playState==='running')||false};
    },{selector,target});
  };
  // The actual layout must move from beyond the right edge, not just fade or
  // scale in. Sample the live browser animation without relying on wall time.
  const assertRightSlide=async(selector,target)=>{
    const m=await teacher.evaluate(({selector,target})=>{
      const button=document.querySelector(selector);
      button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));
      button.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
      const node=document.querySelector(target), a=node.getAnimations().find(x=>x.effect.getKeyframes().some(k=>k.right));
      if(!a)return null;
      const duration=a.effect.getTiming().duration;
      const points=[0,duration*.3,duration-1].map(t=>{
        a.currentTime=t;
        const rect=node.getBoundingClientRect();
        return {x:rect.x,width:rect.width,right:rect.right,transform:getComputedStyle(node).transform,scroll:document.documentElement.scrollWidth};
      });
      a.finish();
      const rect=node.getBoundingClientRect();
      return {points,final:{x:rect.x,width:rect.width,right:rect.right},viewport:innerWidth};
    },{selector,target});
    assert.ok(m,'right position animation exists');
    const [start,mid,end]=m.points;
    assert.ok(start.x>=m.viewport-1 && start.x>mid.x && mid.x>end.x && Math.abs(end.x-m.final.x)<2,JSON.stringify(m));
    assert.ok(m.points.every(p=>Math.abs(p.width-m.final.width)<1&&p.transform==='none'&&p.scroll<=m.viewport+1),JSON.stringify(m));
    assert.ok(m.final.x>=0&&m.final.right<=m.viewport,JSON.stringify(m));
  };
  const assertClosed=async(selector,trigger)=>{
    assert.equal(await teacher.locator(selector).count(),0);
    assert.ok(await teacher.locator(trigger).evaluate(el=>el===document.activeElement),'focus returns to opener');
    assert.equal(await teacher.locator('#app > aside').evaluate(el=>el.inert),false);
  };
  await assertRightSlide(opener,modal);
  await teacher.keyboard.press('Escape');
  await assertClosed(modal,opener);
  // Immediate repeated opens/closes must leave exactly one dialog or none.
  for(let n=0;n<3;n++){
    assert.ok((await openByPointer(opener,modal)).present);
    await teacher.keyboard.press('Escape');
    await assertClosed(modal,opener);
  }
  await teacher.locator(opener).focus();
  await teacher.keyboard.press('Enter');
  assert.equal(await teacher.locator(modal).count(),1);
  assert.equal(await teacher.locator(modal).evaluate(el=>el.getAnimations().length),0,'keyboard opens instantly');
  await teacher.keyboard.press('Escape');
  await assertClosed(modal,opener);
  assert.ok((await openByPointer(opener,modal)).animated);
  await teacher.emulateMedia({reducedMotion:'reduce'});
  await teacher.waitForFunction(selector=>document.querySelector(selector)?.getAnimations().length===0,modal);
  await teacher.keyboard.press('Escape');
  await assertClosed(modal,opener);
  assert.deepEqual(await openByPointer(opener,modal),{present:true,animated:false});
  await teacher.keyboard.press('Escape');
  await teacher.emulateMedia({reducedMotion:'no-preference'});
  await teacher.waitForFunction(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches);
  console.log('PASS: class dialog pointer entrance, immediate Escape, rapid repetition, keyboard and live reduced motion');

  await nav('lessons','.calendar-day');
  const calendarTrigger='[data-calendar-new]', drawer='#calendarLessonDialog';
  assert.deepEqual(await openByPointer(calendarTrigger,drawer),{present:true,animated:true});
  await teacher.keyboard.press('Escape');
  await assertClosed(drawer,calendarTrigger);
  // Actual input, not a delayed close or state-changing animation.
  await teacher.locator(calendarTrigger).click();
  await teacher.locator(drawer).waitFor();
  await teacher.locator('[data-calendar-plan-kind="class"]').click();
  await teacher.locator('#calendarPlanClass').waitFor();
  await teacher.locator('[data-calendar-plan-kind="one-time"]').click();
  assert.equal(await teacher.locator(drawer).count(),1);
  assert.equal(await teacher.locator(drawer).evaluate(el=>el.getAnimations().length),0,'form re-render does not replay entrance');
  await teacher.keyboard.press('Escape');
  await assertClosed(drawer,calendarTrigger);
  await teacher.setViewportSize({width:390,height:844});
  await assertRightSlide(calendarTrigger,drawer);
  await teacher.locator(drawer).waitFor();
  await teacher.locator(drawer).evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
  const rect=await teacher.locator(drawer).boundingBox();
  assert.ok(rect.x>=-1&&rect.x+rect.width<=391,'mobile drawer is in viewport');
  await shot(teacher,'planner-390');
  await teacher.keyboard.press('Escape');
  console.log('PASS: planner interruption, rapid mode switch, mobile bounds and focus return');

  await teacher.setViewportSize({width:1724,height:896});
  await teacher.locator('#calendarDate').fill('2026-12-03');await teacher.locator('#calendarDate').dispatchEvent('change');
  await teacher.locator('[data-calendar-mode="month"]').click();
  assert.equal(await teacher.locator('[data-calendar-month-day]').count(),42);
  await teacher.locator('[data-calendar-select-day="2026-12-04"]').click();
  assert.equal(await teacher.locator('[data-calendar-mode="month"]').getAttribute('aria-pressed'),'true');
  assert.equal(await teacher.locator('#calendarDate').inputValue(),'2026-12-04');
  await shot(teacher,'calendar-reference-month');
  await teacher.locator('[data-calendar-mode="week"]').click();
  await teacher.locator('[data-calendar-mini-day="2026-12-09"]').click();
  assert.equal(await teacher.locator('[data-calendar-mode="week"]').getAttribute('aria-pressed'),'true');
  assert.equal(await teacher.locator('#calendarDate').inputValue(),'2026-12-09');
  assert.equal(await teacher.locator('.calendar-week-grid [data-calendar-open-day="2026-12-07"]').count(),1);
  await shot(teacher,'calendar-reference-week');
  await teacher.locator('[data-calendar-mini-shift="1"]').click();
  assert.equal(await teacher.locator('#calendarDate').inputValue(),'2026-12-09');
  await teacher.locator('[data-calendar-mini-day="2027-01-13"]').click();
  // Month crossing now fetches a different range; the exact target week must
  // be visible before the assertion, not the transient loading projection.
  await teacher.locator('.calendar-week-grid [data-calendar-open-day="2027-01-11"]').waitFor();
  assert.equal(await teacher.locator('.calendar-week-grid [data-calendar-open-day="2027-01-11"]').count(),1);
  const slot=teacher.locator('[data-calendar-slot="2027-01-13"][data-slot-minute="630"]');
  await slot.click();await teacher.locator(drawer).waitFor();
  assert.equal(await teacher.locator('#lessonPlannerForm [name="lessonDate"]').inputValue(),'2027-01-13');
  assert.equal(await teacher.locator('#lessonPlannerForm [name="lessonStart"]').inputValue(),'10:30');
  assert.equal(await teacher.locator('#lessonPlannerForm [name="lessonEnd"]').inputValue(),'11:30');
  await shot(teacher,'calendar-reference-drawer');
  await teacher.keyboard.press('Escape');
  await assertClosed(drawer,'[data-calendar-slot="2027-01-13"][data-slot-minute="630"]');
  assert.equal(await teacher.locator('[data-calendar-mode="week"]').getAttribute('aria-pressed'),'true');
  await teacher.locator('[data-calendar-side="add"]').click();
  await teacher.locator('.calendar-add-panel').waitFor();
  await shot(teacher,'calendar-reference-add');
  await teacher.locator('[data-calendar-side-new]').click();await teacher.locator(drawer).waitFor();
  await teacher.keyboard.press('Escape');await assertClosed(drawer,'[data-calendar-side-new]');
  await teacher.locator('[data-calendar-side="default"]').click();
  await teacher.locator('[data-calendar-mode="day"]').click();
  console.log('PASS: six-week month, mini calendar changes week without changing mode, 10:30 slot prefill, event panel and focus return');
  await measure(teacher,'calendar');
  for(const [view,selector] of [['overview','.classes-layout'],['students','#studentRows'],['homework','[data-homework-queue]'],['library','#libraryResults'],['invoices','#invoiceRows'],['results','#resultStudent'],['report','.reference-finance']]){
    await nav(view,selector); await measure(teacher,view);
    if(view==='report'){
      await teacher.locator('[data-finance-tab="pupil"]').click();
      assert.equal(await teacher.locator('.reference-finance > .grid.four').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),4,'desktop report retains four metrics');
      assert.equal(await teacher.locator('.reference-finance > .grid.two').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2,'desktop report retains two columns');
    }
  }
  await teacher.locator('#openTeacherProfile').click();
  await teacher.locator('#teacherProfileForm').waitFor();
  await measure(teacher,'profile');
  assert.equal(await teacher.locator('#content > .grid.two').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2,'desktop profile retains two columns');
  await student.goto(base+'/platform/student.html');
  await student.locator('#inviteAuth').waitFor();
  await measure(student,'student-entry');
  await loginStudent(student);
  await student.locator('#dashboard:not([hidden])').waitFor();
  await measure(student,'student-dashboard');
  const landing=await browser.newPage({viewport:{width:1440,height:900}});
  await landing.goto(base+'/platform/');
  await landing.locator('.event').first().waitFor();
  const landingResult=await landing.evaluate(()=>{
    const buttons=[...document.querySelectorAll('.event')], detail=document.querySelector('#lesson-detail');
    for(let i=0;i<12;i++){
      const button=buttons[i%buttons.length];
      button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));
      button.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
    }
    const last=buttons[11%buttons.length];
    return {selected:buttons.filter(b=>b.getAttribute('aria-pressed')==='true').length,last:last.getAttribute('aria-pressed'),title:detail.querySelector('strong').textContent,expected:last.dataset.title,animations:detail.getAnimations().length};
  });
  assert.equal(landingResult.selected,1);
  assert.equal(landingResult.last,'true');
  assert.equal(landingResult.title,landingResult.expected);
  assert.ok(landingResult.animations<=1);
  await landing.locator('.event').first().focus();
  await landing.keyboard.press('Enter');
  assert.equal(await landing.locator('#lesson-detail').evaluate(el=>el.getAnimations().length),0);
  await landing.emulateMedia({reducedMotion:'reduce'});
  await landing.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  await landing.locator('.event').last().click();
  assert.equal(await landing.locator('#lesson-detail').evaluate(el=>el.getAnimations().length),0);
  await landing.locator('#height-toggle').click();
  await landing.locator('#height-toggle').click();
  assert.equal(await landing.locator('#height-toggle').getAttribute('aria-pressed'),'false');
  await measure(landing,'landing');
  await landing.close();
  console.log('PASS: rapid calendar demo selection, keyboard and reduced motion');
}
