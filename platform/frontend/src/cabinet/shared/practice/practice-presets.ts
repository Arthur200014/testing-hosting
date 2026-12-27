import type {Selection,Topic,Track} from './practice-api';

// Source catalog's numbered examination programmes (not the currently imported subset).
// Keep exact names: an unqualified ЕГЭ / Математика is ambiguous (base or profile).
const knownCounts:Readonly<Record<string,Readonly<Record<string,number>>>>={
 'ЕГЭ (профильный уровень)':{'Математика':19},
 'ЕГЭ (базовый уровень)':{'Математика':21},
 'ЕГЭ':{'Информатика':27,'Русский язык':27,'Биология':28,'Физика':26,'Химия':34,'Обществознание':25},
 'ОГЭ':{'Математика':25,'Информатика':16},
 'МЦКО · 10 класс · Базовый уровень':{'Математика':9},
 'МЦКО · 10 класс · Углублённый уровень':{'Математика':9},
};
const normalize=(value:string)=>value.trim().toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
function expectedCount(track:Track){const row=Object.entries(knownCounts).find(([exam])=>normalize(exam)===normalize(track.exam))?.[1];return row?Object.entries(row).find(([subject])=>normalize(subject)===normalize(track.subject))?.[1]:undefined;}
function forNumbers(numbers:number[]):Selection[]{return numbers.map(number=>({number,count:1}));}
export function practicePresetPlan(track:Track,topics:Topic[],part?:1|2){
 const count=expectedCount(track);
 const present=[...new Set(topics.filter(t=>normalize(t.exam)===normalize(track.exam)&&normalize(t.subject)===normalize(track.subject)&&Number.isInteger(t.number)&&t.number>0&&t.count>0).map(t=>t.number))].sort((a,b)=>a-b);
 const hasParts=normalize(track.exam)==='егэ (профильный уровень)'&&normalize(track.subject)==='математика';
 const validPart=part===undefined||hasParts;
 const includes=(n:number)=>part===undefined||part===1&&n<=12||part===2&&n>=13;
 const expected=count===undefined||!validPart?null:Array.from({length:count},(_,i)=>i+1).filter(includes);
 const missing=expected?.filter(n=>!present.includes(n))??[];
 const available=present.filter(includes);
 // Full selections retain every expected number, but are admitted only when complete.
 // Number-only selections let the server choose across ALL topics and the chosen filters.
 return {expected,missing,hasParts,availableCount:available.length,available:forNumbers(available.slice(0,50)),full:expected&&missing.length===0?forNumbers(expected):null};
}
