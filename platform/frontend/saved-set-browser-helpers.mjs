export async function openOneOff(page,bank=false){
 const modern=page.getByRole('tab',{name:'Наборы',exact:true}),legacy=page.getByRole('button',{name:'Назначить ДЗ',exact:true});
 // The route is lazy: wait for either supported surface rather than counting before mount.
 await modern.or(legacy).first().waitFor();
 if(await modern.count()){
  await modern.click();
  const disclosure=page.locator('.tse-catalog-history:is(details)');
  await disclosure.waitFor();if(await disclosure.getAttribute('open')===null)await disclosure.locator('summary').click();
  await disclosure.getByRole('button',{name:bank?'Назначить разовое из банка':'Назначить разовое задание',exact:true}).click();
 }else await legacy.click();
}
