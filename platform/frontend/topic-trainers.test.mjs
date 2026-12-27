import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/trainer-engine'; export * from './src/cabinet/shared/practice/topic-engine'; export * from './src/cabinet/shared/practice/math';"},write:false,bundle:true,format:'esm',platform:'node'});
const x=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
function independent(q,id,level){
 if(id==='logs'){
  let s=q.latex.replace(/\\log_\{(\d+)\}\{(\d+)\^\{(\d+)\}\}/g,(_,b,a,k)=>String(Math.log(a**k)/Math.log(b))).replace(/\\log_\{(\d+)\}(\d+)/g,(_,b,a)=>String(Math.log(a)/Math.log(b))).replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g,'($1)/($2)').replace(/\^\{([^{}]+)\}/g,'**($1)').replace(/\\cdot/g,'*');
  assert.match(s,/^[\d.()+*/ -]+$/);const expected=Function('return '+s)();assert.ok(Math.abs(expected-q.answer)<1e-8,q.latex);return;
 }
 const ps=[...q.latex.matchAll(/\((-?\d+);(-?\d+|t)\)/g)].map(v=>[+v[1],v[2]==='t'?'t':+v[2]]),[a,b]=ps,n=q.latex.match(/\d+/g).map(Number),answer=q.answer;
 if(level<=2){const actual=q.choices.find(c=>c.id===answer[0]).label;let expect;if(level===0)expect=[b[0]-a[0],b[1]-a[1]];if(level===1){const k=+q.latex.match(/(\d+)\\vec a$/)[1];expect=a.map(v=>v*k)}if(level===2){const sign=q.latex.includes('a+\\vec')?1:-1;expect=a.map((v,j)=>v+sign*b[j]);}assert.equal(actual,'('+expect.join(';')+')');}
 else if(level===3)assert.equal(answer,Math.hypot(...a));else if(level===4)assert.equal(answer,a[0]*b[0]+a[1]*b[1]);else if(level===5)assert.ok(Math.abs(answer-n[0]*n[1]*Math.cos(n[2]*Math.PI/180))<1e-8);else if(level===6)assert.equal(a[0]*b[0]+a[1]*answer,0);else{const k=+q.latex.match(/\((\d+)\\vec a/)[1];assert.equal(answer,a.reduce((s,v,j)=>s+v*(k*v+b[j]),0));}
}
test('12 log and 8 vector topics: 4000 deterministic questions independently verified',()=>{
 for(const id of ['logs','vectors'])for(let level=0;level<x.TOPIC_LEVELS[id].length;level++)for(let i=1;i<=200;i++){const c={id,mode:'learn',level},seed=Math.imul(i,0x9e3779b9),q=x.makeTopicQuestion(c,seed);assert.deepEqual(q,x.makeTopicQuestion(c,seed));assert.ok(x.parsePracticeMath(q.latex),q.latex);if(typeof q.answer==='number')assert.ok(x.checkQuestion(q,String(q.answer),[]));else assert.ok(x.checkQuestion(q,'',q.answer));independent(q,id,level);}
});
