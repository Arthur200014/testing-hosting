export async function openOneOff(page,bank=false){
 const modern=page.getByRole('tab',{name:'Наборы',exact:true});
 if(await modern.count()){
  await modern.click();
  const disclosure=page.locator('.tse-catalog-history:is(details)');
  await disclosure.waitFor();if(await disclosure.getAttribute('open')===null)await disclosure.locator('summary').click();
  await disclosure.getByRole('button',{name:bank?'Назначить разовое из банка':'Назначить разовое задание',exact:true}).click();
 }else await page.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();
}
