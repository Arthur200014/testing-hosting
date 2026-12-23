/** Human-readable companion to native date controls. The input keeps its
 * browser-defined keyboard behavior, validation and original ISO value.
 * Date-only and Moscow wall-time fields must not be reinterpreted as UTC. */
export function DateReadout({value,mode='date'}:{value:string;mode?:'date'|'moscow'|'local'}){
 const match=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/.exec(value);
 let text='Формат: ДД.ММ.ГГГГ'+(mode==='date'?'':' · ЧЧ:ММ');
 if(match){
  text=match[3]+'.'+match[2]+'.'+match[1];
  if(mode==='moscow'&&match[4])text+=' · '+match[4]+' МСК';
  if(mode==='local'&&match[4]){
   const date=new Date(value);
   text+=' · '+match[4]+' (местное время)';
   if(Number.isFinite(+date))text+=' · '+new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(date)+' МСК';
  }
 }
 return <small aria-hidden="true">{text}</small>;
}
