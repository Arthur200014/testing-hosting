// Short, ungraded practice. Only small enum/index snapshots travel with the
// lesson: no HTML, source images, user identities, scores or Apps Script calls.
const themes = [
  null,
  ['Остров почтальона','map','#164c43','#ffdb71','#d4f4da','M8 16 24 9 40 16 55 9V48L40 55 24 48 8 55ZM24 9V48M40 16V55M13 25 19 29M35 32 29 38M46 26 51 20M46 20 51 26'],
  ['Метро покупок','metro','#213e60','#ffbf65','#d9effb','M15 45V16Q15 7 32 7T49 16V45H15ZM15 31H49M32 13V31M22 39H24M40 39H42M22 45 14 56M42 45 50 56M19 51H45'],
  ['Бюро чертежей','tile','#164a6f','#93f3ea','#dbedff','M12 48 29 8 50 48ZM12 48V55M50 48V55M30 10V4M30 31V36M8 39Q32 47 54 39'],
  ['Хитрая касса','receipt','#63263c','#ffbe88','#ffebdb','M15 8 21 13 27 8 33 13 39 8 45 13 50 8V56L44 51 38 56 32 51 26 56 20 51 15 56ZM25 40 40 24M25 25H26M39 39H40'],
  ['Маяк тарифов','signal','#123d59','#ffe98d','#d5ecf1','M19 54H45L40 27H24ZM23 27V17H41V27M19 17 32 7 45 17M37 33 22 40M41 42 21 51M7 17 14 20M50 20 57 17'],
  ['Грузовой порт','cargo','#174851','#efce80','#d7eee8','M6 32 32 25 58 32 49 48H15ZM17 28V18H47V28M21 18V10H32V18M32 26V43M6 54Q12 50 19 54T32 54 45 54 58 54'],
  ['Звёздный курс','orbit','#39295c','#d6f89d','#ebe4fd','M31 12A20 20 0 1 1 18 17M8 41Q-3 53 24 41T55 24Q64 12 52 15M13 8V22M6 15H20M44 40V48M40 44H48'],
  ['Код реактора','reactor','#203356','#9af2dd','#dfecfb','M23 7H45L34 26H52L21 57 28 36H11ZM12 12 6 22M50 45 56 35'],
  ['Баланс башен','scale','#1a4539','#fccc73','#e2f2da','M32 8V53M16 53H48M11 19 53 15M32 8H35M13 19 4 38H22L13 19M51 15 42 34H60L51 15M4 38Q13 49 22 38M42 34Q51 45 60 34'],
  ['Фабрика шансов','balls','#502856','#fbd575','#f6e1f4','M32 8A20 20 0 1 1 31 8M23 27A4 4 0 1 1 22 27M35 18A4 4 0 1 1 34 18M38 31A4 4 0 1 1 37 31M22 46 16 56H48L42 46M30 52H34'],
  ['Радиоволна','graph','#0e4565','#93ebd0','#d3efff','M9 33H16L23 10 32 53 41 22 47 38 51 33H57M11 52H19M45 10H53'],
  ['Сборочный цех','assembly','#5b381d','#f3e386','#feedd4','M42 8Q28 6 27 21L11 37A10 10 0 0 0 25 51L42 34Q57 33 55 19L45 25 37 17ZM18 44 21 41'],
  ['Граница миров','border','#243660','#ffcd8b','#e7eaff','M6 39H19M30 39H58M50 31 58 39 50 47M24 33A6 6 0 1 1 23.8 33M24 28V8L47 15 24 21'],
  ['Шифр архива','cipher','#3c4326','#ffe494','#edefd9','M17 25V18A15 15 0 0 1 47 18V25M10 25H54V55H10ZM32 35A3 3 0 1 1 31 35M32 41V46'],
];
const math = x => '$'+x+'$';
const frac = (a,b) => math('\\frac{'+a+'}{'+b+'}');
const sign = n => n<0?'−'+(-n):'+'+n;
const decimal = n => String(n).replace('.',',').replace('-','−');
const range = n => Array.from({length:n},(_,i)=>i);
const pick = (a,i) => a[(i+a.length)%a.length];
const whole = (x,lo,hi) => Number.isInteger(x)&&x>=lo&&x<=hi;
const mkRand = seed => {
 let z=seed>>>0;
 return n=>{z=(Math.imul(z,1664525)+1013904223)>>>0;return Math.floor(z/4294967296*n);};
};
function shuffled(values,rnd){
 const a=values.slice();
 for(let i=a.length-1;i>0;i--){const j=rnd(i+1);[a[i],a[j]]=[a[j],a[i]];}
 return a;
}
function makeRound(exam,seed,round){
 const rnd=mkRand(seed+65537*round+1009*exam), mix=arr=>shuffled(arr,rnd);
 const options=(question,correct,others,hint)=>{
  const choices=mix([correct,...others].map(String));
  return {question,choices,answer:choices.indexOf(String(correct)),hint};
 };
 const level=(round+seed)%3;
 switch(exam){
 case 1:{
  const names=mix([['Маяк','Парк','Рынок','Порт'],['Сад','Пруд','Пляж','Дом'],['Кино','Мост','Лес','Кафе']][level]);
  const codes=mix(['1','2','3','4']);
  const map=mix(names);
  return {type:'match',desc:'Расставь адреса на карте',prompt:names[0]+' вверху слева. Справа от него '+names[1].toLowerCase()+'. Прямо под вторым адресом '+names[3].toLowerCase()+'.',
    pieces:map,slots:codes,answer:map.map(v=>names.indexOf(v)),hint:'Заполни верхний ряд, затем посмотри на правую колонку.',
    explain:'Оставшийся адрес занимает свободную клетку. Назови все четыре номера по порядку.'};
 }
 case 2:{
  const route=pick([[0,1,2,5,8],[0,3,6,7,8],[0,1,4,7,8],[0,3,4,5,8],[0,3,4,1,2,5,8],[0,1,4,3,6,7,8]],rnd(6));
  const price=7+rnd(12),items=mix(range(8).map(i=>2+i)),values=[0,...items.map(i=>i*price)];
  return {type:'maze',desc:'Дойди от старта до финиша',route,price,items,values,
   prompt:'Каждый билет стоит '+price+' ₽. Шагай в соседнюю клетку с нужной суммой.',
   hint:'Цена одного билета × число билетов. Ходить можно только по стороне клетки.',
   explain:'За один билет берём одну цену, за несколько умножаем цену на количество.'};
 }
 case 3:{
  const w=2+rnd(4),h=2+rnd(3),scale=[2,3,5][level],area=w*h*scale*scale;
  return {type:'tile',desc:'Построй участок на плане',w,h,scale,
   prompt:'От флажка отложи вправо '+w*scale+' м, вниз '+h*scale+' м. Сторона клетки '+scale+' м. Отметь последнюю клетку.',
   hint:'Раздели каждую длину на длину стороны клетки.',
   follow:options('Чему равна площадь участка в м²?',area,[w*h,w*h*scale],'Умножь длину участка в метрах на его ширину в метрах.'),
   explain:'В одной клетке '+scale+' × '+scale+' = '+scale*scale+' м². Всего '+w*h+' таких клеток.'};
 }
 case 4:{
  const price=200+100*rnd(7),percent=[10,20,25][level],discount=price*percent/100,quantity=2+rnd(3);
  const corrected=[discount,price-discount,(price-discount)*quantity];
  const errors=[discount+10,price+discount,(price-discount)*(quantity+1)];
  const labels=['Скидка за штуку','Цена со скидкой','Весь заказ'];
  const bad=rnd(3),display=corrected.slice();display[bad]=errors[bad];
  if(bad===0)display[1]=price-display[0];
  if(bad!==2)display[2]=display[1]*quantity;
  return {type:'receipt',desc:'Найди первую ошибку',prompt:'В заказе '+quantity+' шт. по '+price+' ₽. На каждую скидка '+percent+'%. Где касса впервые ошиблась?',
   labels,bad,corrected,display,hint:'Сначала найди сумму скидки за одну вещь. Проверь каждую строку по порядку.',
   follow:options('Исправь строку «'+labels[bad]+'», в рублях.',corrected[bad],[errors[bad],corrected[bad]+5],'Пройди расчёт заново: скидка, затем цена, затем весь заказ.'),
   explain:price+' − '+discount+' = '+corrected[1]+' ₽ за штуку. Итого '+corrected[2]+' ₽.'};
 }
 case 5:{
  const a=70+10*rnd(4),b=120+10*rnd(3),c=190+10*rnd(4),usage=4+level;
  const tariffs=[['Луч',a,1,40],['Волна',b,3,25],['Эфир',c,6,15]];
  const cost=tariffs.map(t=>t[1]+Math.max(0,usage-t[2])*t[3]);
  const statements=mix(tariffs.map((t,i)=>{
   const actual=cost[i],offer=actual+(i===level?0:(i===0?10:-10));
   return {text:'«'+t[0]+'» за '+usage+' ГБ обойдётся в '+offer+' ₽.',truth:offer===actual,
    why:t[1]+' + '+Math.max(0,usage-t[2])+' × '+t[3]+' = '+actual+' ₽.'};
  }));
  return {type:'truth',desc:'Проверь рекламу тарифов',prompt:'Цена за месяц включает пакет ГБ. Сверх пакета платят за каждый целый ГБ.',
   statements,tariffs,explain:'Сравнивай полную стоимость с учётом доплаты, а не только цену пакета.'};
 }
 case 6:{
  const b=2+rnd(5),cards=mix([[frac(b-1,b),0],[frac(b,b),1],[frac(b+1,b),2],[frac(2*b,2*b+1),0],[frac(2*b+1,2*b),2],['$0{,}'+(1+rnd(8))+'$',0]]);
  return {type:'match',desc:'Распредели груз по трюмам',prompt:'Сравни каждое число с единицей.',
   pieces:cards.map(c=>c[0]),answer:cards.map(c=>c[1]),slots:['Меньше 1','Ровно 1','Больше 1'],
   hint:'У положительной дроби сравни числитель и знаменатель.',explain:'При равных числителе и ненулевом знаменателе дробь равна единице.'};
 }
 case 7:{
  const origin=-4+rnd(4),points=mix(range(6)).slice(0,3),mult=[1,2,4][level];
  const expr=points.map((i,k)=>frac((origin+i)*(k+2),mult*(k+2)));
  return {type:'axis',desc:'Проведи корабль по звёздам',prompt:'Выбирай метки на прямой по очереди. Шаг: '+frac(1,mult)+'.',
   stops:range(6).map(i=>decimal((origin+i)/mult)),points,expr,hint:'Сократи дробь и найди соответствующее деление.',
   explain:'На координатной прямой числа возрастают слева направо.'};
 }
 case 8:{
  const a=3+rnd(5),b=1+rnd(a-1),base=2+rnd(4),k=2+rnd(3);
  const rounds=[
   options('Восстанови показатель: '+math(base+'^{'+a+'}\\cdot '+base+'^{−'+b+'}='+base+'^{?}'),a-b,[a+b,a+b+1],'При умножении степеней одного основания складывай показатели с учётом знаков.'),
   options('Восстанови показатель: '+math('('+base+'^{'+a+'})^{'+k+'}='+base+'^{?}'),a*k,[a+k,a-k],'При возведении степени в степень показатели перемножаются.'),
   options('Восстанови показатель: '+math('\\frac{1}{'+base+'^{−'+a+'}}\\cdot\\frac{1}{'+base+'^{'+b+'}}='+base+'^{?}'),a-b,[b-a,a+b],'Перенос степени из знаменателя в числитель меняет знак показателя.')
  ];
  return {type:'code',desc:'Запусти три секции реактора',stages:mix(rounds),explain:'Деление на отрицательную степень превращается в умножение на положительную.'};
 }
 case 9:{
  const a=2+rnd(4),x=2+rnd(5),b=1+rnd(4),c=a*x+b;
  const first=math(a+'x+'+b+'='+c);
  return {type:'scale',desc:'Уравновесь башни',prompt:first,a,x,b,c,stages:[
   options('Как убрать слагаемое слева?','−'+b,['+'+b,'×'+b],'Вычитай одно и то же число из обеих частей.'),
   options('Что останется справа?',c-b,[c+b,c],'Вычти '+b+' из '+c+'.'),
   options('Сколько весит один блок x?',x,[x+1,x-1],'Раздели обе части на '+a+'.')
  ],explain:'Проверка: '+a+' × '+x+' + '+b+' = '+c+'.'};
 }
 case 10:{
  const pair=pick([[1,3],[2,5],[3,4],[1,2],[3,5]],(seed+round)%5),units=1+rnd(2),n=pair[1]*units;
  return {type:'balls',desc:'Собери нужную вероятность',prompt:'Шар выбирают наугад. Перекрась шары так, чтобы вероятность взять золотой была '+frac(pair[0],pair[1])+'.',
   n,needed:pair[0]*units,hint:'Умножь общее число шаров на заданную вероятность.',explain:'Подходящих исходов '+pair[0]*units+' из '+n+'. Каждый шар имеет одинаковый шанс.'};
 }
 case 11:{
  const offset=level-1,lines=[[1,offset],[-1,offset],[1,offset===0?2:-offset]];
  const order=mix(range(3));
  if(order.every((x,i)=>x===i))order.push(order.shift());
  return {type:'match',desc:'Соедини сигнал с графиком',prompt:'Найди пары для трёх прямых. Сетка с шагом 1.',
   pieces:order.map(i=>math('y='+(lines[i][0]===1?'':'−')+'x'+(lines[i][1]===0?'':sign(lines[i][1])))),
   slots:lines,answer:order,hint:'Проверь наклон и пересечение с вертикальной осью.',
   explain:'В формуле $y=kx+b$ знак $k$ задаёт наклон, а $b$ — высоту точки при $x=0$.'};
 }
 case 12:{
  const sets=[
   ['Путь','$s=vt$','Время $t$','Скорость $v$','15 км за 3 ч. Скорость в км/ч?',5,['$s/t$','$s/v$','$vt$']],
   ['Плотность','$m=ρV$','Объём $V$','Плотность $ρ$','12 г занимают 4 см³. Плотность в г/см³?',3,['$m/V$','$m/ρ$','$ρV$']],
   ['Работа','$A=Pt$','Время $t$','Мощность $P$','24 Дж за 4 с. Мощность в ваттах?',6,['$A/t$','$A/P$','$Pt$']]
  ];
  const [name,formula,target1,target2,last,val,terms]=sets[level];
  return {type:'assembly',desc:'Заполни пропуски в формуле',prompt:name+' · '+formula,stages:[
    options(target1+' = ?',terms[1],[terms[0],terms[2]],'Раздели левую часть на второй известный множитель.'),
    options(target2+' = ?',terms[0],[terms[1],terms[2]],'Вместо умножения используй деление.'),
    options(last,val,[val+1,val*2],'Подставь числа в преобразованную формулу.')
   ],explain:'Проверь результат обратной подстановкой в исходную формулу.'};
 }
 case 13:{
  const x=rnd(5)-2,m=2+rnd(4),positive=!!(rnd(2)),b=1+rnd(4),equal=level!==0;
  const dir=positive?1:0,symbol=(positive?(equal?'≤':'<'):(equal?'≥':'>'));
  return {type:'border',desc:'Открой верную часть прямой',prompt:math('−'+m+'x+'+b+symbol+(b-m*x)),x,dir,equal,
    hint:'Реши соответствующее уравнение. При делении на отрицательное число знак неравенства меняется.',
    explain:'После деления на −'+m+' получаем '+math('x'+(positive?(equal?'≥':'>'):(equal?'≤':'<'))+x)+'.'};
 }
 case 14:{
  const word=pick(['ЛЁД','КОД','СОН','МЯЧ','ЛУЧ','ШУМ'],(round+seed)%6);
  const ratio=level===1,f=1+rnd(4),d=2+rnd(3);
  const seq=range(6).map(i=>ratio?f*2**i:f+d*i),keys=mix(range(3));
  const alphabet=mix([...word,'Ф','Г']);
  const book=alphabet.map((letter,i)=>({letter,value:word.includes(letter)?seq[3+keys[word.indexOf(letter)]]:seq[5]+i+1}));
  return {type:'cipher',desc:'Расшифруй тайное слово',prompt:(ratio?'Геометрическая':'Арифметическая')+' прогрессия: '+seq.slice(0,3).join(', ')+', …',
   book,seq,word,keys,hint:ratio?'Во сколько раз возрастает каждый следующий член?':'Найди разность соседних членов.',
   explain:'Ряд: '+seq.join(', ')+'. Код прочитан!'};
 }
 default: throw new RangeError('Неизвестный номер задания');
 }
}

const styles = `
.oge-guide dialog.oge-activity[data-kind=arcade]{
 width:100vw;max-width:none;height:100dvh;max-height:none;overflow:hidden;border-radius:0;margin:0;padding:0;
}
.oge-activity[data-kind=arcade] .oge-activity-host{width:100%;height:100%;min-height:0}
[data-arcade]{
 --aa-gap:clamp(10px,2.1vmin,22px);--aa-border:color-mix(in srgb,var(--aa-night) 24%,white);
 --aa-good:#126948;--aa-wrong:#932d33;--aa-ink:#172d40;--aa-text:clamp(20px,3.8vmin,38px);
 background:var(--aa-night);height:100%;overflow:hidden;overscroll-behavior:contain;color:white;
 font:600 clamp(17px,2.6vmin,27px)/1.28 'Aptos','Segoe UI',system-ui,sans-serif;
 display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:var(--aa-gap);
 padding:max(10px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
}
[data-arcade] *,[data-arcade]{box-sizing:border-box}
[data-arcade] :is(button,input){
 font:inherit;line-height:1.15;min-height:48px;min-width:44px;color:var(--aa-ink);padding:.38em .66em;
 border:2px solid var(--aa-border);border-radius:15px;background:white;overflow-wrap:anywhere;box-shadow:0 3px 0 var(--aa-border);
}
[data-arcade] button {cursor:pointer;transition:background .12s,transform .12s,border-color .12s}
[data-arcade] button:enabled:active{transform:translateY(2px);box-shadow:none}
[data-arcade] :is(button,input):focus-visible{outline:3px solid #1460bd;outline-offset:3px;box-shadow:0 0 0 6px white}
[data-arcade] button:is([aria-pressed=true],[data-hover]){background:var(--aa-star);border-color:var(--aa-night);box-shadow:0 4px 0 var(--aa-night)}
[data-arcade] button:disabled{opacity:1;cursor:default}
[data-arcade] button[data-done]{color:var(--aa-good);background:#d4f7df;border-color:#76b59b;box-shadow:0 2px 0 #77b09b}
[data-arcade] button[data-win]{background:var(--aa-star);border-color:var(--aa-star);color:var(--aa-ink)}
[data-arcade] button[data-drag]{touch-action:none;user-select:none;cursor:grab;}
@media (hover:hover){[data-arcade] button:enabled:hover{border-color:var(--aa-night);transform:translateY(-2px)}}
[data-arcade] :is(.aa-head,.aa-foot,.aa-board){
 inline-size:min(100%,1170px);min-inline-size:0;margin-inline:auto;position:relative;
}
[data-arcade] :is(.aa-head,.aa-foot){display:flex;align-items:center;gap:var(--aa-gap)}
[data-arcade] .aa-head button:not([data-win]),[data-arcade] .aa-foot button:not([data-win]){
 color:white;background:transparent;box-shadow:none;border-color:#ffffff70}
[data-arcade] .aa-head button{font-size:clamp(16px,2.4vmin,22px);border-radius:50px}
[data-arcade] .aa-head [data-aa=close]{font-size:30px;width:48px;padding:0}
[data-arcade] .aa-brand{width:clamp(58px,8vmin,90px);height:auto;color:var(--aa-star);flex:none}
[data-arcade] .aa-name{flex:1;min-width:0}
[data-arcade] .aa-name h2{color:#fffcf0;font:800 clamp(24px,4.4vmin,45px)/1.1 Georgia,serif;letter-spacing:-.02em}
[data-arcade] .aa-kicker{font-size:clamp(13px,1.9vmin,19px);color:var(--aa-star);letter-spacing:.065em;font-weight:800;text-transform:uppercase}
[data-arcade] .aa-board{
 border-radius:clamp(17px,3vmin,34px);color:var(--aa-ink);background:#fffaf0;
 box-shadow:inset 0 0 0 3px #ffffff90,0 6px 0 #0f182833;align-content:safe center;min-height:0;overflow:auto;overscroll-behavior:contain;
 display:grid;justify-items:stretch;gap:var(--aa-gap);text-align:center;
 padding:clamp(14px,3.3vmin,38px);overflow-wrap:anywhere;
}
[data-arcade] .aa-board h3 {color:var(--aa-night);font:800 clamp(24px,4.6vmin,48px)/1.13 Georgia,serif;letter-spacing:-.017em;text-wrap:balance;}
[data-arcade] .aa-intro {max-width:37em;justify-self:center;text-wrap:balance;font-size:clamp(19px,3.1vmin,32px);font-weight:550}
[data-arcade] .aa-prompt {font-weight:700;font-size:var(--aa-text);text-wrap:balance;line-height:1.25}
[data-arcade] .aa-board math{font-size:1.13em;max-inline-size:100%}
[data-arcade] .aa-row{display:flex;gap:clamp(7px,1.6vmin,17px);justify-content:center;align-items:center;flex-wrap:wrap}
[data-arcade] .aa-row button{font-size:clamp(18px,3.3vmin,34px);min-width:min(19%,132px);padding:.5em .73em;}
[data-arcade] .aa-grid{display:grid;grid-template-columns:repeat(var(--aa-n,3),minmax(0,1fr));gap:clamp(7px,1.45vmin,16px);min-width:0;}
[data-arcade] .aa-grid button {font-size:clamp(20px,3.5vmin,35px);min-height:clamp(58px,9vmin,104px);padding:.35em}
[data-arcade] .aa-sack button {min-height:clamp(68px,11vmin,124px);font-size:clamp(19px,3vmin,32px);background:var(--aa-sky);border-style:dashed}
[data-arcade] .aa-sack button[data-done]{background:#d4f7df;border-style:solid}
[data-arcade] .aa-map {margin-inline:auto;width:min(100%,720px);padding:clamp(8px,2vmin,19px);border-radius:22px;background:var(--aa-sky);position:relative}
[data-arcade] .aa-map button{position:relative;}
[data-arcade] .aa-pin{border-radius:50%;width:1.55em;height:1.55em;display:inline-grid;place-items:center;background:var(--aa-night);color:white;flex:none;font-size:.81em}
[data-arcade] .aa-fade{font-size:clamp(14px,2.15vmin,22px);color:#43586b;font-weight:600;line-height:1.25}
[data-arcade] .aa-track{display:flex;align-items:center;gap:7px;min-width:max-content}
[data-arcade] .aa-track i{height:12px;width:clamp(22px,5vw,62px);border-radius:40px;background:#ffffff42}
[data-arcade] .aa-track i[data-done]{background:var(--aa-star)}
[data-arcade] .aa-text{flex:1;min-width:0;line-height:1.25;font-size:clamp(16px,2.65vmin,26px);font-weight:600}
[data-arcade] .aa-text[data-tone=bad]{color:#ffe0cc}
[data-arcade] .aa-foot{min-height:clamp(58px,9vmin,86px)}
[data-arcade] .aa-foot button{font-size:clamp(16px,2.4vmin,24px);white-space:nowrap;box-shadow:none}
[data-arcade] .aa-metro{inline-size:min(100%,600px);justify-self:center}
[data-arcade] .aa-metro button{border-radius:50px;font-variant-numeric:tabular-nums;}
[data-arcade] .aa-metro button[data-here]{background:var(--aa-night);border-color:var(--aa-night);color:white}
[data-arcade] .aa-metro button[data-far]:not([data-done]){border-color:#e4e6e3;background:#f0f1ec;color:#4b6067;box-shadow:none}
[data-arcade] .aa-tile{justify-self:center;width:min(100%,min(72vmin,555px));grid-template-columns:repeat(5,1fr);gap:3px;position:relative;padding-left:9px;padding-top:12px;}
[data-arcade] .aa-tile:before{content:'⚑';font:30px/1 system-ui;position:absolute;top:-9px;left:-4px;pointer-events:none;color:#b4482a;}
[data-arcade] .aa-tile button{min-height:46px;height:min(8.7vmin,86px);padding:0 3px;border-radius:5px;box-shadow:none;border-width:1px;color:var(--aa-night);font-size:clamp(13px,2.1vmin,20px)}
[data-arcade] .aa-tile button[data-in]{background:var(--aa-sky)}
[data-arcade] .aa-proof{display:grid;gap:10px;width:min(100%,710px);justify-self:center}
[data-arcade] .aa-proof button{display:flex;gap:12px;justify-content:space-between;font-size:clamp(18px,3.05vmin,29px);text-align:left;background:white;}
[data-arcade] .aa-proof b{white-space:nowrap;font-variant-numeric:tabular-nums}
[data-arcade] .aa-table{border-collapse:collapse;justify-self:center;width:min(100%,870px);font-size:clamp(17px,3.1vmin,31px);font-variant-numeric:tabular-nums;}
[data-arcade] .aa-table th,[data-arcade] .aa-table td{padding:.32em .45em;border-bottom:1px solid var(--aa-border)}
[data-arcade] .aa-table th{color:var(--aa-night);background:var(--aa-sky);font-size:.82em}
[data-arcade] .aa-table td:first-child{text-align:left}
[data-arcade] .aa-axis{position:relative;display:grid;grid-template-columns:repeat(var(--aa-n,5),1fr);gap:0;justify-self:center;width:min(100%,860px);margin:18px auto 10px}
[data-arcade] .aa-axis:before{content:'';position:absolute;top:50%;width:100%;height:4px;background:var(--aa-night)}
[data-arcade] .aa-axis button{z-index:1;justify-self:center;border-radius:16px;min-width:44px;min-height:54px;padding:3px 6px;max-width:100%;font-size:clamp(18px,3.1vmin,32px)}
[data-arcade] .aa-axis .aa-ray{position:absolute;height:10px;background:#109778;top:calc(50% - 3px);border-radius:50px;}
[data-arcade] .aa-lock{display:inline-flex;align-items:center;justify-content:center;padding:.34em .71em;min-width:1.8em;min-height:1.95em;background:var(--aa-sky);border-radius:12px;font-weight:850;font-size:var(--aa-text);color:var(--aa-night)}
[data-arcade] .aa-lock[data-done]{background:var(--aa-night);color:white;}
[data-arcade] .aa-formula{font-size:clamp(22px,4.25vmin,45px);text-align:center}
[data-arcade] .aa-beads {display:grid;gap:3px;justify-content:center;grid-template-columns:repeat(var(--aa-n),minmax(44px,min(12vmin,96px)))}
[data-arcade] button.aa-bead{aspect-ratio:1;min-height:44px;min-width:44px;border-radius:50%;background:#c9e2f5;border:2px solid #6396b1;color:#243f5b;box-shadow:inset -5px -5px 0 #1023391a;}
[data-arcade] button.aa-bead[aria-pressed=true]{background:#ffcf42;color:#5e3c04;border-color:#905703;box-shadow:inset -5px -5px 0 #5b411223;}
[data-arcade] .aa-domino{display:grid;grid-template-columns:minmax(0,1fr) clamp(36px,14vw,200px) minmax(0,1fr);align-items:stretch;justify-self:center;gap:8px 0;width:min(100%,920px);position:relative;}
[data-arcade] .aa-domino button{min-height:clamp(66px,12vmin,130px);max-height:148px;padding:3px 6px;font-size:clamp(19px,3vmin,29px)}
[data-arcade] .aa-plot{height:min(14vmin,122px);min-height:70px;width:100%;max-width:165px}
[data-arcade] .aa-links{position:absolute;left:calc((100% - clamp(36px,14vw,200px))/2);width:clamp(36px,14vw,200px);height:100%;top:0;pointer-events:none}
[data-arcade] .aa-link{stroke:#218768;stroke-width:4;vector-effect:non-scaling-stroke;fill:none;stroke-linecap:round}
[data-arcade] .aa-balance{display:flex;justify-content:center;align-items:end;gap:14px;font-size:clamp(18px,3vmin,31px)}
[data-arcade] .aa-pan{width:42%;max-width:355px;border-bottom:5px solid var(--aa-night);display:flex;flex-wrap:wrap;justify-content:center;gap:4px;padding-block:5px;}
[data-arcade] .aa-pan b{padding:5px 12px;background:var(--aa-sky);color:var(--aa-ink);border-radius:5px;}
[data-arcade] .aa-pan i{font-style:normal;padding:5px 10px;background:var(--aa-star);color:var(--aa-ink);border-radius:40px}
[data-arcade] .aa-distinct{background:var(--aa-night);color:white;padding:.1em .36em;display:inline-block;border-radius:6px}
[data-arcade] .aa-ghost{position:fixed;inset:auto;z-index:9999;transform:translate(-50%,-55%) rotate(-5deg);box-shadow:0 7px 24px #17253644;background:var(--aa-star);border-radius:10px;color:var(--aa-ink);padding:9px 16px;pointer-events:none}
[data-arcade] .aa-blitz{align-content:start;min-height:0;position:relative;text-align:left;}
[data-arcade] .aa-blitz .aa-task{overflow:auto;max-height:48dvh;min-width:0;padding:6px;}
[data-arcade] .aa-blitz article{font:600 clamp(20px,3.3vmin,31px)/1.3 var(--font-body,system-ui);color:var(--aa-ink);background:transparent}
[data-arcade] .aa-blitz img,[data-arcade] .aa-blitz .of-materials svg{max-width:100%;height:auto;}
[data-arcade] .aa-blitz input{max-width:100%;width:min(230px,60%)}
[data-arcade] .aa-blitz form{display:flex;gap:10px;justify-content:center;align-items:center}
[data-arcade] .aa-blitz [data-clock]{min-width:3.6em}
[data-arcade] .aa-title{font:700 clamp(32px,6vmin,68px)/1.14 Georgia,serif}
[data-arcade] .aa-stamp{justify-self:center;display:grid;place-items:center;color:var(--aa-night);font-size:clamp(42px,8vmin,90px);font-weight:900;background:var(--aa-star);border-radius:50%;aspect-ratio:1;width:2em;transform:rotate(-8deg)}
@media(prefers-reduced-motion:no-preference){
 [data-arcade] .aa-stamp{animation:aa-stamp .36s var(--ease,ease-out) both}
 [data-arcade] .aa-appear{animation:aa-appear .16s ease-out both}
 @keyframes aa-stamp{from{transform:scale(.8) rotate(-17deg);opacity:.2}}
 @keyframes aa-appear{from{opacity:.3;transform:translateY(3px)}}
}
@media(max-width:620px){
 [data-arcade]{padding-inline:8px;--aa-gap:11px;--aa-text:clamp(20px,5.7vw,27px)}
 [data-arcade] .aa-name h2{font-size:clamp(19px,5.1vw,25px)}
 [data-arcade] .aa-head {gap:6px}
 [data-arcade] .aa-brand{width:40px}
 [data-arcade] .aa-kicker{font-size:11px;letter-spacing:.04em}
 [data-arcade] .aa-head button{font-size:15px;padding-inline:9px}
 [data-arcade] .aa-head [data-aa=close]{width:44px;font-size:26px}
 [data-arcade] .aa-board{padding:14px 9px}
 [data-arcade] .aa-board h3{font-size:23px}
 [data-arcade] .aa-intro,[data-arcade] .aa-prompt{font-size:18px}
 [data-arcade] .aa-grid button{font-size:18px}
 [data-arcade] .aa-sack button{font-size:15px}
 [data-arcade] .aa-axis button{font-size:16px;padding:2px 0;border-radius:11px}
 [data-arcade] .aa-foot{flex-wrap:wrap;gap:6px}
 [data-arcade] .aa-foot .aa-track{position:absolute;top:0;left:0}
 [data-arcade] .aa-foot .aa-track i{height:6px;width:30px}
 [data-arcade] .aa-text{padding-top:12px;font-size:15px}
 [data-arcade] .aa-row button{font-size:17px}
 [data-arcade] .aa-blitz form{flex-wrap:wrap;gap:6px}
 [data-arcade] .aa-blitz input{width:100%}
 [data-arcade] .aa-table :is(td,th){padding:6px 3px;font-size:15px;}
}
@media(max-width:370px){
 [data-arcade] .aa-brand{display:none}
 [data-arcade] .aa-head .aa-switch{font-size:14px}
 [data-arcade] .aa-formula{font-size:20px}
 [data-arcade] .aa-map button{font-size:16px;padding:3px}
 [data-arcade] .aa-row button{font-size:16px;}
 [data-arcade] .aa-plot{min-height:60px}
}
@media(max-height:500px) and (orientation:landscape){
 [data-arcade]{--aa-gap:6px;--aa-text:20px;font-size:17px}
 [data-arcade] .aa-brand{display:none}
 [data-arcade] .aa-board{padding:9px}
 [data-arcade] .aa-board h3,[data-arcade] .aa-name h2{font-size:20px}
 [data-arcade] .aa-grid button{min-height:44px;font-size:17px}
 [data-arcade] .aa-head :is(button,[data-aa=close]){min-height:44px}
 [data-arcade] .aa-head .aa-kicker{display:none}
 [data-arcade] .aa-intro{font-size:16px}
 [data-arcade] .aa-foot{min-height:44px}
 [data-arcade] .aa-foot .aa-text{font-size:14px}
}
[data-arcade] :is(h2,h3){margin:0}
[data-arcade] .aa-row button:has(mfrac){font-size:clamp(24px,4.7vmin,44px)}
[data-arcade] .aa-board .aa-row button math mfrac {math-style:normal}
[data-arcade] .aa-tile{width:min(100%,max(260px,46vmin));}
[data-arcade] .aa-tile button{height:clamp(44px,8.1vmin,90px)}
[data-arcade] .aa-table td{padding-block:.24em}
[data-arcade] .aa-blitz .aa-task .of-options-grid{max-width:100%}
[data-arcade] .aa-blitz .aa-task .of-options-grid button{overflow-wrap:normal}
@media(min-height:660px) and (max-width:620px){
 [data-arcade] .aa-row button{font-size:20px}
 [data-arcade] .aa-row button:has(mfrac){font-size:29px}
 [data-arcade] .aa-sack button{font-size:18px}
 [data-arcade] .aa-domino button{font-size:22px;min-height:110px}
 [data-arcade] .aa-plot{height:min(25vw,122px)}
}
@media(max-height:650px) and (max-width:480px){
 [data-arcade]{--aa-gap:7px;padding-block:6px}
 [data-arcade] .aa-board{padding-block:8px}
 [data-arcade] .aa-intro{font-size:16px}
 [data-arcade] .aa-table :is(td,th){padding-block:4px}
 [data-arcade] .aa-grid.aa-tile button{font-size:14px}
 [data-arcade] .aa-tip{font-size:13px}
 [data-arcade] .aa-row button{padding-inline:.43em}
}
@media(max-height:500px) and (orientation:landscape){
 [data-arcade]{padding-block:5px}
 [data-arcade] .aa-head button{min-height:44px}
 [data-arcade] .aa-foot button{min-height:44px}
 [data-arcade] .aa-board{padding-block:6px}
 [data-arcade] .aa-board .aa-intro{max-width:100%;font-size:16px}
 [data-arcade] .aa-table td,[data-arcade] .aa-table th{padding-block:.1em}
 [data-arcade] .aa-tip{font-size:14px}
 [data-arcade] .aa-domino button{min-height:52px;padding-block:0}
 [data-arcade] .aa-plot{height:56px;min-height:48px;display:block;margin:auto}
 [data-arcade=tile] .aa-board,[data-arcade=receipt] .aa-board,[data-arcade=graph] .aa-board,[data-arcade=signal] .aa-board{
  grid-template-columns: minmax(0,1.2fr) minmax(260px,1fr);column-gap:13px;align-items:center;
 }
 [data-arcade] :is(.aa-domino,.aa-proof,.aa-tile,.aa-table){grid-column:2;grid-row:1/span 5;align-self:center}
 [data-arcade] .aa-table :is(td,th){padding-inline:.2em}
 [data-arcade] :is(.aa-domino,.aa-proof,.aa-tile)+.aa-fade{grid-column:1}
 [data-arcade] .aa-domino{grid-template-columns:1fr 30px 1fr}
 [data-arcade] .aa-links{width:30px;left:calc(50% - 15px)}
 [data-arcade] .aa-domino button{font-size:16px}
 [data-arcade] .aa-proof button{font-size:16px}
 [data-arcade] .aa-row button{padding:.32em .45em}
 [data-arcade] .aa-row button:has(mfrac){font-size:21px;padding:.18em .38em;}
 [data-arcade] .aa-grid.aa-sack button{min-height:51px;font-size:16px}
 [data-arcade] .aa-board .aa-row{gap:6px}
}
`;

const countBits = mask => {
 let n=0;
 while(mask){n+=mask&1;mask>>>=1;}
 return n;
};
const now = ()=>Date.now()/1000;
const duration = sec => Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0');
const launch = () => ({seed:Math.floor(Math.random()*4294967296),round:0,mode:'play',
 step:0,selected:-1,bits:0,errors:0,notice:'',at:0,elapsed:0,draft:''});
const lengthOf = g => g.pieces?.length??g.stages?.length??g.statements?.length??(
 g.route?g.route.length-1:g.follow?2:g.type==='balls'?1:3);
const activeStage = (g,k) => g.stages?.[k]??(k===1?g.follow:null);
function successful(g,s,i){
 const k=s.step,stage=activeStage(g,k);
 if(stage)return i===stage.answer;
 switch(g.type){
 case 'match':return s.selected>=0&&g.answer[s.selected]===i;
 case 'maze':return g.route[k+1]===i;
 case 'tile':return i===5*(g.h-1)+g.w-1;
 case 'receipt':return i===g.bad;
 case 'truth':return i===Number(g.statements[k].truth);
 case 'axis':return i===g.points[k];
 case 'balls':return countBits(s.bits)===g.needed;
 case 'border':return i===[g.x+2,g.dir,Number(g.equal)][k];
 case 'cipher':return g.book[i]?.value===g.seq[3+g.keys[k]];
 default:return false;
 }
}
function el(tag,css='',text){
 const o=document.createElement(tag);
 if(css)o.className=css;
 if(text!=null)o.textContent=String(text);
 return o;
}
function svg(tag,attr){
 const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
 Object.entries(attr).forEach(([name,value])=>e.setAttribute(name,String(value)));
 return e;
}
function plot(k,b){
 const img=svg('svg',{class:'aa-plot',viewBox:'0 0 124 90','aria-hidden':true});
 const line=(x,y,u,v,stroke,w)=>img.append(svg('path',{d:'M'+x+' '+y+'L'+u+' '+v,stroke,'stroke-width':w,fill:'none'}));
 for(let d=-5;d<=5;d++)line(62+d*10,5,62+d*10,85,'#d7e3ed',1);
 for(let d=-4;d<=4;d++)line(9,45+d*10,115,45+d*10,'#d7e3ed',1);
 line(6,45,116,45,'#26425a',1.6);line(62,85,62,4,'#26425a',1.6);
 img.append(svg('path',{d:'M110 41L117 45L110 49ZM58 10L62 3L66 10Z',fill:'#26425a'}));
 line(2,45+60*k-b*10,122,45-60*k-b*10,'#9b2868',3);
 img.append(svg('circle',{cx:62,cy:45-10*b,r:3,fill:'#9b2868'}));
 return img;
}
const safeDraft = text => typeof text==='string'&&text.length<=32&&(
 /^[\d.,+−/ \-_]*$/.test(text)||
 text.includes('|')&&text.split('|').every(part=>/^(?:_|[1-9]|1[012])$/.test(part))
);
function snapshot(raw,exam,bankEnabled){
 if(!raw||raw.v!==1||raw.exam!==exam||!whole(raw.seed,0,4294967295)||!whole(raw.round,0,2))return null;
 const s=launch();
 Object.keys(s).forEach(k=>s[k]=raw[k]);
 const g=makeRound(exam,s.seed,s.round);
 if(!['play','ready','blitz','finish'].includes(s.mode)||
  !['','bad','good','select','empty'].includes(s.notice)||
  !whole(s.errors,0,100000)||!safeDraft(s.draft)||
  ![s.at,s.elapsed].every(t=>Number.isFinite(t)&&t>=0&&t<=9999999999))return null;
 if(s.mode==='play'){
  if(s.at!==0||s.draft!==''||s.elapsed!==0)return null;
  if(!whole(s.step,0,lengthOf(g))||!whole(s.selected,-1,(g.pieces?.length||0)-1)||
    !whole(s.bits,0,(1<<(g.pieces?.length||g.n||0))-1)||
    g.type==='match'&&(s.step!==countBits(s.bits)||(s.selected!==-1&&(s.bits&(1<<s.selected))))||
    g.type==='balls'&&s.step&&countBits(s.bits)!==g.needed)return null;
 }else if(!bankEnabled||!whole(s.step,0,5)||s.mode==='blitz'&&s.step===5||
          s.mode==='finish'&&s.step!==5||s.mode==='ready'&&s.step!==0||
          s.selected!==-1||s.bits!==0)return null;
 return s;
}

export function createFoundationArcade({
 exam,host,renderMath,onSync,onCorrect,onClose,cue,tasks=[],renderQuestion,validAnswer,correctAnswer
}){
 exam=Number(exam);
 if(!whole(exam,1,14))throw new RangeError('Тема вне диапазона 1–14');
 const [title,slug,dark,accent,light,brand]=themes[exam];
 const bank=Array.isArray(tasks)&&renderQuestion&&validAnswer&&correctAnswer?
  tasks.filter(t=>!t.ungraded&&Array.isArray(t.answers)&&t.answers.some(x=>validAnswer(String(x)))):[];
 const hasBank=bank.length>=5,recordKey='oge.arcade.best.v1.'+exam;
 let s=launch(),g,dealt,disposed=false,localRun=false,timer,drag,swallow=false;
 const root=el('section'),sheet=el('style','',styles);
 root.dataset.arcade=slug;
 root.dataset.exam=String(exam);
 root.setAttribute('aria-label','Разминка по заданию '+exam);
 for(const [name,value] of [['night',dark],['star',accent],['sky',light]])root.style.setProperty('--aa-'+name,value);
 host.replaceChildren(sheet,root);
 const rich=(e,val)=>{if(renderMath)renderMath(e,String(val));else e.textContent=String(val);return e;};
 const block=(p,css,text)=>{const a=el('div',css);if(text!=null)rich(a,text);p.append(a);return a;};
 const button=(p,action,i,text,css='')=>{
  const b=el('button',css);b.type='button';b.dataset.aa=action;
  if(i!=null)b.dataset.i=String(i);
  if(text!=null)rich(b,text);
  p.append(b);return b;
 };
 const getSync=()=>({v:1,exam,...s});
 const emit=()=>{if(!disposed)onSync?.(getSync());};
 const solved=()=>s.step===lengthOf(g);
 const shown=(i)=>!!(s.bits&(1<<i));
 const press=(b,val)=>b.setAttribute('aria-pressed',String(val));
 const flag=(b,name,val=true)=>b.toggleAttribute('data-'+name,!!val);
 const win=b=>{flag(b,'win');return b;};
 const choose=(board,values)=>{
  const row=block(board,'aa-row');
  return values.map((value,i)=>button(row,'slot',i,value));
 };
 const best=()=>{
  try{
   const t=Number(localStorage.getItem(recordKey));
   return t>0&&Number.isFinite(t)?t:0;
  }catch{return 0;}
 };
 function setup(){
   g=makeRound(exam,s.seed,s.round);
   dealt=s.mode==='play'?[]:shuffled(bank,mkRand(s.seed)).slice(0,5);
 }
 function drawMatch(board){
  const graph=exam===11,map=exam===1;
  const left=block(board,graph?'aa-domino':'aa-row');
  let right=left;
  if(!graph){
   right=block(board,'aa-grid '+(map?'aa-map':'aa-sack'));
   right.style.setProperty('--aa-n',map?2:3);
  }
  g.pieces.forEach((v,i)=>{
   const b=button(left,'piece',i,v);
   flag(b,'drag',!shown(i));flag(b,'done',shown(i));b.disabled=shown(i);press(b,s.selected===i);
   if(graph)left.append(el('span'));
   if(graph)slot(i);
  });
  if(!graph)g.slots.forEach((_,j)=>slot(j));
  function slot(j){
   const b=button(right,'slot',j);
   const paired=g.pieces.filter((_,i)=>shown(i)&&g.answer[i]===j);
   flag(b,'done',paired.length);b.disabled=paired.length===g.answer.filter(x=>x===j).length;
   if(graph){
    const [k,v]=g.slots[j];
    b.append(plot(k,v));
    b.setAttribute('aria-label','График '+(j+1)+'. Прямая через (0; '+v+') и (1; '+(k+v)+').');
   }else if(map){
    b.append(el('span','aa-pin',g.slots[j]),' ',paired[0]||'…');
   }else{
    b.append(el('span','',g.slots[j]));
    if(paired.length)block(b,'aa-fade',paired.join(' · '));
   }
  }
  if(graph){
   const links=svg('svg',{class:'aa-links',viewBox:'0 0 100 300',preserveAspectRatio:'none','aria-hidden':true});
   g.answer.forEach((j,i)=>{
    if(shown(i))links.append(svg('path',{d:'M0 '+(50+i*100)+' C45 '+(50+i*100)+' 55 '+(50+j*100)+' 100 '+(50+j*100),class:'aa-link'}));
   });
   left.append(links);
  }
  if(!solved())block(board,'aa-fade aa-tip',s.selected<0?'Перетащи карточку или выбери её нажатием.':'Выбрано: '+g.pieces[s.selected]+'. Теперь выбери '+(graph?'график.':map?'адрес на карте.':'трюм.'));
 }
 function locks(board,values){
  const row=block(board,'aa-row');
  values.forEach((v,i)=>flag(block(row,'aa-lock',i<s.step?v:'?'),'done',i<s.step));
 }
 function drawAxis(board){
  const border=g.type==='border',step=s.step,values=border?[-2,-1,0,1,2]:g.stops;
  if(!solved())block(board,'aa-prompt',border?['Где граница множества решений?','Куда направлен луч?','Какой будет граничная точка?'][step]:'Цель: '+g.expr[step]);
  const axis=block(board,'aa-axis');
  axis.style.setProperty('--aa-n',values.length);
  if(border&&step>=2){
   const ray=block(axis,'aa-ray');
   const end=(g.x+2.5)*20;
   ray.style.left=(g.dir?end:0)+'%';ray.style.width=(g.dir?100-end:end)+'%';
  }
  values.forEach((v,i)=>{
   const hit=border?step&&v===g.x:g.points.slice(0,step).includes(i);
   const b=button(axis,'slot',i,(border&&solved()&&hit?(g.equal?'● ':'○ '):'')+decimal(v));
   b.disabled=!!(border&&step||hit);
   if(b.disabled&&border)delete b.dataset.aa;
   flag(b,'done',hit);
  });
  if(border&&(step===1||step===2))choose(board,step===1?['← Влево','Вправо →']:['○ Выколотая','● Закрашенная']);
  if(!border)locks(board,g.points.map(i=>g.stops[i]));
 }
 function drawPlay(board){
  const k=s.step,done=solved(),stage=activeStage(g,k);
  board.append(el('h3','',g.desc));
  if(g.prompt&&!(k&&g.type==='tile'))block(board,['scale','assembly','border'].includes(g.type)?'aa-formula':'aa-intro',g.prompt);
  switch(g.type){
   case 'match':drawMatch(board);break;
   case 'maze':{
    const current=g.route[k];
    if(!done)block(board,'aa-prompt','Количество билетов: '+g.items[g.route[k+1]-1]);
    const grid=block(board,'aa-grid aa-metro');
    g.values.forEach((val,i)=>{
     const b=button(grid,'slot',i,i===0?'Старт':decimal(val)+(i===8?' ⚑':' ₽'));
     const near=Math.abs(Math.floor(i/3)-Math.floor(current/3))+Math.abs(i%3-current%3)===1;
     const past=g.route.slice(0,k+1).includes(i);
     b.disabled=!near||past;flag(b,'far',!near);flag(b,'here',i===current);flag(b,'done',past);
    });
    break;
   }
   case 'tile':{
    const plan=block(board,'aa-grid aa-tile');
    if(k)block(board,'aa-fade','Сторона клетки: '+g.scale+' м.');
    for(let i=0;i<20;i++){
     const x=1+i%5,y=1+Math.floor(i/5);
     const b=button(plan,'slot',i,x+'; '+y);b.disabled=k>0;
     b.setAttribute('aria-label','Вправо: '+x+', вниз: '+y);
     if(k)delete b.dataset.aa;
     flag(b,'in',k&&x<=g.w&&y<=g.h);flag(b,'done',k&&x===g.w&&y===g.h);
    }
    break;
   }
   case 'receipt':{
    const proof=block(board,'aa-proof');
    g.labels.forEach((label,i)=>{
     const b=button(proof,'slot',i);
     b.append(el('span','',label),el('b','',(done?g.corrected:g.display)[i]+' ₽'));
     b.disabled=k>0;if(k)delete b.dataset.aa;
     flag(b,'done',k&&i===g.bad);
    });
    break;
   }
   case 'truth':{
    const table=el('table','aa-table');
    [['Тариф','Плата, ₽','ГБ','₽/ГБ сверх'],...g.tariffs].forEach((row,i)=>{
      const tr=el('tr');row.forEach(value=>tr.append(el(i?'td':'th','',value)));table.append(tr);
    });
    board.append(table);
    if(k)block(board,'aa-fade','✓ '+g.statements[k-1].why);
    if(!done){
      block(board,'aa-prompt aa-appear',g.statements[k].text);
      choose(board,['Не верю','Верю']);
    }
    break;
   }
   case 'axis':case 'border':drawAxis(board);break;
   case 'scale':{
    const base=block(board,'aa-balance');
    const l=block(base,'aa-pan');base.append(el('span','','='));const r=block(base,'aa-pan');
    range(done?1:g.a).forEach(()=>l.append(el('b','','x')));
    if(!k)l.append(el('i','','+'+g.b));
    r.append(el('b','',[g.c,'?',g.c-g.b,g.x][k]));
    break;
   }
   case 'code':case 'assembly':locks(board,g.stages.map(t=>t.choices[t.answer]));break;
   case 'balls':{
    const balls=block(board,'aa-beads');balls.style.setProperty('--aa-n',Math.min(5,g.n));
    for(let i=0;i<g.n;i++){
     const ball=button(balls,'slot',i,shown(i)?'★':i+1,'aa-bead');
     press(ball,shown(i));ball.setAttribute('aria-label','Шар '+(i+1));ball.disabled=done;
    }
    block(board,'aa-prompt','Золотых шаров: '+countBits(s.bits)+' из '+g.n);
    if(!done)win(button(block(board,'aa-row'),'check',null,'Проверить'));
    break;
   }
   case 'cipher':{
    locks(board,Array.from(g.word));
    if(!done){
     block(board,'aa-prompt','Найди '+(g.keys[k]+4)+'-й член и открой букву.');
     choose(board,g.book.map(x=>x.value+' · '+x.letter)).forEach((b,i)=>{
      b.disabled=g.word.slice(0,k).includes(g.book[i].letter);flag(b,'done',b.disabled);
     });
    }
    break;
   }
  }
  if(stage){
   block(board,'aa-prompt aa-appear',stage.question);
   choose(board,stage.choices);
  }
  if(done)board.querySelectorAll('button').forEach(b=>b.disabled=true);
 }
 function drawBlitz(board){
  if(s.mode==='ready'){
   board.append(el('h3','','Пять заданий из банка'));
   block(board,'aa-intro','Выбери режим. Ошибку можно исправить. Эти ответы не идут в журнал.');
   block(board,'aa-fade',best()?'Лучшее время на устройстве: '+duration(best()):'Рекорд одиночной игры хранится только на этом устройстве.');
   const row=block(board,'aa-row');
   win(button(row,'start',1,'С таймером'));button(row,'start',0,'Без таймера');
  }else if(s.mode==='finish'){
   block(board,'aa-stamp','5/5');
   board.append(el('h3','','Маршрут пройден!'));
   block(board,'aa-intro',(s.elapsed?'Время: '+duration(s.elapsed)+' · ':'')+'Ошибок: '+s.errors);
   if(best())block(board,'aa-fade','Лучшее время на устройстве: '+duration(best()));
   win(button(block(board,'aa-row'),'blitz',null,'Ещё пять'));
  }else{
   board.classList.add('aa-blitz');
   const row=block(board,'aa-row');
   row.append(el('strong','','Задача '+(s.step+1)+' из 5'));
   if(s.at){
    const time=block(row,'aa-distinct');time.dataset.clock='';
    const update=()=>time.textContent=duration(Math.max(0,now()-s.at));
    update();timer=setInterval(update,500);
   }
   const task=dealt[s.step],area=block(board,'aa-task');
   area.tabIndex=0;
   renderQuestion(area,task);
   const form=el('form'),input=el('input');
   input.dataset.aa='answer';input.autocomplete='off';input.maxLength=32;input.value=s.draft;
   input.placeholder='Ответ';input.setAttribute('aria-label','Ответ на задание');
   input.addEventListener('input',()=>{
    if(!safeDraft(input.value)){input.value=s.draft;return;}
    s.draft=input.value;s.notice='';emit();
   });
   form.append(input);button(form,'submit',null,'Проверить').type='submit';
   form.addEventListener('submit',e=>{
    e.preventDefault();if(!disposed&&s.mode==='blitz'&&form.isConnected)submitBlitz(input.value);
   });
   board.append(form);
  }
 }
 function help(){
  if(s.mode==='ready')return 'Тренировка без оценки';
  if(s.mode==='finish')return 'Все ответы верны';
  if(s.mode==='blitz')return s.notice==='empty'?'Введи число, дробь или выбери все варианты.':s.notice==='bad'?'Пока не сходится. Проверь вычисления.':'Верных ответов: '+s.step+' из 5.';
  if(solved())return '✓ '+g.explain;
  if(s.notice==='select')return 'Сначала выбери карточку.';
  if(s.notice==='bad')return 'Попробуй ещё. '+(activeStage(g,s.step)?.hint||g.statements?.[s.step]?.why||g.hint);
  return (s.notice==='good'?'✓ Верно! ':'')+'Раунд '+(s.round+1)+' из 3 · '+s.step+' / '+lengthOf(g);
 }
 function draw(focus){
  clearInterval(timer);cancelDrag();
  const play=s.mode==='play';
  Object.assign(root.dataset,{round:String(s.round),mode:s.mode,step:String(s.step)});
  const head=el('header','aa-head'),board=el('div','aa-board'),foot=el('footer','aa-foot');
  const icon=svg('svg',{class:'aa-brand',viewBox:'0 0 64 64','aria-hidden':true});
  icon.append(svg('path',{d:brand,stroke:'currentColor','stroke-width':3,fill:'none','stroke-linejoin':'round','stroke-linecap':'round'}));
  const name=el('div','aa-name');
  name.append(el('div','aa-kicker',(play?'Разминка':'Блиц')+' · ОГЭ №'+exam),el('h2','',play?title:'Пять из пяти'));
  head.append(icon,name);
  if(hasBank)button(head,play?'blitz':'play',null,play?'Блиц':'К игре','aa-switch');
  button(head,'close',null,'×').setAttribute('aria-label','Закрыть игру');
  if(play)drawPlay(board);else drawBlitz(board);
  const track=block(foot,'aa-track');
  track.setAttribute('aria-hidden','true');
  range(play?3:5).forEach(i=>{
   const dot=el('i');flag(dot,'done',i<(play?s.round+Number(solved()):s.step));track.append(dot);
  });
  const status=block(foot,'aa-text',help());
  status.dataset.tone=s.notice;status.setAttribute('role','status');
  if(play){
   if(solved())win(button(foot,'next',null,s.round===2?'Ещё раз':'Дальше →'));
   else button(foot,'retry',null,'Сначала');
  }else if(s.mode==='blitz')button(foot,'blitz',null,'Заново');
  root.replaceChildren(head,board,foot);
  if(focus){
   const target=play&&solved()?foot.querySelector('[data-aa=next]'):root.querySelector(focus+':not(:disabled)')||
    board.querySelector('input,button:not(:disabled)')||head.querySelector('button');
   target?.focus({preventScroll:true});
  }
 }
 function render(cueId,focus){
  draw(focus);emit();cue?.(cueId);
 }
 function submitBlitz(value){
  if(!safeDraft(value)||!validAnswer(value)){
   s.notice='empty';render('bad','input');return;
  }
  if(!correctAnswer(dealt[s.step],value)){
   s.notice='bad';s.errors++;render('bad','input');return;
  }
  s.step++;s.draft='';s.notice='good';
  if(s.step===5){
   s.mode='finish';
   if(s.at){
    s.elapsed=Math.max(1,Math.ceil(now()-s.at));
    if(localRun&&(!best()||s.elapsed<best()))try{localStorage.setItem(recordKey,String(s.elapsed));}catch{}
   }
   s.at=0;
  }
  render('good','input');onCorrect?.();
 }
 function tryMove(i,focus){
  if(g.type==='match'&&s.selected<0){s.notice='select';render('tap','[data-aa=piece]');return;}
  const success=successful(g,s,i);
  if(success){
   if(g.type==='match'){s.bits|=1<<s.selected;s.selected=-1;}
   s.step++;s.notice='good';
  }else{
   s.notice='bad';s.errors++;
  }
  render(success?'good':'bad',success&&g.type==='match'?'[data-aa=piece]':focus);
  if(success&&solved())onCorrect?.();
 }
 function click(e){
  if(swallow&&e.detail){swallow=false;e.preventDefault();return;}
  const b=e.target.closest?.('button[data-aa]');
  if(!b||b.disabled||disposed||!root.contains(b))return;
  const act=b.dataset.aa,i=Number(b.dataset.i),focus='[data-aa="'+act+'"]'+(b.dataset.i!=null?'[data-i="'+i+'"]':'');
  if(act==='close'){onClose?.();return;}
  if(act==='blitz'||act==='play'||act==='start'){
   if(!hasBank)return;
   localRun=act==='start';
   s=launch();s.mode=act==='play'?'play':act==='start'?'blitz':'ready';
   if(localRun&&i)s.at=now();
   setup();render('turn',localRun?'input':'[data-aa=start]');root.scrollTop=0;return;
  }
  if(s.mode!=='play')return;
  if(act==='next'||act==='retry'){
   if(act==='next'&&!solved())return;
   const next=launch();
   if(act==='retry'||s.round<2){
    next.seed=s.seed;next.round=s.round+Number(act==='next');next.errors=s.errors;
   }
   s=next;setup();render('turn','[data-aa=piece]');root.scrollTop=0;return;
  }
  if(solved())return;
  if(act==='piece'){
   s.notice='';s.selected=s.selected===i?-1:i;render('tap',focus);
  }else if(act==='slot'&&g.type==='balls'){
   s.notice='';s.bits^=1<<i;render('tap',focus);
  }else if(act==='slot'||act==='check')tryMove(i,focus);
 }
 function cancelDrag(){
  if(!drag)return;
  drag.ghost?.remove();drag.target?.removeAttribute('data-hover');
  if(root.hasPointerCapture(drag.id))root.releasePointerCapture(drag.id);
  drag=null;
 }
 function dropTarget(e){
  const t=document.elementFromPoint(e.clientX,e.clientY)?.closest?.('button[data-aa=slot]:not(:disabled)');
  return t&&root.contains(t)?t:null;
 }
 root.addEventListener('pointerdown',e=>{
  swallow=false;
  const src=e.target.closest?.('button[data-drag]');
  if(!src||e.button!==0||!e.isPrimary||src.disabled)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,src,index:Number(src.dataset.i)};
 });
 root.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  if(!drag.ghost){
   if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
   root.setPointerCapture(e.pointerId);
   drag.ghost=block(root,'aa-ghost',g.pieces[drag.index]);drag.ghost.setAttribute('aria-hidden','true');
  }
  Object.assign(drag.ghost.style,{left:e.clientX+'px',top:e.clientY+'px'});
  drag.target?.removeAttribute('data-hover');
  drag.target=dropTarget(e);drag.target?.setAttribute('data-hover','');
 });
 root.addEventListener('pointerup',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const moving=!!drag.ghost,index=drag.index,target=dropTarget(e);
  cancelDrag();if(!moving)return;
  swallow=true;
  if(target){
   s.selected=index;tryMove(Number(target.dataset.i),'[data-aa=slot]');
  }
 });
 root.addEventListener('pointercancel',cancelDrag);
 root.addEventListener('pointerleave',()=>{if(drag&&!drag.ghost)cancelDrag();});
 root.addEventListener('click',click);
 setup();draw();
 return {
  getSync,
  applySync(raw){
   if(disposed)return false;
   const next=snapshot(raw,exam,hasBank);
   if(!next)return false;
   if(JSON.stringify(s)===JSON.stringify(next))return true;
   localRun=false;
   const typing=s.mode==='blitz'&&next.mode==='blitz'&&s.step===next.step&&s.seed===next.seed&&s.notice===next.notice&&s.at===next.at;
   s=next;
   if(typing){
    const field=root.querySelector('input[data-aa=answer]');
    field.value=s.draft;
    field.dispatchEvent(new CustomEvent('oge-draft-refresh',{bubbles:true}));
   }else{setup();draw();}
   return true;
  },
  destroy(){
   disposed=true;
   cancelDrag();clearInterval(timer);root.remove();sheet.remove();
  }
 };
}
