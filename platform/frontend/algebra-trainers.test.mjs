import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/trainer-engine'; export * from './src/cabinet/shared/practice/topic-engine'; export * from './src/cabinet/shared/practice/math';"},write:false,bundle:true,format:'esm',platform:'node'});
const x=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const froot=s=>s.includes('√')?(s.startsWith('−')?-1:1)*Math.sqrt(+s.match(/\d+/)[0]):s.includes('/')?s.split('/').reduce((a,b)=>a/b):s.includes('∞')?s.startsWith('−')?-Infinity:Infinity:+s;const angleTicks=Object.fromEntries(Array.from({length:121},(_,i)=>i-40).map(n=>[x.angle(n),n]));
function expression(s){s=s.replace(/\\sqrt\{(\d+)\}/g,(_,n)=>String(Math.sqrt(+n)));s=s.replace(/\{\(([^{}]+)\)\}\^\{(\d+)\}/g,'($1)**$2').replace(/\^\{(\d+)\}/g,'**$1').replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g,'($1)/($2)').replace(/(\d)x/g,'$1*x').replace(/\)\(/g,')*(').replace(/(\*\*\d+|x)\(/g,'$1*(');assert.match(s,/^[\d.x()+*/ -]+$/);return Function('x','return '+s)}
const sign=n=>n===0?0:n>0?1:-1;
function norm(s){return s.replace(/\\sqrt\{(\d+)\}/g,(_,n)=>String(Math.sqrt(+n))).replace(/\\frac\{(\d+)\}\{([\d.]+)\}/g,(_,a,b)=>String(+a/+b))}
function val(s,x){return s==='x'?x:s.startsWith('x+')?x+Number(s.slice(2)):Number(s)}
function logCalc(s,x){const v=[...norm(s).matchAll(/\\log_\{([\d.x+]+)\}\{([\d.x+]+)\}/g)].map(m=>Math.log(val(m[2],x))/Math.log(val(m[1],x)));return v[0]-v[1]}
function source(q,level,z){const s=q.latex.split(',\\quad ')[0];let m;if(level===0){m=norm(s).match(/^\{([\d.]+)\}\^\{x\}-\{([\d.]+)\}\^\{(\d+)\}$/);return Math.pow(+m[1],z)-Math.pow(+m[2],+m[3]);}
if(level===2){if(s.startsWith('\\sqrt')){m=s.match(/\\sqrt\{x\+(\d+)\}-\\sqrt\{(\d+)\}/);if(z< -Number(m[1]))return NaN;return Math.sqrt(z+Number(m[1]))-Math.sqrt(Number(m[2]));}if(s.startsWith('|x|'))return Math.abs(z)-Number(s.slice(4));return z**3-Number(s.match(/-(\d+)$/)[1]);}
if(level===3){m=s.match(/\\log_\{x\+(\d+)\}/);const b=z+Number(m[1]);return b<=0||Math.abs(b-1)<1e-10?NaN:logCalc(s,z);}
if(z<=0)return NaN;if(level===4){m=s.match(/^\((-?\d+)\)/);return Number(m[1])*logCalc(s,z)}
if(level===6||level===8){m=s.match(/(\d+)\^\{x\}-(\d+)\^\{(\d+)\}/);const exp=Number(m[1])**z-Number(m[2])**Number(m[3]);return level===6?logCalc(s,z)*exp:exp===0?NaN:logCalc(s,z)/exp;}
return logCalc(s,z);}
function kernel(s){s=s.replace(/\)\(/g,')*(').replace(/x\(/g,'x*(').replace(/\)x/g,')*x');assert.match(s,/^[\d.x()+*/ -]+$/);return Function('x','return '+s)}
function rational(q,level){const xs=Array.from({length:193},(_,i)=>(i-64)/8).filter(z=>Number.isFinite(source(q,level,z)));assert.ok(xs.length>0);
 if(q.rationalInput){const p=q.rationalInput;assert.ok(x.checkQuestion(q,JSON.stringify(p),[]));assert.ok(!x.checkQuestion(q,JSON.stringify({...p,numerator:p.numerator+1}),[]));assert.ok(!x.checkQuestion(q,JSON.stringify({...p,domain:'all'}),[]));for(const z of xs){const e=p.coefficient*(z-p.numerator)/(p.denominator===null?1:z-p.denominator);assert.equal(sign(e),sign(source(q,level,z)),q.latex+' x='+z)}}
 else {const equivalent=q.choices.filter(c=>{const f=kernel(c.latex);return xs.every(z=>sign(f(z))===sign(source(q,level,z)))});assert.deepEqual(equivalent.map(c=>c.id),q.answer,q.latex);}
}
test('23 observed algebra topics: 4600 independent arithmetic/interval/root checks',()=>{for(const id of ['intervals','rationalization','trig'])for(let level=0;level<x.TOPIC_LEVELS[id].length;level++)for(let i=1;i<=200;i++){const cfg={id,mode:'learn',level},seed=Math.imul(i,0x9e3779b9),q=x.makeTopicQuestion(cfg,seed);assert.deepEqual(q,x.makeTopicQuestion(cfg,seed));assert.ok(x.parsePracticeMath(q.latex),q.latex);if(q.rationalInput)assert.ok(x.checkQuestion(q,JSON.stringify(q.rationalInput),[]));else if(typeof q.answer==='number')assert.ok(x.checkQuestion(q,String(q.answer),[]));else {assert.ok(q.answer.length);assert.equal(new Set(q.choices.map(c=>c.id)).size,q.choices.length);assert.ok(x.checkQuestion(q,'',q.answer));for(const c of q.choices)if(c.latex)assert.ok(x.parsePracticeMath(c.latex),c.latex);}
 if(id==='intervals'){const [,raw,op]=q.latex.match(/^(.*?)(\\geq|\\leq|>|<)0$/),fn=expression(raw);let expect=[];for(const c of q.choices){if(c.id==='empty')continue;if(c.id.startsWith('interval-')){const [a,b]=c.label.slice(1,-1).split('; ').map(froot),v=Number.isFinite(a)&&Number.isFinite(b)?(a+b)/2:Number.isFinite(a)?a+1:b-1;const n=fn(v);assert.equal(q.intervalGuide.intervals.find(i=>i.id===c.id).sign,sign(n));if((n>0)===(op==='>'||op==='\\geq'))expect.push(c.id)}else{const v=froot(c.label.split(' = ')[1]);assert.ok(Math.abs(fn(v))<1e-8,q.latex);if(op==='\\geq'||op==='\\leq')expect.push(c.id)}}if(!expect.length)expect=['empty'];assert.deepEqual(q.answer,expect,q.latex);assert.ok(q.intervalGuide.critical.length>0);for(const root of q.intervalGuide.critical){assert.ok(q.intervalGuide.candidates.some(c=>c.id===root.id));const v=froot(root.label);if(root.pole)assert.ok(!Number.isFinite(fn(v)));else assert.ok(Math.abs(fn(v))<1e-8);}}
 if(id==='trig'){const m=q.latex.match(/^\\(sin|cos|tan) x=(.+),\\quad x\\in ([[(])(.+);(.+)([\])])$/);assert.ok(m,q.latex);const vals={'0':0,'\\frac{1}{2}':.5,'-\\frac{1}{2}':-.5,'\\sqrt{3}':Math.sqrt(3),'-\\sqrt{3}':-Math.sqrt(3)};const expect=[];for(let n=angleTicks[m[4]]+(m[3]==='('?1:0);n<=angleTicks[m[5]]-(m[6]===')'?1:0);n++){const a=n*Math.PI/6;if(Math.abs(Math[m[1]](a)-vals[m[2]])<1e-8)expect.push(String(n))}assert.deepEqual(q.answer,expect.length?expect:['empty'],q.latex);assert.ok(q.choices.some(c=>c.id==='empty'));assert.equal(q.circle.left,angleTicks[m[4]]);assert.equal(q.circle.right,angleTicks[m[5]]);}
 if(id==='rationalization')rational(q,level);
}});
