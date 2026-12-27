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
function norm(s){return s.replace(/\\sqrt\{(\d+)\}/g,(_,n)=>String(Math.sqrt(+n))).replace(/\\frac\{(\d+)\}\{([\d.]+)\}/g,(_,a,b)=>String(+a/+b))}
function logCalc(s,value=null){const v=[...norm(s).matchAll(/\\log_\{([\d.x]+)\}\{([\d.x]+)\}/g)].map(m=>Math.log(m[2]==='x'?value:+m[2])/Math.log(m[1]==='x'?value:+m[1]));return v[0]-v[1]}
function sign(n){return Math.abs(n)<1e-12?0:n>0?1:-1}
function rational(q,level){let s=q.latex,ans;const v=q.answer;if(level===0){const m=norm(s).match(/^\{([\d.]+)\}\^\{(\d+)\}-\{([\d.]+)\}\^\{(\d+)\}$/);ans=Math.pow(+m[1],+m[2])-Math.pow(+m[3],+m[4])}
else if(level===1||level===5)ans=logCalc(s);
else if(level===2){const [a,b]=s.match(/\d+/g).map(Number);ans=Math.sqrt(a)-Math.sqrt(b)}
else if(level===3){const m=s.match(/x=\\frac\{(\d+)\}\{(\d+)\}$/);ans=logCalc(s,+m[1]/+m[2])}
else if(level===4){const c=+s.match(/^\((-?\d+)\)/)[1];ans=c*logCalc(s)}
else if(level===6){const m=s.match(/\)\((\d+)\^\{(\d+)\}-(\d+)\^\{(\d+)\}\)$/);ans=logCalc(s)*(Math.pow(+m[1],+m[2])-Math.pow(+m[3],+m[4]))}
else {if(level===7){const u=+norm(s).match(/-\\log_\{[\d.]+\}\{(\d+)\}/)[1];for(const z of [.5,u,u+.5])assert.equal(sign(logCalc(s,z)),sign(v*(z-u)));}else{const u=+norm(s).match(/-\\log_\{[\d.]+\}\{(\d+)\}/)[1],m=s.match(/\}\{(\d+)\^\{x\}-(\d+)\^\{(\d+)\}\}$/),b=+m[3],a=+m[1];for(const z of [.5,u+.1,b+.1])assert.equal(sign(logCalc(s,z)/(a**z-a**b)),sign(v*(z-u)/(z-b)));}return;}
assert.deepEqual(v,[ans<0?'negative':ans>0?'positive':'zero'],q.latex);}
test('23 observed algebra topics: 4600 independent arithmetic/interval/root checks',()=>{for(const id of ['intervals','rationalization','trig'])for(let level=0;level<x.TOPIC_LEVELS[id].length;level++)for(let i=1;i<=200;i++){const cfg={id,mode:'learn',level},seed=Math.imul(i,0x9e3779b9),q=x.makeTopicQuestion(cfg,seed);assert.deepEqual(q,x.makeTopicQuestion(cfg,seed));assert.ok(x.parsePracticeMath(q.latex),q.latex);if(typeof q.answer==='number')assert.ok(x.checkQuestion(q,String(q.answer),[]));else {assert.ok(q.answer.length);assert.equal(new Set(q.choices.map(c=>c.id)).size,q.choices.length);assert.ok(x.checkQuestion(q,'',q.answer));for(const c of q.choices)if(c.latex)assert.ok(x.parsePracticeMath(c.latex),c.latex);}
 if(id==='intervals'){const [,raw,op]=q.latex.match(/^(.*?)(\\geq|\\leq|>|<)0$/),fn=expression(raw);let expect=[];for(const c of q.choices){if(c.id==='empty')continue;if(c.id.startsWith('interval-')){const [a,b]=c.label.slice(1,-1).split('; ').map(froot),v=Number.isFinite(a)&&Number.isFinite(b)?(a+b)/2:Number.isFinite(a)?a+1:b-1;const n=fn(v);if((n>0)===(op==='>'||op==='\\geq'))expect.push(c.id)}else{const v=froot(c.label.split(' = ')[1]);assert.ok(Math.abs(fn(v))<1e-8,q.latex);if(op==='\\geq'||op==='\\leq')expect.push(c.id)}}if(!expect.length)expect=['empty'];assert.deepEqual(q.answer,expect,q.latex);}
 if(id==='trig'){const m=q.latex.match(/^\\(sin|cos|tan) x=(.+),\\quad x\\in ([[(])(.+);(.+)([\])])$/);assert.ok(m,q.latex);const vals={'0':0,'\\frac{1}{2}':.5,'-\\frac{1}{2}':-.5,'\\sqrt{3}':Math.sqrt(3),'-\\sqrt{3}':-Math.sqrt(3)};const expect=[];for(let n=angleTicks[m[4]]+(m[3]==='('?1:0);n<=angleTicks[m[5]]-(m[6]===')'?1:0);n++){const a=n*Math.PI/6;if(Math.abs(Math[m[1]](a)-vals[m[2]])<1e-8)expect.push(String(n))}assert.deepEqual(q.answer,expect.length?expect:['empty'],q.latex);}
 if(id==='rationalization')rational(q,level);
}});
