import type {Selection,Topic,Track} from './practice-api';

// Source catalog's numbered examination programmes (not the currently imported subset).
// Keep exact names: an unqualified ЕГЭ / Математика is ambiguous (base or profile).
const knownCounts:Readonly<Record<string,Readonly<Record<string,number>>>>={
 'ЕГЭ (профильный уровень)':{'Математика':19},
 'ЕГЭ (профильный уровень, сборник Ященко 2027)':{'Математика':20},
 'ЕГЭ (профильный уровень, 2027)':{'Математика':20},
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
 const is2027=normalize(track.exam)==='егэ (профильный уровень, 2027)'&&normalize(track.subject)==='математика';
 const hasParts=(normalize(track.exam)==='егэ (профильный уровень)'&&normalize(track.subject)==='математика')||is2027;
 const isCollection=normalize(track.exam)==='егэ (профильный уровень, сборник ященко 2027)'&&normalize(track.subject)==='математика';
 const validPart=part===undefined||hasParts;
 const includes=(n:number)=>part===undefined||part===1&&n<=(is2027?13:12)||part===2&&n>=(is2027?14:13);
 const expected=count===undefined||!validPart?null:Array.from({length:count},(_,i)=>i+1).filter(includes);
 const missing=expected?.filter(n=>!present.includes(n))??[];
 const available=present.filter(includes);
 // Full selections retain every expected number, but are admitted only when complete.
 // Number-only selections let the server choose across ALL topics and the chosen filters.
 return {expected,missing,hasParts,isCollection,availableCount:available.length,available:forNumbers(available.slice(0,50)),full:expected&&missing.length===0?forNumbers(expected):null};
}


// Number is the stable exam category. Different source banks can use alternate
// topic labels for the same number; keep exact topic/subtopic selectors nested
// rather than showing duplicate numbers or changing source metadata.
const profileTitles=['Планиметрия','Векторы','Стереометрия','Начала теории вероятностей','Вероятности сложных событий','Простейшие уравнения','Вычисления и преобразования','Производная и первообразная','Задачи с прикладным содержанием','Текстовые задачи','Графики функций','Исследование функций','Уравнения','Стереометрическая задача','Неравенства','Финансовая грамотность','Планиметрическая задача','Задача с параметром','Числа и их свойства'];
const yaschenkoTitles=['Планиметрия','Векторы','Стереометрия','Начала теории вероятностей','Вероятности сложных событий','Математическое ожидание','Уравнения','Вычисления и преобразования','Производная и первообразная','Задачи с прикладным содержанием','Текстовые задачи','Функции и графики','Кредиты','Уравнения','Стереометрическая задача','Неравенства','Исследование функций','Планиметрическая задача','Задача с параметром','Числа и их свойства'];
const project2027Titles=yaschenkoTitles.map((t,i)=>i===5?'Случайные величины':i===12?'Экономическая задача':t);
const ogeTitles=[...Array<string>(5).fill('Практико-ориентированные задачи'),'Числа и вычисления','Числовые неравенства. Координатная прямая','Вычисления','Уравнения','Теория вероятностей','Графики функций','Расчёты по формулам','Неравенства. Системы неравенств','Задачи на прогрессии','Треугольник','Окружность, круг и их элементы','Четырёхугольники','Фигуры на квадратной решётке','Анализ геометрических утверждений','Алгебраические выражения, уравнения, системы уравнений, неравенства','Текстовые задачи','Функции и их свойства. Графики функций','Геометрическая задача на вычисление','Геометрическая задача на доказательство','Геометрическая задача повышенной сложности'];
type NumberTopic={topic:string;parts:Topic[];total:number};
export function groupPracticeNumbers(track:Track,topics:Topic[]){
 const byNumber=new Map<number,Map<string,NumberTopic>>();
 for(const t of topics){
  if(normalize(t.exam)!==normalize(track.exam)||normalize(t.subject)!==normalize(track.subject)||!Number.isInteger(t.number)||t.number<1||t.count<=0)continue;
  const byTopic=byNumber.get(t.number)??new Map<string,NumberTopic>();
  byNumber.set(t.number,byTopic);
  const g=byTopic.get(t.topic)??{topic:t.topic,parts:[],total:0};
  g.parts.push(t);g.total+=t.count;byTopic.set(t.topic,g);
 }
 const math=normalize(track.subject)==='математика',exam=normalize(track.exam);
 const titles=math&&exam==='егэ (профильный уровень)'?profileTitles:math&&exam==='егэ (профильный уровень, сборник ященко 2027)'?yaschenkoTitles:math&&exam==='егэ (профильный уровень, 2027)'?project2027Titles:math&&exam==='огэ'?ogeTitles:undefined;
 return [...byNumber].sort(([a],[b])=>a-b).map(([number,topics])=>{
  const groups=[...topics.values()].sort((a,b)=>b.total-a.total||a.topic.localeCompare(b.topic,'ru'));
  const label=titles?.[number-1]??null;
  groups.sort((a,b)=>Number(b.topic===label)-Number(a.topic===label)||b.total-a.total||a.topic.localeCompare(b.topic,'ru'));
  return {number,label,groups,total:groups.reduce((n,g)=>n+g.total,0)};
 });
}

// A source taxonomy topic is not the title of an entire exam number. Only the
// explicitly verified mathematical maps above supply a canonical number title.
export const practiceNumberLabel=(number:number,label:string|null)=>'№ '+number+(label?' · '+label:'');
export function practiceTaxonomyOptions(track:Track,topics:Topic[],number?:number){
 const choices=new Map<string,{value:string;label:string;topic:string;subtopic?:string}>();
 for(const g of groupPracticeNumbers(track,topics))if(number===undefined||g.number===number)for(const t of g.groups){
  const add=(subtopic?:string)=>{const value=JSON.stringify([t.topic,subtopic??null]);choices.set(value,{value,label:subtopic?t.topic+' · '+subtopic:t.topic,topic:t.topic,...(subtopic?{subtopic}:{})});};
  add();for(const part of t.parts)if(part.subtopic)add(part.subtopic);
 }
 return [...choices.values()];
}
