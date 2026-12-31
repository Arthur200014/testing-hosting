import type {StudioMathSort} from '../../shared/studio/math-sort-model';
import type {StudioDetective} from '../../shared/studio/detective-model';
import type {StudioSafeQuest,SafeTask} from '../../shared/studio/safe-quest-model';
import type {NativeGameBlock} from './studio-plan-api';
import type {QuickSetup} from './studio-quick-plan';

// Own examples only: exact integer calculations, no synthetic learner data or
// bank identifiers. The published student payload still hides private rubrics.
export const powerTheory='При одинаковых основаниях при умножении показатели складывают: $a^m a^n=a^{m+n}$. При делении показатели вычитают: $a^m:a^n=a^{m-n}$, если $a\\ne0$. При возведении степени в степень показатели умножают: $(a^m)^n=a^{mn}$. Например, $(2^3)^2=2^6=64$. Для нулевых и отрицательных показателей основание должно быть ненулевым.';
export function powerSort(id:string,program:QuickSetup['program']):StudioMathSort{
 const advanced=program==='ЕГЭ (профильный уровень)',division=advanced?'$a^{-2}:a^3$':'$a^7:a^2$',divisionAnswer=advanced?'$-5$':'$5$';
 const rows=[
  ['power','$(a^2)^3$','$(b^3)^2=b^k$. Найдите k.','6','5','9','Показатели умножают: $3\\cdot2=6$.'],
  ['product','$a^2\\cdot a^5$','$b^3\\cdot b^4=b^k$. Найдите k.','7','12','1','При умножении показатели складывают: $3+4=7$.'],
  ['quotient',division,advanced?'$a^{-1}:a^4=a^k$ при $a\\ne0$. Найдите k.':'$b^9:b^4=b^k$ при $b\\ne0$. Найдите k.',advanced?'-5':'5','13','-13',advanced?'При делении $-1-4=-5$.':'При делении $9-4=5$.'],
  ['power','$(a^3)^4$','$(b^4)^2=b^k$. Найдите k.','8','6','16','Показатели умножают: $4\\cdot2=8$.']
 ];
 const names:Record<string,string>={power:'Степень степени',product:'Произведение',quotient:'Частное'};
 return {id,type:'math-sort',version:1,config:{title:'Свойства степеней',instruction:'Выберите карточку и подходящую корзину. Одинаковые основания ненулевые.',mode:'one-of',cards:rows.map((r,i)=>({id:'c'+i,label:r[1]!})),buckets:[{id:'power',label:names.power!,criterion:'Степень возводят в степень.'},{id:'product',label:names.product!,criterion:'Степени с одинаковыми основаниями умножают.'},{id:'quotient',label:names.quotient!,criterion:'Степень делят на степень с таким же основанием.'}]},rubric:{rules:rows.map((r,i)=>({cardId:'c'+i,acceptedPlacements:[[r[0]!]],hint:'Посмотрите, какое действие стоит между степенями.',explanation:r[0]==='power'?'Степень возводят в степень: показатели перемножаются.':r[0]==='product'?'Произведение степеней: показатели складываются.':'Частное степеней: показатели вычитаются; в примере показатель '+divisionAnswer+'.',correction:{prompt:r[2]!,choices:[r[3]!,r[4]!,r[5]!].map((label,j)=>({id:String(j),label})),correctChoiceId:'0',hint:'Вспомните правило действия с показателями.',explanation:r[6]!}})),explanation:'Выделяйте внешнее действие. Умножение, деление и возведение в степень требуют разных действий с показателями.'}};
}
export function powerDetective(id:string):StudioDetective{
 return {id,type:'error-detective',version:1,config:{title:'Детектив степеней',cases:[{id:'power',statement:'Вычислите $(2^3)^2$.',steps:[{id:'base',label:'Основание равно 2.'},{id:'indices',label:'Показатели равны 3 и 2.'},{id:'bad',label:'$(2^3)^2=2^{3+2}=32$'}],errorTypes:[{id:'rule',label:'Правило степени степени'},{id:'base',label:'Неверное основание'}],repairPrompt:'Соберите правильное равенство из карточек.',repairTokens:[{id:'left',label:'$(2^3)^2$'},{id:'equals',label:'$=$'},{id:'right',label:'$64$'},{id:'other',label:'$32$'}]}]},rubric:{cases:[{caseId:'power',errorStepId:'bad',errorTypeId:'rule',acceptedRepairs:[['left','equals','right']],findHint:'Проверьте действие с двумя показателями.',classifyHint:'Основание остаётся неизменным.',repairHint:'Показатели 3 и 2 умножаются.',explanation:'$(2^3)^2=2^{3\\cdot2}=2^6=64$.'}]}};
}
export function powerSafe(id:string,program:QuickSetup['program']):StudioSafeQuest{
 const numeric=(id:string,prompt:string,correctNumber:number):SafeTask=>({source:'authored',id,prompt,kind:'numeric',correctNumber,tolerance:0});
 const advanced=program==='ЕГЭ (профильный уровень)';
 return {id,type:'safe-quest',version:1,config:{label:'Сейф степеней',pockets:[{id:'p',label:'Произведение'},{id:'q',label:'Частное'},{id:'n',label:'Степень степени'}]},rubric:{pockets:[{id:'p',primary:numeric('p1','Вычислите $2^2\\cdot 2^3$.',32),remedial:numeric('p2','Вычислите $2^1\\cdot 2^2$.',8),fragment:'3'},{id:'q',primary:numeric('q1',advanced?'Вычислите $2^1:2^3$.':'Вычислите $2^6:2^3$.',advanced?.25:8),remedial:numeric('q2','Вычислите $3^4:3^2$.',9),fragment:'5'},{id:'n',primary:numeric('n1','Вычислите $(2^2)^3$.',64),remedial:numeric('n2','Вычислите $(3^1)^2$.',9),fragment:'2'}]}};
}
export function powerGames(program:QuickSetup['program'],id:()=>string):NativeGameBlock[]{return [powerSort(id(),program),powerDetective(id()),powerSafe(id(),program)];}

export function quickTemplateFields(template:string,program:QuickSetup['program'],i:number){
 const large=program==='ЕГЭ (профильный уровень)';
 return {width:String((large?6:3)+i),height:template==='square-pyramid'?String(6+3*i):String((large?8:4)+i),side:String((large?6:4)+i),radius:String((large?5:3)+i),levels:i?['-3','0','4']:['-2','0','2']};
}
