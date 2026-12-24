import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {algebraGuideMaterial,algebraDemos,algebraChains,algebraSeededRandom,algebraGuideChoiceSignature,createAlgebraGuideUi,validAlgebraGuideUi,validAlgebraGuideAction,validAlgebraGuideInk,validAlgebraGuideCursor,algebraGuideReduce,createAlgebraGuideTasAdapter} from './algebra-guide-tas-adapter.mjs';
const html=await readFile(new URL('../../../EGA/9/алгебра.html',import.meta.url),'utf8');
const helpers=html.slice(html.indexOf('let curriculumRandom=Math.random;'),html.indexOf('const toast='));
const data=html.slice(html.indexOf('const STATIONS='),html.indexOf('let currentStation=null'));
const funcs=html.slice(html.indexOf('function practiceShape('),html.indexOf('function dotsHTML('));
const model=vm.runInNewContext(helpers+data+';let tasMode=true,tasApi={algebraSeededRandom,algebraGuideChoiceSignature},currentStation=null,practiceItems=[],practiceIndex=0,practiceSeed=0,practiceCount=0;'+funcs+';({STATIONS,XRAYS,FIRST_MOVE_CHAINS,BOSSES,generate(id,seed,count,tas=true){tasMode=tas;curriculumRandom=algebraSeededRandom(seed);currentStation=STATIONS.find(s=>s.id===id);preparePractice(count,seed);return practiceItems}})',{algebraSeededRandom,algebraGuideChoiceSignature});
// Golden hashes of 15-item batches from the exact published source before RT05
// (blob 451aaaad...), with its original random source seeded just for parity.
const golden={transfer:'f05ba571b713424845a2d08fc98c7e1b646d06582f72d8d53f44713b54561e03',balance:'03d88c2e38811f6e3faf1e704928b9eefb34c19c5833036e879942f525879345',signs:'2755d9ca57f6adc6c71b5e658037a15c2aa460ab634ae1267596de6fc8d09bfe',brackets:'6888e39271cef2c3f2bff82f591706d06d84bd975cf71d01d3aac54f5a670a3a',fractions:'21de0f379631ce4f675096efa6c6411c66e680f3301f02f956cac80736cca93b',denominator:'c2d21d4393abc396d5feef4f1366ae95537b73835587a44c63f1386faa0f41c0',tower:'372db835d35b656866622c2c89a134dd8762a36e85e3546757d17bb97a50c6ab',flip:'559ce1eda3345a0fd42c72af7ace27849cf558ef1e83035d45c9eb355e7f262d',proportion:'a0f37738b108fcfc5dd3d39f30614f5112e16a1cc319aa19372e011f4f415612',bulldozer:'cee5b56bb8ee7d81d647f8d20adec1d3e34bdc10bf790a5196296b75aab54fc0',powers:'75d9f408e32729afef5443335bf98b15d38f8f1d5957ce65cf16d7cb85bd65ed',roots:'93edc417d77ea21e48f023e4eb0b055e6385c4f618b88589200806b06b95cb2d',inequality:'cc402ee2b8765b06502036ea0fa69734e9a42d80b1e20c8b8cf9aaa311c3b9c2',isolate:'6f1fe015551aef4df2d061d527b1a1a96616f7e3b312a0870a016757bda00397'};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const ui=(patch={})=>({...createAlgebraGuideUi(),...patch});
test('all 17 actual curriculum IDs and exact step bounds; 14 direct original generator hashes preserved',()=>{
 assert.deepEqual(Object.fromEntries(model.STATIONS.filter(x=>x.generator).map(x=>[x.id,x.demo.steps.length])),algebraDemos);
 assert.equal(model.STATIONS.length,17);assert.deepEqual([...model.XRAYS.map(x=>x.steps.length)],[...algebraChains.xray]);assert.deepEqual([...model.FIRST_MOVE_CHAINS.map(x=>x.steps.length)],[...algebraChains.firstmove]);assert.deepEqual([...model.BOSSES.map(x=>x.steps.length)],[...algebraChains.boss]);
 for(const [id,digest] of Object.entries(golden))assert.equal(hash(model.generate(id,123456789,15,false)),digest,id);
});
test('seeded practice on all 14 generators is deterministic, four distinct options, no ambiguous numeric distractor',t=>{
 let mathematical=0,total=0;
 for(const id of Object.keys(golden))for(const seed of [1,17,99,123456789,4294967295,77,1024,89127]){
  const a=model.generate(id,seed,15),b=model.generate(id,seed,15);assert.equal(hash(a),hash(b),id+':'+seed);assert.equal(a.length,15);
  for(const item of a){total++;assert.equal(new Set(item.options).size,4);assert.equal(item.options.filter(x=>x===item.correct).length,1);
   const expected=algebraGuideChoiceSignature(item.correct),original=algebraGuideChoiceSignature(item.formula);
   if(expected!==null){assert.ok(item.options.filter(x=>x!==item.correct).every(x=>algebraGuideChoiceSignature(x)!==expected));if(original!==null){mathematical++;assert.equal(original,expected);}}
  }
 }
 assert.equal(total,1680);assert.ok(mathematical>300,`arithmetic independently checked: ${mathematical}`);t.diagnostic(`${total} seeded examples; ${mathematical} independently parsed expression equivalences`);
});
test('safe independent arithmetic checks known algebra and fraction identities; rejects scripts/prose',()=>{
 const s=algebraGuideChoiceSignature;assert.equal(s('4x − 18'),s('2(2x − 9)'));assert.notEqual(s('4x − 18'),s('2(2x + 9)'));
 const f=(a,b)=>`<span class="frac "><span class="num">${a}</span><span class="den">${b}</span></span>`;
 assert.equal(s(f(2,3)+' : '+f(4,5)),s(f(2,3)+' · '+f(5,4)));assert.equal(s(f(f(2,3),f(4,5))),s(f(10,12)));assert.equal(s(f('6x',9)),s(f('2x',3)));
 for(const x of ['<script>x</script>','x = 2','Произвольный HTML','alert(1)','x/0'])assert.equal(s(x),null);
});
test('typed state only: invalid curriculum IDs, lengths, raw markup, choice text and scopes denied',()=>{
 assert.ok(validAlgebraGuideUi(ui()));for(const id of Object.keys(algebraDemos)){
  assert.ok(validAlgebraGuideUi(ui({screen:'station',stationId:id,mode:'show',demoStep:algebraDemos[id]})));assert.ok(!validAlgebraGuideUi(ui({screen:'station',stationId:id,mode:'show',demoStep:algebraDemos[id]+1})));
  assert.ok(validAlgebraGuideUi(ui({screen:'station',stationId:id,mode:'self',seed:123,count:15,practiceIndex:14,choice:{scope:'practice',option:3}})));
 }
 assert.ok(validAlgebraGuideUi(ui({screen:'station',stationId:'transfer',mode:'guided',seed:1,transferSolved:true})));
 for(const u of [ui({screen:'station',stationId:'unknown'}),ui({screen:'station',stationId:'xray',mode:'guided',xrayIndex:0,demoStep:3}),ui({screen:'station',stationId:'boss',mode:'guided',bossStep:5,choice:{scope:'boss',option:1}}),ui({screen:'station',stationId:'balance',mode:'self',seed:123,count:15,practiceIndex:15,choice:{scope:'practice',option:0}}),ui({screen:'station',stationId:'balance',mode:'self',seed:123,count:15,choice:{scope:'practice',option:0,message:'<svg>'}}),{...ui(),practiceItems:[]},ui({screen:'station',stationId:'balance',mode:'guided',seed:0,count:1})])assert.equal(validAlgebraGuideUi(u),false,JSON.stringify(u));
 assert.ok(validAlgebraGuideAction({type:'clearBoard'}));assert.ok(validAlgebraGuideAction({type:'ui',ui:ui()}));assert.equal(validAlgebraGuideAction({type:'score',score:100}),false);
 assert.ok(validAlgebraGuideInk({epoch:0,rev:1,anchor:'document',color:'#b0392b',width:4,done:false,points:[[10,20],[1000,600]]}));assert.equal(validAlgebraGuideCursor({anchor:'private',x:10,y:15,rev:10}),false);
 const a=algebraGuideReduce({ui:ui(),boardEpoch:0},{type:'ui',ui:ui({screen:'station',stationId:'balance',mode:'self',seed:123,count:15})});assert.equal(a.boardEpoch,1);const b=algebraGuideReduce(a,{type:'ui',ui:{...a.ui,choice:{scope:'practice',option:0}}});assert.equal(b.boardEpoch,1);assert.equal(algebraGuideReduce(b,{type:'ui',ui:{...b.ui,practiceIndex:1}}).boardEpoch,2);
});
test('shared adapter stores only bounded seed/choice; private normalized drawing survives, and guided write blocked',async()=>{
 const handlers=new Map(),events=[],heads={shared:0,personal:0};let status,view;
 const channel={session:{materialId:algebraGuideMaterial,materialVersion:1,mode:'teacher-led',participantCount:2,participantSlot:1},role:'student',capabilities:{streams:['shared','personal'],writable:{personal:['object','ink']}},subscribe(s,fn){handlers.set(s,fn);return ()=>handlers.delete(s)},onStatus(fn){status=fn;return ()=>{}},close(){},async send(stream,kind,target,value){events.push({stream,kind,target,value});return {revision:++heads[stream]}}};
 const a=createAlgebraGuideTasAdapter({channel,createState:()=>({boardEpoch:0,ui:ui()})});status({state:'ready'});a.drawing.subscribeSnapshot(s=>view=s.val());
 const task={type:'ui',ui:ui({screen:'station',stationId:'balance',mode:'self',seed:87,count:15,choice:{scope:'practice',option:2}})};
 await assert.rejects(a.action(task));assert.ok(a.choose('personal'));await a.action(task);const id=a.newStrokeId();await a.drawing.set(id,{epoch:a.read().boardEpoch,anchorId:'document',color:'#b0392b',width:4,points:[[.2,.3],[.4,.6]],done:true});await new Promise(r=>setTimeout(r,140));assert.equal(view[id].anchorId,'document');assert.deepEqual(view[id].points,[[.2,.3],[.4,.6]]);assert.ok(events.every(e=>e.stream==='personal'&&e.target.startsWith('algebra-guide:')));assert.ok(!JSON.stringify(events).includes('practiceItems'));a.choose('shared');assert.equal(a.read().ui.screen,'map');assert.deepEqual(view,{});
});
