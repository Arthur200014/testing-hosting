// Original TAS exercises. Stateless deterministic generation, no external content or writes.
import type {TrainerQuestion, Choice} from './trainer-engine';

export const ABS_LOG_LEVELS = [
  ['ОДЗ: модуль в аргументе','При постоянном допустимом основании логарифм |x−a| определён тогда и только тогда, когда x≠a.'],
  ['ОДЗ: модуль в основании','Основание |x−a| должно быть строго положительным и не равно 1: исключи a, a−1 и a+1.'],
  ['ОДЗ: два модуля','Совмести ограничения основания и аргумента. Если запрещённые значения совпадают, учитывай каждое лишь один раз.'],
  ['Уравнение: модуль в аргументе','Из log_b|x−a|=k получаем |x−a|=bᵏ. При положительной правой части есть два корня: a±bᵏ.'],
  ['Уравнение: модуль в основании','Из log_|x−a| c=k (k≠0) получаем |x−a|=c^(1/k). Проверь, что основание не равно 0 или 1.'],
  ['Уравнение: два модуля','Если log_|x−a| |x−b|=1, при разных a и b получаем середину между ними, но она может нарушить ОДЗ.'],
  ['Неравенство: модуль в аргументе','Сравни |x−a| с bᵏ. При 0<b<1 знак неравенства меняется. Не забывай исключить x=a.'],
  ['Неравенство: модуль в основании','Пусть t=|x−a|>0, t≠1. Сравнение log_t c с 1 зависит от знака (t−1)(c−t); затем вернись к x.'],
  ['Знак логарифма с двумя модулями','Сначала проверь ОДЗ. Сравни |x−a| и |x−b| с единицей: знак логарифма определяется произведением (|x−a|−1)(|x−b|−1).']
] as const;

type Fraction = {n:number; d:number};
type Interval = {lo:Fraction|null;hi:Fraction|null;lc:boolean;rc:boolean};
type Op = 'gt'|'lt'|'ge'|'le';
const OPS:readonly Op[] = ['gt','lt','ge','le'];
const TEX_OP:Record<Op,string> = {gt:'>',lt:'<',ge:'\\geq',le:'\\leq'};
const PLAIN_OP:Record<Op,string> = {gt:'>',lt:'<',ge:'≥',le:'≤'};
const FLIP:Record<Op,Op> = {gt:'lt',lt:'gt',ge:'le',le:'ge'};
const gcd=(a:number,b:number):number=>b?gcd(b,a%b):Math.abs(a);
function frac(n:number,d=1):Fraction {
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||d===0)throw new Error('Invalid fraction');
  if(d<0){n=-n;d=-d}
  const k=gcd(n,d)||1;
  return {n:n/k,d:d/k};
}
const add=(a:Fraction,b:Fraction)=>frac(a.n*b.d+b.n*a.d,a.d*b.d);
const neg=(a:Fraction)=>frac(-a.n,a.d);
const sub=(a:Fraction,b:Fraction)=>add(a,neg(b));
const abs=(a:Fraction)=>frac(Math.abs(a.n),a.d);
const cmp=(a:Fraction,b:Fraction)=>Math.sign(a.n*b.d-b.n*a.d);
const key=(a:Fraction)=>a.n+'/'+a.d;
const text=(a:Fraction)=>String(a.n)+(a.d===1?'':'/'+a.d);
const tex=(a:Fraction)=>a.d===1?String(a.n):(a.n<0?'-':'')+'\\frac{'+Math.abs(a.n)+'}{'+a.d+'}';
const F0=frac(0),F1=frac(1);
function pow(a:Fraction,k:number):Fraction {
  return k<0?frac(a.d**(-k),a.n**(-k)):frac(a.n**k,a.d**k);
}
const expr=(a:number)=>a===0?'x':a>0?'x-'+a:'x+'+(-a);
const absTex=(a:number)=>'\\left|'+expr(a)+'\\right|';
const absText=(a:number)=>'|'+expr(a).replaceAll('-','−')+'|';
const log=(base:string,arg:string)=>'\\log_{'+base+'}'+arg;
function rng(seed:number){let s=(seed>>>0)||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
type Rand=ReturnType<typeof rng>;
const unique=(values:Fraction[])=>Array.from(new Map(values.map(v=>[key(v),v])).values()).sort(cmp);
function choiceValues(values:Fraction[],r:Rand,shuffle=false):Choice[]{
 const xs=unique(values).map(v=>({id:key(v),label:text(v),latex:tex(v)}));
 if(shuffle){for(let i=xs.length-1;i>0;i--){const j=r(0,i);[xs[i],xs[j]]=[xs[j],xs[i]]}}
 return xs;
}
function choicesInterval(choices:{id:string;set:Interval[]}[],r:Rand):Choice[]{
 const list=choices.map(c=>({id:c.id,label:labelIntervals(c.set),latex:latexIntervals(c.set)}));
 for(let i=list.length-1;i>0;i--){const j=r(0,i);[list[i],list[j]]=[list[j],list[i]]}
 return list;
}
const minusInf='−∞',plusInf='+∞';
function labelIntervals(set:Interval[]):string{
 if(!set.length)return 'Нет решений';
 return set.map(v=>(v.lo&&v.lc?'[':'(')+(v.lo?text(v.lo):minusInf)+'; '+(v.hi?text(v.hi):plusInf)+(v.hi&&v.rc?']':')')).join(' ∪ ');
}
function latexIntervals(set:Interval[]):string{
 if(!set.length)return '\\varnothing';
 return set.map(v=>(v.lo&&v.lc?'[':'(')+(v.lo?tex(v.lo):'-\\infty')+';'+(v.hi?tex(v.hi):'+\\infty')+(v.hi&&v.rc?']':')')).join('\\cup ');
}
function interval(lo:Fraction|null,hi:Fraction|null,lc=false,rc=false):Interval{return {lo,hi,lc:lo!==null&&lc,rc:hi!==null&&rc}}
function absArgSolution(a:Fraction,radius:Fraction,op:Op):Interval[]{
 const l=sub(a,radius),h=add(a,radius),closed=op==='ge'||op==='le';
 if(op==='ge'||op==='gt')return [interval(null,l,false,closed),interval(h,null,closed,false)];
 // x=a is forbidden even in the middle.
 return [interval(l,a,closed,false),interval(a,h,false,closed)];
}
function radialBaseSolution(c:Fraction,op:Op):Interval[]{
 const high=cmp(c,F1)>0;
 if(op==='gt'||op==='ge'){
  const inclusive=op==='ge';
  return high?[interval(F1,c,false,inclusive)]:[interval(c,F1,inclusive,false)];
 }
 const inclusive=op==='le';
 return high?[interval(F0,F1),interval(c,null,inclusive,false)]:[interval(F0,c,false,inclusive),interval(F1,null)];
}
function radialToX(a:Fraction,rs:Interval[]):Interval[]{
 const left=rs.map(i=>interval(i.hi?sub(a,i.hi):null,i.lo?sub(a,i.lo):null,i.rc,i.lc)).reverse();
 const right=rs.map(i=>interval(i.lo?add(a,i.lo):null,i.hi?add(a,i.hi):null,i.lc,i.rc));
 return [...left,...right];
}
function valueCandidates(a:number,correct:Fraction[],r:Rand):Fraction[]{
 const x=frac(a),base=correct[0]??x;
 return unique([...correct,x,add(x,F1),sub(x,F1),add(x,frac(2)),sub(x,frac(2)),add(base,F1),sub(base,F1),frac(a+r(3,5))]);
}
function opMatches(sign:number,op:Op){switch(op){case 'gt':return sign>0;case 'ge':return sign>=0;case 'lt':return sign<0;case 'le':return sign<=0;}}
function baseChoice(r:Rand):Fraction {const b=r(2,5);return r(0,1)?frac(b):frac(1,b)}
function answerRoots(a:number,radius:Fraction):Fraction[]{const x=frac(a);return [sub(x,radius),add(x,radius)]}
function rootsQuestion(a:number,radius:Fraction,latex:string,instruction:string,explanation:string,r:Rand):TrainerQuestion{
 const correct=answerRoots(a,radius);
 return {instruction,latex,mode:'many',choices:choiceValues(valueCandidates(a,correct,r),r),answer:correct.map(key),explanation:explanation+' Корни: '+correct.map(text).join('; ')+'.'};
}
function forbiddenQuestion(a:number,forbidden:Fraction[],latex:string,explanation:string,r:Rand):TrainerQuestion{
 const correct=unique(forbidden);
 return {instruction:'Отметьте все значения x, которые не входят в ОДЗ.',latex,mode:'many',choices:choiceValues(valueCandidates(a,correct,r),r),answer:correct.map(key),explanation:explanation+' Запрещены: '+correct.map(text).join('; ')+'.'};
}
/** Topic engine selects a level. The seed fully determines the task. */
export function absoluteLogQuestion(level:number,seed:number):TrainerQuestion{
 const r=rng(seed^0x7f4a1d2b),a=r(-8,8),b=a+(r(0,1)?1:-1)*r(1,6),A=frac(a);
 const i=Number.isInteger(level)&&level>=0&&level<ABS_LOG_LEVELS.length?level:r(0,ABS_LOG_LEVELS.length-1);
 if(i===0){
  const base=baseChoice(r);
  return forbiddenQuestion(a,[A],log(tex(base),absTex(a)),'При допустимом постоянном основании аргумент '+absText(a)+' должен быть строго положительным. Модуль равен нулю только при x = '+a+'.',r);
 }
 if(i===1){
  const c=baseChoice(r);
  return forbiddenQuestion(a,[A,add(A,F1),sub(A,F1)],log(absTex(a),'{'+tex(c)+'}'),'Основание '+absText(a)+' > 0 и не равно 1. Поэтому запрещены точки, где модуль равен 0 или 1.',r);
 }
 if(i===2){
  return forbiddenQuestion(a,[A,add(A,F1),sub(A,F1),frac(b)],log(absTex(a),absTex(b)),'Для основания '+absText(a)+' исключаем значения 0 и 1. Для аргумента '+absText(b)+' исключаем 0. Объединяем эти ограничения, совпадающие точки считаем один раз.',r);
 }
 if(i===3){
  const base=baseChoice(r),k=r(-2,3),t=pow(base,k);
  return rootsQuestion(a,t,log(tex(base),absTex(a))+'='+k,'Решите уравнение. Отметьте все корни.','По определению логарифма '+absText(a)+' = ('+text(base)+')^'+k+' = '+text(t)+'. Правая часть положительна, поэтому из определения модуля x = '+a+' ± '+text(t)+'. ОДЗ: x ≠ '+a+'. Оба корня допустимы.',r);
 }
 if(i===4){
  const target=baseChoice(r),k=r(1,3)*(r(0,1)?1:-1),c=pow(target,k);
  return rootsQuestion(a,target,log(absTex(a),'{'+tex(c)+'}')+'='+k,'Решите уравнение. Отметьте все корни.','По определению логарифма основание в степени '+k+' равно '+text(c)+'. Для положительного основания это однозначно даёт '+absText(a)+' = '+text(target)+'. Полученное основание положительно и не равно 1. Из определения модуля x = '+a+' ± '+text(target)+'.',r);
 }
 if(i===5){
  const mid=frac(a+b,2),distance=abs(sub(mid,A)),valid=cmp(distance,F0)>0&&cmp(distance,F1)!==0;
  const candidates=valueCandidates(a,[mid,frac(b)],r);
  // One choice only: all real solutions constitute either a singleton or empty set.
  const cs=choiceValues(candidates,r,true);cs.splice(r(0,cs.length),0,{id:'empty',label:'Нет решений'});
  return {instruction:'Решите уравнение. Выберите ответ с учётом ОДЗ.',latex:log(absTex(a),absTex(b))+'=1',mode:'one',choices:cs,answer:[valid?key(mid):'empty'],explanation:'По определению логарифма '+absText(a)+' = '+absText(b)+'. При разных a и b равенство расстояний выполняется только в середине: x = ('+a+' + '+b+') / 2 = '+text(mid)+'. ОДЗ: x ≠ '+[...unique([A,add(A,F1),sub(A,F1),frac(b)])].map(text).join(', ')+'. '+(valid?'Найденное основание равно '+text(distance)+', положительно и не равно 1. Ответ: '+text(mid)+'.':'При найденном x основание равно 1, что запрещено. Других корней нет.')};
 }
 if(i===6){
  const base=baseChoice(r),k=r(-2,3),rad=pow(base,k),original=OPS[r(0,OPS.length-1)],resolved=cmp(base,F1)<0?FLIP[original]:original;
  const set=absArgSolution(A,rad,resolved);
  return {instruction:'Решите логарифмическое неравенство. Выберите точное множество решений.',latex:log(tex(base),absTex(a))+TEX_OP[original]+k,mode:'one',choices:choicesInterval(OPS.map(op=>({id:op,set:absArgSolution(A,rad,op)})),r),answer:[resolved],explanation:'ОДЗ: x ≠ '+a+'. Основание '+text(base)+(cmp(base,F1)<0?' меньше 1, логарифм убывает, знак меняем.':' больше 1, логарифм возрастает, знак сохраняем.')+' Получаем '+absText(a)+' '+PLAIN_OP[resolved]+' ('+text(base)+')^'+k+' = '+text(rad)+'. Раскрываем модуль и учитываем ОДЗ. Ответ: '+labelIntervals(set)+'.'};
 }
 if(i===7){
  const c=baseChoice(r),original=OPS[r(0,OPS.length-1)],rs=radialBaseSolution(c,original),set=radialToX(A,rs);
  const od=unique([A,sub(A,F1),add(A,F1)]).map(text).join(', ');
  return {instruction:'Решите неравенство с модулем в основании. Выберите точное множество решений.',latex:log(absTex(a),'{'+tex(c)+'}')+TEX_OP[original]+'1',mode:'one',choices:choicesInterval(OPS.map(op=>({id:op,set:radialToX(A,radialBaseSolution(c,op))})),r),answer:[original],explanation:'Положим t = '+absText(a)+'. ОДЗ: t > 0, t ≠ 1 (x ≠ '+od+'). Знак log_t('+text(c)+') − 1 совпадает со знаком (t−1)·('+text(c)+'−t). По методу интервалов t ∈ '+labelIntervals(rs)+'. На каждом промежутке для t раскрываем модуль и возвращаемся к x. Ответ: '+labelIntervals(set)+'.'};
 }
 // Mixed absolute base and argument: candidate points include all critical points and
 // one interior midpoint between consecutive critical points. Test original domain first.
 const op=OPS[r(0,OPS.length-1)],B=frac(b),critical=unique([sub(A,F1),A,add(A,F1),sub(B,F1),B,add(B,F1)]);
 const sample=[...critical,sub(critical[0],F1),add(critical[critical.length-1],F1)];
 for(let j=1;j<critical.length;j++)sample.push(frac(critical[j-1].n*critical[j].d+critical[j].n*critical[j-1].d,2*critical[j-1].d*critical[j].d));
 const values=unique(sample),correct=values.filter(x=>{
  const u=abs(sub(x,A)),v=abs(sub(x,B));
  if(cmp(u,F0)===0||cmp(u,F1)===0||cmp(v,F0)===0)return false;
  return opMatches(cmp(u,F1)*cmp(v,F1),op);
 });
 const cs=choiceValues(values,r);
 cs.push({id:'empty',label:'Ни одно'});
 return {instruction:'Какие из указанных значений x удовлетворяют неравенству? Отметьте все подходящие.',latex:log(absTex(a),absTex(b))+TEX_OP[op]+'0',mode:'many',choices:cs,answer:correct.length?correct.map(key):['empty'],explanation:'ОДЗ: '+absText(a)+' > 0, '+absText(a)+' ≠ 1, '+absText(b)+' > 0. Для допустимых x знак логарифма равен знаку произведения ('+absText(a)+'−1)·('+absText(b)+'−1). Проверяем каждый предложенный x. '+(correct.length?'Подходят: '+correct.map(text).join('; ')+'.':'Ни одна из предложенных точек не подходит.')};
}
