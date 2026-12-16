// The route is a view of one bank prototype, never an exercise generator.
// Snapshots carry only task IDs, step and the active draft; no keys, results, or identities.
const themes = [
 null,
 {name:'Остров почтальона',slug:'map',dark:'#124a40',light:'#a1ecc0',trail:'#ffe28c',figure:'✉',posts:['Маяк','Парк','Порт'],story:'Развези почту. Каждая решённая задача открывает адрес.',shape:'M20 111Q35 75 54 90T84 95T124 84T174 96T216 75T257 87T306 86T358 93T413 77T469 94V130H20Z'},
 {name:'Метро',slug:'metro',dark:'#183859',light:'#9bd8f6',trail:'#ffd377',figure:'▣',posts:['Платформа','Разъезд','Мост','Депо'],story:'Доведи поезд до депо. Правильный ответ даёт зелёный сигнал.',shape:'M7 111V79H30V92H49V72H68V101H96V88H123V117H163V75H186V96H202V63H221V92H259V81H293V114H321V73H347V87H383V64H410V99H449V83H473V130H7Z'},
 {name:'Бюро чертежей',slug:'tile',dark:'#153d64',light:'#a6e9f4',trail:'#ccff86',figure:'◇',posts:['Обмер','Эскиз','План'],story:'Проведи чертёж через три стадии: от обмера до готового плана.',shape:'M0 113H480M0 96H480M0 79H480M0 62H480M19 54V130M48 54V130M77 54V130M106 54V130M135 54V130M164 54V130M193 54V130M222 54V130M251 54V130M280 54V130M309 54V130M338 54V130M367 54V130M396 54V130M425 54V130M454 54V130'},
 {name:'Хитрая касса',slug:'receipt',dark:'#612640',light:'#ffc4c6',trail:'#ffda96',figure:'₽',posts:['Полка','Скидка','Касса'],story:'Проведи корзину через магазин. После решения каждого задания касса пропускает дальше.',shape:'M22 109H460M29 70H77L70 106H37L29 70M96 68H132V105H96ZM152 79H194V105H152ZM252 67H296V105H252ZM325 79H375V106H325ZM414 70H444V105H414Z'},
 {name:'Маяк тарифов',slug:'signal',dark:'#123e5a',light:'#9adff3',trail:'#ffe28a',figure:'✦',posts:['Радар','Буй','Маяк'],story:'Зажги маяк: верное решение передаёт сигнал на следующий пост.',shape:'M4 98Q29 88 54 98T104 98T154 98T204 98T254 98T304 98T354 98T404 98T454 98T504 98M4 115Q29 105 54 115T104 115T154 115T204 115T254 115T304 115T354 115T404 115T454 115T504 115M422 91L433 62H455L466 91ZM433 62V48H455V62M430 48L445 39L459 48Z'},
 {name:'Грузовой порт',slug:'cargo',dark:'#17444b',light:'#accfba',trail:'#f8d683',figure:'⚓',posts:['Пирс','Фарватер','Причал'],story:'Проведи корабль по фарватеру. Каждый верный ответ открывает следующий буй.',shape:'M0 111H480M16 62H138L121 98H36ZM40 62V47H103V62M251 55H381V99H251ZM395 65H462V99H395Z'},
 {name:'Звёздный курс',slug:'orbit',dark:'#38285b',light:'#d7c6fb',trail:'#c8f89f',figure:'✦',posts:['Старт','Орбита','Станция'],story:'Проведи зонд через звёздные ворота. Один верный ответ включает один двигатель.',shape:'M50 54l2 7 7 2-7 2-2 7-2-7-7-2 7-2ZM210 80l2 7 7 2-7 2-2 7-2-7-7-2 7-2ZM383 59l2 7 7 2-7 2-2 7-2-7-7-2 7-2ZM73 109a30 18 0 1 1 60 0a30 18 0 1 1-60 0ZM327 40a38 16 0 1 1 76 0a38 16 0 1 1-76 0Z'},
 {name:'Код реактора',slug:'reactor',dark:'#253756',light:'#a0e9ed',trail:'#a5fae1',figure:'ϟ',posts:['Щит','Контур','Ядро'],story:'Восстанови питание секций. Один правильный ответ замыкает один контур.',shape:'M12 102H48V78H100V110H155V67H194V112H239V83H290V62H330V101H385V82H431V105H464M315 52H342'},
 {name:'Баланс башен',slug:'scale',dark:'#194139',light:'#bfe7c5',trail:'#ffcf7e',figure:'◆',posts:['Причал','Весы','Башня'],story:'Доставь груз наверх. Каждое решение открывает новый ярус башни.',shape:'M14 117H466M48 112V91H124V112M203 111V71H278V111M357 111V43H437V111M209 88H273M363 64H431M363 84H431'},
 {name:'Фабрика шансов',slug:'balls',dark:'#542953',light:'#f1c0e0',trail:'#ffd87f',figure:'●',posts:['Бункер','Сортир','Приёмник'],story:'Проведи шар через фабрику. Следующий шлюз открывается только после верного решения.',shape:'M12 53H107L96 72H23ZM37 72V111H91V72M161 57H437M161 77H437M170 112H455M180 110a7 7 0 1 1 14 0a7 7 0 1 1-14 0ZM220 110a7 7 0 1 1 14 0a7 7 0 1 1-14 0ZM260 110a7 7 0 1 1 14 0a7 7 0 1 1-14 0ZM300 110a7 7 0 1 1 14 0a7 7 0 1 1-14 0ZM340 110a7 7 0 1 1 14 0a7 7 0 1 1-14 0Z'},
 {name:'Радиоволна',slug:'graph',dark:'#0e405b',light:'#aedff8',trail:'#94edd6',figure:'⌁',posts:['Вышка','Антенна','Связь'],story:'Восстанови сигнал по графикам. Верный ответ запускает следующий передатчик.',shape:'M20 106H463M38 118V62M35 105L86 105L115 65L160 115L213 61L258 95L310 63L365 107L413 56L459 56'},
 {name:'Сборочный цех',slug:'assembly',dark:'#5d391e',light:'#ffd3a1',trail:'#ffe980',figure:'⚙',posts:['Схема','Сборка','Пуск'],story:'Запусти станок. Каждое верное решение устанавливает деталь.',shape:'M20 111H463M60 102V75H111V102M205 102V68H275V102M367 102V49H425V102M60 75L83 57L111 75M205 68L239 43L275 68M367 49L396 29L425 49'},
 {name:'Граница миров',slug:'border',dark:'#263762',light:'#b6c8fe',trail:'#ffce94',figure:'⚑',posts:['Граница','Застава','Портал'],story:'Открой ворота на числовой прямой. Каждый пропуск нужно заслужить верным ответом.',shape:'M16 105H446L430 96M446 105L430 114M40 95V115M92 95V115M144 95V115M196 95V115M248 95V115M300 95V115M352 95V115M404 95V115'},
 {name:'Шифр архива',slug:'cipher',dark:'#394226',light:'#d1e6af',trail:'#ffe492',figure:'◈',posts:['Ключ','Шифр','Архив'],story:'Открой архив. Верный ответ позволяет пройти к следующему замку.',shape:'M19 60H447V113H19ZM30 70H130V103H30ZM190 70H293V103H190ZM350 70H435V103H350ZM55 84H105M216 84H266M375 84H422'}
];
const advice = [
 '',
 'Сначала найди на схеме объекты из вопроса. Сверь условные обозначения и номера, не угадывай по расположению.',
 'Отметь начало и конец пути на схеме или в таблице. Разбей маршрут на отдельные участки и проверь, что считаешь именно то, о чём спрашивают.',
 'Сверь масштаб и единицы. Если нужна площадь, сначала определи реальные длины сторон.',
 'Сверь данные о цене или расходе и единицы. Если меняется цена, вычисли изменение от исходного значения.',
 'Найди в общем условии нужное правило или тариф. Сравни полные значения и проверь единицы.',
 'Выполни действия по порядку. Перед сложением дробей приведи их к общему знаменателю; в конце проверь знак.',
 'Сначала найди цену одного деления и положение нуля. Сравни числа или интервалы на одной шкале.',
 'Посмотри, с чем имеешь дело: степень, корень или преобразование выражения. Сначала примени нужное свойство в скобках и только потом упрощай остальное.',
 'Упрости обе части уравнения, проверь ограничения и подставь найденное значение в исходное равенство.',
 'Сначала выпиши все равновозможные исходы, затем только подходящие. Если исходы неравновозможны, не дели просто их количество.',
 'Проверь знак и направление графика; возьми точку с читаемыми координатами и подставь их в формулу.',
 'Подпиши величины и единицы. Вырази именно ту величину, которую ищешь, прежде чем подставлять числа.',
 'Найди граничные точки. Проверь знак на интервале и отдельно выясни, входят ли точки в ответ. При делении на отрицательное меняется знак неравенства.',
 'Определи, какая это прогрессия. Сверь первый член и число переходов от него; не путай номер члена с количеством членов в сумме.'
];
const id = value => typeof value==='string'&&value.length<=96&&/^[\w.-]+$/.test(value);
const bounded = (x,lo,hi) => Number.isInteger(x)&&x>=lo&&x<=hi;
const draftOK = value => typeof value==='string'&&value.length<=36&&(
 /^[\d.,+−/ \-_]*$/.test(value)||
 value.includes('|')&&value.split('|').every(t=>/^(?:_|[1-9]|1[0-2])$/.test(t))
);
const phase = (s) => !s.route.length?'empty':s.step>=s.route.length?'finish':'play';
function el(tag,css='',text){
 const node=document.createElement(tag);if(css)node.className=css;if(text!=null)node.textContent=String(text);return node;
}
function svg(tag,attrs){
 const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
 Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,String(v)));
 return node;
}
function same(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i]);}
function makeRoute(ordered,anchor,limit){
 const index=ordered.findIndex(t=>t.id===anchor);
 const remaining=index<0?ordered:ordered.slice(index).concat(ordered.slice(0,index));
 return remaining.slice(0,limit).map(t=>t.id);
}
function getAdvice(exam,task){
 const t=String(task.statement??'').toLowerCase();
 const topic=String(task.prototypeLabel??'').toLowerCase();
 if(exam<6){
  if(/маршрут/.test(topic))return exam===1?'Отметь ориентиры из общего условия на плане, потом сверь номера точек по очереди.':'Найди на схеме все точки из вопроса. Вычисляй длины только тех участков, которые входят в нужный маршрут. Проверь единицы.';
  if(/шин/.test(topic))return 'Расшифруй маркировку по общему условию. Выясни, где ширина, где отношение в процентах, а где диаметр. Приведи длины к одной единице.';
  if(/участ|кварти|печк/.test(topic))return exam===1?'Сопоставь подписи и расположение объектов на плане. Сверь условные обозначения.':'Найди на плане объект, о котором спрашивают. Сверь масштаб и единицы; реши, какая величина нужна: длина, площадь или объём.';
  if(/лист/.test(topic))return 'Сверь размеры или правило перехода между форматами. Проверь, какую величину нужно найти для формата из вопроса.';
  if(/тариф/.test(topic))return 'Найди в общем условии нужный месяц и тариф. Отдельно сверь, что включено в пакет и как считаются доплаты.';
 }
 if(exam===8){
  if(/\\frac.*\^\{|степен/.test(t))return 'У степеней одного основания при умножении показатели складываются, при делении вычитаются. Следи за скобками и отрицательными показателями.';
  if(/sqrt|корен/.test(t))return 'Сначала сверь область допустимых значений. Извлечение квадратного корня даёт неотрицательное число.';
 }
 if(exam===13&&task.matchLabels?.length)return 'Разбери каждое неравенство отдельно. Сопоставь направление луча и тип граничной точки с каждым рисунком.';
 if(exam===12&&/\b[°]|температур|градус/.test(t))return 'Сверь, в какой шкале дана и в какой нужна температура. Подставляй число только на место нужного символа.';
 return advice[exam];
}

const css = `.oge-guide dialog.oge-activity[data-kind=mission]{
 width:100vw;max-width:none;height:100dvh;max-height:none;overflow:hidden;border-radius:0;margin:0;padding:0;
}
.oge-activity[data-kind=mission] .oge-activity-host{width:100%;height:100%;min-height:0}
.aa-mission{
 --aa-gap:clamp(7px,1.1vmin,16px);--aa-ink:#172e40;
 height:100%;width:100%;overflow:hidden;isolation:isolate;
 color:#fef9eb;background:var(--aa-night);
 background-image:radial-gradient(circle at 85% -25%,color-mix(in srgb,var(--aa-light) 27%,transparent),transparent 65%);
 display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:var(--aa-gap);
 padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));
 font:600 clamp(17px,2.4vmin,24px)/1.3 system-ui,sans-serif;
}
.aa-mission,.aa-mission *{box-sizing:border-box}
.aa-mission p,.aa-mission h2,.aa-mission h3{margin:0}
.aa-mission :is(.aa-head,.aa-journey,.aa-bank){width:min(100%,1300px);min-width:0;margin-inline:auto}
.aa-mission .aa-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-inline:5px}
.aa-mission .aa-brand{min-width:0}
.aa-mission .aa-overline{font-size:clamp(12px,1.8vmin,16px);font-weight:780;letter-spacing:.1em;color:var(--aa-signal);text-transform:uppercase}
.aa-mission .aa-head h2{color:#fffcf0;font:800 clamp(25px,4.7vmin,45px)/1.05 Georgia,serif;letter-spacing:-.02em}
.aa-mission :is(button[data-aa],input[data-aa]){
 color:var(--aa-ink);font:700 clamp(16px,2.4vmin,22px)/1.1 system-ui,sans-serif;
 min-height:44px;min-width:44px;max-width:100%;
 padding:7px 13px;border:2px solid #aeb9bd;border-radius:14px;background:white;
}
.aa-mission button[data-aa]{cursor:pointer}
.aa-mission button[data-aa]:enabled:hover{border-color:var(--aa-night);box-shadow:0 2px 0 var(--aa-night)}
.aa-mission :is(button,input,summary,.aa-task):focus-visible{outline:3px solid #a77616;outline-offset:3px;box-shadow:0 0 0 6px #fff4d2}
.aa-mission .aa-head .aa-close{border-radius:50%;font-size:30px;line-height:1;width:46px;padding:0;background:#ffffff0b;border-color:#fff8;color:#fff}
.aa-mission .aa-journey{
 display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) auto;gap:0 10px;align-items:center;
 color:#f5fbff;border:1px solid #ffffff50;border-radius:17px;padding:6px clamp(8px,1.2vw,15px);
 background:#09182630;
}
.aa-mission .aa-story{grid-column:1/-1;color:var(--aa-light);font-size:clamp(13px,1.9vmin,18px);font-weight:650}
.aa-mission .aa-route{grid-column:1/-1;width:100%;height:clamp(78px,11vmin,128px);overflow:visible}
.aa-mission .aa-base-line{fill:none;stroke:#e9f4fba3;stroke-width:3;stroke-dasharray:6 6;stroke-linecap:round;stroke-linejoin:round;}
.aa-mission .aa-passed-line{fill:none;stroke:var(--aa-signal);stroke-width:5;stroke-linecap:round;stroke-linejoin:round;}
.aa-mission .aa-station{stroke:var(--aa-light);stroke-width:2.5;fill:var(--aa-night);}
.aa-mission .aa-stop[data-next] .aa-station{stroke:var(--aa-signal);stroke-width:4;}
.aa-mission .aa-stop[data-passed=true] .aa-station{fill:var(--aa-signal);stroke:var(--aa-night)}
.aa-mission .aa-station-label{font:800 15px/1 system-ui,sans-serif;paint-order:stroke;stroke-width:3px;stroke:var(--aa-night);fill:#fff6e8}
.aa-mission .aa-token-glyph{font:850 23px/1 system-ui,sans-serif;fill:var(--aa-night);}
.aa-mission .aa-stage-label{grid-column:1/-2;font-size:clamp(13px,2vmin,19px);font-weight:780}
.aa-mission button.aa-hint-btn{background:transparent;color:#fff5e0;border-color:#ffffff77;font-size:clamp(14px,1.8vmin,17px)}
.aa-mission .aa-bank{
 color:var(--aa-ink);border-radius:clamp(13px,2.1vmin,22px);background:#fffaf0;
 box-shadow:inset 0 0 0 1px #fff3,0 6px 0 #0f182833;position:relative;
 display:grid;grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden;
}
.aa-mission .aa-source{
 padding:5px 13px;font-size:clamp(13px,2vmin,18px);color:#583324;font-weight:650;background:#ffe4bf;
}
.aa-mission .aa-task-stage{
 position:relative;grid-row:2;display:grid;grid-template-rows:minmax(0,1fr);min-height:0;min-width:0;
}
.aa-mission .aa-bank .aa-task{
 position:relative;min-height:0;min-width:0;max-height:none;
 padding:clamp(9px,1.5vmin,20px);overflow:auto;overscroll-behavior:contain;
}
.aa-mission .aa-controls{
 grid-row:3;position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(auto,47%);gap:8px;
 align-items:center;padding:clamp(5px,1vmin,15px);border-top:1px solid #d5d9d4;background:#f1eee1;
}
.aa-mission .aa-status{font-size:clamp(14px,2.25vmin,22px);font-weight:650;line-height:1.28;max-height:17dvh;overflow:auto;overscroll-behavior:contain}
.aa-mission .aa-status[data-tone=bad],.aa-mission .aa-status[data-tone=format]{color:#862c39;}
.aa-mission .aa-status[data-tone=good]{color:#075439;}
.aa-mission .aa-answer-form{min-width:0;display:grid;grid-template-columns:minmax(76px,1fr) auto;gap:7px}
.aa-mission input[data-aa]{width:100%;max-width:none;font-weight:680}
.aa-mission button[data-aa=submit],.aa-mission button[data-aa=retry]{
 color:#fbfbfb;background:var(--aa-night);border-color:var(--aa-night);
}
.aa-mission [hidden],.aa-mission:not([data-mode=play]) .aa-controls{display:none!important}
.aa-mission:not([data-mode=play]) .aa-task{
 display:grid;align-content:center;justify-items:center;text-align:center;gap:10px;padding:16px;
}
.aa-mission:not([data-mode=play]) .aa-task h3{
 color:var(--aa-night);font:800 clamp(26px,5vmin,54px)/1.1 Georgia,serif;letter-spacing:-.03em;
}
.aa-mission:not([data-mode=play]) .aa-task p{max-width:44ch}
.aa-mission .aa-badge{
 display:grid;place-items:center;aspect-ratio:1;width:clamp(62px,13vmin,108px);border-radius:100%;
 color:var(--aa-night);background:var(--aa-signal);font-size:clamp(37px,7.5vmin,58px);font-weight:900;line-height:1;
}
.aa-mission .aa-ending{display:flex;justify-content:center;gap:8px;flex-wrap:wrap}
@media(min-width:730px) and (min-height:540px){
 .aa-mission .aa-journey{grid-template-columns:minmax(12em,.95fr) minmax(0,2fr) minmax(8em,.8fr);justify-items:center}
 .aa-mission .aa-story{grid-column:1;align-self:start;margin-top:8px;grid-row:1}
 .aa-mission .aa-route{grid-column:2;grid-row:span 2;height:clamp(103px,15vmin,165px)}
 .aa-mission .aa-stage-label{grid-column:1;grid-row:2;justify-self:start}
 .aa-mission .aa-hint-btn{grid-column:3;grid-row:1/span 2}
}
@media(max-width:540px){
 .aa-mission .aa-journey{padding-block:3px 6px;grid-template-columns:1fr auto;}
 .aa-mission .aa-route{height:clamp(74px,18vw,109px)}
 .aa-mission .aa-stage-label{grid-column:1;font-size:13px;font-weight:700}
 .aa-mission .aa-controls{grid-template-columns:1fr;gap:4px;}
 .aa-mission .aa-status{max-height:15dvh;padding-inline:3px;}
 .aa-mission .aa-status:not([data-tone=bad],[data-tone=hint],[data-tone=format]){min-height:19px}
}
@media(orientation:landscape) and (max-height:536px){
 .aa-mission{grid-template-columns:minmax(215px,33vw) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);}
 .aa-mission .aa-head{grid-column:1;grid-row:1}
 .aa-mission .aa-head h2{font-size:22px}
 .aa-mission .aa-journey{grid-column:1;grid-row:2;align-content:start;row-gap:7px;overflow:auto}
 .aa-mission .aa-bank{grid-column:2;grid-row:1/span 2}
 .aa-mission .aa-controls{grid-template-columns:1fr}
 .aa-mission .aa-route{height:clamp(73px,15vw,126px)}
 .aa-mission .aa-stage-label,.aa-mission .aa-hint-btn{grid-column:1/-1}
 .aa-mission .aa-hint-btn{justify-self:start}
}
@media(prefers-reduced-motion:no-preference){
 .aa-mission .aa-token{transition:transform .65s cubic-bezier(.15,.64,.27,1),filter .24s;}
 .aa-mission .aa-stop[data-next] .aa-station{animation:aa-ready 1s ease-in-out 2}
 .aa-mission[data-mode=finish] .aa-badge{animation:aa-stamp .4s ease-out both}
 @keyframes aa-ready{50%{stroke-width:7;}}
 @keyframes aa-stamp{from{transform:scale(.7) rotate(-17deg);opacity:.2}}
}
`;

export function createFoundationMission({
 exam,host,current,tasks=[],renderQuestion,validAnswer,correctAnswer,onSync,onCorrect,onClose,cue,mountInk
}){
 exam=Number(exam);
 if(!themes[exam])throw new RangeError('Тема вне диапазона 1–14');
 const t=themes[exam],anchor=current?.id,limit=exam===2?4:3;
 const bank=[...new Map(tasks.filter(task=>id(task.id)&&current?.prototypeId&&
  task.prototypeId===current.prototypeId&&!task.ungraded&&task.answers?.length).map(task=>[task.id,task])).values()];
 const byId=new Map(bank.map(task=>[task.id,task]));
 const route=makeRoute(bank,anchor,limit),n=route.length;
 const routeLabel=n===1?'1 задача':n>1?n+' задачи':'Нет маршрута';
 const first=byId.has(anchor);
 const root=el('section','aa-mission'),sheet=el('style','',css);
 root.dataset.arcade=t.slug;root.dataset.mission='';root.dataset.exam=String(exam);
 root.dataset.length=String(n);
 root.setAttribute('aria-label','ОГЭ №'+exam+' · '+t.name);
 [['night',t.dark],['light',t.light],['signal',t.trail]].forEach(([k,v])=>root.style.setProperty('--aa-'+k,v));
 const button=(parent,action,text,classes='')=>{
  const b=el('button',classes,text);b.type='button';b.dataset.aa=action;parent.append(b);return b;
 };
 const bar=el('header','aa-head'),brand=el('div','aa-brand');
 const headline=el('h2','',t.name);
 brand.append(el('div','aa-overline','ОГЭ №'+exam+' · '+routeLabel),headline);
 bar.append(brand);
 button(bar,'close','×','aa-close').setAttribute('aria-label','Закрыть игру');
 const journey=el('section','aa-journey');
 const status=el('div','aa-status');
 status.setAttribute('role','status');
 const description=el('p','aa-story',t.story);
 journey.append(description);
 const diagram=svg('svg',{viewBox:'0 0 480 126',class:'aa-route','aria-hidden':'true'});
 const background=svg('path',{d:t.shape,fill:'none',stroke:t.light,'stroke-width':t.slug==='tile'?1:2.5,opacity:.32,'stroke-linecap':'round','stroke-linejoin':'round'});
 const elevators=[[],[64,72,49,77],[73,50,59,46,74],[72,75,56,47],[71,82,63,51],[69,83,60,47],[68,76,53,64],[77,51,75,46],[67,65,56,52],[85,70,53,39],[50,68,54,71],[70,55,78,50],[73,70,45,65],[74,74,74,74],[71,62,81,62]][exam];
 const points=Array.from({length:n+1},(_,i)=>[n?39+402*i/n:39,elevators[i]??62]);
 const path=xy=>xy.map(([x,y],i)=>(i?'L':'M')+x+' '+y).join(' ');
 if(n)diagram.append(background,svg('path',{d:path(points),class:'aa-base-line'}));
 const progress=svg('path',{d:'',class:'aa-passed-line'});
 diagram.append(progress);
 const stops=[];
 if(n)points.forEach(([x,y],i)=>{
  const stop=svg('g',{class:'aa-stop',transform:'translate('+x+' '+y+')','data-station':i});
  stop.append(svg('circle',{r:i===n?11:8,class:'aa-station'}));
  const tag=svg('text',{x:0,y:34,'text-anchor':'middle',class:'aa-station-label'});
  tag.textContent=i===0?'Старт':i===n?t.posts.at(-1):t.posts[i-1];
  stop.append(tag);diagram.append(stop);stops.push(stop);
 });
 const token=svg('g',{class:'aa-token','aria-hidden':'true'});
 const marker=exam===2?svg('path',{d:'M-16 -27H5Q14 -27 17 -16L18 -9H-17V-24Q-17 -27 -16 -27Z M13 -17H4V-23H9Z',fill:t.trail,'fill-rule':'evenodd',stroke:t.dark,'stroke-width':'1.4'}):
  svg('path',{d:'M-15 -27Q-15 -30 -12 -30H12Q15 -30 15 -27V-9Q15 -6 12 -6H4L0 -1L-4 -6H-12Q-15 -6 -15 -9Z',fill:t.trail,stroke:t.dark,'stroke-width':'1.3'});
 token.append(marker);
 if(exam===2){
  [-10,11].forEach(cx=>token.append(svg('circle',{cx,cy:-8,r:4,fill:t.trail,stroke:t.dark,'stroke-width':'1.6'})));
  token.append(svg('path',{d:'M-11 -24H0V-16H-11Z',fill:t.dark}),svg('path',{d:'M17 -13L26 -10',fill:'none',stroke:t.trail,'stroke-width':'2.2'}));
 }else{
  const symbol=svg('text',{x:0,y:-11,'text-anchor':'middle',class:'aa-token-glyph'});
  symbol.textContent=t.figure;token.append(symbol);
 }
 if(n){diagram.append(token);journey.append(diagram);}
 const stats=el('div','aa-stage-label');
 journey.append(stats);
 const hintToggle=button(journey,'hint','Подсказка','aa-hint-btn');
 hintToggle.setAttribute('aria-expanded','false');
 const fieldset=el('div','aa-bank aa-blitz');
 const area=el('div','aa-task'),areaStage=el('div','aa-task-stage');
 areaStage.append(area);
 area.setAttribute('aria-label','Условие и материалы задания');
 area.setAttribute('role','region');area.tabIndex=0;
 const source=el('p','aa-source');
 source.hidden=first||!n;
 if(!source.hidden)source.textContent='Текущая карточка без автопроверки. Маршрут начинается с проверенного задания того же прототипа.';
 const footer=el('footer','aa-controls aa-foot');
 const action=el('form','aa-answer-form');
 const input=el('input');input.dataset.aa='answer';input.autocomplete='off';input.maxLength=36;
 input.setAttribute('aria-label','Ответ на задание');input.placeholder='Ответ';
 action.append(input);
 button(action,'submit','Проверить').type='submit';
 footer.append(status,action);
 const ending=el('div','aa-ending');
 button(ending,'retry','Пройти снова');button(ending,'close','К заданию');
 fieldset.append(source,areaStage,footer);
 root.append(bar,journey,fieldset);
 host.replaceChildren(sheet,root);
 const initial={v:1,exam,anchor:anchor??null,route,step:0,draft:'',notice:'',context:false};
 let s={...initial},disposed=false,lastTask,ink,hadFocus=false;
 const readSnapshot=raw=>{
  if(!raw||raw.v!==1||raw.exam!==exam||raw.anchor!==initial.anchor||!Array.isArray(raw.route)||!same(raw.route,route)||
   !bounded(raw.step,0,n)||!draftOK(raw.draft)||typeof raw.context!=='boolean'||!['','bad','good','hint','format'].includes(raw.notice)||
   (raw.step>=n&&(raw.draft||raw.context)))return null;
  return {...initial,step:raw.step,draft:raw.draft,notice:raw.notice,context:raw.context};
 };
 const getSync=()=>({...s,route:s.route.slice()});
 const push=()=>{if(!disposed)onSync?.(getSync());};
 const focus=el=>el?.focus({preventScroll:true});
 const stopInk=()=>{ink?.destroy?.();ink=null;};
 const refreshDraft=()=>{
  if(input.value!==s.draft)input.value=s.draft;
  input.dispatchEvent(new CustomEvent('oge-draft-refresh',{bubbles:true}));
 };
 function render(){
  const mode=phase(s),currentTask=byId.get(route[s.step]);
  root.dataset.mode=mode;root.dataset.step=String(s.step);
  diagram.dataset.position=String(s.step);token.dataset.position=String(s.step);
  journey.dataset.advanced=String(s.step>0);journey.dataset.complete=String(mode==='finish');
  const [x,y]=points[s.step];
  token.style.transform='translate('+x+'px,'+y+'px)';
  progress.setAttribute('d',s.step?path(points.slice(0,s.step+1)):'');
  stops.forEach((station,i)=>{
   station.dataset.passed=String(i<=s.step);
   station.toggleAttribute('data-next',i===s.step+1);
  });
  const next=stops[s.step+1]?.querySelector('text')?.textContent;
  stats.textContent=mode==='play'?'Следующая остановка: '+next+' · '+s.step+' из '+n:
   mode==='finish'?'Финиш · '+n+' из '+n:'Маршрут недоступен';
  action.hidden=mode!=='play';hintToggle.hidden=mode!=='play';
  hintToggle.setAttribute('aria-expanded',String(s.notice==='hint'));
  fieldset.dataset.contextOpen=String(s.context);
  status.dataset.tone=s.notice;
  status.textContent=currentTask?{
   bad:'Пока не сходится. '+getAdvice(exam,currentTask),
   format:'Введи ответ или выбери все варианты.',
   hint:getAdvice(exam,currentTask),
   good:'Верно! Путь открыт.',
   '':'Реши задачу, чтобы проехать дальше.'
  }[s.notice]:'';
  if(mode==='play'&&lastTask!==currentTask){
   stopInk();lastTask=currentTask;
   ending.remove();
   area.replaceChildren();area.dataset.missionId=currentTask.id;
   renderQuestion(area,currentTask);
   area.scrollTop=0;area.scrollLeft=0;
   ink=mountInk?.({root,stage:areaStage,main:area,article:area.querySelector('.oge-fuel-question')||area,
    figure:area.querySelector('figure')||area,footer,getPage:()=>currentTask.id});
  }else if(mode!=='play'&&area.dataset.missionId!==mode){
   stopInk();lastTask=null;area.replaceChildren();area.dataset.missionId=mode;
   area.append(el('span','aa-badge',mode==='finish'?'✓':'!'),
    el('h3','',mode==='finish'?'Маршрут пройден!':'Эта карточка для разбора'),
    el('p','',mode==='finish'?'Ты решил все задачи этого маршрута. Результат игры не записывается в журнал.':
     'В банке нет проверяемых задач этого прототипа. Вернись к условию и разбери его с преподавателем.'));
   ending.querySelector('[data-aa=retry]').hidden=mode!=='finish';area.append(ending);
   area.scrollTop=0;
  }
  const details=area.querySelector('details.of-bank-context');
  if(details&&details.open!==s.context)details.open=s.context;
  refreshDraft();
 }
 root.addEventListener('click',e=>{
  if(disposed)return;
  const control=e.target.closest?.('[data-aa=close],[data-aa=hint],[data-aa=retry]');
  if(!control||!root.contains(control))return;
  const a=control.dataset.aa;
  if(a==='close'){onClose?.();return;}
  if(a==='hint'&&phase(s)==='play'){s.notice=s.notice==='hint'?'':'hint';render();push();return;}
  if(a==='retry'&&phase(s)==='finish'){
   s={...initial};render();push();cue?.('turn');focus(area);
  }
 });
 root.addEventListener('oge-mission-context',e=>{
  if(disposed||phase(s)!=='play'||!area.contains(e.target)||typeof e.detail?.open!=='boolean'||s.context===e.detail.open)return;
  s.context=e.detail.open;fieldset.dataset.contextOpen=String(s.context);push();
 });
 input.addEventListener('input',()=>{
  if(disposed||phase(s)!=='play')return;
  if(!draftOK(input.value)){refreshDraft();return;}
  if(s.draft===input.value)return;
  s.draft=input.value;push();
 });
 action.addEventListener('submit',e=>{
  e.preventDefault();
  if(disposed||phase(s)!=='play')return;
  const task=byId.get(route[s.step]),value=input.value;
  if(!draftOK(value)||!validAnswer(value,task)){
   s.notice='format';render();push();focus(input);return;
  }
  if(!correctAnswer(task,value)){
   s.notice='bad';render();push();cue?.('bad');focus(input);return;
  }
  s.step++;s.draft='';s.notice='good';s.context=false;render();push();cue?.('good');onCorrect?.();
  focus(phase(s)==='finish'?ending.querySelector('[data-aa=retry]'):area);
 });
 render();
 return {
  getSync,
  applySync(raw){
   if(disposed)return false;
   const next=readSnapshot(raw);
   if(!next)return false;
   if(s.step===next.step&&s.notice===next.notice&&s.draft===next.draft&&s.context===next.context)return true;
   const changed=next.step!==s.step;
   hadFocus=area.contains(document.activeElement)||document.activeElement===input;
   s=next;render();
   if(changed&&hadFocus)focus(area);
   return true;
  },
  destroy(){
   disposed=true;
   stopInk();root.remove();sheet.remove();
  }
 };
}
