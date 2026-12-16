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
 const page=read('OGA/'+n+'/gaid.html','utf8');
 const cfg=JSON.parse(page.match(/<script id="ogeData" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 const [,digest,data]=page.match(/<script id="ogeStandalonePayload" type="application\/octet-stream" data-sha256="([a-f0-9]{64})">([A-Za-z0-9+/=]+)<\/script>/);
 const raw=gunzipSync(Buffer.from(data,'base64'));
 assert.equal(createHash('sha256').update(raw).digest('hex'),digest);
 const {assets,imports,sourceImages}=JSON.parse(raw);
 assert.ok(imports['oge:oge-geometry-guide.js']&&imports['oge:oge-foundation-practice.js']);
 assert.ok(imports['oge:oge-foundation-personal-test.js'],'packed personal result flow missing');
 assert.ok(assets['oge-reference-pages/geometry.svg']&&assets['oge-reference-pages/algebra.svg']);
 assert.equal(cfg.exam,n);
 assert.equal(cfg.tasks.length,expected[n-1]);
 assert.equal(new Set(cfg.tasks.map(task=>task.id)).size,cfg.tasks.length);
 assert.deepEqual(cfg.tasks.map(task=>task.id),source.map(task=>task.id));
 assert(cfg.learning.theory.length>=3, 'teaching plan is missing');
 assert(cfg.learning.formulas.length>=2, 'formula matching is missing');
 assert(cfg.learning.lab?.options?.length>=2, 'mini-lab is missing');
 for(const [i,t] of cfg.tasks.entries()){
  const original=source[i];
  assert.equal(t.sourceId,original.sourceId);
  assert.equal(t.prototypeId,original.prototypeId);
  assert.deepEqual(t.sourceAnswers,original.acceptedAnswers);
  if(!t.ungraded)assert.deepEqual(t.answers,original.acceptedAnswers);
  if(t.sourceImageKey)assert.match(sourceImages[t.sourceImageKey],/^data:image\/webp;base64,/);
  if(n<=5){
   assert.equal(t.contextId,original.contextId);
   assert.equal(t.setId,original.setId);
   assert.equal(cfg.contexts[t.contextId].imageKey,original.contextRef);
   assert.match(sourceImages[cfg.contexts[t.contextId].imageKey],/^data:image\/webp;base64,/);
  }
 }
 if(n<=5){
  const cases=cfg.tasks.map(t=>[t.contextId,t.setId]).sort();
  if(practical)assert.deepEqual(cases,practical);
  else practical=cases;
 }
});
