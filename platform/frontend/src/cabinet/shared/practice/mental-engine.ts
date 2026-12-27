import type {TrainerQuestion} from './trainer-engine';

export const MENTAL_METHODS=[
 {id:'decimal',title:'Перевод дробей в десятичные',rule:'Приведи знаменатель к 10, 100 или 1000, домножив числитель и знаменатель на одно число.'},
 {id:'division',title:'Удобное деление',rule:'Разложи делитель на удобные множители. Можно делить последовательно или перейти к умножению и делению на 10, 100.'},
 {id:'regroup',title:'Перегруппировка множителей',rule:'Перемести и сгруппируй множители так, чтобы появились круглые числа.'},
 {id:'difference',title:'Разность квадратов',rule:'Произведение чисел, равноудалённых от середины: (a−b)(a+b)=a²−b².'},
 {id:'adjust',title:'Умножение с поправкой',rule:'Замени множитель близким круглым числом, затем прибавь или вычти поправку.'},
 {id:'square5',title:'Квадрат числа, оканчивающегося на 5',rule:'Для числа 10n+5 умножь n на n+1 и припиши 25.'},
 {id:'root',title:'Извлечение квадратного корня',rule:'Найди положительное целое число, квадрат которого равен подкоренному числу.'}
] as const;
export type MentalMethod=typeof MENTAL_METHODS[number]['id'];
export const MENTAL_MODES=[{id:'method',title:'Приёмы счёта'},{id:'mixed',title:'Смешанная практика'},{id:'chain',title:'Цепочки и пары'}] as const;
export type MentalMode=typeof MENTAL_MODES[number]['id'];
export type RoundLimit=10|20|30|null;
export const ROUND_LIMITS:readonly RoundLimit[]=[10,20,30,null];
export type MentalConfig={mode:MentalMode;method:MentalMethod;limit:RoundLimit};
export const DEFAULT_MENTAL:MentalConfig={mode:'method',method:'decimal',limit:10};
export function validMentalConfig(v:unknown):v is MentalConfig{if(!v||typeof v!=='object')return false;const x=v as MentalConfig;return MENTAL_MODES.some(m=>m.id===x.mode)&&MENTAL_METHODS.some(m=>m.id===x.method)&&ROUND_LIMITS.includes(x.limit);}
function rng(seed:number){let s=(seed>>>0)||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
const fmt=(n:number)=>String(n).replace('.',',');
export function makeMentalQuestion(config:MentalConfig,seed:number):TrainerQuestion{
 const r=rng(seed^0x7f4a7c15),method=config.mode==='method'?config.method:MENTAL_METHODS[r(0,6)].id;
 const q=(latex:string,answer:number,explanation:string,instruction='Посчитайте устно.'):TrainerQuestion=>({instruction,latex,mode:'integer',answer,explanation});
 if(config.mode==='chain'){
  if(r(0,1)===0){const a=r(2,20),b=r(2,9),c=r(2,9),d=r(2,9),first=a*b;return q('('+a+'\\cdot'+b+'+'+c+')\\cdot'+d,(first+c)*d,'Сначала '+a+' · '+b+' = '+first+', затем '+first+' + '+c+' = '+(first+c)+'. Умножаем на '+d+': '+((first+c)*d)+'.','Выполните цепочку действий.');}
  const a=r(2,8)*10,b=r(1,9);return q('('+a+'-'+b+')('+a+'+'+b+')',a*a-b*b,'Это пара чисел, равноудалённых от '+a+'. По формуле разности квадратов: '+a+'² − '+b+'² = '+a*a+' − '+b*b+' = '+(a*a-b*b)+'.','Найдите произведение, используя пару множителей.');
 }
 switch(method){
 case 'decimal':{const d=[2,4,5,8,20,25,40,50,125][r(0,8)],n=r(1,d-1),base=d===8||d===40||d===125?1000:d===2||d===5?10:100,k=base/d;return q('\\frac{'+n+'}{'+d+'}',n/d,'Домножаем числитель и знаменатель на '+k+': '+n+' / '+d+' = '+n*k+' / '+base+' = '+fmt(n/d)+'.','Запишите дробь десятичным числом.');}
 case 'division':{const [d,p,z]=([[25,5,5],[125,5,25],[24,4,6],[36,6,6],[15,3,5],[50,5,10]] as const)[r(0,5)],a=r(2,36),n=d*a;return q(n+'\\div'+d,a,'Делитель '+d+' = '+p+' · '+z+'. Сначала '+n+' : '+p+' = '+n/p+', затем '+n/p+' : '+z+' = '+a+'.');}
 case 'regroup':{const [a,b]=([[4,25],[8,125],[2,50],[5,20],[16,625]] as const)[r(0,4)],c=r(2,19);return q(a+'\\cdot'+c+'\\cdot'+b,a*b*c,'Перегруппируем: ('+a+' · '+b+') · '+c+' = '+a*b+' · '+c+' = '+a*b*c+'.');}
 case 'difference':{const a=r(2,12)*10,b=r(1,9);return q((a-b)+'\\cdot'+(a+b),a*a-b*b,'Среднее множителей '+a+', отклонение '+b+'. Разность квадратов: '+a+'² − '+b+'² = '+a*a+' − '+b*b+' = '+(a*a-b*b)+'.');}
 case 'adjust':{const a=r(12,89),b=r(2,9)*10,delta=r(1,3)*(r(0,1)?1:-1),ans=a*(b+delta);return q(a+'\\cdot'+(b+delta),ans,'Заменяем '+(b+delta)+' на '+b+(delta>0?' + ':' − ')+Math.abs(delta)+'. '+a+' · '+b+' = '+a*b+'; поправка '+a+' · '+Math.abs(delta)+' = '+a*Math.abs(delta)+'. '+a*b+(delta>0?' + ':' − ')+a*Math.abs(delta)+' = '+ans+'.');}
 case 'square5':{const a=r(1,19),n=a*10+5;return q(n+'^{2}',n*n,'Умножаем '+a+' на '+(a+1)+': '+a*(a+1)+'. Приписываем 25, получаем '+n*n+'.');}
 case 'root':{const n=r(11,49);return q('\\sqrt{'+n*n+'}',n,'Разложим '+n+' на десятки и единицы: '+(n-n%10)+' + '+n%10+'. Проверяем квадрат: '+n+' · '+n+' = '+n*n+'. Арифметический корень неотрицателен: '+n+'.');}
 }
}
export type MentalResume={config:MentalConfig;seed:number;index:number;score:number;value:string;selected:string[];verdict:'right'|'wrong'|'revealed'|null;explain:boolean};
export const MENTAL_STORAGE='tas.practice.mental.v1';
export function validMentalResume(x:unknown):x is MentalResume{
 if(!x||typeof x!=='object')return false;
 const s=x as MentalResume;
 return validMentalConfig(s.config)&&Number.isSafeInteger(s.seed)&&s.seed>=0&&s.seed<=0xffffffff&&Number.isSafeInteger(s.index)&&s.index>=0&&s.index<=1_000_000&&(s.config.limit===null||s.index<=s.config.limit)&&Number.isSafeInteger(s.score)&&s.score>=0&&s.score<=s.index+(s.verdict==='right'?1:0)&&typeof s.value==='string'&&s.value.length<=24&&Array.isArray(s.selected)&&s.selected.length===0&&[null,'right','wrong','revealed'].includes(s.verdict)&&typeof s.explain==='boolean'&&s.explain===(s.verdict!==null);
}
