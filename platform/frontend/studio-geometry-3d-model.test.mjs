import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const bundled=await build({entryPoints:[fileURLToPath(new URL('./src/cabinet/shared/studio/geometry-model.ts',import.meta.url))],bundle:true,format:'esm',write:false,logLevel:'silent'});
const {createStudioGeometryPreset,studioGeometryPresets,projectStudioGeometry,groupedStudioGeometryLabels,studioGeometryViews,geometryViewport}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const near=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

test('all five native geometry templates: bounds, unique named vertices, precise wireframe incidence',()=>{
 const expected={cube:[8,12],cuboid:[8,12],pyramid:[5,8],prism:[6,9],tetrahedron:[4,6]};
 for(const {id} of studioGeometryPresets){
  const fig=createStudioGeometryPreset(id),[v,e]=expected[id];
  assert.equal(fig.vertices.length,v);assert.equal(fig.edges.length,e);
  assert.equal(new Set(fig.vertices.map(p=>p.label)).size,v);
  assert.equal(new Set(fig.vertices.map(p=>JSON.stringify([p.x,p.y,p.z]))).size,v);
  assert.equal(new Set(fig.edges.map(p=>[p.from,p.to].sort().join(','))).size,e);
  for(const {from,to} of fig.edges){
   assert.ok(Number.isInteger(from)&&Number.isInteger(to)&&from>=0&&to>=0&&from<v&&to<v&&from!==to);
   assert.ok(distance(fig.vertices[from],fig.vertices[to])>0);
  }
  assert.notStrictEqual(fig,createStudioGeometryPreset(id));
 }
 for(const id of ['cube','tetrahedron']){
  const fig=createStudioGeometryPreset(id);
  for(const {from,to} of fig.edges)near(distance(fig.vertices[from],fig.vertices[to]),2);
 }
});

test('orthographic camera: plan and front view preserve actual in-plane length ratios, not perspective',()=>{
 const fig=createStudioGeometryPreset('cuboid'),top=projectStudioGeometry(fig.vertices,studioGeometryViews.top);
 const [a,b,c,d,aa,bb,cc,dd]=top.vertices;
 near(b.x-a.x,top.scale*4);near(b.y,a.y);
 near(c.y-b.y,-top.scale*2);near(c.x,b.x);
 near(d.x,a.x);near(aa.x,a.x);near(aa.y,a.y);near(bb.x,b.x);near(cc.y,c.y);near(dd.y,d.y);
 near(aa.depth-a.depth,3);
 const front=projectStudioGeometry(fig.vertices,studioGeometryViews.side);
 near(front.vertices[1].x-front.vertices[0].x,front.scale*4);
 near(front.vertices[4].y-front.vertices[0].y,-front.scale*3);
 near(front.vertices[3].x,front.vertices[0].x);near(front.vertices[3].y,front.vertices[0].y);
 near(top.scale,front.scale);
 assert.equal(groupedStudioGeometryLabels(top).length,4);
 assert.deepEqual(groupedStudioGeometryLabels(top).map(p=>p.labels.sort()).sort(),[['A','A₁'],['B','B₁'],['C','C₁'],['D','D₁']].sort());
});

test('bounded rotation: deterministic, constant scale, coordinates within margin, source immutability and translation invariance',()=>{
 const fig=createStudioGeometryPreset('cube'),original=JSON.stringify(fig);
 const far=fig.vertices.map(p=>({...p,x:p.x+9e5,y:p.y-9e5,z:p.z+9e5}));
 const reference=projectStudioGeometry(fig.vertices,studioGeometryViews.volume);
 const {padding}=geometryViewport;
 for(let azimuth=-180;azimuth<=180;azimuth+=5)for(let elevation=-90;elevation<=90;elevation+=5){
  const camera={azimuth,elevation},first=projectStudioGeometry(fig.vertices,camera),again=projectStudioGeometry(fig.vertices,camera);
  const shifted=projectStudioGeometry(far,camera);
  assert.deepEqual(first,again);near(first.scale,reference.scale);near(first.scale,shifted.scale);
  for(let i=0;i<first.vertices.length;i++){
   const p=first.vertices[i],q=shifted.vertices[i];
   assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.depth));
   assert.ok(p.x>=first.width/2-first.height/2+padding-1e-8&&p.x<=first.width/2+first.height/2-padding+1e-8);
   assert.ok(p.y>=padding-1e-8&&p.y<=first.height-padding+1e-8);
   near(p.x,q.x);near(p.y,q.y);near(p.depth,q.depth);
  }
 }
 assert.equal(JSON.stringify(fig),original);
});

test('finite coordinates across permitted scale, reject degenerate or nonfinite geometry',()=>{
 for(const size of [1e-12,1,1e6]){
  const pts=[{label:'A',x:-size,y:0,z:0},{label:'B',x:size,y:0,z:0}];
  const projected=projectStudioGeometry(pts,{azimuth:Number.MAX_VALUE,elevation:90});
  assert.ok(Number.isFinite(projected.scale));
  for(const p of projected.vertices)assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));
 }
 const pts=[{label:'A',x:0,y:0,z:0},{label:'B',x:0,y:0,z:0}];
 assert.throws(()=>projectStudioGeometry(pts,studioGeometryViews.top));
 assert.throws(()=>projectStudioGeometry([{...pts[0],x:NaN},pts[1]],studioGeometryViews.volume));
 assert.throws(()=>projectStudioGeometry([{...pts[0],z:1e6+1},pts[1]],studioGeometryViews.volume));
 assert.throws(()=>projectStudioGeometry([{...pts[0],x:1},pts[1]],{azimuth:0,elevation:Infinity}));
});
