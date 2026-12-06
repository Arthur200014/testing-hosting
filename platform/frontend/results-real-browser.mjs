import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function prepareResults({accounts,call,output}){
 const north=accounts.north,south=accounts.south;
 const names={north:'SA06 North test ',south:'SA06 South test '};
 for(const [side,a] of Object.entries(accounts)){
  const learner=await call('student-sessions',null,{workspace:a.workspace,code:a.students[0].inviteCode});
  for(let i=0;i<(side==='north'?11:1);i++){
   const completedAt=new Date(Date.now()-10000-i*60000).toISOString(),startedAt=new Date(Date.parse(completedAt)-60000).toISOString();
   await call('test-attempts',learner.accessToken,{eventId:randomUUID(),testId:'sa06-journal-'+i,topic:names[side]+i,taskNumber:13,correct:8,total:10,percent:80,startedAt,completedAt,durationSeconds:60,schemaVersion:'1.0'},201);
  }
 }
 return page=>{
  const root=page.locator('[data-sa06-results="1"]'),rows=root.locator('.work-journal-row');
  async function open(){await page.locator('#teacherNav [data-view="results"]').click();await root.waitFor();}
  async function choose(id,value){
   const select=root.locator('#'+id),trigger=root.locator('.tas-select-wrap:has(#'+id+') [data-tas-select-trigger]');
   const index=await select.evaluate((s,v)=>[...s.options].findIndex(o=>o.value===v),value);assert.ok(index>=0);
   await trigger.click();await page.locator('[role=listbox] [data-index="'+index+'"]').click();
   await page.waitForFunction(({id,value})=>{const s=document.getElementById(id);return s?.value===value&&s.parentElement.querySelector('[data-tas-select-trigger]')===document.activeElement;},{id,value});
  }
  async function verifyNorth(){
   await open();await root.getByRole('heading',{name:names.north+'0',exact:true}).waitFor();await choose('resultStudent',north.students[0].membershipId);await choose('workResultKind','test');
   assert.equal(await rows.count(),10);assert.equal(await root.locator('.work-score').first().textContent(),'80%');assert.equal(await root.getByRole('heading',{name:names.south+'0',exact:true}).count(),0);
   await root.locator('[data-direction="1"]').press('Enter');await root.getByRole('heading',{name:names.north+'10',exact:true}).waitFor();assert.equal(await rows.count(),1);
   await choose('workResultKind','mock');assert.equal(await rows.count(),0);await choose('workResultKind','test');assert.equal(await rows.count(),10);
   await page.reload();await root.getByRole('heading',{name:names.north+'0',exact:true}).waitFor();
   await choose('resultStudent',north.students[0].membershipId);await root.locator('[data-report]').click();await page.locator('[data-sa06-report-header] #reportStudent').waitFor();await page.locator('[data-sa06-report-intro]').waitFor();await page.locator('[data-sa06-report-metrics]').waitFor();await page.locator('[data-sa06-report-panels]').waitFor();assert.equal(await page.locator('#reportStudent').inputValue(),north.students[0].membershipId);assert.ok(await page.locator('#printReport').isEnabled());
   await open();await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:output+'/sa06-results-mobile.png'});await page.setViewportSize({width:1348,height:926});
   const saved=await call('teacher/tests/attempts',north.token);assert.equal(saved.filter(x=>x.topic.startsWith(names.north)).length,11);assert.equal(saved.some(x=>x.topic.startsWith(names.south)),false);
  }
  async function verifySouth(){await open();await root.getByRole('heading',{name:names.south+'0',exact:true}).waitFor();assert.equal(await rows.count(),1);assert.equal(await root.getByText(names.north+'0',{exact:true}).count(),0);console.log('PASS SA06 real results journal persisted attempts, filter, pagination, report navigation, mobile and workspace isolation');}
  async function verifyLogout(){assert.equal(await root.count(),0);}
  return {verifyNorth,verifySouth,verifyLogout};
 };
}
