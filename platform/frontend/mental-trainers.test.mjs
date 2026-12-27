import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/trainer-engine'; export * from './src/cabinet/shared/practice/mental-engine'; export * from './src/cabinet/shared/practice/math';"},write:false,bundle:true,format:'esm',platform:'node'});
const x=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
function independently(q){const n=q.latex.match(/\d+/g).map(Number);if(q.latex.startsWith('\\frac')||q.latex.includes('\\div'))return n[0]/n[1];if(q.latex.includes('^{2}'))return n[0]**2;if(q.latex.startsWith('\\sqrt'))return Math.sqrt(n[0]);if(q.latex.startsWith('('))return q.latex.includes('\\cdot')?(n[0]*n[1]+n[2])*n[3]:(n[0]-n[1])*(n[2]+n[3]);return n.reduce((a,b)=>a*b,1);}
test('7 genuine methods, mixed practice and chains are deterministic and independently correct',()=>{
 for(const mode of x.MENTAL_MODES)for(const method of (mode.id==='method'?x.MENTAL_METHODS:[x.MENTAL_METHODS[0]]))for(let i=1;i<=500;i++){
  const config={mode:mode.id,method:method.id,limit:10},seed=Math.imul(i,0x9e3779b9);
  const q=x.makeMentalQuestion(config,seed);
  assert.deepEqual(q,x.makeMentalQuestion(config,seed));assert.ok(x.parsePracticeMath(q.latex),q.latex);assert.equal(q.answer,independently(q),q.latex);
  assert.ok(q.explanation.length>20);assert.ok(x.checkQuestion(q,String(q.answer),[]));assert.ok(x.checkQuestion(q,String(q.answer).replace('.',','),[]));assert.equal(x.checkQuestion(q,String(q.answer+1),[]),false);
 }
});
test('resume schema and limit guards reject corrupt state',()=>{
 const state={config:x.DEFAULT_MENTAL,seed:42,index:1,score:1,value:'',selected:[],verdict:null,explain:false};
 assert.ok(x.validMentalResume(state));for(const bad of [{seed:-1},{index:11},{score:2},{config:{mode:'bogus'}},{selected:['x']},{verdict:'right',explain:false},{value:'x'.repeat(25)}])assert.equal(x.validMentalResume({...state,...bad}),false);
 for(const limit of x.ROUND_LIMITS)assert.ok(x.validMentalConfig({...x.DEFAULT_MENTAL,limit}));
});
