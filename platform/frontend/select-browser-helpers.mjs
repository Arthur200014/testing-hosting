/** Interact through the visible control. Native fallback/legacy tests remain native. */
export async function chooseSelect(locator,value){
 await locator.first().waitFor({state:"attached"});
 const page=locator.page(),visible=locator.and(page.locator('.tas-select-trigger'));
 let trigger;
 if(await visible.count())trigger=visible;
 else {
  const match=locator.and(page.locator('.tas-select-proxy'));
  if(await match.count())trigger=match.locator('xpath=following-sibling::button');
  else return locator.selectOption(value);
 }
 await trigger.click();
 const listId=await trigger.getAttribute('aria-controls');
 if(!listId)throw Error('Select failed to open');
 const list=page.getByRole('listbox').and(page.locator('[id='+JSON.stringify(listId)+']'));
 const descriptor=typeof value==='object'&&value!==null?value:{value};
 if(Array.isArray(value))throw Error('TasSelect is single selection');
 const candidates=list.getByRole('option');
 let option;
 if('index' in descriptor)option=candidates.nth(descriptor.index);
 else if('label' in descriptor)option=list.getByRole('option',{name:String(descriptor.label),exact:true});
 else option=candidates.and(page.locator('[data-value='+JSON.stringify(String(descriptor.value))+']'));
 const chosen=await option.getAttribute('data-value');
 await option.click();
 return [chosen];
}
export async function selectValue(locator){
 await locator.first().waitFor({state:"attached"});
 const page=locator.page(),visible=locator.and(page.locator('.tas-select-trigger'));
 if(await visible.count())return visible.locator('xpath=preceding-sibling::select').inputValue();
 return locator.inputValue();
}
export async function selectOptions(locator){
 await locator.first().waitFor({state:"attached"});
 const page=locator.page(),trigger=locator.and(page.locator('.tas-select-trigger'));
 if(!await trigger.count())return locator.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value));
 await trigger.click();
 const listId=await trigger.getAttribute('aria-controls');
 const list=page.locator('[id='+JSON.stringify(listId)+']');
 await list.waitFor();
 const values=await list.getByRole('option').evaluateAll(nodes=>nodes.map(n=>n.dataset.value));
 await trigger.press('Escape');
 return values;
}
