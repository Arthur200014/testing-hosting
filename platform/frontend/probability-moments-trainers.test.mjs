import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/probability-moments-engine'; export * from './src/cabinet/shared/practice/trainer-engine'; export * from './src/cabinet/shared/practice/math';"},write:false,bundle:true,format:'esm',platform:'node'});
const x=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

// Independent exact arithmetic (BigInt fractions), parsing the displayed data
// rather than trusting generator internals or separately exported metadata.
function gcd(a,b){if(a<0n)a=-a;while(b){const t=a%b;a=b;b=t;}return a||1n}
function R(n,d=1n){n=BigInt(n);d=BigInt(d);if(d<0n){n=-n;d=-d;}const g=gcd(n,d);return [n/g,d/g]}
const add=(a,b)=>R(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
const neg=a=>R(-a[0],a[1]);const sub=(a,b)=>add(a,neg(b));
const mul=(a,b)=>R(a[0]*b[0],a[1]*b[1]);const div=(a,b)=>R(a[0]*b[1],a[1]*b[0]);
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const num=a=>Number(a[0])/Number(a[1]);
function read(v){v=v.replace('{,}',',');let m=v.match(/^(-?)\\frac\{(\d+)\}\{(\d+)\}$/);if(m)return R(BigInt(m[2])*(m[1]? -1n:1n),BigInt(m[3]));assert.match(v,/^-?\d+(?:,\d+)?$/);m=v.match(/^(-?)(\d+)(?:,(\d+))?$/);const tail=m[3]??'',d=10n**BigInt(tail.length);return R((BigInt(m[2])*d+BigInt(tail||'0'))*(m[1]?-1n:1n),d)}
function readTable(t){const m=t.match(/^\\begin\{array\}\{c\|c+\}x&(.+?)\\\\ P\(X=x\)&(.+?)\\end\{array\}(.*)$/);assert.ok(m,t);return {values:m[1].split('&'),probabilities:m[2].split('&'),suffix:m[3]};}
function independent(q,level){
 if(level<=5){
  const {values,probabilities,suffix}=readTable(q.latex);
  assert.equal(new Set(values).size,values.length);
  const ps=probabilities.map(v=>v==='p'?null:read(v));for(const p of ps)if(p)assert.ok(num(p)>0&&num(p)<1,q.latex);
  if(level===2){assert.equal(ps.filter(v=>v===null).length,1);const known=ps.filter(Boolean).reduce(add,R(0));const a=sub(R(1),known);assert.ok(num(a)>0&&num(a)<1);return a;}
  assert.ok(eq(ps.reduce(add,R(0)),R(1)),q.latex);
  if(level===3){assert.equal(values.filter(v=>v==='t').length,1);const known=values.findIndex(v=>v!=='t'),unknown=1-known;const m=suffix.match(/^\\qquad E\(X\)=(.+)$/);assert.ok(m,suffix);return div(sub(read(m[1]),mul(read(values[known]),ps[known])),ps[unknown]);}
  const xs=values.map(read);const mean=xs.reduce((sum,v,j)=>add(sum,mul(v,ps[j])),R(0));
  if(level===0||level===1)return mean;
  // Direct E((X−EX)²), independent from generator's raw second-moment formula.
  return xs.reduce((sum,v,j)=>{const d=sub(v,mean);return add(sum,mul(mul(d,d),ps[j]))},R(0));
 }
 if(level===6){const m=q.latex.match(/^D\(X\)=(.+)$/);const d=read(m[1]);assert.ok(d[0]>0n);const answer=read(String(q.answer).replace('.',','));assert.ok(eq(mul(answer,answer),d));return answer}
 if(level===7||level===8){const m=q.latex.match(/^[ED]\(X\)=(.+?),\\quad Y=(-?\d+)X([+-]\d+)$/);assert.ok(m,q.latex);const a=R(m[2]),b=R(m[3]),v=read(m[1]);return level===7?add(mul(a,v),b):mul(mul(a,a),v)}
 if(level===9||level===10){const m=q.latex.match(/^E\(X\)=(-?\d+),\\quad D\(X\)=(.+?),\\quad P\(\|X-E\(X\)\|(\\geq |<)(\d+)\)$/);assert.ok(m,q.latex);assert.equal(m[3],level===9?'\\geq ':'<');const varX=read(m[2]),t=R(m[4]),bound=div(varX,mul(t,t));assert.ok(num(bound)>0&&num(bound)<1);assert.match(q.instruction,/оценка, не точное/);return level===9?bound:sub(R(1),bound)}
 const m=q.latex.match(/^D\(X\)=(.+?),\\quad P\(\|X-E\(X\)\|<t\)\\geq (.+)$/);assert.ok(m,q.latex);const varX=read(m[1]),target=read(m[2]),radiusSquared=div(varX,sub(R(1),target));const ans=read(String(q.answer).replace('.',','));assert.ok(num(target)>0&&num(target)<1);assert.ok(num(ans)>0);assert.ok(eq(mul(ans,ans),radiusSquared));assert.match(q.instruction,/наименьшее положительное t/);return ans;
}

test('12 TAS probability-moment types: 12000 deterministic exact independent checks',()=>{
 assert.equal(x.MOMENT_LEVELS.length,12);
 for(let level=0;level<x.MOMENT_LEVELS.length;level++){
  const distinct=new Set();
  for(let i=0;i<1000;i++){
   const seed=(Math.imul(i,0x9e3779b9)+0x7531)>>>0,q=x.momentQuestion(level,seed);
   assert.deepEqual(q,x.momentQuestion(level,seed));
   assert.equal(q.mode,'integer');assert.ok(Number.isFinite(q.answer));
   assert.ok(x.parsePracticeMath(q.latex),q.latex);
   assert.equal(q.answer,num(independent(q,level)),q.latex);
   assert.ok(x.checkQuestion(q,String(q.answer),[]),q.latex);
   assert.ok(x.checkQuestion(q,String(q.answer).replace('.',','),[]),q.latex);
   assert.ok(!x.checkQuestion(q,String(q.answer+1),[]),q.latex);
   for(const malformed of ['', 'NaN','Infinity','1e3','1/2','0,0,1','--1','1+2','abc'])assert.ok(!x.checkQuestion(q,malformed,[]),malformed);
   assert.match(q.explanation,/Ответ:/);assert.ok(!/(ФИПИ|bank-zadach|СОУ КЕГЭ)/i.test(q.instruction+' '+q.explanation));
   distinct.add(q.latex);
  }
  assert.ok(distinct.size>20, 'Недостаточно разнообразия для уровня '+level+': '+distinct.size);
 }
});
test('mixed level and strict input validation',()=>{
 for(const seed of [0,1,42,0xffffffff])assert.deepEqual(x.momentQuestion(null,seed),x.momentQuestion(null,seed));
 for(const invalid of [-1,12,1.5,NaN,Infinity,'0',undefined])assert.throws(()=>x.momentQuestion(invalid,42),RangeError);
 for(const invalid of [-1,0x100000000,1.5,NaN,Infinity,'1',undefined])assert.throws(()=>x.momentQuestion(0,invalid),RangeError);
});
