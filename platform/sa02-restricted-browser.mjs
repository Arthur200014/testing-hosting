import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
const api=process.env.TAS_REAL_API, site=process.env.TAS_REAL_SITE;
const password=process.env.TAS_REAL_TEST_PASSWORD;
for(const address of [api,site]){
  const url=new URL(address);
  assert.equal(url.protocol,'http:');assert.equal(url.hostname,'127.0.0.1');
}
assert.ok(password?.length>=16);
const output=process.env.TAS_SCREENSHOT_DIR||'test-results/sa02-restricted';
await mkdir(output,{recursive:true});
const workspace='tas-calendar-north', ownerEmail='calendar-north@example.invalid', teacherEmail='calendar-south@example.invalid';
async function call(path,token,body,expected=200,method=body?'POST':'GET'){
  const res=await fetch(api+'/api/v1/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  assert.equal(res.status,expected,method+' '+path+' status');
  const raw=await res.text();return raw?JSON.parse(raw):null;
}
const owner=await call('teacher-sessions',null,{workspace,email:ownerEmail,password});
const teacher=await call('teacher-sessions',null,{workspace,email:teacherEmail,password});
const identity=await call('teacher/me',teacher.accessToken);
assert.equal(identity.workspaceId,process.env.TAS_RESTRICTED_WORKSPACE_ID);
assert.equal(identity.workspaceRole,'teacher');
assert.equal(identity.restrictedPilot,true);
assert.equal(identity.financeRead,false);
assert.equal(teacher.restrictedPilot,true);
const [program]=await call('teacher/programs',owner.accessToken);
const classes=[],pupils=[];
for(const title of ['SA02 Assigned class','SA02 Private class']){
  const pupil=await call('teacher/students',owner.accessToken,{requestId:randomUUID(),programId:program.id,studentName:title+' pupil'},201);
  pupils.push(pupil);
  classes.push(await call('teacher/classes',owner.accessToken,{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title},201));
}
const [assigned,hidden]=classes;
const group=await call('teacher/groups',owner.accessToken,{requestId:randomUUID(),title:'SA02 finance group',memberIds:pupils.map(p=>p.membershipId)},201);
const invoice=await call('teacher/tuition-invoices',owner.accessToken,{requestId:randomUUID(),membershipId:pupils[0].membershipId,description:'SA02 synthetic invoice',amount:1500},201);
assert.deepEqual(await call('teacher/classes',teacher.accessToken),[]);
await call('teacher/finance/class-prices',teacher.accessToken,undefined,403);
console.log('PASS: restricted mode active, no class or finance grant');
const browser=await chromium.launch({headless:true});
try{
  const context=await browser.newContext({viewport:{width:1440,height:900},locale:'ru-RU'});
  // Only the isolated real API is reachable; never fall back to Timeweb.
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===api||url.origin===site?route.continue():route.abort('blockedbyclient');
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(site+'/platform/teacher.html');
  await page.locator('#loginForm [name="email"]').fill(teacherEmail);
  await page.locator('#loginForm [name="password"]').fill(password);
  const submit=async()=>{
    const result=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions'&&r.request().method()==='POST');
    await page.locator('#loginForm button[type="submit"]').click();return result;
  };
  let response=await submit();
  if((await response.json()).workspaces){
    await page.locator('#workspaceChoice select').selectOption(workspace);
    response=await submit();
  }
  assert.equal(response.status(),200);
  try { await page.locator('#app:not([hidden])').waitFor(); } catch(error) {
    await page.screenshot({path:output+'/00-login-failed.png'});
    console.log('Login error:',await page.locator('#loginError').textContent());
    throw error;
  }
  await page.locator('#content .reference-home').waitFor();
  assert.equal(await page.locator('.home-finance,.home-debts').count(),0,'No misleading finance summary without permission');
  assert.equal(await page.locator('.nav [data-view="invoices"]').isVisible(),false);
  console.log('PASS: restricted home boots without finance grants');
  await page.locator('.nav [data-view="overview"]').click();
  await page.locator('#refresh:not([disabled])').waitFor();
  assert.equal(await page.getByText('SA02 Assigned class',{exact:true}).count(),0);
  assert.equal(await page.getByText('SA02 Private class',{exact:true}).count(),0);
  await page.screenshot({path:output+'/01-no-grant.png'});
  console.log('PASS: browser login and empty class list without grants');
  const grant=randomUUID();
  await call('teacher/workspace-access/class-assignments',owner.accessToken,{requestId:grant,teacherMembershipId:identity.membershipId,classKind:'individual',classId:assigned.id},201);
  await page.locator('#refresh').click();
  await page.getByText('SA02 Assigned class',{exact:true}).first().waitFor();
  assert.equal(await page.getByText('SA02 Private class',{exact:true}).count(),0);
  await page.screenshot({path:output+'/02-assigned.png'});
  console.log('PASS: assigned class displayed; private class absent');
  const read=randomUUID();
  await call('teacher/workspace-access/finance-grants',owner.accessToken,{requestId:read,teacherMembershipId:identity.membershipId,permission:'finance.read'},201);
  await call('teacher/finance/class-prices',teacher.accessToken);
  await call('teacher/finance/class-prices/individual/'+assigned.id,teacher.accessToken,{expectedRevision:1,priceAmount:1200,priceCurrency:'RUB',priceBasis:'lesson'},403,'PATCH');
  await page.locator('#refresh').click();
  await page.locator('.nav [data-view="invoices"]').waitFor({state:'visible'});
  await page.locator('.nav [data-view="invoices"]').click();
  await page.locator('[data-restricted-class-prices]').waitFor();
  assert.equal(await page.locator('[data-price-row]').count(),3,'Workspace-wide price permission, independent of educational assignment');
  assert.equal(await page.locator('[data-class-price], [data-new-invoice]').count(),0);
  await page.getByRole('button',{name:'Открыть счёт: SA02 synthetic invoice'}).click();
  await page.locator('[data-invoice-detail]').waitFor();
  assert.equal(await page.locator('#invoicePaymentForm,#invoiceCancelForm').count(),0);
  await page.locator('[data-class-section="subscriptions"]').click();
  await page.getByRole('heading',{name:'Абонементы учеников'}).waitFor();
  assert.equal(await page.locator('#subscriptionForm,[data-edit-sub]').count(),0);
  await page.screenshot({path:output+'/04-finance-read.png'});
  console.log('PASS: finance.read opens prices, invoices and subscriptions without write controls');
  await page.locator('[data-class-section="invoices"]').click();
  await page.locator('[data-restricted-class-prices]').waitFor();
  const write=randomUUID();
  await call('teacher/workspace-access/finance-grants',owner.accessToken,{requestId:write,teacherMembershipId:identity.membershipId,permission:'finance.write'},201);
  await page.locator('#refresh').click();
  const priceForm=page.locator('[data-class-price][data-class-id="'+assigned.id+'"]');
  await priceForm.waitFor();
  await priceForm.locator('[name="priceAmount"]').fill('1200');
  const saved=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher/finance/class-prices/individual/'+assigned.id&&r.request().method()==='PATCH');
  await priceForm.getByRole('button',{name:'Сохранить стоимость'}).click();
  assert.equal((await saved).status(),200);
  await page.locator('[data-price-row="'+assigned.id+'"]').getByText('Стоимость: 1200 RUB / занятие',{exact:true}).waitFor();
  const groupPrice=page.locator('[data-class-price][data-class-id="'+group.id+'"]');
  await groupPrice.locator('[name="priceAmount"]').fill('900');
  const groupSaved=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher/finance/class-prices/group/'+group.id&&r.request().method()==='PATCH');
  await groupPrice.getByRole('button',{name:'Сохранить стоимость'}).click();
  assert.equal((await groupSaved).status(),200);
  await page.locator('[data-price-row="'+group.id+'"]').getByText('Стоимость: 900 RUB / занятие',{exact:true}).waitFor();
  const prices=await call('teacher/finance/class-prices',owner.accessToken);
  assert.equal(prices.find(x=>x.id===assigned.id).priceAmount,1200);
  assert.equal(prices.find(x=>x.id===group.id).priceAmount,900);
  await page.screenshot({path:output+'/05-finance-write.png'});
  console.log('PASS: browser finance.write updates individual and group prices through dedicated endpoint');
  await call('teacher/workspace-access/finance-grants/'+write+'/revoke',owner.accessToken,{},204);
  await call('teacher/finance/class-prices/individual/'+assigned.id,teacher.accessToken,{expectedRevision:2,priceAmount:1500,priceCurrency:'RUB',priceBasis:'lesson'},403,'PATCH');
  await page.locator('#refresh').click();
  await page.locator('[data-class-price]').first().waitFor({state:'detached'});
  assert.equal(await page.locator('[data-new-invoice],#invoicePaymentForm,#invoiceCancelForm').count(),0);
  await call('teacher/workspace-access/finance-grants/'+read+'/revoke',owner.accessToken,{},204);
  await page.locator('#refresh').click();
  await page.locator('#content .reference-home').waitFor();
  assert.equal(await page.locator('[data-restricted-class-prices],.home-finance,.home-debts').count(),0);
  assert.equal(await page.locator('.nav [data-view="invoices"]').isVisible(),false);
  await page.screenshot({path:output+'/06-finance-revoked.png'});
  console.log('PASS: finance.write revoke removes edit forms; finance.read revoke returns to non-financial home without logout');
  await page.locator('.nav [data-view="overview"]').click();
  await page.getByText('SA02 Assigned class',{exact:true}).first().waitFor();
  await call('teacher/workspace-access/class-assignments/'+grant+'/revoke',owner.accessToken,{},204);
  const revokedRows=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher/classes'&&r.request().method()==='GET');
  await page.locator('#refresh').click();
  assert.deepEqual(await (await revokedRows).json(),[]);
  await page.locator('#refresh:not([disabled])').waitFor();
  await page.getByText('SA02 Assigned class',{exact:true}).waitFor({state:'detached'});
  await page.screenshot({path:output+'/03-revoked.png'});
  assert.deepEqual(errors,[]);
  console.log('PASS: open browser class list refresh after revoke');
}finally{await browser.close();}
