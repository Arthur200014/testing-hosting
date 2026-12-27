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
 if(!answer.length){choices.push({id:'empty',label:'Решений нет'});answer.push('empty');}
 const explain='Критические точки: '+points.map(z=>z.label+(z.pole?' (знаменатель, исключена)':' (кратность '+z.power+')')).join('; ')+'. Знаки промежутков слева направо: '+Array.from({length:points.length+1},(_,i)=>{const lo=points[i-1],hi=points[i];return signAt(lo&&hi?(lo.n+hi.n)/2:lo?lo.n+1:hi.n-1)>0?'+':'−'}).join(', ')+'. '+(closed?'Допустимые нули включаем.':'Нули исключаем.')+' Выбираем '+(positive?'положительные':'отрицательные')+' промежутки.';
 return {instruction:'Выберите все промежутки и отдельные точки, входящие в решение.',latex:latex+(positive?closed?'\\geq':'>' :closed?'\\leq':'<')+'0',mode:'many',choices,answer,explanation:explain};
}
export function rationalQuestion(level:number,seed:number):TrainerQuestion{
 const r=rng(seed^0x54f27d13),a=r(2,5),u=r(1,8),v=r(1,8),inv=r(0,1)===1,base=inv?'\\frac{1}{'+a+'}':String(a),m=inv?-1:1,sign=Math.sign(u-v);
 const ln=(b:string|number,x:string|number)=>'\\log_{'+b+'}{'+x+'}';
 const s=(latex:string,ans:number,exp:string):TrainerQuestion=>({instruction:'Определите знак выражения, не вычисляя его значение.',latex,mode:'one',choices:[{id:'negative',label:'Отрицательный'},{id:'zero',label:'Нулевой'},{id:'positive',label:'Положительный'}],answer:[ans<0?'negative':ans===0?'zero':'positive'],explanation:exp+' Знак '+signLabel(ans)+'.'});
 const t=(latex:string,ans:number,exp:string,instruction:string):TrainerQuestion=>({instruction,latex,mode:'integer',answer:ans,explanation:exp});
 switch(level){
 case 0:return s('{'+base+'}^{'+u+'}-{'+base+'}^{'+v+'}',m*sign,'Основание '+(inv?'меньше':'больше')+' единицы. Сравниваем показатели '+u+' и '+v+'.');
 case 1:return s(ln(base,u)+'-'+ln(base,v),m*sign,'Аргументы положительны. Логарифм '+(inv?'убывает':'возрастает')+'. Сравниваем '+u+' и '+v+'.');
 case 2:return s('\\sqrt{'+u+'}-\\sqrt{'+v+'}',sign,'Оба подкоренных числа неотрицательны. Корень возрастает, знак совпадает с '+u+' − '+v+'.');
 case 3:{const x=r(2,6),y=r(1,x-1),z=r(1,8);return s(ln('x',u)+'-'+ln('x',v)+',\\quad x=\\frac{'+y+'}{'+x+'}',-sign,'Основание x положительно и меньше 1; умножаем знак разности аргументов на отрицательный знак x−1.');}
 case 4:{const n=r(2,7),c=r(0,1)?n:-n;return s('('+c+')('+ln(base,u)+'-'+ln(base,v)+')',Math.sign(c)*m*sign,'Постоянный множитель '+c+' '+(c>0?'сохраняет':'меняет')+' знак разности логарифмов.');}
 case 5:{const x=inv?'\\frac{1}{\\sqrt{'+a+'}}':'\\sqrt{'+a+'}';return s(ln(x,u)+'-'+ln(x,v),m*sign,'Иррациональное основание '+(inv?'между 0 и 1':'больше 1')+', функция '+(inv?'убывает':'возрастает')+'.');}
 case 6:{const d=r(1,7),e=r(1,7);return s('('+ln(base,u)+'-'+ln(base,v)+')('+a+'^{'+d+'}-'+a+'^{'+e+'})',m*sign*Math.sign(d-e),'Первый множитель имеет знак '+signLabel(m*sign)+', второй — '+signLabel(Math.sign(d-e))+'. Перемножаем знаки.');}
 case 7:return t(ln(base,'x')+'-'+ln(base,u)+',\\quad x>0',m,'На ОДЗ знак совпадает со знаком '+(m>0?'x−'+u:u+'−x')+'. Коэффициент перед (x−'+u+') равен '+m+'.','Какой коэффициент k = ±1 нужен, чтобы k(x−'+u+') имел тот же знак?');
 default:{const b= u===v?v+1:v;return t('\\frac{'+ln(base,'x')+'-'+ln(base,u)+'}{'+a+'^{x}-'+a+'^{'+b+'}}',m,'ОДЗ x>0, x≠'+b+'. Числитель имеет знак '+(m>0?'x−'+u:u+'−x')+', знаменатель — знак x−'+b+'. Коэффициент k = '+m+'.','Найдите k = ±1 для равносильного по знаку выражения k(x−'+u+')/(x−'+b+').');}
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
 const choices=Array.from({length:right-left+5},(_,i)=>left-2+i).filter(n=>correct.includes(n)||r(0,2)===0).map(n=>({id:String(n),label:n+'π/6',latex:angle(n)}));
 if(!correct.length)choices.push({id:'empty',label:'Корней нет',latex:'\\emptyset'});
 return {instruction:'Выберите все корни уравнения на промежутке.',latex:'\\'+p.f+' x='+p.v+',\\quad x\\in '+(lc?'[':'(')+angle(left)+';'+angle(right)+(rc?']':')'),mode:'many',choices,answer:correct.length?correct.map(String):['empty'],explanation:'При шаге π/6 корни повторяются через '+p.p+' шагов: номера '+p.res.join(', ')+'. Проверяем левую границу '+(lc?'включительно':'строго')+' и правую '+(rc?'включительно':'строго')+'. '+(correct.length?'Подходят '+correct.map(n=>n+'π/6').join(', ')+'.':'Корней нет.')};
}
