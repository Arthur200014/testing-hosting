// Formulas checked against the reference spread in FIPI's OGE Mathematics
// 2026 demo (printed pages 3–6). This is an independently typeset summary.
const geometry = [
  ['Углы и средние линии', [
    ['Сумма внутренних углов выпуклого многоугольника', '$180^\\circ(n-2)$'],
    ['Средняя линия треугольника', '$m=a/2$; параллельна третьей стороне $a$.'],
    ['Средняя линия трапеции', '$m=(a+b)/2$; параллельна основаниям $a$ и $b$.']
  ]],
  ['Произвольный треугольник', [
    ['Теорема синусов', '$\\frac{a}{\\sin A}=\\frac{b}{\\sin B}=\\frac{c}{\\sin C}=2R$'],
    ['Теорема косинусов', '$c^2=a^2+b^2-2ab\\cos C$']
  ], 'Стороны $a$, $b$, $c$ лежат напротив углов $A$, $B$, $C$; $R$ — радиус описанной окружности.'],
  ['Прямоугольный треугольник', [
    ['Теорема Пифагора', '$a^2+b^2=c^2$'],
    ['Синус, косинус и тангенс', '$\\sin\\alpha=a/c$, $\\cos\\alpha=b/c$, $\\tg\\alpha=a/b$'],
    ['Основное тригонометрическое тождество', '$\\sin^{2}\\alpha+\\cos^{2}\\alpha=1$']
  ], '$a$ — катет напротив $\\alpha$, $b$ — прилежащий катет, $c$ — гипотенуза.'],
  ['Равносторонний треугольник со стороной a', [
    ['Радиус описанной окружности', '$R=\\frac{a\\sqrt{3}}{3}$'],
    ['Радиус вписанной окружности', '$r=\\frac{a\\sqrt{3}}{6}$'],
    ['Высота и площадь', '$h=\\frac{a\\sqrt{3}}{2}$, $S=\\frac{a^{2}\\sqrt{3}}{4}$']
  ]],
  ['Площади', [
    ['Параллелограмм', '$S=ah_a=ab\\sin\\gamma$'],
    ['Треугольник', '$S=ah_a/2=ab\\sin\\gamma/2$'],
    ['Трапеция', '$S=\\frac{a+b}{2}h$'],
    ['Ромб', '$S=d_1d_2/2$']
  ], '$h_a$ — высота к стороне $a$; $\\gamma$ — угол между $a$ и $b$; $d_1$, $d_2$ — диагонали. В трапеции $a$, $b$ — основания.'],
  ['Окружность и круг', [
    ['Длина окружности', '$C=2\\pi r$'],
    ['Площадь круга', '$S=\\pi r^2$']
  ]]
];
const algebra = [
  ['Квадратное уравнение и парабола', [
    ['Дискриминант', '$D=b^2-4ac$'],
    ['Корни, если D ≥ 0', '$x=\\frac{-b\\pm\\sqrt{D}}{2a}$'],
    ['Два корня', '$ax^2+bx+c=a(x-x_1)(x-x_2)$'],
    ['Один корень', '$ax^2+bx+c=a(x-x_0)^2$'],
    ['Абсцисса вершины параболы', '$x_0=-\\frac{b}{2a}$']
  ], '$a\\ne 0$. При $D<0$ действительных корней нет.'],
  ['Сокращённое умножение', [
    ['Квадрат суммы', '$(a+b)^2=a^2+2ab+b^2$'],
    ['Квадрат разности', '$(a-b)^2=a^2-2ab+b^2$'],
    ['Разность квадратов', '$a^2-b^2=(a-b)(a+b)$']
  ]],
  ['Арифметическая прогрессия', [
    ['Член с номером n', '$a_n=a_1+d(n-1)$'],
    ['Сумма первых n членов', '$S_n=\\frac{(a_1+a_n)n}{2}$']
  ], '$d$ — разность прогрессии.'],
  ['Геометрическая прогрессия', [
    ['Член с номером n', '$b_n=b_1q^{n-1}$'],
    ['Сумма первых n членов', '$S_n=\\frac{b_1(q^n-1)}{q-1}$, если $q\\ne1$.'],
    ['Сумма при q = 1', '$S_n=nb_1$']
  ], '$q$ — знаменатель прогрессии.'],
  ['Арифметические квадратные корни', [
    ['Корень из произведения', '$\\sqrt{ab}=\\sqrt{a}\\sqrt{b}$, если $a\\ge0$, $b\\ge0$.'],
    ['Корень из частного', '$\\sqrt{\\frac{a}{b}}=\\frac{\\sqrt{a}}{\\sqrt{b}}$, если $a\\ge0$, $b>0$.']
  ]],
  ['Степени при положительных a и b', [
    ['Отрицательный показатель', '$a^{-n}=\\frac{1}{a^n}$'],
    ['Произведение и частное степеней', '$a^na^m=a^{n+m}$, $\\frac{a^n}{a^m}=a^{n-m}$'],
    ['Степень степени', '$(a^n)^m=a^{nm}$'],
    ['Степень произведения и частного', '$(ab)^n=a^nb^n$, $(\\frac{a}{b})^n=\\frac{a^n}{b^n}$']
  ]]
];
const half = '$\\frac{1}{2}$', r2 = '$\\frac{\\sqrt{2}}{2}$', r3 = '$\\frac{\\sqrt{3}}{2}$';
const trig = [
  ['0°', '0', '1', '0'],
  ['30°', half, r3, '$\\frac{\\sqrt{3}}{3}$'],
  ['45°', r2, r2, '1'],
  ['60°', r3, half, '$\\sqrt{3}$'],
  ['90°', '1', '0', '—'],
  ['180°', '0', '−1', '0'],
  ['270°', '−1', '0', '—'],
  ['360°', '0', '1', '0']
];
const panels = [['geometry','Геометрия'],['algebra','Алгебра'],['trig','Тригонометрия'],['squares','Квадраты']];
function node(tag,text,className){
  const element=document.createElement(tag);
  if(text!=null)element.textContent=text;
  if(className)element.className=className;
  return element;
}
function formulaBlocks(source,renderMath){
  const list=node('div',null,'or-ref-formulas');
  for(const [title,entries,note] of source){
    const block=node('section',null,'or-ref-block');
    block.append(node('h3',title));
    if(note){
      const help=node('p',null,'or-ref-note');
      renderMath(help,note);
      block.append(help);
    }
    const rules=node('dl');
    for(const [label,value] of entries){
      const row=node('div'), content=node('dd');
      renderMath(content,value);
      row.append(node('dt',label),content);
      rules.append(row);
    }
    block.append(rules);
    list.append(block);
  }
  return list;
}
function trigTable(renderMath){
  const block=node('div',null,'or-ref-table');
  const table=node('table'), columns=node('tr');
  table.append(node('caption','Таблица значений'),node('thead'),node('tbody'));
  for(const label of ['Угол','sin α','cos α','tg α']){
    const th=node('th',label);th.scope='col';columns.append(th);
  }
  table.tHead.append(columns);
  for(const [angle,...values] of trig){
    const row=node('tr'), th=node('th',angle);
    th.scope='row';row.append(th);
    for(const value of values){
      const td=node('td');
      renderMath(td,value);
      row.append(td);
    }
    table.tBodies[0].append(row);
  }
  block.append(table,node('p','— означает, что тангенс не определён.','or-ref-note'));
  return block;
}
function squareTable(changed){
  const block=node('div',null,'or-ref-squares');
  const label=node('label','Десятки'),select=node('select'),
        squares=node('dl',null,'or-ref-square-grid');
  function fill(){
    const ten=10*Number(select.value);
    squares.replaceChildren(...Array.from({length:10},(_,i)=>{
      const item=node('div'), n=ten+i;
      item.append(node('dt',n+'²'),node('dd',String(n*n)));
      return item;
    }));
  }
  for(let n=1;n<10;n++){
    const option=node('option',n*10+'–'+(n*10+9));option.value=String(n);
    select.append(option);
  }
  select.id='oge-ref-tens';label.htmlFor=select.id;
  const choice=node('div',null,'or-ref-square-choice');
  choice.append(label,select);
  select.onchange=()=>{fill();changed();};
  squares.setAttribute('aria-live','polite');
  const heading=node('div',null,'or-ref-square-head');
  heading.append(node('h3','Квадраты двузначных чисел'),choice);
  block.append(heading,squares);
  fill();
  return {block,getTens:()=>Number(select.value),setTens(tens){
    if(Number(select.value)===tens)return;
    select.value=String(tens);
    fill();
  }};
}

/** A read-only native modal. The caller manages the modal and returns focus. */
export function createGeometryReference({host,renderMath,onClose,onSync}){
  const content=node('section',null,'or-ref'), header=node('header',null,'or-ref-head');
  const label=node('h2','Справочные материалы'),close=node('button','×');
  close.type='button';
  close.setAttribute('aria-label','Закрыть справку');
  close.dataset.reference='close';
  close.onclick=onClose;
  header.append(label,close);
  const tabs=node('div',null,'or-ref-tabs');
  tabs.setAttribute('role','tablist');
  tabs.setAttribute('aria-label','Разделы справки');
  const appendix=node('footer','По демоверсии ФИПИ ОГЭ 2026, математика · с. 3–6','or-ref-source');
  const buttons=[], bodies=[];
  let index=-1, disposed=false;
  const getSync=()=>({tab:panels[index][0],tens:squares.getTens()});
  const emit=()=>{if(!disposed)onSync?.(getSync());};
  const squares=squareTable(emit);
  function pick(i,local){
    if(disposed)return;
    const changed=index!==i;
    index=i;
    if(changed)buttons.forEach((tab,k)=>{
      tab.setAttribute('aria-selected',String(k===i));
      tab.tabIndex=k===i?0:-1;
      bodies[k].hidden=k!==i;
    });
    if(local){
      buttons[i].focus({preventScroll:true});
      if(changed)emit();
    }
  }
  for(const [i,[key,text]] of panels.entries()){
    const button=node('button',text);
    button.id='oge-ref-tab-'+key;
    button.type='button';
    button.dataset.reference=key;
    button.setAttribute('role','tab');
    button.setAttribute('aria-controls','oge-ref-panel-'+key);
    button.onclick=()=>pick(i,true);
    const panel=node('div',null,'or-ref-content');
    panel.role='tabpanel';
    panel.id='oge-ref-panel-'+key;
    panel.setAttribute('aria-labelledby',button.id);
    panel.tabIndex=0;
    panel.append(key==='squares'?squares.block:key==='trig'?trigTable(renderMath):
      formulaBlocks(key==='geometry'?geometry:algebra,renderMath));
    tabs.append(button);buttons.push(button);bodies.push(panel);
  }
  tabs.onkeydown=e=>{
    const i=buttons.indexOf(e.target), last=buttons.length-1;
    if(i===-1||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const next={ArrowLeft:(i+last)%buttons.length,ArrowRight:(i+1)%buttons.length,Home:0,End:last}[e.key];
    if(next===undefined)return;
    e.preventDefault();
    pick(next,true);
  };
  content.append(header,tabs,...bodies,appendix);
  pick(0);
  host.replaceChildren(content);
  buttons[0].focus({preventScroll:true});
  return {getSync,applySync(snapshot){
    const {tab,tens}=snapshot??{};
    const target=panels.findIndex(([key])=>key===tab);
    if(disposed||target<0||!Number.isInteger(tens)||tens<1||tens>9)return false;
    squares.setTens(tens);
    pick(target,false);
    return true;
  },destroy(){
    disposed=true;
    content.remove();
  }};
}
