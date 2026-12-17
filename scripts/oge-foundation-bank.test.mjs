import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync as read} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const dir='EGA/config/oge-bank-v1';
const expected=[73,73,73,73,73,95,181,332,123,216,101,182,129,117];
let practical=null;
for(let n=1;n<=14;n++)test('OGE '+n+' uses the exact bank IDs, answers and context links in one HTML',()=>{
 const source=JSON.parse(read(dir+'/bank/task'+String(n).padStart(2,'0')+'.json','utf8'));
 const page=read(n<=5?'OGA/1/temy.html':'OGA/'+n+'/gaid.html','utf8');
 const cfg=JSON.parse(page.match(/<script id="ogeData" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 if(n<=5){
  const inTheme=new Map(cfg.tasks.filter(t=>t.examPosition===n).map(t=>[t.id,t]));
  assert.equal(inTheme.size,source.length);
  cfg.tasks=source.map(t=>inTheme.get(t.id));
  assert.ok(cfg.tasks.every(Boolean));
 }
 const [,digest,data]=page.match(/<script id="ogeStandalonePayload" type="application\/octet-stream" data-sha256="([a-f0-9]{64})">([A-Za-z0-9+/=]+)<\/script>/);
 const raw=gunzipSync(Buffer.from(data,'base64'));
 assert.equal(createHash('sha256').update(raw).digest('hex'),digest);
 const {assets,imports,sourceImages}=JSON.parse(raw);
 assert.ok(imports['oge:oge-geometry-guide.js']&&imports['oge:oge-foundation-practice.js']);
 assert.ok(imports['oge:oge-foundation-personal-test.js'],'packed personal result flow missing');
 for(const name of ['oge-math-games','oge-math-games-practical','oge-math-games-algebra','oge-math-games-special'])assert.ok(imports['oge:'+name+'.js'],'packed game missing: '+name);
 assert.ok(!imports['oge:oge-foundation-mission.js'],'answer-only game must not be packed');
 assert.ok(assets['oge-reference-pages/geometry.svg']&&assets['oge-reference-pages/algebra.svg']);
 assert.equal(cfg.exam,n<=5?1:n);
 assert.equal(cfg.tasks.length,expected[n-1]);
 assert.equal(new Set(cfg.tasks.map(task=>task.id)).size,cfg.tasks.length);
 assert.deepEqual(cfg.tasks.map(task=>task.id),source.map(task=>task.id));
 assert(cfg.learning.theory.length>=3, 'teaching plan is missing');
 assert(cfg.learning.formulas.length>=2, 'formula matching is missing');
 if(n>5)assert(cfg.learning.lab?.options?.length>=2, 'mini-lab is missing');
 for(const [i,t] of cfg.tasks.entries()){
  const original=source[i];
  assert.equal(t.sourceId,original.sourceId);
  assert.equal(t.prototypeId,original.prototypeId);
  assert.deepEqual(t.sourceAnswers,original.acceptedAnswers);
  if(!t.ungraded)assert.deepEqual(t.answers,original.acceptedAnswers);
  assert.equal(t.nativeEdition,true,t.id+' native condition missing');
  if(t.nativeEdition){
   assert(!t.sourceImageKey, t.id+' duplicated the exact native version as a raster');
   assert(!t.statement.startsWith('Условие целиком'), t.id+' has no native condition');
  }
  if(t.choices){
   assert(t.choices.length>=2&&t.choices.every(x=>typeof x==='string'&&x.trim()));
   if(t.choiceSvgs)assert.equal(t.choiceSvgs.length,t.choices.length);
   if(t.choiceValues)assert.equal(t.choiceValues.length,t.choices.length);
   if(!t.ungraded){
    if(t.choiceValues)assert(t.answers.some(a=>t.choiceValues.includes(String(a))),t.id+' known value missing');
    else assert(t.answers.every(a=>/^[1-9]$/.test(String(a))&&Number(a)<=t.choices.length),t.id+' wrong choice contract');
   }
  }
  if(t.sourceImageKey)assert.match(sourceImages[t.sourceImageKey],/^data:image\/webp;base64,/);
  if(n<=5){
   assert.equal(t.contextId,original.contextId);
   assert.equal(t.setId,original.setId);
   const context=cfg.contexts[t.contextId];
   assert(context);
   assert.equal(context.nativeEdition,true,t.contextId+' native condition missing');
   if(context.nativeEdition){
    assert(!context.imageKey, t.contextId+' native context has a duplicate raster');
    assert(context.text||context.svg||context.table?.length, t.contextId+' empty native context');
   }else{
    assert.equal(context.imageKey,original.contextRef);
    assert.match(sourceImages[context.imageKey],/^data:image\/webp;base64,/);
   }
  }
 }
 if(n===8){
  const task=cfg.tasks.find(t=>t.id==='OGE-8.3');
  assert.match(task.statement,/\\frac.*-11.*\\frac/);
  assert.deepEqual(task.answers,['16']);
 }
 if(n===13){
  const task=cfg.tasks.find(t=>t.id==='OGE-13.1');
  assert.equal(task.choices?.length,4);
  assert.match(task.choices[1],/-2/);
  assert.deepEqual(task.answers,['2']);
 }
 if(n<=5){
  const cases=cfg.tasks.map(t=>[t.contextId,t.setId]).sort();
  if(practical)assert.deepEqual(cases,practical);
  else practical=cases;
 }
});
