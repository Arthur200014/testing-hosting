// Only the bank mission uses this reading layout. Grading, room state and
// the lesson's original worksheet and answer controls are unchanged.
let installed=false, active;
const heading='of-mission-heading';
function element(tag,cls){
 const node=document.createElement(tag);node.className=cls;return node;
}
function sectionType(details){
 if(details.querySelector('svg,img')&&details.querySelector('table'))return 'Текст · схема · таблица';
 if(details.querySelector('svg,img'))return 'Текст · схема';
 if(details.querySelector('table'))return 'Текст · таблица';
 return 'Текст';
}
let observer;
function reflectScroll(area){
 area.parentElement?.classList.toggle('of-next-content',area.scrollHeight-area.scrollTop-area.clientHeight>5);
}
function fitMath(card){
 const main=card.querySelector('.of-mission-body');
 if(!main.clientWidth)return;
 const formulas=[...main.querySelectorAll('.ogr-question-text math,.of-choice-value math')];
 for(const formula of formulas)formula.style.removeProperty('font-size');
 const edits=[];
 for(const node of formulas){
  const area=node.closest('.of-choice-value,.of-mission-equation,.ogr-question-text');
  const limit=(area?.clientWidth||main.clientWidth)-10;
  const width=node.getBoundingClientRect().width;
  if(limit>0&&width>limit)edits.push([node, Math.max(14,Math.floor(parseFloat(getComputedStyle(node).fontSize)*limit/width))]);
 }
 for(const [node,size] of edits)node.style.fontSize=size+'px';
 const area=card.closest('.aa-task');
 if(area)reflectScroll(area);
}
export function adaptBankMission(card,task,rich){
 // Question rendering deliberately assembles a fragment before the activity
 // commits the frame. Leave every other use of renderQuestion untouched.
 queueMicrotask(()=>{
  if(!card.closest('.aa-mission .aa-task'))return;
  if(card.classList.contains('of-mission-question'))return;
  if(!installed){
   installed=true;const style=document.createElement('style');style.textContent=css;document.head.append(style);
  }
  card.classList.add('of-mission-question');
  const area=card.closest('.aa-task');
  if(!area.dataset.ofMissionScroll){
   area.dataset.ofMissionScroll='true';
   area.addEventListener('scroll',()=>reflectScroll(area),{passive:true});
  }
  const source=card.querySelector(':scope > .oge-fuel-source');
  const shared=card.querySelector(':scope > .of-inline');
  const details=shared?.querySelector(':scope > details');
  const question=element('section','of-mission-body');
  question.setAttribute('aria-label','Условие задания');
  for(const node of [...card.childNodes])if(node!==source&&node!==shared)question.append(node);
  card.append(question);
  if(shared){
   if(!details&&shared.firstChild)question.append(shared);
   else if(details){
    card.classList.add('of-with-context');
    details.classList.add('of-bank-context');
    const summary=details.querySelector('summary');
    if(summary){
     const label=element('strong','');label.textContent='Общее условие';
     const hint=element('span','of-context-hint');hint.textContent=sectionType(details);
     summary.replaceChildren(label,hint);
    }
    const bank=card.closest('.aa-bank');
    const sync=bank?.hasAttribute('data-context-open');
    details.open=sync?bank.dataset.contextOpen==='true':matchMedia('(min-width: 1030px) and (min-height: 660px)').matches;
    if(sync)details.addEventListener('toggle',()=>{
     if(details.open===(bank.dataset.contextOpen==='true'))return;
     details.dispatchEvent(new CustomEvent('oge-mission-context',{bubbles:true,detail:{open:details.open}}));
    });
    // Keep an entry point to the answer after a large shared map or table.
    const bottom=element('button','of-mission-return');
    bottom.type='button';bottom.textContent='К вопросу ↓';
    bottom.onclick=()=>{
     const prompt=question.querySelector('.ogr-question-text');
     prompt?.focus({preventScroll:true});prompt?.scrollIntoView({block:'start'});
    };
    details.append(bottom);
   }
  }
  const prompt=question.querySelector('.ogr-question-text');
  if(prompt){
   prompt.tabIndex=-1;
   prompt.classList.add(heading);
   const [lead,...options]=task.statement.split('\n');
   if(task.id.startsWith('OGE-11.')&&options.join('').includes('\u2003')){
    rich(prompt,lead);
    const features=element('div','of-mission-features');
    for(const chunk of options.join(' ').split('\u2003')){
     const part=element('span','');rich(part,chunk);features.append(part);
    }
    prompt.append(features);
   }
   const item=prompt.lastElementChild;
   if(item&&item===prompt.lastChild&&item.matches('math,.oge-math-punct')&&
      prompt.querySelectorAll('math').length===1&&item.textContent.length>=3&&!question.querySelector('figure')){
    const plate=element('div','of-mission-equation');
    item.replaceWith(plate);plate.append(item);
   }
  }
  if(active)observer?.disconnect();
  active=card;
  observer ||= new ResizeObserver(entries=>{
   if(active?.isConnected)fitMath(active);
  });
  observer.observe(card);observer.observe(area);
  fitMath(card);
 });
}
const css=`
/* Paper card stays legible at arm's length. Route and submit row belong to
   the mission shell and remain distinct from all bank content. */
.oge-guide [data-arcade].aa-mission .aa-task .of-mission-question {
 display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto;
 gap:clamp(8px,2vmin,20px);padding:clamp(4px,1.35vmin,13px);
 align-content:start;text-align:start;min-width:0;max-width:100%;
 font:500 clamp(20px,min(2.35vw,4.2vh),35px)/1.35 var(--font-body,system-ui);
 container-type:inline-size;
}
.oge-guide [data-arcade].aa-mission .aa-task .oge-fuel-source {
 margin:0;color:var(--horizon);font:730 clamp(12px,1.36vw,17px)/1.2 var(--font-body,system-ui);
 letter-spacing:.045em;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-mission-body {
 min-width:0;display:grid;align-content:start;gap:clamp(8px,1.6vmin,18px);
}
.oge-guide [data-arcade].aa-mission .aa-task .ogr-question-text {
 min-width:0;max-width:100%;font-size:1em;font-weight:560;line-height:1.28;
 color:var(--ink);white-space:pre-line;overflow-wrap:anywhere;letter-spacing:-.014em;
 scroll-margin-top:8px;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-mission-features {
 display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;
 gap:3px 8px;padding-block-start:.45em;font-size:max(16px,.81em);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-mission-equation {
 display:grid;place-items:center;min-width:0;padding:clamp(7px,2vmin,18px) 6px;
 color:var(--horizon);margin-top:7px;background:var(--pad);border-radius:0 12px 12px 0;
 border-left:4px solid var(--action);font-size:clamp(1.13em,4vw,1.65em);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-mission-equation math {math-style:normal}
.oge-guide [data-arcade].aa-mission .aa-task .ogr-question-diagram {
 display:block;margin:0;min-width:0;max-width:100%;
}
.oge-guide [data-arcade].aa-mission .aa-task .ogr-question-diagram > svg {
 display:block;width:min(100%,760px);height:auto;max-height:min(32dvh,315px);margin-inline:auto;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-materials {
 margin:0;min-width:0;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-inline details {
 margin:0;min-width:0;border-radius:12px;border:1px solid var(--lines);
 background:color-mix(in srgb,var(--pad) 77%,white);
 padding:0 clamp(6px,1.1vmin,14px);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-materials summary {
 display:list-item;width:100%;color:var(--horizon);font-size:clamp(15px,1.65vw,20px);
 min-height:44px;padding:8px 4px;line-height:1.2;border:0;background:transparent;
 white-space:normal;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-context-hint {
 display:inline-block;color:var(--muted);font-size:.77em;font-weight:500;
 margin-inline-start:.6em;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-materials h3 {
 padding:0;margin:6px 0;font:750 clamp(16px,1.6vw,22px)/1.25 var(--font-body,system-ui);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-materials :is(.of-text,h3) {
 max-width:76ch;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-materials .of-text {
 margin:5px 0 12px;font:500 clamp(16px,1.6vw,22px)/1.4 var(--font-body,system-ui);
 color:var(--ink);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-materials svg {
 display:block;width:100%;max-height:min(54dvh,490px);background:white;
 border-radius:10px;height:auto;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-mission-return {
 margin:8px 0;background:white;min-height:44px;color:var(--action);font-size:14px;
 font-weight:700;line-height:1.18;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-scroll {
 width:100%;max-width:100%;max-height:min(46dvh,480px);
 overflow:auto;scrollbar-width:thin;overscroll-behavior:auto;margin-block:0;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-scroll table {
 width:max-content;min-width:100%;font-size:clamp(15px,1.5vw,19px);
 color:var(--ink);background:white;line-height:1.3;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-scroll :is(td,th) {
 min-width:0;max-width:20ch;padding:5px 8px;white-space:normal;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-options-grid {
 grid-template-columns:repeat(2,minmax(0,1fr));margin:0;
 font-size:clamp(18px,2.05vw,31px);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-options-grid.of-matching {
 grid-template-columns:minmax(0,1fr);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-options-grid button[data-of-choice] {
 min-height:clamp(44px,7vmin,73px);box-shadow:none;
 padding:6px clamp(4px,1vmin,12px);touch-action:manipulation;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-options-grid button[data-of-choice][aria-pressed=true] {
 box-shadow:inset 0 0 0 2px var(--action);
}
.oge-guide [data-arcade].aa-mission .aa-task .of-options-grid.of-graphs button[data-of-choice] {
 gap:2px;min-height:48px;
}
.oge-guide [data-arcade].aa-mission .aa-task .of-graphs .of-index {
 min-width:1.45em;width:1.45em;font-size:clamp(12px,2.32vmin,19px);
}
.oge-guide [data-arcade].aa-mission #ogeMissionInk {
 position:absolute;inset:0;inline-size:100%;block-size:100%;z-index:5;overflow:hidden;
 pointer-events:none;user-select:none;
}
.oge-guide [data-arcade].aa-mission .aa-task-stage.of-next-content::after {
 position:absolute;z-index:4;content:'';inset:auto 0 0;height:10px;
 background:linear-gradient(to bottom,transparent,#1a2e4825);pointer-events:none;
}
.oge-guide [data-arcade].aa-mission .aa-task {scrollbar-width:thin}
.oge-guide [data-arcade].aa-mission .aa-controls:has([data-theory-ink=tools]:not([hidden])) {
 grid-template-columns:minmax(0,1fr) 44px minmax(auto,47%);
}
.oge-guide [data-arcade].aa-mission :is(.aa-controls,.aa-bank form) {
 position:relative;z-index:6;
}
.oge-guide [data-arcade].aa-mission .th-ink-tools:not([hidden]) {
 position:absolute;z-index:7;inset-inline-end:0;inset-block-end:calc(100% + 5px);
 display:flex;flex-wrap:wrap;gap:4px;max-inline-size:min(100%,386px);
 align-items:center;justify-content:flex-end;padding:5px;
 background:var(--paper);color:var(--ink);border:1px solid var(--lines);border-radius:11px;
 box-shadow:0 6px 21px #14243636;
}
.oge-guide [data-arcade].aa-mission :is(.th-ink-tools button,.th-ink-tools input,[data-theory-ink=tools]) {
 display:inline-grid;place-items:center;flex:none;inline-size:44px;min-inline-size:44px;
 block-size:44px;padding:0;line-height:1;font-size:19px;color:var(--horizon);
 background:white;border:1px solid var(--action);border-radius:8px;
}
.oge-guide [data-arcade].aa-mission .th-ink-tools [data-theory-ink=width] {
 inline-size:58px;accent-color:var(--action);padding-inline:3px;
}
.oge-guide [data-arcade].aa-mission :is(.th-ink-tools [aria-pressed=true],[data-theory-ink=tools][aria-expanded=true]) {
 background:var(--accent);color:var(--ink);border-color:var(--horizon);
}
.oge-guide [data-arcade].aa-mission .th-ink-status {color:var(--muted);font-size:13px;flex-basis:100%}
.oge-guide [data-arcade].aa-mission .th-ink-status:empty {display:none}
.oge-guide [data-arcade].aa-mission .aa-task .of-options-grid.of-graphs svg {
 max-height:105px;min-height:29px;
}
@media(min-width:1030px) and (min-height:660px) {
 .oge-guide [data-arcade].aa-mission .aa-task .of-mission-question.of-with-context {
  grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);align-items:start;
 }
 .oge-guide [data-arcade].aa-mission .aa-task .of-with-context .oge-fuel-source {grid-column:1/-1}
 .oge-guide [data-arcade].aa-mission .aa-task .of-with-context .of-inline {grid-column:1}
 .oge-guide [data-arcade].aa-mission .aa-task .of-with-context .of-mission-body {grid-column:2}
 .oge-guide [data-arcade].aa-mission .aa-task .of-mission-return {display:none}
}
@media(max-width:480px) and (orientation:portrait) {
 .oge-guide [data-arcade].aa-mission .aa-task .of-mission-question {font-size:clamp(20px,5.75vw,28px)}
 .oge-guide [data-arcade].aa-mission .aa-task .of-options-grid:not(.of-short,.of-graphs,.of-matching) {
  grid-template-columns:minmax(0,1fr);
 }
 .oge-guide [data-arcade].aa-mission .aa-task .of-options-grid.of-graphs .of-choice-value svg {
  max-height:75px;
 }
}
@media(max-width:670px), (max-height:536px) and (orientation:landscape) {
 .oge-guide [data-arcade].aa-mission .aa-controls:has([data-theory-ink=tools]:not([hidden])) {
  grid-template-columns:44px minmax(0,1fr);gap:4px;
 }
 .oge-guide [data-arcade].aa-mission .aa-controls .aa-status {grid-column:1/-1}
 .oge-guide [data-arcade].aa-mission .aa-controls .aa-answer-form {grid-template-columns:minmax(63px,1fr) auto;gap:4px}
 .oge-guide [data-arcade].aa-mission .aa-controls [data-aa=submit] {padding-inline:7px}
}
@media(max-height:500px) and (orientation:landscape) {
 .oge-guide [data-arcade].aa-mission .aa-task .of-mission-question {font-size:clamp(18px,3.8vw,22px);gap:7px}
 .oge-guide [data-arcade].aa-mission .aa-task .of-mission-body {gap:6px}
 .oge-guide [data-arcade].aa-mission .aa-task .of-mission-equation {margin:4px 0;padding:6px}
}
`;
