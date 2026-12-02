import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
export async function verifyMobile({teacher,student,browser,base}) {
  const out=process.env.TAS_DESIGN_ARTIFACTS;
  const shot=async(page,name)=>{if(out){await mkdir(out,{recursive:true});await page.screenshot({path:out+'/mobile-'+name+'.png',animations:'disabled'});}};
  const widths=[320,375,390,768,1440];
  const mobile=[320,375,390];
  const menu=teacher.locator('#teacherNav'), more=teacher.locator('#mobileMore'), bar=teacher.locator('#mobileShortcuts');
  const noOverflow=async(page,label)=>{
    const box=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
    assert.ok(box.scroll<=box.width+1,label+' '+JSON.stringify(box));
  };
  const nav=async(view,selector)=>{
    if(await bar.isVisible()){
      const short=teacher.locator('[data-mobile-view="'+view+'"]');
      if(await short.count()) await short.tap();
      else {await more.tap();await menu.locator('[data-view="'+view+'"]').tap();}
    }else await menu.locator('[data-view="'+view+'"]').click();
    await teacher.locator(selector).first().waitFor();
    await teacher.locator('#notice').waitFor({state:'hidden'});
  };
  for(const width of mobile){
    await teacher.setViewportSize({width,height:width===320?568:844});
    await nav('overview','.classes-layout');
    await bar.waitFor();
    await menu.waitFor({state:'hidden'});
    const sizes=await bar.locator('button').evaluateAll(nodes=>nodes.map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})));
    assert.ok(sizes.every(r=>r.width>=44&&r.height>=44),'44px touch targets');
    assert.equal(await bar.locator('[aria-current="page"]').count(),1);
    const barRect=await bar.boundingBox();
    assert.ok(barRect.y+barRect.height<= (width===320?568:844)+1);
    await noOverflow(teacher,'classes');
    await shot(teacher,'classes-'+width);
    await nav('lessons','.calendar-day');
    assert.equal(await bar.locator('[aria-current="page"]').getAttribute('data-mobile-view'),'lessons');
    const hours=teacher.locator('.calendar-hours');
    assert.equal(await hours.getAttribute('data-all-hours'),'false');
    assert.equal(await hours.locator('.calendar-hour[data-has-event="false"]:visible').count(),0);
    await teacher.locator('[data-calendar-all-hours]').tap();
    assert.equal(await hours.locator('.calendar-hour:visible').count(),24);
    await teacher.locator('[data-calendar-all-hours]').tap();
    assert.equal(await hours.locator('.calendar-hour[data-has-event="false"]:visible').count(),0);
    await teacher.locator('[data-calendar-mode="week"]').tap();
    await teacher.locator('.calendar-week-scroll').waitFor();
    await noOverflow(teacher,'week');
    await teacher.locator('[data-calendar-mode="month"]').tap();
    await teacher.locator('.calendar-month-scroll').waitFor();
    await noOverflow(teacher,'month');
    await teacher.locator('[data-calendar-mode="day"]').tap();
    await shot(teacher,'calendar-'+width);
    await teacher.locator('[data-calendar-new]').tap();
    const dialog=teacher.locator('#calendarLessonDialog');
    await dialog.waitFor();
    await dialog.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    assert.equal(await bar.isVisible(),false,'navigation hidden during dialog');
    const actions=await teacher.locator('.calendar-plan-actions').boundingBox();
    assert.ok(actions.y>=0&&actions.y+actions.height<=(width===320?568:844)+1,'planner footer within viewport');
    await shot(teacher,'planner-'+width);
    await teacher.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.ok(await teacher.locator('[data-calendar-new]').evaluate(el=>document.activeElement===el));
    await nav('homework','[data-homework-queue]');
    await noOverflow(teacher,'homework');
    await shot(teacher,'homework-'+width);
    await more.tap();
    await menu.waitFor();
    assert.equal(await more.getAttribute('aria-expanded'),'true');
    await teacher.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    assert.ok(await more.evaluate(el=>document.activeElement===el));
    await nav('students','#studentRows');
    assert.ok(await more.evaluate(el=>el.classList.contains('active')));
    await teacher.locator('[data-new-student]').tap();
    await teacher.locator('#studentForm').waitFor();
    await noOverflow(teacher,'student form');
    await shot(teacher,'student-form-'+width);
    await teacher.keyboard.press('Escape');
    await teacher.locator('#newStudentPanel').waitFor({state:'hidden'});
    await nav('library','#libraryResults');
    await noOverflow(teacher,'library');
    await nav('invoices','#invoiceRows');
    await noOverflow(teacher,'invoices');
    await nav('report','.reference-finance');
    await noOverflow(teacher,'report');
    await teacher.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    const last=await teacher.locator('#content').boundingBox(), bottom=await bar.boundingBox();
    assert.ok(last.y+last.height<=bottom.y+1,'last content not covered by fixed navigation');
    console.log('PASS: touch navigation, calendar modes, planner, sections and bottom clearance '+width);
  }
  for(const width of widths.slice(3)){
    await teacher.setViewportSize({width,height:900});
    assert.equal(await bar.isVisible(),false);
    assert.ok(await menu.isVisible());
    await nav('overview','.classes-layout');
    await noOverflow(teacher,'desktop/tablet');
  }
  await student.setViewportSize({width:320,height:568});
  await student.goto(base+'/platform/student.html');
  await student.locator('#loginForm').waitFor();
  await student.locator('#loginForm [name="workspace"]').fill('synthetic');
  await student.locator('#loginForm [name="code"]').fill('SYNTHETIC-CODE');
  await student.locator('#loginForm button').tap();
  await student.locator('#dashboard:not([hidden])').waitFor();
  for(const width of mobile){
    await student.setViewportSize({width,height:width===320?568:844});
    const links=student.locator('.student-mobile-links');
    await links.waitFor();
    await noOverflow(student,'student');
    await student.evaluate(()=>window.scrollTo(0,0));
    await links.locator('[href="#studentMaterials"]').tap();
    assert.equal(new URL(student.url()).hash,'#studentMaterials');
    await student.evaluate(()=>window.scrollTo(0,0));
    await links.locator('[href="#studentAccount"]').tap();
    assert.equal(new URL(student.url()).hash,'#studentAccount');
    await student.evaluate(()=>window.scrollTo(0,0));
    await links.locator('[href="#assignments"]').tap();
    assert.equal(new URL(student.url()).hash,'#assignments');
    await shot(student,'student-'+width);
  }
  console.log('PASS: student touch shortcuts and mobile layout');
}
