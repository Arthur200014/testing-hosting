// Named, original deterministic examples, not bank items, AI output or a claim
// of curriculum alignment. Existing plan compiler and review preserve authority.
export const quickPrograms=[['ОГЭ','ОГЭ · Математика'],['ЕГЭ (профильный уровень)','ЕГЭ · Профиль'],['ЕГЭ (базовый уровень)','ЕГЭ · База']] as const;
export const quickGoals=['Новая тема','Отработка','Повторение'] as const;
export type QuickSetup={topic:string;program:typeof quickPrograms[number][0];duration:30|45|60;goal:typeof quickGoals[number];source:'none'|'bank'|'txt'|'pdf'};
export const quickDefault:QuickSetup={topic:'',program:'ОГЭ',duration:45,goal:'Отработка',source:'none'};
const normalizeTopic=(text:string)=>text.trim().toLocaleLowerCase('ru-RU').replace(/\s+/gu,' ').replace(/ё/gu,'е');
export const quickPowerTopic=(text:string)=>/^(свойства степеней|свойства степени|степени|степени с целым показателем)$/u.test(normalizeTopic(text));
export function quickTimes(s:Pick<QuickSetup,'duration'|'goal'|'source'>){
 // The goal reallocates the exact same total, not a second fake "generation".
 const ratios=s.goal==='Новая тема'?[.36,.27,.20]:s.goal==='Повторение'?[.16,.27,.29]:[.18,.27,.33];
 const time=s.duration-(s.source==='none'?0:5);
 const first=ratios.map(r=>Math.floor(time*r));return [...first,time-first.reduce((a,b)=>a+b,0)];
}
export const quickRecipes=[
 ['parameter-level','Уравнение x²=a','parameter',['параметр x²=a','уравнение x²=a','x²=a']],
 ['right-triangle','Площадь прямоугольного треугольника','planar',['прямоугольный треугольник','площадь прямоугольного треугольника']],
 ['circle-radius','Радиус и диаметр','planar',['окружность','радиус и диаметр','диаметр окружности']],
 ['cube','Куб: объём и поверхность','spatial',['куб','объем куба','объем и площадь поверхности куба']],
 ['cuboid','Прямоугольный параллелепипед','spatial',['прямоугольный параллелепипед','объем прямоугольного параллелепипеда']],
 ['square-pyramid','Объём пирамиды с квадратным основанием','spatial',['квадратная пирамида','объем квадратной пирамиды']],
] as const;
export const quickTemplate=(topic:string)=>quickRecipes.find(r=>(r[3] as readonly string[]).includes(normalizeTopic(topic).replace(/\^2/g,'²').replace(/\s*=\s*/gu,'=')));
export const quickSupported=(topic:string)=>quickPowerTopic(topic)||!!quickTemplate(topic);
export function quickTemplateTimes(s:Pick<QuickSetup,'duration'|'goal'|'source'>){const total=s.duration-(s.source==='none'?0:5),first=Math.floor(total*(s.goal==='Новая тема'?.6:s.goal==='Отработка'?.45:.35));return [first,total-first];}
