import type {TrainerQuestion,SolidId,SectionDifficulty} from './trainer-engine';
import {ALGEBRA_LEVELS,intervalQuestion,rationalQuestion,trigQuestion,type AlgebraId} from './algebra-engine';
import {solidSectionQuestion,sectionLevelsFor} from './solid-engine';
import {GEOMETRY_LEVELS,triangleQuestion,sectionQuestion,type GeometryId} from './geometry-engine';
import {ABS_LOG_LEVELS,absoluteLogQuestion} from './log-absolute-engine';
import {MOMENT_LEVELS,momentQuestion} from './probability-moments-engine';
export type TopicTrainerId='logs'|'vectors'|'absolute-logs'|'probability-moments'|AlgebraId|GeometryId;
export type TopicConfig={id:TopicTrainerId;mode:'learn'|'free'|'exam';level:number|null;sectionSolid?:SolidId|'mixed';sectionDifficulty?:SectionDifficulty};
export const TOPIC_LEVELS={...ALGEBRA_LEVELS,...GEOMETRY_LEVELS,
 'absolute-logs':ABS_LOG_LEVELS, 'probability-moments':MOMENT_LEVELS,
 logs:[
  ['Определение и тождество','Логарифм числа b по основанию a — показатель степени, в которую возводят a для получения b. a>0, a≠1, b>0.'],
  ['Сумма логарифмов','Логарифм произведения положительных чисел равен сумме логарифмов с одинаковым основанием.'],
  ['Разность логарифмов','Логарифм частного положительных чисел равен разности логарифмов.'],
  ['Логарифм степени','Показатель степени положительного аргумента можно вынести перед логарифмом.'],
  ['Степень в основании','При замене основания a на a^k логарифм делится на k (k≠0).'],
  ['Переход к новому основанию','Логарифм b по основанию a равен отношению логарифмов b и a по любому допустимому общему основанию.'],
  ['Произведение логарифмов','При одинаковом промежуточном основании оно сокращается: logₐb · logᵦc = logₐc.'],
  ['Сумма и разность','Суммы объединяй в произведение, вычитаемые аргументы переноси в знаменатель.'],
  ['Степени, сумма и разность','Сначала вынеси показатели степеней, затем объедини логарифмы.'],
  ['Преобразование оснований','Запиши основания и аргументы степенями одного числа. Логарифм равен отношению показателей.'],
  ['Логарифм в показателе','Основное логарифмическое тождество: a в степени logₐb равно b.'],
  ['Составные выражения','Поочерёдно применяй свойства, соблюдая область определения.']
 ],
 vectors:[
  ['Координаты вектора','Из координат конца вычти координаты начала.'],
  ['Умножение на число','Умножь каждую координату на одно и то же число.'],
  ['Сумма и разность','Складывай или вычитай соответствующие координаты.'],
  ['Длина вектора','Длина вектора (x;y) равна квадратному корню из x²+y².'],
  ['Скалярное произведение по координатам','Перемножь соответствующие координаты, затем сложи произведения.'],
  ['Скалярное произведение через угол','Скалярное произведение — произведение длин на косинус угла между векторами.'],
  ['Косинус угла и перпендикулярность','Скалярное произведение ненулевых перпендикулярных векторов равно нулю.'],
  ['Составные задачи','Преобразуй координаты, затем используй нужную формулу: длину, сумму или скалярное произведение.']
 ]
} as const;
function rng(seed:number){let s=(seed>>>0)||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
export function makeTopicQuestion(c:TopicConfig,seed:number):TrainerQuestion{
 const r=rng(seed^0x54f27d13),i=c.level??r(0,TOPIC_LEVELS[c.id].length-1);
 if(c.id==='absolute-logs')return absoluteLogQuestion(i,seed);if(c.id==='probability-moments')return momentQuestion(i,seed>>>0);
 if(c.id==='triangle')return triangleQuestion(c.mode==='exam'?21:i,seed);if(c.id==='sections'){if(c.sectionSolid&&c.sectionDifficulty){const levels=sectionLevelsFor(c.sectionSolid),level=c.level??levels[r(0,levels.length-1)];return solidSectionQuestion(level,seed,c.sectionSolid,c.sectionDifficulty)}return sectionQuestion(i,seed);}if(c.id==='intervals')return intervalQuestion(i,seed);if(c.id==='rationalization')return rationalQuestion(i,seed);if(c.id==='trig')return trigQuestion(i,seed);
 const q=(latex:string,answer:number,explanation:string,instruction='Вычислите.'):TrainerQuestion=>({instruction,latex,mode:'integer',answer,explanation});
 if(c.id==='logs'){
  const b=r(2,4),u=r(1,3),v=r(1,3),w=r(1,3),k=r(2,3),a=b**u,h=b**v,z=b**w,ln=(base:number,value:number)=>'\\log_{'+base+'}'+value;
  switch(i){
   case 0:return q(ln(b,a),u,b+' в степени '+u+' равно '+a+'.');
   case 1:return q(ln(b,a)+'+'+ln(b,h),u+v,'Объединяем: '+a+' · '+h+' = '+b**(u+v)+'. Показатель '+(u+v)+'.');
   case 2:return q(ln(b,a)+'-'+ln(b,h),u-v,'Делим степени одного основания: '+u+' − '+v+' = '+(u-v)+'.');
   case 3:return q('\\log_{'+b+'}{'+a+'^{'+k+'}}',u*k,'Выносим показатель '+k+'. Получаем '+k+' · '+u+' = '+u*k+'.');
   case 4:return q(ln(b**k,b**(k*u)),u,'Основание — '+b+' в степени '+k+', аргумент — в степени '+k*u+'. Делим показатели: '+u+'.');
   case 5:return q('\\frac{'+ln(b,b**(k*u))+'}{'+ln(b,b**k)+'}',u,'Числитель '+k*u+', знаменатель '+k+'. Отношение равно '+u+'.');
   case 6:return q(ln(b,a)+'\\cdot'+ln(a,a**v),u*v,'Сокращается промежуточное основание '+a+'. Логарифм '+a**v+' по основанию '+b+' равен '+u*v+'.');
   case 7:return q(ln(b,a)+'+'+ln(b,h)+'-'+ln(b,z),u+v-w,'По свойствам логарифмов '+u+' + '+v+' − '+w+' = '+(u+v-w)+'.');
   case 8:return q('\\log_{'+b+'}{'+a+'^{'+k+'}}+'+ln(b,h)+'-'+ln(b,z),k*u+v-w,'Выносим показатель '+k+', затем складываем и вычитаем: '+k+' · '+u+' + '+v+' − '+w+' = '+(k*u+v-w)+'.');
   case 9:return q(ln(b**k,b**(k*u))+'+'+ln(b**v,b**(v*w)),u+w,'В первом логарифме делим '+k*u+' на '+k+', во втором '+v*w+' на '+v+'. Складываем '+u+' + '+w+' = '+(u+w)+'.');
   case 10:return q(b+'^{'+ln(b,a)+'}',a,'По основному логарифмическому тождеству получаем аргумент '+a+'.');
   default:return q('\\frac{'+ln(b,b**(k*u))+'}{'+ln(b,b**k)+'}+'+ln(b,h)+'-'+ln(b,z),u+v-w,'В дроби переход к основанию '+b**k+' даёт '+u+'. Оставшиеся логарифмы равны '+v+' и '+w+'. Ответ '+(u+v-w)+'.');
  }
 }
 const a=r(-6,6),b=r(-6,6),d=r(-6,6),e=r(-6,6),k=r(2,4),pair=(x:number,y:number)=>'('+x+';'+y+')';
 const choicePair=(latex:string,x:number,y:number,exp:string):TrainerQuestion=>{const possibilities=[[x,y],[x+1,y],[x,y+1],[x-1,y-1]];const rotate=r(0,3);return {instruction:'Выберите правильные координаты.',latex,mode:'one',choices:possibilities.map(([m,n],j)=>({id:String(j),label:pair(m,n)})).sort((l,h)=>(Number(l.id)+rotate)%4-(Number(h.id)+rotate)%4),answer:['0'],explanation:exp}};
 const vec='\\vec a='+pair(a,b)+',\\quad \\vec b='+pair(d,e);
 switch(i){
  case 0:return choicePair('A'+pair(a,b)+',\\quad B'+pair(d,e)+',\\quad \\vec{AB}',d-a,e-b,'Вычитаем начало из конца: '+pair(d-a,e-b)+'.');
  case 1:return choicePair('\\vec a='+pair(a,b)+',\\quad '+k+'\\vec a',k*a,k*b,'Умножаем каждую координату на '+k+': '+pair(k*a,k*b)+'.');
  case 2:{const sign=r(0,1)?1:-1;return choicePair(vec+',\\quad \\vec a'+(sign===1?'+':'-')+'\\vec b',a+sign*d,b+sign*e,'Операцию выполняем по соответствующим координатам: '+pair(a+sign*d,b+sign*e)+'.');}
  case 3:{const [x,y,z]=([[3,4,5],[5,12,13],[8,15,17],[7,24,25]] as const)[r(0,3)],m=r(1,3);return q('\\vec a='+pair(x*m,y*m)+',\\quad |\\vec a|',z*m,'Корень из суммы квадратов: '+(x*m)**2+' + '+(y*m)**2+' = '+(z*m)**2+'. Длина '+z*m+'.');}
  case 4:return q(vec+',\\quad \\vec a\\cdot\\vec b',a*d+b*e,'Перемножаем координаты: '+a+' · '+d+' + '+b+' · '+e+' = '+(a*d+b*e)+'.');
  case 5:{const x=r(2,10)*2,y=r(2,10),angle=[0,60,90,120,180][r(0,4)],cos=({0:1,60:.5,90:0,120:-.5,180:-1} as Record<number,number>)[angle];return q('|\\vec a|='+x+',\\quad |\\vec b|='+y+',\\quad \\angle(\\vec a;\\vec b)='+angle+'^{\\circ}',x*y*cos,'Скалярное произведение '+x+' · '+y+' · cos '+angle+'° = '+x*y*cos+'.','Найдите скалярное произведение векторов.');}
  case 6:{const x=r(1,6),y=r(1,6)*(r(0,1)?1:-1),m=r(1,5),ans=-x*m;return q('\\vec a='+pair(x,y)+',\\quad \\vec b='+pair(y*m,0).replace(';0',';t')+',\\quad \\vec a\\perp\\vec b',ans,'Из равенства '+x+' · '+y*m+' + '+y+' · t = 0 получаем t = '+ans+'.','Найдите t.');}
  default:return q(vec+',\\quad ('+k+'\\vec a+\\vec b)\\cdot\\vec a',(k*a+d)*a+(k*b+e)*b,'Сначала вычисляем '+k+'a+b = '+pair(k*a+d,k*b+e)+'. Далее скалярное произведение с a: '+((k*a+d)*a+(k*b+e)*b)+'.');
 }
}
