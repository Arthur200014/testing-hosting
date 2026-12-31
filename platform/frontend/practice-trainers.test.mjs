import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/trainer-engine'; export * from './src/cabinet/shared/practice/math';"},write:false,bundle:true,format:'esm',platform:'node'});
const {TRAINERS,makeQuestion,checkQuestion,angle,parsePracticeMath}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const near=(a,b)=>Math.abs(a-b)<1e-10;
const coords={A:[0,0,0],B:[1,0,0],C:[1,1,0],D:[0,1,0],A1:[0,0,1],B1:[1,0,1],C1:[1,1,1],D1:[0,1,1]};
const sub=(a,b)=>a.map((x,i)=>x-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const angleTicks=Object.fromEntries(Array.from({length:61},(_,i)=>i-25).map(n=>[angle(n),n]));
test('all 10 trainers: 300 deterministic examples each, accurate math and exact answer gates',()=>{
 for(const {id} of TRAINERS)for(let seed=1;seed<=300;seed++){
  const q=makeQuestion(id,Math.imul(seed,0x9e3779b9));assert.deepEqual(q,makeQuestion(id,Math.imul(seed,0x9e3779b9)));
  assert.ok(q.instruction&&q.explanation);if(q.latex)assert.ok(parsePracticeMath(q.latex),q.latex);
  if(typeof q.answer==='number'){
   assert.ok(Number.isFinite(q.answer));assert.ok(checkQuestion(q,String(q.answer),[]));assert.ok(checkQuestion(q,String(q.answer).replace('.',','),[]));assert.equal(checkQuestion(q,String(q.answer+1),[]),false);assert.equal(checkQuestion(q,'',[]),false);
  }else{assert.ok(q.answer.length);assert.equal(new Set(q.choices.map(c=>c.id)).size,q.choices.length);assert.ok(q.answer.every(a=>q.choices.some(c=>c.id===a)));assert.ok(checkQuestion(q,'',[...q.answer].reverse()));assert.equal(checkQuestion(q,'',[]),false);for(const c of q.choices)if(c.latex)assert.ok(parsePracticeMath(c.latex));}
  if(id==='logs'){const m=[...q.latex.matchAll(/\\log_\{(\d+)\}(\d+)/g)],vals=m.map(v=>Math.log(Number(v[2]))/Math.log(Number(v[1])));let expect=vals[0];if(vals.length===2)expect+=q.latex.includes('+')?vals[1]:-vals[1];else if(/^\d+\\log/.test(q.latex))expect*=Number(q.latex.match(/^\d+/)[0]);assert.ok(near(q.answer,expect),q.latex);}
  if(id==='intervals'){const m=q.latex.match(/^((?:\(x[+-]\d+\)|x))((?:\(x[+-]\d+\)|x))(>|<|\\geq|\\leq)0$/);assert.ok(m,q.latex);const roots=[m[1],m[2]].map(v=>v==='x'?0:-Number(v.slice(2,-1)));const [a,b]=roots;const op=m[3],pos=op==='>'||op==='\\geq',strict=op==='>'||op==='<';assert.deepEqual(q.answer,[(pos?'outside':'inside')+'-'+(strict?'open':'closed')]);assert.ok(a<b);}
  if(id==='rationalization'){const m=[...q.latex.matchAll(/\\log_\{(?:(\d+)|\\frac\{1\}\{(\d+)\})\}(\d+)/g)];assert.equal(m.length,2);const [x,y]=m.map(v=>Math.log(Number(v[3]))/Math.log(v[1]?Number(v[1]):1/Number(v[2])));assert.deepEqual(q.answer,[near(x,y)?'eq':x>y?'gt':'lt']);}
  if(id==='trig'){const m=q.latex.match(/^\\sin x=(.+),\\quad x\\in ([[(])(.+);(.+)([\])])$/);assert.ok(m,q.latex);const sines={'0':0,'\\frac{1}{2}':.5,'-\\frac{1}{2}':-.5,'\\frac{\\sqrt{3}}{2}':Math.sqrt(3)/2,'1':1,'-1':-1};const low=angleTicks[m[3]],high=angleTicks[m[4]];assert.ok(Number.isInteger(low)&&Number.isInteger(high));const expected=[];for(let n=low+(m[2]==='('?1:0);n<=high-(m[5]===')'?1:0);n++)if(near(Math.sin(n*Math.PI/6),sines[m[1]]))expected.push(String(n));assert.deepEqual([...q.answer].sort(),expected.sort());}
  if(id==='vectors'){const m=[...q.latex.matchAll(/\((-?\d+);(-?\d+)\)/g)].map(v=>v.slice(1).map(Number));assert.equal(m.length,2);assert.equal(q.answer,dot(m[0],m[1]));}
  if(id==='triangle'){const f=q.figure;assert.equal(f.kind,'triangle');const [a,b,c]=[f.ab,f.ac,f.bc].map(n=>n==='?'?q.answer:Number(n));assert.equal(a*a+b*b,c*c);assert.equal([f.ab,f.ac,f.bc].filter(n=>n==='?').length,1);}
  if(id==='sections'){const f=q.figure;assert.equal(f.kind,'cube');const [p,a,b]=f.given.map(v=>coords[v]),normal=cross(sub(a,p),sub(b,p));assert.ok(dot(normal,normal)>0);const expected=Object.keys(coords).filter(v=>dot(normal,sub(coords[v],p))===0);assert.deepEqual([...q.answer].sort(),expected.sort());for(const [v,a] of Object.entries(coords))for(const [w,b] of Object.entries(coords))if(dot(sub(a,b),sub(a,b))===1)assert.ok(dot(normal,sub(a,p))*dot(normal,sub(b,p))>=0,id+' '+v+w+' crosses edge interior');}
  if(id==='mental'){const m=q.latex.match(/\d+/g).map(Number);assert.equal(q.answer,q.latex.includes('\\%')?m[0]*m[1]/100:q.latex.includes('\\cdot')?m[0]*m[1]:m[0]+m[1]);}
 }
});

// The existing CI entry exercises each independently verified trainer family.
import './mental-trainers.test.mjs';
import './topic-trainers.test.mjs';
import './algebra-trainers.test.mjs';
import './geometry-trainers.test.mjs';
import './solid-trainers.test.mjs';

import './absolute-log-trainers.test.mjs';
import './probability-moments-trainers.test.mjs';
