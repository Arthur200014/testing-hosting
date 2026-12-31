import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/log-absolute-engine'; export * from './src/cabinet/shared/practice/trainer-engine'; export * from './src/cabinet/shared/practice/math';"},write:false,bundle:true,format:'esm',platform:'node'});
const x=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

// Independent direct expression reader limited to the exact generated notation.
// No access to generator internals, no expression evaluation/code execution.
function group(s,i){
 assert.equal(s[i],'{');let depth=1,j=i+1;
 while(depth&&j<s.length){if(s[j]==='{')depth++;if(s[j]==='}')depth--;j++}
 assert.equal(depth,0);return {value:s.slice(i+1,j-1),end:j};
}
function numeric(s){const a=s.match(/^(-?)\\frac\{(\d+)\}\{(\d+)\}$/);if(a)return (a[1]?-1:1)*Number(a[2])/Number(a[3]);assert.match(s,/^-?\d+$/);return Number(s)}
function expression(s){
 const m=s.match(/^\\left\|x(?:([+-])(\d+))?\\right\|$/);
 if(m){const shift=m[1]==='+'?Number(m[2]):m[1]==='-'?-Number(m[2]):0;return {kind:'absolute',center:-shift,value:z=>Math.abs(z+shift)}}
 const constant=numeric(s);return {kind:'number',constant,value:()=>constant};
}
function parse(s){
 assert.ok(s.startsWith('\\log_'),s);
 const base=group(s,5);let arg,end;
 if(s[base.end]==='{'){const g=group(s,base.end);arg=g.value;end=g.end}
 else{const marker='\\right|';end=s.indexOf(marker,base.end)+marker.length;assert.ok(end>base.end);arg=s.slice(base.end,end)}
 const suffix=s.slice(end),m=suffix.match(/^(\\geq|\\leq|>|<|=)(-?\d+)$/);
 if(suffix)assert.ok(m,suffix);
 return {base:expression(base.value),arg:expression(arg),op:m?.[1]??null,rhs:m?Number(m[2]):null};
}
const EPS=1e-8;
function domain(p,z){const b=p.base.value(z),a=p.arg.value(z);return b>EPS&&Math.abs(b-1)>EPS&&a>EPS}
function holds(p,z){
 if(!domain(p,z))return false;
 const d=Math.log(p.arg.value(z))/Math.log(p.base.value(z))-p.rhs;
 switch(p.op){case '=':return Math.abs(d)<EPS;case '>':return d>EPS;case '<':return d< -EPS;case '\\geq':return d>=-EPS;case '\\leq':return d<=EPS;default:throw new Error('op missing')}
}
const val=s=>s.includes('/')?s.split('/').map(Number).reduce((a,b)=>a/b):s.includes('∞')?s.startsWith('−')||s.startsWith('-')?-Infinity:Infinity:Number(s);
function intervalSet(label){
 if(label==='Нет решений')return [];
 return label.split(' ∪ ').map(s=>{const [l,h]=s.slice(1,-1).split('; ').map(val);assert.ok(l<h,s);return {l,h,lc:s.startsWith('['),hc:s.endsWith(']')}})
}
function member(set,z){return set.some(i=>(i.lc?z>=i.l-EPS:z>i.l+EPS)&&(i.hc?z<=i.h+EPS:z<i.h-EPS))}
function candidates(q){return q.choices.filter(c=>c.id!=='empty').map(c=>({...c,z:val(c.id)}))}
function exactExpectedRoots(p){
 if(p.base.kind==='number'&&p.arg.kind==='absolute'){
  const rad=p.base.constant**p.rhs;return [p.arg.center-rad,p.arg.center+rad]
 }
 if(p.base.kind==='absolute'&&p.arg.kind==='number'){
  const rad=p.arg.constant**(1/p.rhs);return [p.base.center-rad,p.base.center+rad]
 }
 assert.equal(p.base.kind,'absolute');assert.equal(p.arg.kind,'absolute');assert.notEqual(p.base.center,p.arg.center);
 const mid=(p.base.center+p.arg.center)/2;return domain(p,mid)?[mid]:[];
}
test('9 original TAS absolute-log topics: 2700 deterministic independent direct-log checks',()=>{
 assert.equal(x.ABS_LOG_LEVELS.length,9);
 let all=0,empty=0,inverse=0,coincident=0,strict=0;
 for(let level=0;level<9;level++){
  const distinct=new Set();
  for(let n=1;n<=300;n++){
   const seed=Math.imul(n,0x9e3779b9),q=x.absoluteLogQuestion(level,seed),p=parse(q.latex);
   assert.deepEqual(q,x.absoluteLogQuestion(level,seed));all++;distinct.add(q.latex);
   assert.ok(x.parsePracticeMath(q.latex),q.latex);
   assert.ok(q.explanation.length>=35);assert.ok(q.answer.length);
   assert.equal(new Set(q.choices.map(c=>c.id)).size,q.choices.length);
   assert.equal(new Set(q.choices.map(c=>c.label)).size,q.choices.length);
   assert.ok(x.checkQuestion(q,'',q.answer),q.latex);
   if(q.mode==='one')assert.equal(q.answer.length,1);
   const falseChoice=q.choices.find(c=>!q.answer.includes(c.id));if(falseChoice)assert.ok(!x.checkQuestion(q,'',[falseChoice.id]),q.latex);
   for(const c of q.choices)if(c.latex)assert.ok(x.parsePracticeMath(c.latex),c.latex);
   if(p.base.kind==='number'&&p.base.constant<1)inverse++;
   if(level<=2){
    assert.equal(p.op,null);
    const expected=candidates(q).filter(c=>!domain(p,c.z)).map(c=>c.id);
    assert.deepEqual(new Set(q.answer),new Set(expected),q.latex);
    // All actual forbidden center/offset points must be present in the choices.
    const expectedPoints=p.base.kind==='absolute'?[p.base.center,p.base.center-1,p.base.center+1]:[];
    if(p.arg.kind==='absolute')expectedPoints.push(p.arg.center);
    const distinctPoints=[...new Set(expectedPoints)];
    if(level===2&&distinctPoints.length<4)coincident++;
    assert.deepEqual([...new Set(expected.map(id=>val(id)))].sort((a,b)=>a-b),distinctPoints.sort((a,b)=>a-b),q.latex);
   }else if(level<=5){
    const roots=exactExpectedRoots(p).sort((a,b)=>a-b);
    const expected=candidates(q).filter(c=>holds(p,c.z)).map(c=>c.id);
    assert.deepEqual(new Set(q.answer),new Set(expected.length?expected:['empty']),q.latex);
    assert.deepEqual(expected.map(val).sort((a,b)=>a-b).map(v=>Math.round(v*1e8)||0),roots.map(v=>Math.round(v*1e8)||0),q.latex);
    if(!roots.length)empty++;
   }else if(level<=7){
    const right=q.choices.find(c=>c.id===q.answer[0]);
    const sets=q.choices.map(c=>({id:c.id,set:intervalSet(c.label)}));
    const endpoints=[...new Set(sets.flatMap(s=>s.set.flatMap(i=>[i.l,i.h])).filter(Number.isFinite))].sort((a,b)=>a-b);
    const points=[...endpoints,...endpoints.slice(1).map((v,i)=>(endpoints[i]+v)/2),endpoints[0]-1,endpoints.at(-1)+1,...Array.from({length:257},(_,i)=>(i-128)/8)];
    const correctSets=sets.filter(c=>points.every(z=>member(c.set,z)===holds(p,z)));
    assert.deepEqual(correctSets.map(c=>c.id),[right.id],q.latex+' '+right.label);
    // Specifically check every ODZ hole stays excluded.
    if(p.base.kind==='absolute')for(const z of [p.base.center-1,p.base.center,p.base.center+1])assert.ok(!member(intervalSet(right.label),z));
    if(p.arg.kind==='absolute')assert.ok(!member(intervalSet(right.label),p.arg.center));
    if(p.op==='>'||p.op==='<')strict++;
   }else{
    const expected=candidates(q).filter(c=>holds(p,c.z)).map(c=>c.id);
    assert.deepEqual(new Set(q.answer),new Set(expected.length?expected:['empty']),q.latex);
   }
  }
  assert.ok(distinct.size>=30,'level '+level+' lacks variation: '+distinct.size);
 }
 assert.equal(all,2700);assert.ok(empty>0&&inverse>0&&coincident>0&&strict>0);
 console.log({all,empty,inverse,coincident,strict});
});
