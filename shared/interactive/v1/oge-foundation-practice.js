import {adaptBankMission} from './oge-bank-mission-ui.js';
import {createFoundationDisplay} from './oge-foundation-display.js';
// Adapt the earlier OGE numbers to the shared lesson without putting bank
// images, exam-specific lessons or unstable input into the session payload.
const control = (tag, text, cls) => {
  const node=document.createElement(tag);
  if(text!=null)node.textContent=String(text);
  if(cls)node.className=cls;
  if(tag==='button')node.type='button';
  return node;
};
const exact=(object,key)=>typeof key==='string'&&Object.hasOwn(object??{},key)?object[key]:null;
const colorSets={
  1:['#184e42','#20634b','#f2ca65','#edf6e9'],2:['#234856','#15596e','#a6e2eb','#eaf5f8'],
  3:['#613930','#8b4937','#ffc995','#fff0e2'],4:['#443952','#614074','#dfc8ed','#f5eff8'],
  5:['#314e31','#4a6423','#f5db88','#eff6e2'],6:['#50352c','#7e492a','#ffd689','#fff3de'],
  7:['#463150','#674077','#e9c8fc','#f4eefa'],8:['#25394d','#295b77','#a6e2eb','#e9f4f4'],
  9:['#253b2d','#385f40','#f3d982','#eff3e7'],10:['#2d334c','#4d4284','#eac3ee','#f1edf9'],
  11:['#162b41','#254d6e','#a6d9fc','#ecf5fb'],12:['#624325','#80530e','#f9d888','#f9f2df'],
  13:['#283950','#3e5489','#c9dded','#eef2ff'],14:['#333e2a','#4d633b','#ead995','#f3f5e9'],
};
const defaultScenes={6:'bars',7:'numberline',8:'bars',9:'balance',10:'bars',11:'axes',13:'numberline',14:'numberline'};
const defaultFormula={
  8:['Степени и корни','Соедини запись и равное ей выражение.',
    ['$a^2a^3$','$a^5$'],['$(a^2)^3$','$a^6$'],['$\\sqrt{36}$','$6$'],['$\\sqrt{(-5)^2}$','$5$']],
  11:['Графики','Соедини правило и название графика.',
    ['$y=kx+b$','Прямая'],['$y=ax^2+bx+c$, $a≠0$','Парабола'],['$y=k/x$, $k≠0$','Гипербола'],['$y=|x|$','Два луча с общей вершиной']],
  12:['Вычисления по формулам','Соедини величину и формулу.',
    ['Время по расстоянию и скорости','$t=s/v$'],['Остаток после скидки p%','$C(1-p/100)$'],['Масса по плотности и объёму','$m=ρV$'],['Температура в °C из °F','$C=5(F-32)/9$']],
  13:['Неравенства','Соедини действие и результат.',
    ['Прибавить одно число к обеим частям','Знак неравенства сохраняется'],
    ['Умножить обе части на отрицательное','Знак неравенства меняется'],
    ['$x>2$','Точка 2 не включена'],['$x≤2$','Точка 2 включена']],
  14:['Прогрессии','Сопоставь тип последовательности и формулу.',
    ['Шаг арифметической прогрессии','$a_{n+1}-a_n=d$'],
    ['Коэффициент геометрической прогрессии','$b_{n+1}/b_n=q$'],
    ['Член арифметической прогрессии','$a_n=a_1+(n-1)d$'],
    ['Член геометрической прогрессии','$b_n=b_1q^{n-1}$']],
};
const roundOk=r=>Array.isArray(r)&&r.length>=4&&r.length<=8&&r.slice(0,2).every(t=>typeof t==='string')&&
  r.slice(2).every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(t=>typeof t==='string'))&&
  new Set(r.slice(2).map(pair=>pair[0])).size===r.length-2&&new Set(r.slice(2).map(pair=>pair[1])).size===r.length-2;
const basicLab={
  8:{question:'Чему равен $\\sqrt{(-7)^2}$?',answer:'7',options:['-7','7','49'],explain:'Квадратный корень неотрицателен: $\\sqrt{49}=7$.'},
  11:{question:'Где прямая $y=2x-3$ пересекает вертикальную ось?',answer:'-3',options:['-3','0','2'],explain:'На вертикальной оси $x=0$, значит $y=-3$.'},
  12:{question:'Плотность равна 3, объём 5. Чему равна масса $m=ρV$?',answer:'15',options:['8','15','5/3'],explain:'В формулу подставляем $3\\cdot5=15$.'},
  13:{question:'Реши $-2x>6$. Какое условие равносильно исходному?',answer:'$x<-3$',options:['$x<-3$','$x>-3$','$x<3$'],explain:'При делении на отрицательное число знак неравенства меняется.'},
  14:{question:'Арифметическая прогрессия начинается с 4, разность равна 3. Найди пятый член.',answer:'16',options:['15','16','19'],explain:'От первого до пятого члена четыре шага: $4+4\\cdot3=16$.'},
};
export function foundationProfile(config) {
  const custom=config.learning??{};
  const themeKey=typeof custom.world==='number'&&custom.world>=15&&custom.world<=19?custom.world:null;
  const theory=(custom.theory??[]).map((page,i)=>{
    const defaultScene=defaultScenes[config.exam]??'steps';
    if(Array.isArray(page))return [page[0]??'',page[1],page[2],page[3],page[4],page[5]||defaultScene];
    return [page.range??'',page.title,page.text,page.formula??'',page.tip??'',page.scene||defaultScene];
  }).filter(page=>typeof page[1]==='string'&&typeof page[2]==='string');
  const authored=custom.formulas??custom.formulaRounds;
  const rounds=Array.isArray(authored)?authored.filter(roundOk):[];
  return {
    theory,formulas:rounds.length?rounds:defaultFormula[config.exam]?[defaultFormula[config.exam]]:undefined,
    lab:custom.lab??basicLab[config.exam],world:themeKey??15+(config.exam-1)%5,
    questTitle:custom.questTitle??config.title,
  };
}

export function prepareFoundation(config,{rich,diagram}) {
  const colors=colorSets[config.exam];
  if(colors)for(const [i,key] of ['--horizon','--action','--accent','--pad'].entries())
    document.body.style.setProperty(key,colors[i]);
  document.body.dataset.foundationExam=String(config.exam);
  const css=control('style',`
    .oge-guide .of-materials { display:grid; gap:9px; margin-block:8px; min-width:0 }
    .oge-guide .of-materials :is(button,summary) { justify-self:start; max-inline-size:100%; min-height:44px }
    .oge-guide .of-materials a { color:var(--action); text-underline-offset:.2em }
    .oge-guide .of-materials .of-text { white-space:pre-line; overflow-wrap:anywhere; font-size:clamp(14px,2cqmin,18px) }
    .oge-guide .of-materials .of-image,.oge-guide .of-materials svg { display:block; max-width:100%; margin-inline:auto; height:auto }
    .oge-guide .of-materials img { object-fit:contain; object-position:top; border-radius:8px; background:white }
    .oge-guide .of-inline { grid-column:1/-1; }
    .oge-guide .of-inline img { max-height:min(65vh,680px) }
    .oge-guide .of-thumbnail { max-height:142px; width:100%; object-fit:contain; object-position:center }
    .oge-guide .of-context-tag { margin-right:4px; background:var(--pad); color:var(--ink); font-size:14px; }
    .oge-guide .of-scroll { overflow:auto; max-width:100%; max-height:min(70vh,600px); }
    .oge-guide .of-related { display:flex; flex-wrap:wrap; gap:9px; align-items:center; }
    .oge-guide .of-related a { padding:8px; min-height:44px; display:inline-flex; align-items:center; }
    .oge-guide .of-lab .of-exercise { min-height:0; overflow:auto; overscroll-behavior:contain; }
    .oge-guide #ogeDialog[open]:has(.of-original-modal) {
      width:min(94vw,1020px); max-width:calc(100vw - 24px);
      max-height:min(90dvh,900px); display:grid; grid-template-rows:auto minmax(0,1fr);
    }
    .oge-guide #ogeDialog:has(.of-original-modal) #ogeDialogBody {
      min-height:0; padding-block-end:9px;
    }
    .oge-guide .of-original-modal { min-height:0; display:grid; gap:7px; }
    .oge-guide .of-source-tools { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
    .oge-guide .of-source-tools button { padding:6px 11px; }
    .oge-guide .of-source-scale { margin-inline-start:auto; font-variant-numeric:tabular-nums; }
    .oge-guide .of-source-viewport {
      background:#fff; min-height:0; max-height:min(62dvh,665px); max-width:100%;
      overflow:auto; overscroll-behavior:contain; border:var(--line); border-radius:8px;
    }
    .oge-guide .of-source-document { min-width:100%; padding:11px; gap:10px; }
    .oge-guide .of-source-document img,.oge-guide .of-source-document svg {
      width:100%; max-height:none; height:auto;
    }
    .oge-guide .of-source-issue { padding:7px 10px; border-inline-start:3px solid #966226; color:#5f3d16; background:#fff5da; }
    .oge-guide .of-materials table { border-collapse:collapse; text-align:start; font-size:14px }
    .oge-guide .of-materials :is(th,td) { padding:5px 8px; border:var(--line); text-align:start; }
    .oge-guide .of-materials th { background:var(--pad); }
    .oge-guide .of-lab .of-options { display:grid; gap:6px; margin-block:12px; }
    .oge-guide .of-lab .of-answer { background:var(--pad); }
    .oge-guide .of-lab .of-options button { min-height:44px; }
    .oge-guide .of-lab .of-options button[data-correct] { color:#12492f; background:#e4faeb; }
    .oge-guide .of-lab .of-options button[data-wrong] { color:#791e32; background:#fcebf0; }
  `);
  document.head.append(css);
  const display=createFoundationDisplay(config,{rich,diagram});
  const getContext=task=>exact(config.contexts,task.contextId);
  const getImage=key=>{
    const value=exact(config.sourceImages,key);
    return typeof value==='string'&&/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/.test(value)?value:null;
  };
  function image(key, alt, cls='of-image'){
    const url=getImage(key);
    if(!url)return null;
    const node=control('img',null,cls);
    node.alt=alt;node.draggable=false;node.decoding='async';node.src=url;
    return node;
  }
  function contextNode(context, mode, task) {
    if(!context)return [];
    const result=[];
    if(context.title)result.push(control('h3',context.title));
    if(typeof context.text==='string'&&context.text.trim()){
      const p=control('p',null,'of-text');rich(p,context.text);result.push(p);
    }
    const svg=typeof context.svg==='string'?diagram(context.svg,'context-'+mode+'-'+task.id):null;
    const img=context.hideSource?null:image(context.imageKey,context.imageAlt??'Оригинал общего условия заданий');
    if(svg||img)result.push(svg||img);
    if(Array.isArray(context.table)&&context.table.length){
      const scroll=control('div',null,'of-scroll'),table=control('table');
      scroll.tabIndex=0;
      scroll.setAttribute('role','region');
      scroll.setAttribute('aria-label','Таблица из общего условия');
      for(const [i,entry] of context.table.entries()){
        if(!Array.isArray(entry))continue;
        const row=control('tr');
        for(const cell of entry){
          const item=control(i?'td':'th');rich(item,cell);
          if(!i)item.scope='col';
          row.append(item);
        }
        table.append(row);
      }
      scroll.append(table);result.push(scroll);
    }
    return result;
  }
  function artifacts(task,mode){
    const context=getContext(task);
    const group=contextNode(context,mode,task);
    const source=!task.hideSource&&task.sourceImageKey!==context?.imageKey?image(task.sourceImageKey,task.sourceImageAlt??'Оригинал задания '+task.sourceId):null;
    return {group,source};
  }
  function addInline(host,task){
    adaptBankMission(host,task,rich);
    display.inline(host,task);
    const {group,source}=artifacts(task,'inline');
    if(!group.length&&!source)return;
    const block=control('div',null,'of-materials of-inline');
    if(group.length){
      const details=control('details');
      // Keep the referenced statement visible initially; it can be closed to
      // reclaim screen space without losing the question or its draft answer.
      details.open=true;
      details.append(control('summary','Общее условие'),...group);
      block.append(details);
    }
    if(source)block.append(source);
    host.append(block);
  }
  function openOriginal(body,task,context,label){
    const wrapper=control('section',null,'of-original-modal');
    const tools=control('div',null,'of-source-tools'),view=control('div',null,'of-source-viewport');
    view.tabIndex=0;
    view.setAttribute('role','region');view.setAttribute('aria-label',label);
    const doc=control('div',null,'of-materials of-source-document');
    const fit=control('button','По ширине'),minus=control('button','−'),plus=control('button','+');
    const percent=control('output','100%','of-source-scale');
    percent.setAttribute('aria-live','polite');
    for(const [button,kind,title] of [
      [fit,'fit','Вместить по ширине'],[minus,'out','Уменьшить условие'],[plus,'in','Увеличить условие'],
    ]){
      button.dataset.sourceZoom=kind;button.setAttribute('aria-label',title);
    }
    const levels=[100,125,150,175,200,250];
    let level=0;
    function move(index){
      const next=Math.max(0,Math.min(levels.length-1,index));
      const x=view.scrollLeft/levels[level],y=view.scrollTop/levels[level];
      level=next;
      doc.style.width=levels[level]+'%';
      percent.textContent=levels[level]+'%';
      minus.disabled=level===0;plus.disabled=level===levels.length-1;
      view.scrollTo(x*levels[level],y*levels[level]);
    }
    fit.onclick=()=>move(0);minus.onclick=()=>move(level-1);plus.onclick=()=>move(level+1);
    view.onkeydown=event=>{
      if(event.altKey||event.metaKey||event.ctrlKey)return;
      if(event.key==='+'||event.key==='='||event.key==='-'){
        event.preventDefault();move(level+(event.key==='-'?-1:1));
      }
    };
    const {group,source}=artifacts(task,'dialog');
    if(task.sourceIssue)doc.append(control('p',task.sourceIssue,'of-source-issue'));
    doc.append(...group);
    if(source){
      if(group.length)doc.append(control('h3','Карточка задания '+task.sourceId));
      doc.append(source);
    }
    tools.append(fit,minus,plus,percent);view.append(doc);wrapper.append(tools,view);
    if(context&&config.exam<=5&&/^[\w.-]{1,120}$/.test(task.contextId)){
      const links=control('nav',null,'of-related');
      links.setAttribute('aria-label','Задания к этому условию');
      links.append(control('span','Другие задания к этому условию: '));
      for(let exam=1;exam<=5;exam++){
        if(exam===config.exam)continue;
        const link=control('a','№'+exam);
        const url=new URL('https://arthur200014.github.io/testing-hosting/OGA/'+exam+'/gaid.html');
        url.searchParams.set('set',task.contextId);
        link.href=url.href;
        link.target='_blank';link.rel='noopener noreferrer';
        links.append(link);
      }
      wrapper.append(links);
    }
    body.append(wrapper);move(0);
  }
  function addWorksheet(host,task,openDialog){
    display.worksheet(host,task,openDialog);
    const context=getContext(task), source=task.hideSource?null:getImage(task.sourceImageKey);
    if(!context&&!source&&!task.sourceIssue)return;
    const materials=control('div',null,'of-materials of-worksheet-materials');
    if(task.sourceIssue)materials.append(control('p',task.sourceIssue,'of-source-issue'));
    if(context||source||task.sourceIssue){
      const label=context?'Общее условие':source?'Оригинал задания':'Почему ответ без оценки';
      const button=control('button',label,'of-context-tag');
      button.setAttribute('aria-haspopup','dialog');
      button.onclick=()=>openDialog(label,body=>openOriginal(body,task,context,label));
      materials.append(button);
      if(source&&task.showSourceInline!==false&&task.sourceImageKey!==context?.imageKey){
        const thumb=image(task.sourceImageKey,'','of-thumbnail');
        if(thumb)materials.append(thumb);
      }
    }
    host.append(materials);
  }
  function addPdf(host,task){
    const {group,source}=artifacts(task,'pdf'),extras=display.printExtras(task);
    if(!group.length&&!source&&!extras.length)return;
    const section=control('section',null,'of-materials');
    section.dataset.ogePdfMaterials='';
    // The exported node is serialized into an isolated SVG foreignObject.
    // Keep the text, original diagrams and tables together there, with the
    // unoccupied height left for the two scaled drawing surfaces.
    host.style.display='flex';host.style.flexDirection='column';
    section.style.cssText='display:flex;align-items:start;gap:12px;flex:none;margin-top:8px;font:14px/1.17 Arial,sans-serif';
    section.append(control('style',`
      [data-oge-pdf-materials] + div {flex:1;min-height:0}
      [data-oge-pdf-materials] + div > div {height:auto!important;min-height:0}
      [data-oge-pdf-materials] + div > div > div {max-height:100%}
      [data-oge-pdf-materials] p {margin:3px 0}
      [data-oge-pdf-materials] table {border-collapse:collapse;font:13px/1.15 Arial,sans-serif;width:100%}
      [data-oge-pdf-materials] th {background:#e8f3ec}
      [data-oge-pdf-materials] th,[data-oge-pdf-materials] td {border:1px solid #89a79e;padding:3px 5px;text-align:center}
      [data-oge-pdf-materials] img,[data-oge-pdf-materials] svg {
        display:block;max-height:200px;max-width:100%;width:100%;height:auto;margin:auto;object-fit:contain;
      }
      [data-oge-pdf-materials] .of-print-choices svg {max-height:102px;min-width:0}
    `));
    const column=(items,share=1)=>{
      const part=control('div');
      part.style.cssText='min-width:0;flex:'+share+' 1 0';
      part.append(...items);section.append(part);
    };
    const texts=group.filter(n=>n.matches('p'));
    const figures=group.filter(n=>n.matches('img,svg'));
    const tables=group.filter(n=>n.matches('.of-scroll'));
    if(texts.length)column(texts,1.55);
    if(figures.length)column(figures);
    if(tables.length)column(tables);
    if(source)column([source]);
    if(extras.length){
      const own=control('div');
      own.className='of-print-choices';
      own.style.cssText='display:grid;gap:10px';
      own.append(...extras);
      // The order and labels of a matching question are already in its
      // printed statement; use a full-width key instead of squeezing its map.
      if(task.matchLabels?.length&&group.length)host.append(own);
      else column([own],task.table?.[0]?.length>=6?4.3:task.table?.length?1.55:1);
    }
    host.append(section);
  }
  return {addInline,addWorksheet,addPdf};
}

/** Annotation-free short reason check offered from the existing quest. */
export function createFoundationLab(spec,{host,exam,onClose,onSync,onCorrect,renderMath}) {
  const render=renderMath??((el,value)=>{el.textContent=String(value);});
  const question=String(spec?.question??''),answer=String(spec?.answer??'');
  const key=value=>String(value).normalize('NFC').trim().replace(/−/g,'-').replace(/(\d),(\d)/g,'$1.$2');
  const choices=Array.isArray(spec?.options)?[...new Map(spec.options.map(value=>[key(value),String(value)])).values()]:[];
  if(!question||!answer)throw new TypeError('Не задан опыт');
  if(!choices.some(value=>key(value)===key(answer)))choices.push(answer);
  if(choices.length<2||choices.length>8)throw new TypeError('Нужно от двух до восьми разных ответов');
  let selected=-1, disposed=false;
  const panel=control('section',null,'geo-lab of-lab'),bar=control('header',null,'gl-bar');
  const title=control('h2','№'+exam+' · '+(spec.title||'Короткий опыт'),'gl-title');
  const close=control('button','К квесту','gl-close');close.dataset.lab='close';close.onclick=onClose;
  bar.append(title,close);
  const body=control('div',null,'of-exercise');
  body.style.padding='12px';
  const prompt=control('p'),options=control('div',null,'of-options');
  const message=control('p',null,'feedback');
  message.setAttribute('role','status');
  render(prompt,question);
  body.append(prompt,options,message);panel.append(bar,body);host.replaceChildren(panel);
  const good=choices.findIndex(value=>key(value)===key(answer));
  const buttons=choices.map((text,i)=>{
    const button=control('button');render(button,text);button.dataset.lab='choice';
    button.onclick=()=>{
      if(disposed||selected===good)return;
      draw(i);onSync?.(getSync());
      if(i===good)onCorrect?.();
    };
    options.append(button);return button;
  });
  const getSync=()=>({v:1,choice:selected});
  function draw(idx){
    selected=idx;
    host.dataset.labState=idx<0?'explore':idx===good?'solved':'wrong';
    buttons.forEach((button,i)=>{
      button.toggleAttribute('data-wrong',i===idx&&idx!==good);
      button.toggleAttribute('data-correct',i===idx&&idx===good);
      button.setAttribute('aria-pressed',String(i===idx));
      button.disabled=idx===good&&i!==idx;
    });
    render(message,idx<0?'':idx===good?'Верно! '+(spec.explain??''):'Пока не так. Попробуй другую деталь.');
  }
  draw(-1);
  buttons[0].focus({preventScroll:true});
  return {getSync,applySync(snapshot){
    if(disposed||snapshot?.v!==1||!Number.isInteger(snapshot.choice)||
      snapshot.choice< -1||snapshot.choice>=choices.length)return false;
    draw(snapshot.choice);return true;
  },destroy(){
    disposed=true;delete host.dataset.labState;panel.remove();
  }};
}
