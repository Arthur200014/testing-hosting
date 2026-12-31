import {ABS_LOG_LEVELS,absoluteLogQuestion} from './log-absolute-engine';
import {MOMENT_LEVELS,momentQuestion} from './probability-moments-engine';
export const TRAINERS=[
 {id:'logs',title:'Свойства логарифмов',hint:'Сумма, разность, основание и степень'},
 {id:'intervals',title:'Метод интервалов',hint:'Знаки произведения и границы промежутков'},
 {id:'rationalization',title:'Рационализация',hint:'Знак разности логарифмов'},
 {id:'trig',title:'Отбор тригонометрических корней',hint:'Выбираем все корни на отрезке'},
 {id:'vectors',title:'Векторы',hint:'Координаты и скалярное произведение'},
 {id:'triangle',title:'Элементы треугольника',hint:'Катеты, гипотенуза и теорема Пифагора'},
 {id:'sections',title:'Сечения многогранников',hint:'Вершины сечения разных многогранников'},
 {id:'mental',title:'Устный счёт',hint:'Проценты, умножение и сложение'},
 {id:'absolute-logs',title:'Модуль в логарифмах',hint:'ОДЗ, уравнения и неравенства'},
 {id:'probability-moments',title:'Случайные величины',hint:'Математическое ожидание, дисперсия, Чебышёв'}
] as const;
export type TrainerId=typeof TRAINERS[number]['id'];
export type Choice={id:string;label:string;latex?:string};
export type Vertex='A'|'B'|'C'|'D'|'A1'|'B1'|'C1'|'D1';
export const VERTICES:readonly Vertex[]=['A','B','C','D','A1','B1','C1','D1'];
export const vertexLabel=(v:Vertex)=>v.endsWith('1')?v[0]+'₁':v;
export type SolidId='cube'|'cuboid'|'prism'|'tetra'|'pyramid';
export type SectionDifficulty='easy'|'normal'|'hard';
export type Point3=[number,number,number];
export type SectionPoint={id:string;label:string;xyz:Point3;edge?:string;edgeIds?:[string,string];ratio?:string};
export type SolidFigure={kind:'cutPoly';solid:SolidId;solidName:string;difficulty:SectionDifficulty;vertices:SectionPoint[];edges:[string,string][];faces:string[][];points:SectionPoint[];given:string[];cut:string[];normal:Point3;offset:number;relation:{kind:'through'}|{kind:'parallel-line'|'parallel-face'|'perpendicular-line';ids:string[]}};
export type Figure=SolidFigure|{kind:'triangle';ab:string;ac:string;bc:string}|{kind:'cube';given:Vertex[];cut:Vertex[]}|{kind:'cutCube';points:SectionPoint[];given:string[];cut:string[];normal:[number,number,number];offset:number};
export type RationalInput={coefficient:1|-1;numerator:number;denominator:number|null;domain:'positive'|'positive-except'};
export type TrainerQuestion={rationalInput?:RationalInput;intervalGuide?:{critical:{id:string;label:string;pole:boolean}[];candidates:{id:string;label:string}[];intervals:{id:string;label:string;sign:1|-1}[]};circle?:{left:number;right:number;leftClosed:boolean;rightClosed:boolean};instruction:string;latex?:string;mode:'integer'|'one'|'many';choices?:Choice[];answer:number|string[];explanation:string;figure?:Figure};
const mod=(n:number,b:number)=>((n%b)+b)%b;
function random(seed:number){let s=(seed>>>0)||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
const ln=(b:string|number,x:number)=>'\\log_{'+b+'}'+x;
const xf=(a:number)=>a<0?'(x+'+(-a)+')':a===0?'x':'(x-'+a+')';
function gcd(a:number,b:number):number{return b?gcd(b,a%b):a}
export function angle(n:number){if(!n)return '0';const d=gcd(Math.abs(n),6),k=Math.abs(n)/d,q=6/d,m=(k===1?'':String(k))+'\\pi';return (n<0?'-':'')+(q===1?m:'\\frac{'+m+'}{'+q+'}')}
export function makeQuestion(id:TrainerId,seed:number):TrainerQuestion{
 const r=random(seed^(TRAINERS.findIndex(x=>x.id===id)+1)*0x45d9f3b);
 switch(id){
  case 'absolute-logs':return absoluteLogQuestion(r(0,ABS_LOG_LEVELS.length-1),seed);
  case 'probability-moments':return momentQuestion(r(0,MOMENT_LEVELS.length-1),seed>>>0);
  case 'logs':{const b=r(2,5),u=r(1,4),v=r(1,4),k=r(2,3),t=r(0,3),a=b**u,c=b**v;
   if(t===0)return {instruction:'Вычислите, используя свойство суммы логарифмов.',latex:ln(b,a)+'+'+ln(b,c),mode:'integer',answer:u+v,explanation:'Сумма логарифмов с одинаковым основанием равна логарифму произведения: '+a+' · '+c+' = '+(b**(u+v))+'. Ответ: '+(u+v)+'.'};
   if(t===1)return {instruction:'Вычислите разность логарифмов.',latex:ln(b,a)+'-'+ln(b,c),mode:'integer',answer:u-v,explanation:'Степени с основанием '+b+' имеют показатели '+u+' и '+v+'. Вычитаем показатели: '+u+' − '+v+' = '+(u-v)+'.'};
   if(t===2)return {instruction:'Вычислите логарифм степени.',latex:ln(b**k,b**(k*u)),mode:'integer',answer:u,explanation:(b**k)+' в степени '+u+' равно '+(b**(k*u))+'. Ответ: '+u+'.'};
   return {instruction:'Вычислите, используя свойство степени.',latex:k+ln(b,a),mode:'integer',answer:k*u,explanation:'Логарифм '+a+' по основанию '+b+' равен '+u+', поэтому '+k+' · '+u+' = '+(k*u)+'.'};
  }
  case 'intervals':{const a=r(-8,3),b=a+r(1,7),kind=r(0,3),open=kind<2,inside=kind%2===1,sign=['>','<','\\geq','\\leq'][kind];const choices=[{id:'outside-open',label:'(-∞; '+a+') ∪ ('+b+'; +∞)'},{id:'inside-open',label:'('+a+'; '+b+')'},{id:'outside-closed',label:'(-∞; '+a+'] ∪ ['+b+'; +∞)'},{id:'inside-closed',label:'['+a+'; '+b+']'}];return {instruction:'Решите неравенство методом интервалов.',latex:xf(a)+xf(b)+sign+'0',mode:'one',choices,answer:[(inside?'inside':'outside')+'-'+(open?'open':'closed')],explanation:'Нули произведения: '+a+', '+b+'. Снаружи корней знак положительный, между ними отрицательный. '+(open?'Строгое неравенство исключает':'Нестрогое неравенство включает')+' корни.'};}
  case 'rationalization':{const b=r(2,5),inverse=r(0,1)===1,x=r(1,12),y=r(1,12),base=inverse?'\\frac{1}{'+b+'}':String(b);const s=(inverse?-1:1)*Math.sign(x-y);return {instruction:'Определите знак разности логарифмов.',latex:ln(base,x)+'-'+ln(base,y),mode:'one',choices:[{id:'lt',label:'Отрицательная'},{id:'eq',label:'Нулевая'},{id:'gt',label:'Положительная'}],answer:[s<0?'lt':s===0?'eq':'gt'],explanation:'Все аргументы положительны. При основании '+(inverse?'меньше':'больше')+' единицы логарифмическая функция '+(inverse?'убывает':'возрастает')+'. Сравниваем '+x+' и '+y+'; знак разности '+(s<0?'отрицательный':s===0?'нулевой':'положительный')+'.'};}
  case 'trig':{const patterns=[{v:'0',res:[0,6]},{v:'\\frac{1}{2}',res:[1,5]},{v:'-\\frac{1}{2}',res:[7,11]},{v:'\\frac{\\sqrt{3}}{2}',res:[2,4]},{v:'1',res:[3]},{v:'-1',res:[9]}];const p=patterns[r(0,patterns.length-1)],left=r(-15,8),right=left+r(13,18),lClosed=r(0,1)===1,rClosed=r(0,1)===1;
   const ticks=Array.from({length:right-left+5},(_,i)=>left-2+i);const correct=ticks.filter(n=> (lClosed?n>=left:n>left)&&(rClosed?n<=right:n<right)&&p.res.includes(mod(n,12)));const others=ticks.filter(n=>!correct.includes(n));const distractors: number[]=[];const count=Math.min(7,others.length);while(distractors.length<count){const n=others.splice(r(0,others.length-1),1)[0];distractors.push(n)}const choices=[...correct,...distractors].sort((a,b)=>a-b).map(n=>({id:String(n),label:n+'π/6',latex:angle(n)}));return {instruction:'Отметьте все корни уравнения на указанном промежутке.',latex:'\\sin x='+p.v+',\\quad x\\in '+(lClosed?'[':'(')+angle(left)+';'+angle(right)+(rClosed?']':')'),mode:'many',choices,answer:correct.map(String),explanation:'На окружности корни имеют номера '+p.res.join(' и ')+' по модулю 12 (шаг π/6). Проверяем границы '+(lClosed?'включительно':'строго')+' слева и '+(rClosed?'включительно':'строго')+' справа. Корни: '+(correct.map(n=>n+'π/6').join(', ')||'нет')+'.'};}
  case 'vectors':{const a=r(-6,6),b=r(-6,6),c=r(-6,6),d=r(-6,6);return {instruction:'Найдите скалярное произведение векторов.',latex:'\\vec a=('+a+';'+b+'),\\quad \\vec b=('+c+';'+d+')',mode:'integer',answer:(a*c+b*d)||0,explanation:'Перемножаем соответствующие координаты: ('+a+') · ('+c+') + ('+b+') · ('+d+') = '+(a*c+b*d)+'.'};}
  case 'triangle':{const triples=[[3,4,5],[5,12,13],[8,15,17],[7,24,25]],triple=triples[r(0,triples.length-1)],k=r(1,4),[a,b,c]=triple.map(n=>n*k),t=r(0,2);const label=['AB','AC','BC'][t],answer=[a,b,c][t];return {instruction:'Треугольник ABC прямоугольный при A. Найдите '+label+'.',mode:'integer',answer,figure:{kind:'triangle',ab:t===0?'?':String(a),ac:t===1?'?':String(b),bc:t===2?'?':String(c)},explanation:'По теореме Пифагора AB² + AC² = BC². '+a+'² + '+b+'² = '+c+'². Значит, '+label+' = '+answer+'.'};}
  case 'sections':{const templates:{given:Vertex[];cut:Vertex[];why:string}[]=[{given:['A','B','C1'],cut:['A','B','C1','D1'],why:'Плоскость z=y проходит через две параллельные грани по рёбрам AB и D₁C₁. Сечение — прямоугольник.'},{given:['A','C','A1'],cut:['A','C','C1','A1'],why:'Плоскость x=y содержит диагонали AC и A₁C₁ и вертикальные рёбра. Сечение — прямоугольник.'},{given:['B','D','A1'],cut:['B','D','A1'],why:'Плоскость x+y+z=1 пересекает куб только по трём указанным вершинам. Сечение — треугольник.'},{given:['A','B1','D1'],cut:['A','B1','D1'],why:'Плоскость z=x+y пересекает куб только по трём указанным вершинам. Сечение — треугольник.'}];const v=templates[r(0,templates.length-1)];return {instruction:'Отметьте все вершины фигуры сечения куба плоскостью через '+v.given.map(vertexLabel).join(', ')+'.',mode:'many',choices:VERTICES.map(id=>({id,label:vertexLabel(id)})),answer:v.cut,figure:{kind:'cube',given:v.given,cut:v.cut},explanation:v.why+' Вершины: '+v.cut.map(vertexLabel).join(', ')+'. Координаты отсчитываются от A по AB, AD, AA₁.'};}
  case 'mental':{const t=r(0,3),a=r(11,29),b=r(3,9);if(t===0)return {instruction:'Посчитайте устно.',latex:a+'\\cdot'+b,mode:'integer',answer:a*b,explanation:'Разбейте '+a+' на '+(Math.floor(a/10)*10)+' и '+(a%10)+', умножьте части и сложите. Ответ: '+(a*b)+'.'};if(t===1){const x=r(4,45)*4;return {instruction:'Найдите 25% от числа.',latex:'25\\%\\text{ от }'+x,mode:'integer',answer:x/4,explanation:'25% — четверть числа. '+x+' : 4 = '+(x/4)+'.'};}if(t===2){const n=r(25,99),m=r(25,99);return {instruction:'Посчитайте устно.',latex:n+'+'+m,mode:'integer',answer:n+m,explanation:'Сложим десятки и единицы. Ответ: '+(n+m)+'.'};}const x=r(2,20)*10;return {instruction:'Найдите 15% от числа.',latex:'15\\%\\text{ от }'+x,mode:'integer',answer:x*15/100,explanation:'10% = '+(x/10)+'; 5% = '+(x/20)+'; сумма равна '+(x*15/100)+'.'};}
 }
}
export function checkQuestion(q:TrainerQuestion,integer:string,selected:readonly string[]){if(q.rationalInput){try{const v=JSON.parse(integer);return v&&v.coefficient===q.rationalInput.coefficient&&v.numerator===q.rationalInput.numerator&&v.denominator===q.rationalInput.denominator&&v.domain===q.rationalInput.domain}catch{return false}}if(typeof q.answer==='number'){const v=integer.trim().replace(/−/g,'-').replace(',','.');return /^[+-]?\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v))&&Number(v)===q.answer}const s=new Set(selected);return s.size===selected.length&&s.size===q.answer.length&&q.answer.every(a=>s.has(a))}
export function answerLabel(q:TrainerQuestion){if(q.rationalInput){const p=q.rationalInput,lin=(x:number)=>'(x−'+x+')';return (p.coefficient<0?'−':'')+lin(p.numerator)+(p.denominator===null?'':' / '+lin(p.denominator))+'; x > 0'+(p.denominator===null?'':', x ≠ '+p.denominator)}return typeof q.answer==='number'?String(q.answer).replace('.',','):q.answer.map(id=>q.choices?.find(c=>c.id===id)?.label??id).join('; ')}
