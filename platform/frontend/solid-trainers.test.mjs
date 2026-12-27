import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url)),{outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/practice/trainer-engine';export * from './src/cabinet/shared/practice/topic-engine';export * from './src/cabinet/shared/practice/solid-engine';"},bundle:true,format:'esm',platform:'node',write:false});
const x=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),sub=(a,b)=>a.map((n,i)=>n-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],eps=1e-7;
const nonzero=a=>a.some(n=>Math.abs(n)>eps),close=(a,b)=>Math.abs(a-b)<eps,key=p=>p.map(x=>Math.round(x*1e7)).join(',');
const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);
function verify(q,level,difficulty){
 const f=q.figure,vert=new Map(f.vertices.map(p=>[p.id,p.xyz])),pts=new Map(f.points.map(p=>[p.id,p]));
 assert.equal(f.kind,'cutPoly');assert.ok(new Set(f.points.map(p=>p.id)).size===f.points.length);assert.equal(new Set(f.points.map(p=>key(p.xyz))).size,f.points.length,'all candidate points geometrically distinct');
 const polygon=f.cut.map(id=>pts.get(id).xyz),actual=new Set(polygon.map(key));assert.equal(actual.size,polygon.length);assert.ok(actual.size>=3);assert.ok(actual.size<=6);
 assert.ok(f.given.every(id=>f.cut.includes(id)));assert.ok(x.checkQuestion(q,'',q.answer));assert.ok(!x.checkQuestion(q,'',q.answer.slice(1)));assert.ok(!x.checkQuestion(q,'',[...q.answer,q.answer[0]]));
 const expected=new Set(),crossings=[];
 const vertexValues=[...vert.values()].map(v=>dot(v,f.normal)-f.offset);assert.ok(Math.min(...vertexValues)<0&&Math.max(...vertexValues)>0);
 // Independently enumerate edges from polygonal face adjacency.
 const es=new Map();for(const face of f.faces)for(let i=0;i<face.length;i++){const e=[face[i],face[(i+1)%face.length]].sort();es.set(e.join(':'),e)}
 assert.deepEqual(new Set(f.edges.map(e=>[...e].sort().join(':'))),new Set(es.keys()));
 for(const [aId,bId] of es.values()){
  const a=vert.get(aId),b=vert.get(bId),v0=dot(a,f.normal)-f.offset,v1=dot(b,f.normal)-f.offset;
  if(close(v0,0))expected.add(key(a));if(close(v1,0))expected.add(key(b));
  if(v0*v1<0){const t=v0/(v0-v1);const p=a.map((n,i)=>n+(b[i]-n)*t);expected.add(key(p));const A=Math.abs(Math.round(v0*2)),B=Math.abs(Math.round((v0-v1)*2));crossings.push(B/gcd(A,B));}
  const candidates=f.points.filter(p=>p.edgeIds?.join(':')===[aId,bId].join(':'));
  assert.equal(candidates.length,difficulty==='easy'?1:difficulty==='normal'?2:3);
  for(const p of candidates){const [a,b]=p.ratio.split('/').map(Number),ratio=a/b;assert.ok(0<ratio&&ratio<1);assert.equal(key(p.xyz),key(vert.get(aId).map((v,j)=>v+(vert.get(bId)[j]-v)*ratio)))}
 }
 assert.deepEqual(actual,expected);
 assert.ok(polygon.every(p=>close(dot(p,f.normal),f.offset)));
 const signs=polygon.map((a,j)=>dot(cross(sub(polygon[(j+1)%polygon.length],a),sub(polygon[(j+2)%polygon.length],polygon[(j+1)%polygon.length])),f.normal));assert.ok(signs.every(s=>Math.sign(s)===Math.sign(signs[0])&&Math.abs(s)>eps));
 if(difficulty==='easy'){assert.ok(actual.size<=4);assert.ok(crossings.every(n=>n<=2))}
 if(difficulty==='normal'){assert.ok(crossings.every(n=>n<=3));assert.ok(crossings.includes(3)||actual.size>=5)}
 if(difficulty==='hard'){assert.ok(crossings.every(n=>n<=6));assert.ok(crossings.some(n=>n>=4))}
 const gs=f.given.map(id=>pts.get(id).xyz);
 if(level<4){assert.equal(gs.length,3);assert.ok(nonzero(cross(sub(gs[1],gs[0]),sub(gs[2],gs[0]))))}
 if(level===1){
  const normals=f.faces.map(face=>({normal:cross(sub(vert.get(face[1]),vert.get(face[0])),sub(vert.get(face[2]),vert.get(face[0]))),face}));
  assert.ok(normals.some((a,i)=>normals.slice(i+1).some(b=>!nonzero(cross(a.normal,b.normal))&&[a,b].every(({face})=>{const values=face.map(id=>dot(vert.get(id),f.normal)-f.offset);return Math.min(...values)<0&&Math.max(...values)>0}))))
 }
 if(level===4){assert.equal(gs.length,2);assert.equal(f.relation.kind,'parallel-line');const [a,b]=f.relation.ids.map(id=>vert.get(id)),d=sub(b,a);assert.ok(close(dot(d,f.normal),0));assert.ok(nonzero(cross(sub(gs[1],gs[0]),d)))}
 if(level===5){assert.equal(gs.length,1);assert.equal(f.relation.kind,'parallel-face');const [a,b,c]=f.relation.ids.map(id=>vert.get(id));assert.ok(!nonzero(cross(cross(sub(b,a),sub(c,a)),f.normal)))}
 if(level===6){assert.equal(gs.length,1);assert.equal(f.relation.kind,'perpendicular-line');const [a,b]=f.relation.ids.map(id=>vert.get(id));assert.ok(!nonzero(cross(sub(b,a),f.normal)))}
}
test('five exact polyhedra, three difficulty levels and seven geometric methods (where applicable)',()=>{
 let count=0;for(const [solid] of x.SOLID_OPTIONS)for(const level of x.sectionLevelsFor(solid))for(const [difficulty] of x.SECTION_DIFFICULTIES)for(let seed=1;seed<=30;seed++){
  const cfg={id:'sections',mode:'learn',level,sectionSolid:solid,sectionDifficulty:difficulty};const q=x.makeTopicQuestion(cfg,Math.imul(seed,0x9e3779b9));verify(q,level,difficulty);assert.deepEqual(q,x.makeTopicQuestion(cfg,Math.imul(seed,0x9e3779b9)));count++;
 }
 assert.equal(count,2970);
 const seen=new Set();for(let i=0;i<150;i++){const q=x.makeTopicQuestion({id:'sections',mode:'learn',level:null,sectionSolid:'mixed',sectionDifficulty:'hard'},i*123791);seen.add(q.figure.solid);assert.ok(q.figure.given.every(id=>q.figure.cut.includes(id)));}assert.equal(seen.size,5);
});
