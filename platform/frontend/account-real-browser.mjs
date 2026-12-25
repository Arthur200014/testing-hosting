import assert from 'node:assert/strict';
export function accountChecks({page,accounts,call,output}){
 const settings='teacher/profile/settings',access='teacher/workspace-access',details={recipient:'SA06 recipient',bank:'SA06 bank',url:'https://payments.example.invalid/sa06'};
 async function open(){await page.locator('#openTeacherProfile').click();await page.locator('#teacherProfileForm[data-sa06-account-form]').waitFor();}
 async function verifyNorth(){
  await open();const profile=page.locator('#teacherProfileForm'),name=profile.locator('[name=displayName]'),original=await name.inputValue();
  await name.fill('Unsaved account');await profile.getByRole('button',{name:'Отменить'}).click();assert.equal(await name.inputValue(),original);
  await name.fill('SA06 North profile');await profile.getByRole('button',{name:'Сохранить'}).click();await page.locator('#workspaceName:text-is("SA06 North profile")').waitFor();await page.locator('#notice').waitFor({state:'hidden'});
  assert.equal((await call('teacher/profile',accounts.north.token)).displayName,'SA06 North profile');
  const reminders=page.locator('#teacherRemindersForm[data-sa06-account-form]');await reminders.waitFor();await reminders.locator('[name=lessonReminders]').check();await reminders.getByRole('button',{name:'Сохранить напоминания'}).click();await page.locator('#notice').waitFor({state:'hidden'});assert.equal((await call(settings,accounts.north.token)).lessonReminders,true);
  const payment=page.locator('#teacherPaymentDetailsForm[data-sa06-account-form]');for(const [key,value] of Object.entries(details))await payment.locator('[name="'+key+'"]').fill(value);await payment.getByRole('button',{name:'Сохранить реквизиты'}).click();await payment.locator('[data-copy-payment-details]').waitFor();assert.equal((await call(settings,accounts.north.token)).paymentUrl,details.url);
  await page.setViewportSize({width:390,height:844});await page.locator('[data-profile-section="profilePaymentDetails"]').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'profilePaymentDetails');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:output+'/sa06-account-mobile.png'});await page.setViewportSize({width:1348,height:926});
  await page.getByRole('button',{name:'Доступ команды',exact:true}).click();const invite=page.locator('#teacherInviteForm[data-sa06-account-form]');await invite.waitFor();await page.locator('[data-account-rows="members"][data-sa06-account-rows]').waitFor();
  const email='sa06-invited@example.invalid';await invite.locator('[name=email]').fill(email);await invite.getByRole('button',{name:'Создать код'}).click();await page.locator('#teacherInvitationCode').waitFor();assert.match(await page.locator('#teacherInvitationCode').inputValue(),/^[0-9A-F]{48}$/);
  const record=(await call(access,accounts.north.token)).invitations.find(x=>x.email===email);assert.ok(record);assert.equal(Object.hasOwn(record,'code'),false);
  await page.getByRole('button',{name:'Скрыть код'}).click();await page.locator('#teacherInvitationCode').waitFor({state:'detached'});
  const revoke=page.locator('[data-sa06-account-rows] [data-revoke-teacher-invitation="'+record.id+'"]');await revoke.click();await page.locator('#tasWriteDialog[open] [data-tas-write-apply]').click();await revoke.waitFor({state:'detached'});assert.equal((await call(access,accounts.north.token)).invitations.some(x=>x.id===record.id),false);
  console.log('PASS SA06 real account forms, profile/settings persistence, invite/revoke, mobile and secret exclusion');
 }
 async function verifySouth(){await open();assert.notEqual(await page.locator('#teacherProfileForm [name=displayName]').inputValue(),'SA06 North profile');assert.notEqual((await call(settings,accounts.south.token)).paymentUrl,details.url);assert.equal((await call(access,accounts.south.token)).invitations.some(x=>x.email==='sa06-invited@example.invalid'),false);}
 async function verifyLogout(){assert.equal(await page.locator('[data-sa06-account-form],[data-sa06-account-rows],#teacherInvitationCode').count(),0);}
 return {verifyNorth,verifySouth,verifyLogout};
}
