import type {TrainerQuestion} from './trainer-engine';

// Original TAS exercises for independent self-practice. The source theory can
// explain the concepts; these questions do not reproduce any third-party bank.
export const MOMENT_LEVELS=[
 ['Математическое ожидание: два значения','Математическое ожидание дискретной величины — сумма произведений её значений на соответствующие вероятности.'],
 ['Математическое ожидание: три значения','Каждое возможное значение умножай на его вероятность, затем складывай с учётом знаков.'],
 ['Недостающая вероятность','Вероятности несовместных исчерпывающих исходов в сумме дают единицу.'],
 ['Неизвестное значение по ожиданию','Подставь известные значения и вероятности в формулу ожидания, затем реши линейное уравнение.'],
 ['Дисперсия: два значения','Дисперсия равна математическому ожиданию квадрата отклонения от среднего. Удобно использовать E(X²) − (E(X))².'],
 ['Дисперсия: три значения','Сначала вычисли E(X) и E(X²), затем вычти квадрат E(X). Не путай E(X²) с (E(X))².'],
 ['Стандартное отклонение','Стандартное (среднее квадратическое) отклонение — неотрицательный квадратный корень из дисперсии.'],
 ['Линейное преобразование ожидания','Для постоянных a,b выполняется E(aX+b)=aE(X)+b, в том числе при отрицательном a.'],
 ['Линейное преобразование дисперсии','Для постоянных a,b выполняется D(aX+b)=a²D(X): прибавление константы не меняет дисперсию.'],
 ['Чебышёв: оценка сверху','Вероятность отклонения от математического ожидания не менее t>0 не превосходит D(X)/t². Это оценка, а не точная вероятность.'],
 ['Чебышёв: оценка снизу','Вероятность отклонения строго меньше t составляет не менее 1−D(X)/t².'],
 ['Чебышёв: выбор границы отклонения','Чтобы гарантировать P(|X−E(X)|<t)≥p по неравенству Чебышёва, достаточно t²≥D(X)/(1−p), где 0<p<1.']
] as const;

type Rational={n:number;d:number};
const gcd=(a:number,b:number):number=>{a=Math.abs(a);b=Math.abs(b);while(b){const t=a%b;a=b;b=t}return a||1;};
const frac=(n:number,d:number):Rational=>{if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||d<=0)throw RangeError('Invalid rational');const g=gcd(n,d);return {n:n/g,d:d/g};};
function decimal(v:Rational):string{
 const sign=v.n<0?'−':'',n=Math.abs(v.n),whole=Math.floor(n/v.d);let remainder=n%v.d;
 if(!remainder)return sign+whole;
 let tail='';for(let i=0;i<8&&remainder;i++){remainder*=10;tail+=String(Math.floor(remainder/v.d));remainder%=v.d;}
 if(remainder)throw RangeError('Non-terminating practice answer');
 return sign+whole+','+tail;
}
const texDecimal=(v:Rational)=>decimal(v).replace('−','-').replace(',','{,}');
const texFraction=(v:Rational)=>v.d===1?String(v.n):(v.n<0?'-':'')+'\\frac{'+Math.abs(v.n)+'}{'+v.d+'}';
const fmt=(n:number,d=1)=>decimal(frac(n,d));
function rng(seed:number){let s=(seed>>>0)||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
type Random=ReturnType<typeof rng>;
const pick=<T>(r:Random,values:readonly T[]):T=>values[r(0,values.length-1)];
function shuffled<T>(r:Random,values:readonly T[]):T[]{const out=[...values];for(let i=out.length-1;i>0;i--){const j=r(0,i);[out[i],out[j]]=[out[j],out[i]]}return out}
function distribution(r:Random,count:2|3):{xs:number[];weights:number[];den:number}{
 const start=r(-5,3),xs=[start];
 while(xs.length<count)xs.push(xs[xs.length-1]+r(1,5));
 const den=pick(r,[4,5,10,20]),first=r(1,den-(count-1));
 const weights=count===2?[first,den-first]:(()=>{const second=r(1,den-first-1);return[first,second,den-first-second]})();
 // Permute the value/weight pairs together. Values remain distinct, weights >0.
 const pairs=shuffled(r,xs.map((x,i)=>({x,w:weights[i]})));
 return {xs:pairs.map(p=>p.x),weights:pairs.map(p=>p.w),den};
}
const table=(xs:readonly (string|number)[],ps:readonly string[])=>'\\begin{array}{c|'+ 'c'.repeat(xs.length)+'}x&'+xs.join('&')+'\\\\ P(X=x)&'+ps.join('&')+'\\end{array}';
const weighted=(xs:readonly number[],w:readonly number[],power:1|2)=>xs.reduce((sum,x,i)=>sum+(power===1?x:x*x)*w[i],0);
const weightedText=(xs:readonly number[],w:readonly number[],den:number,power:1|2)=>xs.map((x,i)=>(power===2?'('+x+')²':'('+x+')')+' · '+fmt(w[i],den)).join(' + ');
function numeric(instruction:string,latex:string,v:Rational,explanation:string):TrainerQuestion{
 // Exact integer/terminating decimal input uses the shared legacy "integer"
 // mode, whose checker accepts finite decimal numbers with dot or comma.
 const readable=decimal(v),answer=v.n===0?0:v.n/v.d;
 return {instruction:instruction+' Введите число (десятичную дробь можно записать через запятую или точку).',latex,mode:'integer',answer,explanation:explanation+' Ответ: '+readable+'.'};
}
function nonzeroMultiplier(r:Random){return pick(r,[-4,-3,-2,-1,1,2,3,4]);}
export function momentQuestion(level:number|null,seed:number):TrainerQuestion{
 if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw RangeError('Expected unsigned 32-bit seed');
 if(level!==null&&(!Number.isInteger(level)||level<0||level>=MOMENT_LEVELS.length))throw RangeError('Invalid probability moments level');
 const r=rng(seed^0x7d19e0a3),i=level??r(0,MOMENT_LEVELS.length-1);
 if(i===0||i===1||i===4||i===5){
  const count=i===0||i===4?2:3,{xs,weights,den}=distribution(r,count);
  const p=weights.map(w=>texFraction(frac(w,den))),latex=table(xs,p);
  const n=weighted(xs,weights,1),mean=frac(n,den);
  const meanExplanation='E(X) = '+weightedText(xs,weights,den,1)+' = '+decimal(mean)+'.';
  if(i===0||i===1)return numeric('Найдите математическое ожидание случайной величины X. Распределение задано таблицей.',latex,mean,meanExplanation);
  const ss=weighted(xs,weights,2),second=frac(ss,den),variance=frac(ss*den-n*n,den*den);
  return numeric('Найдите дисперсию случайной величины X по таблице распределения.',latex,variance,meanExplanation+' E(X²) = '+weightedText(xs,weights,den,2)+' = '+decimal(second)+'. D(X) = E(X²) − (E(X))² = '+decimal(second)+' − ('+decimal(mean)+')².');
 }
 if(i===2){
  const {xs,weights,den}=distribution(r,3),unknown=r(0,2);
  const ps=weights.map((w,j)=>j===unknown?'p':texFraction(frac(w,den)));
  const known=weights.filter((_,j)=>j!==unknown).map(w=>fmt(w,den));
  return numeric('Найдите неизвестную вероятность p в распределении X.',table(xs,ps),frac(weights[unknown],den),'Сумма всех вероятностей равна 1: p = 1 − ('+known.join(' + ')+').');
 }
 if(i===3){
  const {xs,weights,den}=distribution(r,2),unknown=r(0,1),known=1-unknown,n=weighted(xs,weights,1);
  const vals=xs.map((x,j)=>j===unknown?'t':String(x)),ps=weights.map(w=>texFraction(frac(w,den)));
  return numeric('Найдите неизвестное значение t, если математическое ожидание X известно.',table(vals,ps)+'\\qquad E(X)='+texDecimal(frac(n,den)),frac(xs[unknown],1),'E(X) = '+fmt(weights[known],den)+' · ('+xs[known]+') + '+fmt(weights[unknown],den)+' · t = '+fmt(n,den)+'. Переносим известное слагаемое и делим на вероятность неизвестного значения.');
 }
 if(i===6){
  const root=frac(r(1,14),pick(r,[1,2,5])),variance=frac(root.n*root.n,root.d*root.d);
  return numeric('Найдите стандартное (среднее квадратическое) отклонение случайной величины X.','D(X)='+texDecimal(variance),root,'Стандартное отклонение равно неотрицательному корню из дисперсии: σ(X) = √'+decimal(variance)+'.');
 }
 if(i===7){
  const a=nonzeroMultiplier(r),b=r(-8,8),mean=frac(r(-20,25),pick(r,[1,2,5,10]));
  return numeric('Найдите математическое ожидание Y, если известно математическое ожидание X.','E(X)='+texDecimal(mean)+',\\quad Y='+a+'X'+(b<0?'': '+')+b,frac(a*mean.n+b*mean.d,mean.d),'E(aX+b) = aE(X)+b. Здесь E(Y) = ('+a+') · ('+decimal(mean)+') + ('+b+').');
 }
 if(i===8){
  const a=pick(r,[-4,-3,-2,2,3,4]),b=r(-8,8),variance=frac(r(1,30),pick(r,[1,2,5,10]));
  return numeric('Найдите дисперсию Y, если известна дисперсия X.','D(X)='+texDecimal(variance)+',\\quad Y='+a+'X'+(b<0?'':'+')+b,frac(a*a*variance.n,variance.d),'Прибавление константы не меняет дисперсию. D(Y) = ('+a+')² · D(X) = '+(a*a)+' · '+decimal(variance)+'.');
 }
 // Generate exact terminating probabilities, then derive variance from
 // threshold² · bound. The examples deliberately use 0<D<t² so the
 // Chebyshev estimate is informative, never greater than 1.
 const threshold=r(2,12),percent=pick(r,[4,5,10,12,16,20,25,36,40,49,60,64,75,80]);
 const upper=frac(percent,100),lower=frac(100-percent,100),variance=frac(threshold*threshold*percent,100),mean=r(-8,8);
 if(i===9)return numeric('По неравенству Чебышёва найдите верхнюю границу вероятности указанного отклонения. Это оценка, не точное значение вероятности.','E(X)='+mean+',\\quad D(X)='+texDecimal(variance)+',\\quad P(|X-E(X)|\\geq '+threshold+')',upper,'P(|X−E(X)| ≥ t) ≤ D(X)/t². При данных значениях верхняя граница = '+decimal(variance)+' / '+(threshold*threshold)+'.');
 if(i===10)return numeric('По неравенству Чебышёва найдите нижнюю границу вероятности указанного отклонения. Это оценка, не точное значение вероятности.','E(X)='+mean+',\\quad D(X)='+texDecimal(variance)+',\\quad P(|X-E(X)|<'+threshold+')',lower,'Противоположное событие — |X−E(X)| ≥ t. Его вероятность не превосходит D(X)/t². Нижняя граница для искомого события = 1 − '+decimal(variance)+' / '+(threshold*threshold)+'.');
 return numeric('Найдите наименьшее положительное t, для которого оценка Чебышёва гарантирует указанную нижнюю границу вероятности. Не ищите точное распределение X.','D(X)='+texDecimal(variance)+',\\quad P(|X-E(X)|<t)\\geq '+texDecimal(lower),frac(threshold,1),'По Чебышёву P(|X−E(X)|<t) ≥ 1 − D(X)/t². Требуем 1 − '+decimal(variance)+'/t² ≥ '+decimal(lower)+'. Так как t>0, получаем t² ≥ '+decimal(variance)+'/'+decimal(upper)+' = '+(threshold*threshold)+', поэтому минимальное t = '+threshold+'.');
}
