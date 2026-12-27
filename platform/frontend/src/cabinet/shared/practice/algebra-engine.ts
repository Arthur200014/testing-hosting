import {angle,type TrainerQuestion} from './trainer-engine';
export const ALGEBRA_LEVELS={
 intervals:[
 ['Два множителя','Отметь нули множителей, проверь знак на каждом промежутке. Строгий знак исключает нули.'],
 ['Нестрогие неравенства','При ≥ или ≤ добавляй допустимые нули; знаменатель, если он выколот, всегда исключается.'],
 ['Несколько множителей','При пересечении простого корня знак меняется; начни с правого промежутка.'],
 ['Чётные степени','У корня чётной кратности знак не меняется. При нестрогом неравенстве такой корень всё равно может входить.'],
 ['Совпадающие корни','Сложи кратности одинаковых множителей и учитывай корень один раз.'],
 ['Близкие дроби','Сначала сравни дробные корни по общему знаменателю.'],
 ['Корни с радикалами','Сравни радикалы по подкоренным числам, учитывая знак.'],
 ['Трёхчлены без корней','Квадрат плюс положительное число всегда положителен; такой множитель не меняет знака произведения.'],
 ['Трёхчлены с корнями','Разложи квадратный трёхчлен на линейные множители и учитывай все его корни.'],
 ['Всё вместе','Соблюдай область определения, кратности нулей и знак на каждом промежутке.']
 ],
 rationalization:[
 ['Показательные выражения','Знак разности степеней одного основания определяется монотонностью: при a>1 сохраняется, при 0<a<1 меняется.'],
 ['Логарифмы','При a>1 знак logₐu−logₐv совпадает со знаком u−v; при 0<a<1 — противоположен.'],
 ['Корни, модули и степени','Квадратичная разность на неотрицательных аргументах сохраняет знак исходной разности.'],
 ['Переменное основание','При допустимом основании a(x) знак разности логарифмов совпадает со знаком (a(x)−1)(u−v).'],
 ['Множители постоянного знака','Положительные множители можно отбросить; отрицательный меняет знак.'],
 ['Коэффициенты и иррациональные числа','Монотонность действует и для иррациональных оснований, если известен их диапазон.'],
 ['Несколько множителей','Рационализируй каждый множитель отдельно, затем перемножь знаки.'],
 ['Самостоятельная замена','Вырази степень или логарифм через линейный рациональный множитель с правильным знаком.'],
 ['Самостоятельная рационализация дроби','Рационализируй и числитель, и знаменатель. Не забудь, что исходный знаменатель не равен нулю.']
 ],
 trig:[
 ['В пределах одного оборота','Отметь корни на одном полном обороте окружности и проверь границы отрезка.'],
 ['Отрицательные углы','Отрицательные углы отсчитываются по часовой стрелке. Используй периодичность.'],
 ['Углы больше полного оборота','Корни повторяются через 2π у синуса/косинуса и через π у тангенса; учти дополнительные обороты.'],
 ['Корни на концах отрезка','Проверь, достигает ли корень каждой границы и входит ли сама граница в промежуток.']
 ]
} as const;
export type AlgebraId=keyof typeof ALGEBRA_LEVELS;
const mod=(n:number,b:number)=>((n%b)+b)%b;
function rng(seed:number){let s=(seed>>>0)||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
const linear=(n:number)=>n===0?'x':n<0?'(x+'+(-n)+')':'(x-'+n+')';
const groups=(l:string,e:number)=>e===1?l:'{'+l+'}^{'+e+'}';
const signLabel=(n:number)=>n>0?'положительный':n<0?'отрицательный':'нулевой';
type Root={n:number;label:string;power:number;pole?:boolean};
export function intervalQuestion(level:number,seed:number):TrainerQuestion{
 const r=rng(seed^0x7f4a7c15),a=r(-5,-1),b=r(1,5),c=b+r(1,4),positive=r(0,1)===1,closed=level===1||level>=3&&r(0,1)===1;
 let roots:Root[]=[{n:a,label:String(a),power:1},{n:b,label:String(b),power:1}],latex=linear(a)+linear(b),constant=1;
 switch(level){
  case 2:roots.push({n:c,label:String(c),power:1});latex+=linear(c);break;
  case 3:roots[0].power=2;latex=groups(linear(a),2)+linear(b);break;
  case 4:roots[0].power=2;latex=linear(a)+linear(b)+linear(a);break;
  case 5:roots=[{n:1/3,label:'1/3',power:1},{n:2/5,label:'2/5',power:1}];latex='(3x-1)(5x-2)';break;
  case 6:roots=[{n:-Math.sqrt(2),label:'−√2',power:1},{n:Math.sqrt(3),label:'√3',power:1}];latex='(x+\\sqrt{2})(x-\\sqrt{3})';break;
  case 7:roots=[{n:a,label:String(a),power:1}];latex=linear(a)+'(x^{2}+'+r(1,9)+')';break;
  case 8:roots.push({n:c,label:String(c),power:1});latex='(x^{2}'+(a+b===0?'':(a+b)>0?'-'+(a+b)+'x':'+'+(-a-b)+'x')+(a*b<0?String(a*b):'+'+a*b)+')'+linear(c);break;
  case 9:roots[1].pole=true;roots.push({n:c,label:String(c),power:2});constant=r(0,1)?1:-1;latex=(constant<0?'-':'')+'\\frac{'+linear(a)+groups(linear(c),2)+'}{'+linear(b)+'}';break;
 }
 // Linear factors all have positive leading coefficients, quadratic no-root factor is positive.
 const signAt=(x:number)=>roots.reduce((s,z)=>s*Math.sign(x-z.n)**z.power,constant);
 const points=[...roots].sort((a,b)=>a.n-b.n),choices:{id:string;label:string}[]=[],answer:string[]=[];
 for(let i=0;i<=points.length;i++){
  const lo=points[i-1],hi=points[i],v=lo&&hi?(lo.n+hi.n)/2:lo?lo.n+1:hi.n-1,id='interval-'+i;
  choices.push({id,label:'('+(lo?.label??'−∞')+'; '+(hi?.label??'+∞')+')'});if((signAt(v)>0)===positive)answer.push(id);
  if(hi&&!hi.pole){const id='root-'+i;choices.push({id,label:'Точка x = '+hi.label});if(closed)answer.push(id);}
 }
 choices.push({id:'empty',label:'Решений нет'});if(!answer.length)answer.push('empty');
 const explain='Критические точки: '+points.map(z=>z.label+(z.pole?' (знаменатель, исключена)':' (кратность '+z.power+')')).join('; ')+'. Знаки промежутков слева направо: '+Array.from({length:points.length+1},(_,i)=>{const lo=points[i-1],hi=points[i];return signAt(lo&&hi?(lo.n+hi.n)/2:lo?lo.n+1:hi.n-1)>0?'+':'−'}).join(', ')+'. '+(closed?'Допустимые нули включаем.':'Нули исключаем.')+' Выбираем '+(positive?'положительные':'отрицательные')+' промежутки.';
 const critical=points.map((z,i)=>({id:'critical-'+i,label:z.label,pole:!!z.pole}));
 const decoys=[0,a-1,b+1,c+2].filter(v=>!points.some(p=>Math.abs(p.n-v)<1e-10)).slice(0,2).map((v,i)=>({id:'decoy-'+i,label:String(v)}));
 const candidates=[...critical,...decoys].map(({id,label})=>({id,label})).sort((a,b)=>a.label.localeCompare(b.label,'ru'));
 const intervalGuide={critical,candidates,intervals:choices.filter(c=>c.id.startsWith('interval-')).map((c,i)=>{const lo=points[i-1],hi=points[i];return {id:c.id,label:c.label,sign:(signAt(lo&&hi?(lo.n+hi.n)/2:lo?lo.n+1:hi.n-1)>0?1:-1) as 1|-1}})};
 return {intervalGuide,instruction:'Выберите все промежутки и отдельные точки, входящие в решение.',latex:latex+(positive?closed?'\\geq':'>' :closed?'\\leq':'<')+'0',mode:'many',choices,answer,explanation:explain};
}
export function rationalQuestion(level:number,seed:number):TrainerQuestion{
 const r=rng(seed^0x54f27d13),a=r(2,5),u=r(1,8),v=r(1,8),inv=r(0,1)===1,base=inv?'\\frac{1}{'+a+'}':String(a),m=(inv?-1:1) as 1|-1;
 const ln=(b:string|number,x:string|number)=>'\\log_{'+b+'}{'+x+'}';
 const factor=(n:number)=>n===0?'x':n<0?'(x+'+(-n)+')':'(x-'+n+')';
 const kernel=(coefficient:number,roots:number[],pole?:number)=>{const numerator=(coefficient<0?'-':'')+roots.map(factor).join('');return pole===undefined?numerator:'\\frac{'+numerator+'}{'+factor(pole)+'}'};
 function choose(latex:string,coefficient:1|-1,roots:number[],explanation:string,domain:string):TrainerQuestion{
  const correct=kernel(coefficient,roots),shifted=roots.map((x,i)=>i===roots.length-1?x+1:x),opts=[correct,kernel(-coefficient,roots),kernel(coefficient,shifted),kernel(-coefficient,shifted)];
  const rotate=r(0,3);
  return {instruction:'Выберите выражение, равносильное по знаку на указанной ОДЗ.',latex:latex+',\\quad '+domain,mode:'one',choices:opts.map((latex,i)=>({id:String(i),label:latex,latex})).sort((a,b)=>(Number(a.id)+rotate)%4-(Number(b.id)+rotate)%4),answer:['0'],explanation:explanation+' После замены сравниваем знаки; исходная ОДЗ сохраняется.'};
 }
 switch(level){
 case 0:return choose('{'+base+'}^{x}-{'+base+'}^{'+u+'}',m,[u],'Основание '+(inv?'меньше':'больше')+' единицы, поэтому знак разности степеней '+(inv?'противоположен знаку':'совпадает со знаком')+' x−'+u+'.','x\\in\\mathbb{R}');
 case 1:return choose(ln(base,'x')+'-'+ln(base,u),m,[u],'На x>0 логарифм '+(inv?'убывает':'возрастает')+'. Знак совпадает с '+(m>0?'x−'+u:u+'−x')+'.','x>0');
 case 2:{const kind=r(0,2);if(kind===0)return choose('\\sqrt{x+'+u+'}-\\sqrt{'+v+'}',1,[v-u],'Корень возрастает на неотрицательных аргументах; сравниваем x+'+u+' и '+v+'.','x\\geq-'+u);if(kind===1)return choose('|x|-'+u,1,[-u,u],'Обе величины неотрицательны, поэтому сравнение эквивалентно сравнению их квадратов: x²−'+u*u+'.','x\\in\\mathbb{R}');return choose('x^{3}-'+u**3,1,[u],'Кубическая функция возрастает на всей числовой прямой, достаточно сравнить x и '+u+'.','x\\in\\mathbb{R}');}
 case 3:{const k=r(2,5),h=k+r(1,4),target=h+r(1,4);return choose(ln('x+'+k,'x+'+h)+'-'+ln('x+'+k,target),1,[1-k,target-h],'Основание x+'+k+' положительно и не равно 1. Знак совпадает с произведением (x+'+(k-1)+') · (x−'+(target-h)+').','x> -'+k+',\\quad x\\ne '+(1-k));}
 case 4:{const n=r(2,7),c=r(0,1)?n:-n,coefficient=(Math.sign(c)*m) as 1|-1;return choose('('+c+')('+ln(base,'x')+'-'+ln(base,u)+')',coefficient,[u],'Постоянный множитель '+c+' '+(c>0?'сохраняет':'меняет')+' знак разности; основание '+(inv?'меньше':'больше')+' единицы.','x>0');}
 case 5:{const rad=[2,3,5,7][r(0,3)],x=inv?'\\frac{1}{\\sqrt{'+rad+'}}':'\\sqrt{'+rad+'}';return choose(ln(x,'x')+'-'+ln(x,u),m,[u],'Иррациональное основание '+(inv?'между 0 и 1':'больше 1')+', функция '+(inv?'убывает':'возрастает')+'.','x>0');}
 case 6:{const b=u===v?v+1:v;return choose('('+ln(base,'x')+'-'+ln(base,u)+')('+a+'^{x}-'+a+'^{'+b+'})',m,[u,b],'Первый множитель даёт '+(m>0?'x−'+u:u+'−x')+', второй — x−'+b+'. Перемножаем знаки.','x>0');}
 case 7:return {instruction:'Самостоятельно соберите равносильное по знаку линейное выражение.',latex:ln(base,'x')+'-'+ln(base,u),mode:'integer',answer:m,rationalInput:{coefficient:m,numerator:u,denominator:null,domain:'positive'},explanation:'На ОДЗ x>0 знак совпадает с '+(m>0?'x−'+u:u+'−x')+'. Коэффициент перед (x−'+u+') равен '+m+'.'};
 default:{const b=u===v?v+1:v;return {instruction:'Самостоятельно соберите равносильную по знаку дробь и сохраните ОДЗ.',latex:'\\frac{'+ln(base,'x')+'-'+ln(base,u)+'}{'+a+'^{x}-'+a+'^{'+b+'}}',mode:'integer',answer:m,rationalInput:{coefficient:m,numerator:u,denominator:b,domain:'positive-except'},explanation:'ОДЗ x>0, x≠'+b+'. Числитель имеет знак '+(m>0?'x−'+u:u+'−x')+', знаменатель — знак x−'+b+'. Коэффициент '+m+'.'};}
 }
}
export function trigQuestion(level:number,seed:number):TrainerQuestion{
 const r=rng(seed^0x9875ac43),patterns=[
  {f:'sin',v:'0',res:[0,6],p:12},{f:'sin',v:'\\frac{1}{2}',res:[1,5],p:12},{f:'sin',v:'-\\frac{1}{2}',res:[7,11],p:12},
  {f:'cos',v:'0',res:[3,9],p:12},{f:'cos',v:'\\frac{1}{2}',res:[2,10],p:12},{f:'cos',v:'-\\frac{1}{2}',res:[4,8],p:12},
  {f:'tan',v:'0',res:[0],p:6},{f:'tan',v:'\\sqrt{3}',res:[2],p:6},{f:'tan',v:'-\\sqrt{3}',res:[4],p:6}
 ],p=patterns[r(0,patterns.length-1)];let left=0,right=12,lc=true,rc=false;
 if(level===1){left=-r(13,20);right=left+12;lc=r(0,1)===1;rc=r(0,1)===1}
 if(level===2){left=r(13,18);right=left+24;lc=true;rc=r(0,1)===1}
 if(level===3){left=p.res[0]+r(-2,2)*p.p;right=left+p.p;lc=r(0,1)===1;rc=r(0,1)===1}
 const correct=Array.from({length:right-left+1},(_,i)=>left+i).filter(n=>(lc?n>=left:n>left)&&(rc?n<=right:n<right)&&p.res.includes(mod(n,p.p)));
 const choices=Array.from({length:right-left+5},(_,i)=>left-2+i).map(n=>({id:String(n),label:n+'π/6',latex:angle(n)}));
 choices.push({id:'empty',label:'Корней нет',latex:'\\emptyset'});
 return {circle:{left,right,leftClosed:lc,rightClosed:rc},instruction:'Выберите все корни уравнения на промежутке.',latex:'\\'+p.f+' x='+p.v+',\\quad x\\in '+(lc?'[':'(')+angle(left)+';'+angle(right)+(rc?']':')'),mode:'many',choices,answer:correct.length?correct.map(String):['empty'],explanation:'При шаге π/6 корни повторяются через '+p.p+' шагов: номера '+p.res.join(', ')+'. Проверяем левую границу '+(lc?'включительно':'строго')+' и правую '+(rc?'включительно':'строго')+'. '+(correct.length?'Подходят '+correct.map(n=>n+'π/6').join(', ')+'.':'Корней нет.')};
}
