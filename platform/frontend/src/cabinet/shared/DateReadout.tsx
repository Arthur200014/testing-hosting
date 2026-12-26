/** Human-readable companion to native date controls. The input keeps its
 * browser-defined keyboard behavior, validation and original ISO value.
 * Date-only and viewer wall-time fields must not be reinterpreted as UTC. */
export function DateReadout({value,mode='date'}:{value:string;mode?:'date'|'moscow'|'local'}){
 const match=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/.exec(value);
 let text='Формат: ДД.ММ.ГГГГ'+(mode==='date'?'':' · ЧЧ:ММ');
 if(match){
  text=match[3]+'.'+match[2]+'.'+match[1];
  if(mode!=='date'&&match[4])text+=' · '+match[4];
 }
 return <small aria-hidden="true">{text}</small>;
}
