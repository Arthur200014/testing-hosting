// The historical filename remains a CI target; this now verifies the math-action games.
import {strict as assert} from 'node:assert';
import {createRequire} from 'node:module';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const dir=resolve(process.env.OGE_FOUNDATION_DIR||'OGA');
const capture=process.env.OGE_QA_OUT,screenTest=process.env.QA_TOUCH==='1';
const nlist=process.argv.length>2?process.argv.slice(2).map(Number):Array.from({length:14},(_,i)=>i+1);
const screens=[[1440,900],[320,568],[390,844],[526,320],[844,390]];
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
if(capture)await mkdir(capture,{recursive:true});
const browser=await engine.launch();
const failures=[];
const selector='dialog[data-kind=mission][open] [data-omg]';
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const shot=async(p,id)=>capture&&await p.screenshot({path:join(capture,id+'.png'),animations:'disabled'});
const action=(g,key,id)=>g.locator('[data-omg-act="'+key+'"]'+(id===undefined?'':'[data-id='+JSON.stringify(String(id))+']')).filter({visible:true}).first();
const phase=(p,value)=>p.locator(selector+'[data-phase="'+value+'"]').waitFor();
const bounds=async node=>node.evaluate(el=>{
 const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 return {inside:r.x>=-1&&r.y>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.width>0&&r.height>0,
   w:r.width,h:r.height,hit:!!at&&(at===el||el.contains(at))};
});
async function click(p,node,type){
 await node.waitFor();
 if(type==='touch')return node.tap();
 if(type==='keys'){
  await node.focus();assert.ok(await node.evaluate(e=>document.activeElement===e));
  return p.keyboard.press('Enter');
 }
 return node.click();
}
const batches=new Map();
async function loadCards(){
 const base=resolve('shared/interactive/v1');
 for(const name of (await readdir(base)).filter(n=>/^oge-math-games-.+\.js$/.test(n))){
  const mod=await import(pathToFileURL(join(base,name)));
  for(const block of Object.values(mod)){
   if(!block||typeof block!=='object'||Array.isArray(block))continue;
   for(const [exam,cards] of Object.entries(block)){
    if(!/^([1-9]|1[0-4])$/.test(exam)||!Array.isArray(cards)||!cards.every(c=>c.id&&c.mechanic))continue;
    if(!batches.has(+exam))batches.set(+exam,new Map());
    const set=batches.get(+exam);
    for(const c of cards)set.set(c.id,c);
   }
  }
 }
}
async function inspectCard(g,model,cfg,n){
 const issues=new Set(cfg.tasks.filter(t=>t.ungraded).map(t=>t.id)), known=new Set(cfg.tasks.map(t=>t.id));
 assert.ok(model.sourceIds.length&&model.sourceIds.every(id=>known.has(id)&&!issues.has(id)),model.id+' bank attribution');
 const view=g.locator('details.omg-source');
 await view.waitFor();
 if(!(await view.evaluate(e=>e.open)))await view.locator(':scope > summary').click();
 assert.ok(await view.evaluate(e=>e.open),'bank excerpt not visible');
 const src=(await view.innerText()).replace(/\s/g,'');
 for(const id of model.sourceIds)assert.ok(src.includes(id.replace(/^OGE-/,'').replace(/\s/g,'')),model.id+' missing visible source '+id);
 assert.equal(await view.locator('img,picture,image').count(),0,'native bank content is not a screenshot');
 await view.locator(':scope > summary').click();
 assert.equal(await view.evaluate(e=>e.open),false);
 if(n===2&&model.mechanic==='route')assert.ok(await g.locator('[data-omg-route=true] svg,svg[data-omg-route=true]').count(),'no vector route');
 assert.equal(await g.locator('input:is([type=text],[type=number]),[contenteditable=true]').count(),0,'a numeric form is not a math-action game');
}
async function actionable(b,what){
 assert.ok(await b.count(),what+' action exists');
 const r=await b.boundingBox(); assert.ok(r&&r.width>0&&r.height>0,what+' visible');
 return b;
}
async function assemble(p,g,c,{mode='mouse',wrong=false}={}){
 const go=(key,id)=>click(p,action(g,key,id),mode);
 const solution=c.solutions||{};
 if(c.mechanic==='route'){
  const order=[...(c.order||[])];assert.ok(order.length>=2,c.id+' invalid order');
  if(wrong){
   const distractor=c.items.find(it=>!order.includes(it.id))?.id;
   if(distractor)order.splice(1,1,distractor);
   else [order[0],order[1]]=[order[1],order[0]];
  }
  for(const point of order)await go('item',point);
 }else if(c.mechanic==='axis'){
  for(const [j,[id,mark]] of Object.entries(c.axis.expected.points).entries()){
   const value=j===0&&wrong?(mark==='open'?'closed':'open'):mark;
   for(let i=0;i<(value==='open'?1:2);i++)await go('point',id);
  }
  for(const segment of c.axis.expected.segments)await go('segment',segment);
 }else{
  const pairs=Object.entries(solution);
  assert.ok(pairs.length,c.id+' keyed actions');
  if(wrong){
   if(pairs.length>1&&pairs[0][1]!==pairs[1][1]) [pairs[0][1],pairs[1][1]]=[pairs[1][1],pairs[0][1]];
   else {
    const different=c.targets.find(t=>t.id!==pairs[0][1]);
    assert.ok(different,c.id+' no distinguishable wrong possibility');
    pairs[0][1]=different.id;
   }
  }
  for(const [i,[item,target]] of pairs.entries()){
   if(i===0&&!wrong&&mode==='keys'&&['sort','match'].includes(c.mechanic)){
    const tile=action(g,'item',item),dest=action(g,'target',target);
    await tile.dragTo(dest);
    const moved=c.mechanic==='match'?await tile.getAttribute('data-link')!=null:
     await tile.evaluate(el=>!!el.closest('[data-drop]'));
    assert.ok(moved,'dragging must move or connect the actual mathematical card');
   }else{
    await go('item',item);
    await go('target',target);
   }
  }
 }
 await go('check');
}
async function verify(p,n,type){
 const cfg=await p.locator('#ogeData').evaluate(n=>JSON.parse(n.textContent));
 const bank=batches.get(n);assert.ok(bank?.size>0,'missing authoring data '+n);
 const initial=p.locator('#ogeInput');await initial.fill('123');
 const ws=await p.locator('#ogeSource').innerText(),wsProgress=await p.locator('#ogeProgressBar').evaluate(e=>e.value);
 await p.locator('#ogeArcade').click();
 const game=p.locator(selector);await game.waitFor();
 const rounds=await game.locator('[data-omg-act=round]').evaluateAll(nodes=>nodes.map(e=>e.dataset.id));
 const chosen=rounds.length?rounds:[await game.getAttribute('data-round')];
 const report=[];
 for(const [index,id] of chosen.entries()){
  const data=bank.get(id);assert.ok(data,'unrecognized game '+id);
  if(rounds.length)await click(p,action(game,'round',id),type);
  assert.equal(await game.getAttribute('data-round'),id);
  await inspectCard(game,data,cfg,n);
  if(index===0){
   const sizes=[screens[0],screens[1],...(n===2?screens.slice(2):[])];
   for(const [width,height] of sizes){
    await p.setViewportSize({width,height});await frame(p);
    for(const [k,min] of [['close',44],['check',44],['reset',44]]){
     const result=await bounds(await actionable(action(game,k),k));
     assert.ok(result.inside&&result.hit&&result.w+.5>=min&&result.h+.5>=min,k+' '+width+' '+JSON.stringify(result));
    }
    const overflow=await game.evaluate(e=>Math.max(0,document.documentElement.scrollWidth-innerWidth,e.scrollWidth-e.clientWidth));
    assert.ok(overflow<=2,'horizontal page overflow at '+width);
    await shot(p,'game-'+n+'-'+width);
   }
  }
  if(screenTest)await p.setViewportSize({width:320,height:568});
  else await p.setViewportSize({width:1440,height:900});
  const pre=await game.getAttribute('data-round');
  const meter=await game.locator('.omg-meter').innerText();
  await click(p,action(game,'check'),type);await phase(p,'incomplete');
  if(data.diagnosis){
   const nonError=data.diagnosis.options.find(it=>!data.diagnosis.wrong.includes(it.id));
   assert.ok(nonError,'must be able to distinguish real error from other lines');
   assert.equal(await action(game,'item').count(),0,'repair alternatives reveal which line is wrong');
   await click(p,action(game,'diagnose',nonError.id),type);
   await click(p,action(game,'check'),type);await phase(p,'wrong');
   assert.equal(await game.getAttribute('data-diagnosis'),'choose','wrong diagnosis progressed');
   assert.equal(await game.locator('.omg-meter').innerText(),meter,'wrong diagnosis counted');
   await click(p,action(game,'reset'),type);await phase(p,'ready');
  }
  const diagnose=async()=>{
   if(!data.diagnosis)return;
   for(const id of data.diagnosis.wrong)await click(p,action(game,'diagnose',id),type);
   await click(p,action(game,'check'),type);
   await p.locator(selector+'[data-diagnosis=identified][data-phase=ready]').waitFor();
   assert.equal(await game.locator('.omg-meter').innerText(),meter,'identifying wrong line does not complete its repair');
  };
  await diagnose();
  await assemble(p,game,data,{mode:type,wrong:true});await phase(p,'wrong');
  assert.equal(await game.getAttribute('data-round'),pre,'wrong proceeded');
  assert.equal(await action(game,'next').count(),0,'wrong makes next reachable');
  assert.equal(await game.locator('.omg-meter').innerText(),meter,'wrong increased progress');
  assert.ok(!(await game.locator('.omg-feedback').innerText()).includes('Верно!'),'wrong was counted correct');
  assert.equal(await game.locator('[data-reveal=true],.omg-explanation:visible').count(),0,'wrong displayed solution');
  await click(p,action(game,'reset'),type);await phase(p,'ready');
  await diagnose();
  await assemble(p,game,data,{mode:type});await phase(p,'correct');
  assert.equal(await game.getAttribute('data-round'),pre,'verify did not wait for explicit next');
  assert.match(await game.locator('.omg-feedback').innerText(),/Верно!/,'missing success feedback');
  if(data.mechanic==='match'){
   await frame(p);
   assert.equal(await game.locator('.omg-links path').count(),data.items.length,'render every mathematical connection');
  }
  if(data.mechanic==='route'){
   const paths=game.locator('[data-omg-route=true] svg polyline');
   assert.ok(await paths.count()>0,'correct construction is visible on the map');
  }
  report.push(data.id+':'+data.mechanic);
  if(index<chosen.length-1){
   await click(p,action(game,'next'),type);
   await p.locator(selector+'[data-round='+JSON.stringify(chosen[index+1])+'][data-phase=ready]').waitFor();
  }
 }
 await click(p,action(game,'close'),type);await game.waitFor({state:'hidden'});
 assert.equal(await p.locator('#ogeSource').innerText(),ws,'worksheet selection changed');
 assert.equal(await initial.inputValue(),'123','worksheet draft lost');
 assert.equal(await p.locator('#ogeProgressBar').evaluate(e=>e.value),wsProgress,'game changed worksheet progress');
 return report;
}
try{
 await loadCards();
 for(const n of nlist){
  const ctx=await browser.newContext({offline:engine===chromium,viewport:{width:1440,height:900},hasTouch:screenTest,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[],network=[];
  await ctx.route(/^https?:/,r=>{network.push(r.request().url().split('?')[0]);return r.abort()});
  await ctx.routeWebSocket('**/*',ws=>{network.push('ws');return ws.close()});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().split('\n')[0].slice(0,240));});
  p.setDefaultTimeout(7500);
  try{
   const target=resolve(dir,String(n),'gaid.html');
   await p.goto(pathToFileURL(target).href);
   await p.locator('dialog.oge-activity[data-kind=theory][open] [data-theory=skip]').click();
   const report=await verify(p,n,screenTest?'touch':'keys');
   assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   console.log(engine.name(),'ОГЭ',n,'PASS',sha(await readFile(target)),JSON.stringify(report));
  }catch(e){await shot(p,'fail-'+n);const d=[n,e.message.slice(0,700),errors,network];failures.push(d);console.error(engine.name(),'FAIL',JSON.stringify(d));}
  finally{await ctx.close();}
 }
 assert.deepEqual(failures,[]);
}finally{await browser.close();}
