import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {detailKeys,tipKeys,bankSteps,createEquationsGuideUi,validEquationsGuideAction,validEquationsGuideInk,validEquationsGuideCursor,mergeEquationsGuidePatch,diffEquationsGuideUi,equationsGuideReduce} from './equations-guide-tas-adapter.mjs';
const initial=()=>({boardEpoch:0,ui:createEquationsGuideUi(),effect:null});
const action=patch=>({type:'patch',patch});
test('closed guide grammar: exact authored targets and bounded values, no score or answer HTML',()=>{
 assert.equal(detailKeys.length,46);assert.equal(tipKeys.length,9);const ui=createEquationsGuideUi();assert.ok(validEquationsGuideAction(action(ui)));
 for(const a of [action({angleRange:135}),action({tabs:{reduction:'three'}}),action({details:{'base:1':true,'faq:35':true}}),action({tips:{p9:true}}),action({faqFilter:'score'}),action({circleOverlayOpen:true}),{type:'scroll',sectionId:'p8',sectionRatio:31,pageRatio:993}])assert.ok(validEquationsGuideAction(a));
 for(const a of [action({angleRange:130}),action({angleRange:'135'}),action({tabs:{simple:'arbitrary'}}),action({details:{'faq:36':true}}),action({tips:{p10:true}}),action({score:100}),action({practice:{p1:'<svg>'}}),action({details:{__proto__:null}}),action({}),{type:'scroll',sectionId:'#private',sectionRatio:0,pageRatio:0}])assert.equal(!!validEquationsGuideAction(a),false);
 for(const [id,steps] of Object.entries(bankSteps)){for(let slot=0;slot<3;slot++){for(const n of [slot,slot+3]){const group=structuredClone(ui.practice[id]);group.cards[slot]={index:n,open:true,shown:steps[n]};assert.ok(validEquationsGuideAction(action({practice:{[id]:group}})));group.cards[slot].shown++;assert.equal(validEquationsGuideAction(action({practice:{[id]:group}})),false);}}}
});
test('concurrent independent dictionary patches merge; only changing exercise clears ink; pull is transient',()=>{
 let state=initial();state=equationsGuideReduce(state,action({details:{'faq:1':true}}));state=equationsGuideReduce(state,action({details:{'faq:2':true}}));assert.ok(state.ui.details['faq:1']&&state.ui.details['faq:2']);assert.equal(state.boardEpoch,0);
 const group=structuredClone(state.ui.practice.p7);group.cards[1]={index:4,open:false,shown:0};state=equationsGuideReduce(state,action({practice:{p7:group}}));assert.equal(state.boardEpoch,1);
 group.cards[1]={index:4,open:true,shown:6};state=equationsGuideReduce(state,action({practice:{p7:group}}));assert.equal(state.boardEpoch,1);
 const next=mergeEquationsGuidePatch(state.ui,{angleRange:180,tabs:{simple:'tan'}});assert.deepEqual(diffEquationsGuideUi(state.ui,next),{angleRange:180,tabs:{simple:'tan'}});
 state=equationsGuideReduce(state,{type:'scroll',sectionId:'p2',sectionRatio:250,pageRatio:750});assert.deepEqual(state.effect,{id:null,sectionId:'p2',sectionRatio:.25,pageRatio:.75});state=equationsGuideReduce(state,action({faqFilter:'a'}));assert.equal(state.effect,null);
});
test('legacy document-space y is pixel stable and strictly bounded, cursor still normalized',()=>{
 const s={epoch:0,rev:1,anchor:'page-document',color:'#123456',width:4,done:true,points:[[0,262144],[1000,1234]]};assert.ok(validEquationsGuideInk(s));assert.equal(validEquationsGuideInk({...s,points:[[1001,4]]}),false);assert.equal(validEquationsGuideInk({...s,points:[[2,262145]]}),false);assert.equal(validEquationsGuideInk({...s,points:[[2,1.5]]}),false);assert.equal(validEquationsGuideInk({...s,points:Array(257).fill([0,0])}),false);assert.ok(validEquationsGuideCursor({anchor:'page-document',x:5,y:1000,rev:123}));assert.equal(validEquationsGuideCursor({anchor:'page-document',x:5,y:1001,rev:123}),false);
});
test('actual B-part generator golden: deterministic six unique roots, closed interval and correct subset',async()=>{
 const html=await readFile(new URL('../../../EGA/13/gaid.html',import.meta.url),'utf8'),code=html.slice(html.indexOf('    function bSeeded('),html.indexOf('    function renderBGenerator('));const generate=vm.runInNewContext(code+';bGenerate');
 const norm=v=>JSON.parse(JSON.stringify(v));for(const seed of [...Array.from({length:250},(_,i)=>i+1),173,2147483646]){const a=norm(generate(seed));assert.deepEqual(a,norm(generate(seed)));assert.equal(a.points.length,6);assert.equal(new Set(a.points).size,6);assert.ok(a.start%6===0&&a.end%6===0&&a.span>=6&&a.span<=24);assert.equal(a.end-a.start,a.span);assert.deepEqual(a.answer,a.points.filter(p=>a.start<=p&&p<=a.end));assert.deepEqual(a.points,[...a.points].sort((a,b)=>a-b));}
});
