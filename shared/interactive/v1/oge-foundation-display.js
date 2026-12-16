// Display adapter for the foundation guides. The original form still owns
// grading, identity, draft persistence, synchronisation and submission.
function el(tag,cls,text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!=null)node.textContent=String(text);
  return node;
}
const fields='#ogeInput,[data-quest=answer],[data-race=answer],[data-personal=answer],[data-aa=answer]';
function inputFor(group){
  if(group.closest('#ogeStatement,.of-expanded'))return document.getElementById('ogeInput');
  // Never update a test or a worksheet from the read-only quest recap.
  return group.closest('.of-personal,.aa-blitz,.gq-frame,.ogr-ticket,.gq-debrief')?.querySelector(fields);
}
// A month can occupy two digits. A completed answer is the bank's
// compact number, but a work-in-progress must preserve each empty slot.
function splitDraft(selects,value){
  if(value.includes('|'))return value.split('|');
  const current=selects.map(s=>s.value);
  if(current.join('')===value)return current;
  if(!value)return [];
  const allowed=[...selects[0].options].map(option=>option.value).filter(Boolean);
  if(allowed.every(item=>item.length===1))return [...value];
  const found=[];
  function visit(rest,items){
    if(found.length>1)return;
    if(items.length===selects.length){
      if(!rest)found.push(items);return;
    }
    for(const key of allowed)if(rest.startsWith(key))visit(rest.slice(key.length),items.concat(key));
  }
  visit(value,[]);
  // Do not infer the pupil's intended months from an ambiguous typed draft.
  return found.length===1?found[0]:[];
}
function highlight(group,input){
  const value=input?.value.trim()||'';
  const selects=[...group.querySelectorAll('select[data-of-match]')];
  if(selects.length){
    const digits=splitDraft(selects,value);
    selects.forEach((select,index)=>{
      select.disabled=!input||input.disabled||input.readOnly;
      select.value=digits[index]||'';
      if(select.selectedIndex<0)select.value='';
      select.dataset.selected=String(!!select.value);
    });
  }
  for(const button of group.querySelectorAll('button[data-of-choice]')){
    const row=button.dataset.ofRow;
    button.disabled=!input||input.disabled||input.readOnly;
    const selected=row==null?value:value[Number(row)];
    button.setAttribute('aria-pressed',String(selected===button.dataset.ofChoice));
  }
}
function connect(group){
  group.addEventListener('change',event=>{
    if(!event.target.matches('select[data-of-match]'))return;
    const input=inputFor(group);
    if(!input||input.disabled||input.readOnly)return;
    const values=[...group.querySelectorAll('select[data-of-match]')].map(select=>select.value||'_');
    input.value=values.every(v=>v==='_')?'':values.join(group.dataset.months&&values.includes('_')?'|':'');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  group.addEventListener('click',event=>{
    const button=event.target.closest('button[data-of-choice]');
    const input=inputFor(group);
    if(!button||!input||input.disabled||input.readOnly)return;
    const value=button.dataset.ofChoice,row=button.dataset.ofRow;
    if(row!=null){
      const size=Number(group.dataset.rows);
      const digits=Array.from({length:size},(_,i)=>/^\d$/.test(input.value[i]||'')?input.value[i]:'_');
      digits[Number(row)]=value;
      input.value=digits.join('');
    }else input.value=value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  group.addEventListener('keydown',event=>{
    if(event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return;
    const step={ArrowLeft:-1,ArrowRight:1,ArrowDown:1,ArrowUp:-1}[event.key];
    if(!step&&event.key!=='Home'&&event.key!=='End')return;
    const buttons=[...group.querySelectorAll('button:not(:disabled)')];
    const index=buttons.indexOf(event.target);
    if(index<0)return;
    event.preventDefault();event.stopPropagation();
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+step+buttons.length)%buttons.length;
    buttons[next].focus();
  });
  // Rendering happens before the parent mounts its form and restores drafts.
  queueMicrotask(()=>highlight(group,inputFor(group)));
}

function dataTable(rows,rich) {
  const scroll=el('div','of-scroll of-table'),table=el('table');
  scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Данные задачи');scroll.tabIndex=0;
  for(const [index,entry] of rows.entries()){
    if(!Array.isArray(entry))continue;
    const row=el('tr');
    for(const value of entry){
      const cell=el(index?'td':'th');rich(cell,value);
      if(!index)cell.scope='col';
      row.append(cell);
    }
    table.append(row);
  }
  scroll.append(table);return scroll;
}

export function createFoundationDisplay(config,{rich,diagram}){
  let serial=0;
  const style=el('style',null,css);
  document.head.append(style);
  const statement=document.getElementById('ogeStatement'),sheet=statement.closest('.oge-sheet');
  function refresh(event){
    if(!event.target.matches?.(fields))return;
    const host=event.target.id==='ogeInput'?statement:event.target.closest('.of-personal,.aa-blitz,.gq-frame,.ogr-ticket');
    const group=host?.querySelector('.of-options-grid');
    if(group)highlight(group,event.target);
    if(host===statement){
      const popover=document.querySelector('.of-expanded .of-options-grid');
      if(popover)highlight(popover,answer);
    }
  }
  document.addEventListener('input',refresh);
  document.addEventListener('oge-draft-refresh',refresh);
  const answer=document.getElementById('ogeInput');
  new MutationObserver(()=>refresh({target:answer})).observe(answer,{attributes:true,attributeFilter:['disabled','readonly']});

  function choices(task){
    const labels=task.matchLabels;
    const matching=Array.isArray(labels)&&labels.length&&Array.isArray(task.matchOptions);
    const options=matching?task.matchOptions:task.choices;
    if(!Array.isArray(options)||!options.length)return null;
    const group=el('div','of-options-grid');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',matching?'Установите соответствие':'Выберите вариант ответа');
    if(matching){
      group.classList.add('of-matching');group.dataset.rows=String(labels.length);
      group.style.setProperty('--of-columns',String(options.length));
      if(options.length>3)group.classList.add('of-selects');
      if(options.some(key=>String(key).length>1))group.dataset.months='true';
      for(const [r,label] of labels.entries()){
        const row=el('div','of-match-row'),key=el('strong');rich(key,label);
        row.setAttribute('role','group');row.setAttribute('aria-label',key.textContent);
        row.append(key);
        const choose=el('select');choose.dataset.ofMatch=String(r);
        choose.setAttribute('aria-label',key.textContent);
        choose.add(new Option('—',''));
        for(const option of options)choose.add(new Option(String(option),String(option)));
        row.append(choose);
        if(options.length>3){group.append(row);continue;}
        for(const [i,option] of options.entries()){
          const b=el('button');b.type='button';b.dataset.ofRow=String(r);
          b.dataset.ofChoice=/^\d$/.test(option)?String(option):String(i+1);
          rich(b,option);
          b.setAttribute('aria-label',key.textContent+': '+b.textContent);
          row.append(b);
        }
        group.append(row);
      }
    }else{
      if(task.choiceSvgs?.some(Boolean))group.classList.add('of-graphs');
      else if(config.exam===7&&options.every(v=>v.length<=18))group.classList.add('of-short');
      for(const [index,option] of options.entries()){
        const number=String(index+1);
        const b=el('button'),badge=el('span','of-index',number),label=el('span','of-choice-value');
        b.type='button';b.dataset.ofChoice=String(task.choiceValues?.[index]??number);
        const svg=task.choiceSvgs?.[index];
        const drawing=typeof svg==='string'&&svg?diagram(svg,'of-choice-'+(++serial)):null;
        if(drawing){
          label.append(drawing);
          b.setAttribute('aria-label','Вариант '+number+': '+(drawing.querySelector('title')?.textContent?.trim() || String(option)));
        }else rich(label,option);
        b.append(badge,label);group.append(b);
      }
    }
    connect(group);return group;
  }

  function add(host,task){
    if(task.table?.length)host.append(dataTable(task.table,rich));
    const grid=choices(task);
    if(grid)host.append(grid);
  }
  function worksheet(host,task,openDialog) {
    const active=document.querySelector('#ogeDialog[open] .of-expanded');
    if(active&&active.dataset.bankId!==task.id)active.closest('dialog').close();
    const prompt=el('div','of-prompt');
    prompt.append(...host.childNodes);
    if(config.exam===11&&task.statement.includes('\u2003')){
      const [lead,...rows]=task.statement.split('\n');
      rich(prompt,lead);
      const features=el('div','of-features');
      for(const chunk of rows.join(' ').split('\u2003')){
        const value=el('span');rich(value,chunk);features.append(value);
      }
      prompt.append(features);
    }
    const last=prompt.lastElementChild;
    if(!task.svg&&!task.table&&last&&last===prompt.lastChild&&
       prompt.querySelectorAll('math').length===1&&last.matches('math,.oge-math-punct')&&
       (last.textContent.length>=3||last.querySelector('msqrt,mfrac,msup'))){
      const block=el('div','of-equation');last.replaceWith(block);block.append(last);
    }
    host.append(prompt);add(host,task);
    const expand=el('button','of-expand','Условие целиком');
    expand.type='button';expand.hidden=true;
    expand.setAttribute('aria-haspopup','dialog');
    expand.onclick=()=>openDialog('Задание '+task.sourceId,body=>{
      const content=el('section','of-expanded'),copy=el('div','of-prompt');
      content.dataset.bankId=task.id;
      rich(copy,task.statement);content.append(copy);
      if(task.svg){
        const figure=diagram(task.svg,'of-expanded-'+(++serial));
        if(figure)content.append(figure);
      }
      add(content,task);
      const done=el('button','oge-primary','К задаче');done.type='button';
      done.onclick=()=>body.closest('dialog').close();
      content.append(done);body.append(content);
    });
    host.append(expand);
    host.scrollTop=0;host.scrollLeft=0;
    queueMicrotask(fit);
  }
  // Adapt to the width of the *actual* left pane (including the open
  // drawing toolbar). Only a formula wider than its own line is rescaled.
  function fit(){
    if(!statement.clientWidth||!sheet.clientHeight)return;
    const prompt=statement.querySelector('.of-prompt');
    if(!prompt)return;
    const sheetStyle=getComputedStyle(sheet);
    const top=sheet.querySelector('.oge-sheet-top');
    const topHeight=getComputedStyle(top).position==='absolute'?0:top.offsetHeight;
    const available=sheet.clientHeight-parseFloat(sheetStyle.paddingBlockStart)-parseFloat(sheetStyle.paddingBlockEnd)
        -topHeight-(topHeight?2:1)*parseFloat(sheetStyle.rowGap);
    const graph=document.body.dataset.hasDiagram==='true'&&sheetStyle.display!=='grid';
    const reserve=graph?Math.min(available*.5,statement.clientWidth/Number(sheetStyle.getPropertyValue('--diagram-ratio')||1.67)):0;
    const budget=Math.max(80,available-reserve);
    statement.style.maxHeight=Math.floor(budget)+'px';
    statement.style.setProperty('--of-budget',Math.floor(budget)+'px');
    const expand=statement.querySelector('.of-expand');
    if(!expand)return;
    expand.hidden=true;statement.removeAttribute('data-of-expanded');
    const maths=[...statement.querySelectorAll('.of-prompt math,.of-choice-value math')];
    for(const density of ['large','normal','tight']){
      statement.dataset.ofSize=density;
      for(const math of maths)math.style.removeProperty('font-size');
      const edits=[];
      for(const math of maths){
        const area=math.closest('.of-choice-value,.of-equation');
        const limit=(area?.clientWidth||prompt.clientWidth)-14;
        const width=math.getBoundingClientRect().width;
        if(limit>0&&width>limit)edits.push([math,Math.max(14,Math.floor(parseFloat(getComputedStyle(math).fontSize)*limit/width))]);
      }
      for(const [math,size] of edits)math.style.fontSize=size+'px';
      if(statement.scrollHeight<=budget+1)break;
    }
    if(statement.scrollHeight>budget+3||statement.scrollWidth>statement.clientWidth+3){
      statement.dataset.ofExpanded='true';
      expand.textContent=statement.querySelector('.of-options-grid')?'Условие и варианты':'Условие целиком';
      expand.hidden=false;
      statement.dataset.ofSize='normal';
      if(statement.scrollHeight>budget+2)statement.dataset.ofSize='tight';
      if(statement.scrollHeight>budget+2){
        statement.dataset.ofExpanded='prompt';
        statement.style.setProperty('--of-preview',Math.max(1,Math.floor((budget-62)/20)));
      }
    }
  }
  const resize=new ResizeObserver(fit);
  resize.observe(sheet);resize.observe(sheet.querySelector('.oge-sheet-top'));
  // An option grid can be mounted in a scrolling review panel or a race.
  // Keep the PDF independent of these DOM controls and the current draft.
  function printExtras(task){
    const parts=[];
    if(task.table?.length)parts.push(dataTable(task.table,rich));
    if(task.choices?.length){
      const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 15px;font-size:19px';
      task.choices.forEach((value,i)=>{
        const row=el('div');row.style.cssText='display:flex;align-items:center;gap:7px';
        row.append(el('b',null,(i+1)+')'));
        const svg=task.choiceSvgs?.[i];
        const drawing=svg?diagram(svg,'print-choice-'+(++serial)):null;
        if(drawing)row.append(drawing);
        else{const span=el('span');rich(span,value);row.append(span);}
        grid.append(row);
      });
      parts.push(grid);
    }else if(task.matchLabels?.length&&task.matchOptions?.length){
      const row=el('div');rich(row,task.matchLabels.join(' · ')+'   →   '+task.matchOptions.join(' · '));parts.push(row);
    }
    return parts;
  }
  return {worksheet,inline:add,printExtras};
}

const css=`
/* Scoped to the opt-in practice import. A paper problem and a contrasting
   working pad, not a second app frame around either. */
.oge-guide[data-foundation-exam] .oge-sheet-top:has(#ogeReference) {
 display:flex;align-items:center;gap:clamp(4px,.54vw,10px);justify-content:flex-end;
}
.oge-guide[data-foundation-exam] .oge-sheet-top #ogeSource {
 position:absolute;inline-size:1px;block-size:1px;clip-path:inset(50%);overflow:hidden;
}
.oge-guide[data-foundation-exam] .oge-sheet-top #ogeFigureTitle {
 margin-inline-start:auto;line-height:1.04;font-size:clamp(19px,1.9vw,33px);
}
.oge-guide[data-foundation-exam] .oge-sheet-top #ogeArcade {
 color:white;background:var(--action);border:1px solid var(--action);min-width:44px;
 font-size:15px;line-height:1.1;padding-inline:12px;
}
.oge-guide[data-foundation-exam] .oge-sheet-top #ogeArcade:is(:hover,:focus-visible) {
 background:var(--horizon);border-color:var(--horizon);
}
.oge-guide[data-foundation-exam] #ogeStatement {
 --size:clamp(26px,min(2.5vw,4.7vh),48px);
 --option:clamp(21px,min(1.95vw,3.7vh),36px);
 --eq:1.46em;
 --space:clamp(10px,2.4vh,24px);
 --slot:clamp(56px,9vh,94px);
 --cols:2;
 flex-shrink:0;min-width:0;max-width:none;line-height:1.3;
 overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;
 font-size:var(--size);font-weight:500;letter-spacing:-.012em;
}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-size=normal] {
 --eq:1.2em;--space:9px;--slot:52px;font-size:max(18px,calc(var(--size)*.82));
}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-size=tight] {
 --eq:1.06em;--space:4px;--slot:44px;font-size:max(16px,calc(var(--size)*.68));line-height:1.18;
}
.oge-guide[data-foundation-exam] #ogeStatement .of-prompt {
 text-wrap:pretty;white-space:pre-line;overflow-wrap:anywhere;hyphens:auto;
}
.oge-guide[data-foundation-exam] .of-prompt math,.oge-guide .of-choice-value math {
 letter-spacing:normal;color:inherit;
}
.oge-guide[data-foundation-exam] .of-equation {
 position:relative;display:grid;place-items:center;grid-template-columns:100%;
 font-size:var(--eq);line-height:1.35;padding-block:var(--space);
 margin-block-start:var(--space);color:var(--horizon);background:var(--pad);
 border-inline-start:5px solid var(--action);border-radius:0 12px 12px 0;
}
.oge-guide[data-foundation-exam] .of-equation math {math-style:normal}
.oge-guide[data-foundation-exam] .of-options-grid {
 display:grid;grid-template-columns:repeat(var(--cols,2),minmax(0,1fr));min-inline-size:0;
 gap:clamp(6px,1.25vh,14px);margin-top:var(--space,9px);padding:3px;
 grid-column:1/-1;font-size:var(--option,clamp(18px,2.2vw,25px));line-height:1.2;
}
.oge-guide[data-foundation-exam] .of-options-grid button[data-of-choice] {
 display:flex;justify-content:flex-start;align-items:center;gap:clamp(5px,.65vw,12px);
 color:var(--horizon);background:white;
 min-height:var(--slot,54px);max-width:100%;margin:0;
 padding:6px clamp(6px,.78vw,13px);
 font:inherit;font-weight:550;white-space:normal;text-align:start;overflow-wrap:anywhere;
 border:1.5px solid color-mix(in srgb,var(--action) 48%,white);border-radius:14px;
 box-shadow:0 2px 0 color-mix(in srgb,var(--action) 20%,transparent);
 transition:background-color .15s ease,border-color .15s ease,transform .12s ease;
}
.oge-guide[data-foundation-exam] .of-choice-value {
 min-width:0;flex:1;display:block;text-align:center;line-height:1.18;
}
.oge-guide[data-foundation-exam] .of-choice-value svg {
 display:block;width:100%;height:auto;max-height:135px;margin-inline:auto;
}
.oge-guide[data-foundation-exam] .of-index {
 display:grid;place-items:center;flex:none;width:1.75em;height:1.75em;
 color:var(--action);background:var(--pad);border-radius:50%;
 font:750 clamp(14px,.76em,21px)/1 var(--font-body);
}
@media (hover:hover) {
 .oge-guide[data-foundation-exam] .of-options-grid button[data-of-choice]:not(:disabled):hover {
  background:var(--pad);border-color:var(--action)
 }
}
.oge-guide[data-foundation-exam] .of-options-grid button[data-of-choice][aria-pressed=true]:not(:disabled),
.oge-guide[data-foundation-exam] .of-options-grid button[data-of-choice][aria-pressed=true] {
 border-color:var(--action);background:var(--pad);color:var(--horizon);
 box-shadow:inset 0 0 0 2px var(--action),0 2px 0 var(--action);
}
.oge-guide[data-foundation-exam] .of-options-grid [aria-pressed=true] .of-index {
 background:var(--action);color:white;
}
.oge-guide[data-foundation-exam] .of-options-grid button:focus-visible {
 outline:3px solid #1665a3;outline-offset:0;
}
.oge-guide[data-foundation-exam] .of-matching {grid-template-columns:minmax(0,1fr)}
.oge-guide[data-foundation-exam] .of-match-row {
 display:grid;align-items:center;grid-template-columns:minmax(0,1fr) repeat(var(--of-columns),minmax(44px,1fr));
 gap:6px;
}
.oge-guide[data-foundation-exam] .of-match-row button[data-of-choice] {
 min-height:clamp(44px,6vh,62px);padding:3px;justify-content:center;
}
.oge-guide[data-foundation-exam] .of-match-row button[data-of-choice][aria-pressed=true]:not(:disabled) {
 background:var(--action);color:white;
}
.oge-guide[data-foundation-exam] .of-table {grid-column:1/-1;margin-block:8px;max-inline-size:100%;overflow:auto}
.oge-guide[data-foundation-exam] :is(.of-materials,.of-table) table {
 width:100%;font-size:clamp(16px,.76em,22px);font-weight:450;
 letter-spacing:normal;border-collapse:collapse;line-height:1.25
}
.oge-guide[data-foundation-exam] :is(.of-table,.of-materials) :is(td,th) {
 border:1px solid var(--dots);padding:5px 8px;text-align:center;overflow-wrap:normal;hyphens:none;
}
.oge-guide[data-foundation-exam] :is(.of-table,.of-materials) th {
 background:var(--pad);font-weight:700;color:var(--horizon)
}
.oge-guide[data-foundation-exam] .of-materials .of-text {
 font-size:clamp(18px,2.2vw,24px);line-height:1.36
}
.oge-guide[data-foundation-exam] .of-materials .of-context-tag {
 background:var(--pad);color:var(--action);font-size:clamp(16px,1.36vw,22px);
 border-color:var(--action);line-height:1.2;padding-inline:15px;
}
.oge-guide[data-foundation-exam] .oge-fuel-question .ogr-question-text {
 font-size:clamp(20px,min(2.1vw,3.7vh),32px);line-height:1.38;
 white-space:pre-line;overflow-wrap:anywhere;
}
.oge-guide[data-foundation-exam] .gq-debrief .of-options-grid button {opacity:1}
.oge-guide[data-foundation-exam] #ogeStatement:is([data-of-size=normal],[data-of-size=tight]) .of-options-grid {
 font-size:min(var(--option),1em);gap:6px;
}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-size=tight] button[data-of-choice] {
 padding:3px 5px;border-radius:10px;
}
@media (max-width:1120px) and (min-width:821px), (max-width:565px) {
 .oge-guide[data-foundation-exam] .oge-sheet-top #ogeFigureTitle {
  position:absolute;inline-size:1px;block-size:1px;clip-path:inset(50%);overflow:hidden;
 }
 .oge-guide[data-foundation-exam] .oge-sheet-top:has(#ogeReference){justify-content:space-between}
}
@media (max-width:900px) and (min-width:821px), (max-width:450px) {
 .oge-guide[data-foundation-exam] .oge-sheet-top:has(#ogeReference) {display:flex;gap:3px}
 .oge-guide[data-foundation-exam] .oge-sheet-top:has(#ogeReference) :is(#ogeTheory,#ogeReference,#ogeArcade) {
  font-size:12px;padding-inline:4px;min-width:44px;inline-size:auto;white-space:nowrap;margin:0;
 }
}
@media (max-width:369px){
 .oge-guide[data-foundation-exam] .oge-sheet-top #ogeReference .or-ref-icon {display:inline;font-size:20px}
 .oge-guide[data-foundation-exam] .oge-sheet-top #ogeReference .or-ref-label {display:none}
}
@media (max-width:820px) {
 .oge-guide[data-foundation-exam] #ogeStatement {--size:clamp(22px,6.35vw,34px);--option:clamp(18px,5.6vw,27px);--slot:clamp(46px,7vh,69px)}
}
@media (max-width:525px) {
 .oge-guide[data-foundation-exam] #ogeStatement {--cols:1;--space:12px}
 .oge-guide[data-foundation-exam] .of-options-grid {grid-template-columns:minmax(0,1fr);gap:7px}
 .oge-guide[data-foundation-exam] .of-options-grid button[data-of-choice] {padding-block:5px}
 .oge-guide[data-foundation-exam] .of-options-grid.of-graphs {gap:5px}
}
@media (max-height:540px) and (orientation:landscape) {
 .oge-guide[data-foundation-exam] #ogeStatement {
  --slot:44px;--space:4px;--size:clamp(18px,2.7vw,23px);--eq:1.14em;--option:19px;
 }
 .oge-guide[data-foundation-exam] #ogeStatement:has(.of-options-grid) .of-equation {
  display:inline;background:transparent;padding:0;border:none
 }
 .oge-guide[data-foundation-exam] #ogeStatement .of-options-grid {gap:5px;margin-top:3px}
 .oge-guide[data-foundation-exam] .of-options-grid button[data-of-choice] {padding:3px 5px}
}
@media (max-height:365px) and (orientation:landscape){
 .oge-guide[data-foundation-exam] .oge-sheet-top:not(:has(#ogeReference)) {
  position:absolute;bottom:3px;left:auto;right:4px;z-index:4;
 }
 .oge-guide[data-foundation-exam] .oge-sheet-top:not(:has(#ogeReference)) #ogeFigureTitle {display:none}
 .oge-guide[data-foundation-exam] .oge-header #ogeArcade {
  padding:3px;font-size:12px;background:var(--accent);color:var(--ink);border-color:transparent;
 }
 .oge-guide[data-foundation-exam] .oge-header #ogeReference .or-ref-icon {display:inline;font-size:18px}
 .oge-guide[data-foundation-exam] .oge-header #ogeReference .or-ref-label {display:none}
 .oge-guide[data-foundation-exam] .oge-header:has(#ogeArcade) #ogePersonalTest #ogeProgressText {display:none}
 .oge-guide[data-foundation-exam] .oge-header:has(#ogeArcade) {gap:3px}
 .oge-guide[data-foundation-exam] .oge-header:has(#ogeArcade) .oge-brand {display:none}
}
/* Small displays use a native choice sheet instead of cutting off the last
   rows. The very same input stays responsible for draft and validation. */
.oge-guide[data-foundation-exam] .of-expanded {
 display:grid;gap:12px;min-width:0;font-size:clamp(18px,2.4vw,25px);
}
.oge-guide[data-foundation-exam] .of-expanded .of-prompt {white-space:pre-line}
.oge-guide[data-foundation-exam] .of-expanded>svg {width:100%;height:auto;max-height:300px}
.oge-guide[data-foundation-exam] #ogeStatement .of-expand {
 background:var(--action);color:white;min-height:44px;font:700 16px/1.1 var(--font-body);
 padding:7px 12px;max-width:100%;
}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded] :is(.of-options-grid,.of-table),
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt] .of-source-issue {display:none}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt] .of-prompt {
 display:-webkit-box;overflow:hidden;-webkit-line-clamp:var(--of-preview);-webkit-box-orient:vertical;flex:0 0 100%;
 font-size:16px;line-height:20px;max-height:calc(var(--of-preview) * 20px);
}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt] .of-equation {display:inline;background:none;border:none;padding:0}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt]:has(.of-materials) .of-prompt {max-height:min(calc(var(--of-budget) - 102px),calc(var(--of-preview)*20px))}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt] {display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt] .of-materials {margin:0}
.oge-guide[data-foundation-exam] #ogeStatement[data-of-expanded=prompt] :is(.of-expand,.of-context-tag) {font-size:14px;padding:4px}
.oge-guide[data-foundation-exam] .of-match-row select {display:none}
.oge-guide[data-foundation-exam] .of-selects .of-match-row {grid-template-columns:1fr minmax(75px,32%);gap:10px}
.oge-guide[data-foundation-exam] .of-selects .of-match-row strong {font-size:clamp(16px,.88em,24px)}
.oge-guide[data-foundation-exam] .of-selects .of-match-row select {
 display:block;background:white;padding:2px 6px;font-size:20px;min-height:44px;
}
.oge-guide[data-foundation-exam] .of-match-row select[data-selected=true] {border:2px solid var(--action);background:var(--pad)}
.oge-guide[data-foundation-exam] .of-features {display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 8px;margin-block-start:.4em;font-size:max(16px,.81em)}
.oge-guide[data-foundation-exam] .of-features span {max-width:100%}
.oge-guide[data-foundation-exam] .of-features math {white-space:nowrap}
@media (max-width:525px) {
 .oge-guide[data-foundation-exam] :is(.of-table,.of-materials) :is(td,th) {font-size:15px;padding-inline:4px}
 .oge-guide[data-foundation-exam] .of-options-grid.of-short {grid-template-columns:repeat(2,minmax(0,1fr))}
 .oge-guide[data-foundation-exam] .of-options-grid.of-short button[data-of-choice] {padding-inline:3px;gap:2px}
}
@media (max-height:650px), (max-width:540px) {
 .oge-guide[data-foundation-exam] #ogeStatement[data-of-size=tight] .of-matching:not(.of-selects) {grid-template-columns:repeat(3,minmax(0,1fr))}
 .oge-guide[data-foundation-exam] #ogeStatement[data-of-size=tight] .of-matching:not(.of-selects) .of-match-row {
  display:flex;flex-direction:column;align-items:stretch;text-align:center;gap:2px;
 }
 .oge-guide[data-foundation-exam] #ogeStatement[data-of-size=tight] .of-matching:not(.of-selects) button {display:none}
 .oge-guide[data-foundation-exam] #ogeStatement[data-of-size=tight] .of-matching:not(.of-selects) select {
  display:block;font-size:17px;padding:2px 5px;
 }
}
@media (prefers-reduced-motion:reduce) {
 .oge-guide[data-foundation-exam] :is(.of-options-grid button[data-of-choice],#ogeArcade,.of-expand) {transition:none;transform:none}
}
`;
