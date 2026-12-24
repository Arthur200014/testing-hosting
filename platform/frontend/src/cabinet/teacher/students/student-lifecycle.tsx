import type {StudentWrite} from './students-data';
type StudentProgram={id:string;displayName:string};
export type StudentPricing={amount:string;currency:'RUB'|'EUR'|'USD';duration:string};
export type StudentCreateValues={studentName:string;programId:string;grade:string;groupId:string;targetScore:string;targetGrade:string;initialScore:string;initialPrimaryScore:string;initialGrade:string;parentName:string;notes:string;contactPhone:string;contactMessenger:string;contactSource:string;pricing:StudentPricing};
export function studentCreateCommand(programs:readonly StudentProgram[],v:StudentCreateValues):StudentWrite{
 const studentName=v.studentName.trim();
 if(!studentName||studentName.length>200||!programs.some(p=>p.id===v.programId))throw Error('Введите имя и выберите доступную программу.');
 const price=v.pricing.amount===''?null:Number(v.pricing.amount),duration=Number(v.pricing.duration);
 if(price!==null&&(!Number.isFinite(price)||price<0||price>10000000)||!Number.isInteger(duration)||duration<15||duration>240||!['RUB','EUR','USD'].includes(v.pricing.currency))throw Error('Проверьте стоимость и длительность.');
 if(v.contactPhone.length>100||v.contactMessenger.length>100||v.contactSource.length>200)throw Error('Сократите контактную информацию.');
 const limits={grade:32,groupId:128,targetScore:32,targetGrade:32,initialScore:32,initialPrimaryScore:32,initialGrade:32,parentName:200,notes:4096};if(Object.entries(limits).some(([k,max])=>String(v[k as keyof StudentCreateValues]??'').length>max))throw Error('Сократите сведения об ученике.');
 const profile=Object.fromEntries(['grade','groupId','targetScore','targetGrade','initialScore','initialPrimaryScore','initialGrade','parentName','notes'].map(key=>[key,String(v[key as keyof StudentCreateValues]??'').trim()||null]));
 const lines=([['Телефон',v.contactPhone],['Мессенджер',v.contactMessenger],['Источник',v.contactSource]] as const).map(([label,value])=>value.trim()?label+': '+value.trim():'').filter(Boolean);
 if(v.pricing.amount!=='')lines.push('Условия для настройки обучения: '+v.pricing.amount+' '+v.pricing.currency+' за '+v.pricing.duration+' мин.');
 const notes=[...lines,profile.notes].filter(Boolean).join('\n');
 if(notes.length>4096)throw Error('Сократите дополнительную информацию до 4096 символов.');
 profile.notes=notes||null;
 return {kind:'student',path:'students',body:{studentName,programId:v.programId,profile},keys:['students','classes','groups']};
}
