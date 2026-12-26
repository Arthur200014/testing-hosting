import assert from 'node:assert/strict';

// Real TAS custom field helpers. Read the selected ISO value from its stable
// field metadata; choose dates via the actual styled picker, never inject a value.
export const scheduleDateButton=(scope,label)=>scope.getByRole('button',{name:label,exact:true});
export const scheduleDateDialog=(page,label)=>page.getByRole('dialog',{name:label+': выбрать дату',exact:true});
export async function scheduleDateValue(scope,label){
 const control=scheduleDateButton(scope,label);await control.waitFor();
 return control.evaluate(el=>{
  const wrapper=el.closest('[data-schedule-date-field]');
  const value=el.getAttribute('data-date-value')||wrapper?.getAttribute('data-date-value')||el.getAttribute('data-value')||wrapper?.getAttribute('data-value')||wrapper?.querySelector('input[type="hidden"]')?.value;
  if(value!==undefined&&value!==null)return value;
  const text=el.innerText.trim();const match=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  return match?`${match[3]}-${match[2]}-${match[1]}`:text;
 });
}
function dayButton(dialog,iso){return dialog.getByRole('button',{name:iso,exact:true}).or(dialog.locator('button[data-schedule-day="'+iso+'"]'));}
async function monthKey(dialog){
 return dialog.evaluate(el=>{
  const own=el.getAttribute('data-visible-month');if(own)return own;
  const days=[...el.querySelectorAll('button')].map(b=>b.getAttribute('data-schedule-day')||b.getAttribute('data-date')||b.getAttribute('aria-label')||'').filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value));
  const counts=new Map();for(const d of days)counts.set(d.slice(0,7),(counts.get(d.slice(0,7))||0)+1);
  return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||null;
 });
}
export async function openScheduleDate(page,scope,label){
 const trigger=scheduleDateButton(scope,label);await trigger.focus();await page.keyboard.press('Enter');
 const picker=scheduleDateDialog(page,label);await picker.waitFor();assert.equal(await trigger.getAttribute('aria-expanded'),'true');return {trigger,picker};
}
export async function chooseScheduleDate(page,scope,label,date){
 const {trigger,picker}=await openScheduleDate(page,scope,label);
 const target=date.slice(0,7);for(let i=0;i<14;i++){
  const day=dayButton(picker,date);if(await day.count()===1&&await day.isVisible()&&!await day.isDisabled()){await day.click();await picker.waitFor({state:'hidden'});assert.equal(await scheduleDateValue(scope,label),date);assert.ok(await trigger.evaluate(el=>el===document.activeElement),'picker focus returns to trigger');return;}
  const month=await monthKey(picker);assert.ok(month,'calendar exposes days with stable date identity');assert.notEqual(month,target,'requested date disabled or missing from displayed month: '+date);
  const direction=month<target?'Следующий месяц':'Предыдущий месяц';const step=picker.getByRole('button',{name:direction,exact:true});assert.ok(!await step.isDisabled(),'target date beyond picker boundary: '+date);await step.click();
  // Wait for the changed month, not an arbitrary sleep.
  for(let tries=0;tries<30&&await monthKey(picker)===month;tries++)await page.waitForTimeout(20);
 }
 throw Error('Could not reach date '+date);
}
export const scheduleDayButton=dayButton;
