import type {TrainerQuestion,SolidFigure,SectionPoint,SolidId,SectionDifficulty,Point3} from './trainer-engine';

export const SOLID_OPTIONS=[['cube','Куб'],['cuboid','Прямоугольный параллелепипед'],['prism','Треугольная призма'],['tetra','Тетраэдр'],['pyramid','Четырёхугольная пирамида']] as const;
export const SECTION_DIFFICULTIES=[['easy','Базовая'],['normal','Средняя'],['hard','Повышенная']] as const;
type P=Point3;type Edge=[string,string];
type Shape={name:string;prep:string;v:Record<string,P>;faces:string[][];parallel?:[number,number]};
const box=(x:number,y:number,z:number,name:string,prep:string):Shape=>({name,prep,v:{A:[0,0,0],B:[x,0,0],C:[x,y,0],D:[0,y,0],A1:[0,0,z],B1:[x,0,z],C1:[x,y,z],D1:[0,y,z]},faces:[['A','B','C','D'],['A1','B1','C1','D1'],['A','B','B1','A1'],['B','C','C1','B1'],['C','D','D1','C1'],['D','A','A1','D1']],parallel:[0,1]});
const SHAPES:Record<SolidId,Shape>={
 cube:box(6,6,6,'Куб','куба'),cuboid:box(6,9,12,'Прямоугольный параллелепипед','прямоугольного параллелепипеда'),
 prism:{name:'Треугольная призма',prep:'треугольной призмы',v:{A:[0,0,0],B:[8,0,0],C:[0,6,0],A1:[0,0,6],B1:[8,0,6],C1:[0,6,6]},faces:[['A','B','C'],['A1','B1','C1'],['A','B','B1','A1'],['B','C','C1','B1'],['C','A','A1','C1']],parallel:[0,1]},
 tetra:{name:'Тетраэдр',prep:'тетраэдра',v:{A:[0,0,0],B:[8,0,0],C:[0,6,0],S:[0,0,6]},faces:[['A','B','C'],['A','B','S'],['B','C','S'],['C','A','S']]},
 pyramid:{name:'Четырёхугольная пирамида',prep:'четырёхугольной пирамиды',v:{A:[0,0,0],B:[8,0,0],C:[8,8,0],D:[0,8,0],S:[4,4,8]},faces:[['A','B','C','D'],['A','B','S'],['B','C','S'],['C','D','S'],['D','A','S']]}
};
export const sectionLevelsFor=(solid:SolidId|'mixed'):number[]=>[0,1,2,3,4,5,6].filter(i=>i!==1||solid==='mixed'||!!SHAPES[solid].parallel);
const sub=(a:P,b:P):P=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],dot=(a:P,b:P)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross=(a:P,b:P):P=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const nonzero=(a:P)=>a.some(x=>x!==0),gcd=(a:number,b:number):number=>b?gcd(b,a%b):Math.abs(a),label=(id:string)=>id.endsWith('1')?id.slice(0,-1)+'₁':id;
const reduced=(p:P):P=>{const d=gcd(gcd(p[0],p[1]),p[2])||1,sign=p.find(x=>x!==0)!<0?-1:1;return p.map(n=>n*sign/d) as P};
const key=(p:P)=>p.join(',');
function edges(s:Shape){const result=new Map<string,Edge>();for(const f of s.faces)for(let i=0;i<f.length;i++){const e=[f[i],f[(i+1)%f.length]].sort() as Edge;result.set(e.join(':'),e)}return [...result.values()]}
type Fraction={a:number;b:number};function frac(a:number,b:number):Fraction{if(b<0){a=-a;b=-b}const d=gcd(a,b);return {a:a/d,b:b/d}}
const fkey=(f:Fraction)=>f.a+'/'+f.b;
function interpolate(a:P,b:P,f:Fraction):P{return a.map((n,i)=>(n*(f.b-f.a)+b[i]*f.a)/f.b) as P}
function rng(seed:number){let s=seed>>>0||0x9e3779b9;return (a:number,b:number)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return a+(s>>>0)%(b-a+1)}}
type Plane={n:P;w:number;direction?:Edge;face?:number};type Cut={vertices:string[];on:{edge:Edge;f:Fraction}[]};
function cut(s:Shape,n:P,w:number,es=edges(s)):Cut{
 const vertices=Object.keys(s.v).filter(id=>dot(s.v[id],n)===w),on:Cut['on']=[];
 for(const edge of es){const [a,b]=edge,da=dot(s.v[a],n)-w,db=dot(s.v[b],n)-w;if(da*db<0)on.push({edge,f:frac(2*da,2*(da-db))})}
 return {vertices,on};
}
function coordsFor(s:Shape,c:Cut):P[]{return [...c.vertices.map(id=>s.v[id]),...c.on.map(({edge:[a,b],f})=>interpolate(s.v[a],s.v[b],f))]}
function triple(pts:P[],n:P){for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++)for(let k=j+1;k<pts.length;k++)if(Math.abs(dot(cross(sub(pts[j],pts[i]),sub(pts[k],pts[i])),n))>1e-8)return [i,j,k];return null}
function pair(pts:P[],dir:P){for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++)if(cross(sub(pts[j],pts[i]),dir).some(x=>Math.abs(x)>1e-8))return [i,j];return null}
const cache=new Map<string,Plane[]>();
function candidates(solid:SolidId,difficulty:SectionDifficulty,level:number){
 const cacheKey=[solid,difficulty,level].join(':');if(cache.has(cacheKey))return cache.get(cacheKey)!;
 const s=SHAPES[solid],es=edges(s),vs=Object.values(s.v),ids=Object.keys(s.v),normals=new Map<string,{n:P;face?:number;direction?:Edge}>();
 const add=(n:P,metadata:Omit<Plane,'n'|'w'>={})=>{if(nonzero(n)){n=reduced(n);normals.set(key(n),{n,...metadata})}};
 if(level===5)s.faces.forEach((f,i)=>add(cross(sub(s.v[f[1]],s.v[f[0]]),sub(s.v[f[2]],s.v[f[0]])),{face:i}));
 else if(level===6)for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)add(sub(s.v[ids[i]],s.v[ids[j]]),{direction:[ids[i],ids[j]]});
 else for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++)for(let z=-2;z<=2;z++){const n:P=[x,y,z];const direction=level===4?es.find(([a,b])=>dot(n,sub(s.v[b],s.v[a]))===0):undefined;if(level!==4||direction)add(n,{direction})}
 const out:Plane[]=[];
 for(const {n:base,face,direction} of normals.values()){
  const values=vs.map(v=>dot(v,base)),min=Math.min(...values),max=Math.max(...values);
  // A candidate plane is specified by an edge point. Carry its rational
  // offset as an integer equation, not floating-point division.
  const offsets=new Map<string,Fraction>();
  for(const z of values)offsets.set(z+'/1',{a:z,b:1});
  const maxDen=difficulty==='easy'?2:difficulty==='normal'?3:6;
  for(const [a,b] of es){const va=dot(s.v[a],base),vb=dot(s.v[b],base);for(let d=2;d<=maxDen;d++)for(let k=1;k<d;k++){const w=frac(va*(d-k)+vb*k,d);offsets.set(fkey(w),w)}}
  for(const offset of offsets.values()){
   if(!(min<offset.a/offset.b&&offset.a/offset.b<max))continue;
   const n=base.map(x=>x*offset.b) as P,w=offset.a;
   if(level===1&&(!s.parallel||!s.parallel.every(i=>{const v=s.faces[i].map(id=>dot(s.v[id],n));return Math.min(...v)<w&&w<Math.max(...v)})))continue;
   const c=cut(s,n,w,es),count=c.vertices.length+c.on.length,d=c.on.map(p=>p.f.b);
   if(count<3||count>6)continue;
   if(difficulty==='easy'&&(count>4||d.some(n=>n>2)))continue;
   if(difficulty==='normal'&&(d.some(n=>n>3)||!d.some(n=>n===3)&&count<5))continue;
   if(difficulty==='hard'&&(d.some(n=>n>6)||!d.some(n=>n>=4)))continue;
   const pts=coordsFor(s,c);
   if(!triple(pts,n))continue;
   if(level===4&&(!direction||!pair(pts,sub(s.v[direction[1]],s.v[direction[0]]))))continue;
   out.push({n,w,face,direction});
  }
 }
 if(!out.length)throw Error('No section candidate for '+cacheKey);
 cache.set(cacheKey,out);return out;
}
const fracOptions=(d:SectionDifficulty):Fraction[]=>d==='easy'?[{a:1,b:2}]:d==='normal'?[{a:1,b:3},{a:1,b:2},{a:2,b:3}]:[{a:1,b:4},{a:1,b:3},{a:2,b:5},{a:1,b:2},{a:3,b:5},{a:2,b:3},{a:3,b:4}];
const compareF=(a:Fraction,b:Fraction)=>a.a*b.b-b.a*a.b;
function equation(n:P,w:number){return n.map((x,i)=>x===0?'':(x>0&&i!==0?'+':'')+(x===-1?'-':x===1?'':String(x))+['x','y','z'][i]).join('').replace(/^\+/,'')+' = '+w}
export function solidSectionQuestion(level:number,seed:number,solid:SolidId|'mixed',difficulty:SectionDifficulty):TrainerQuestion{
 const r=rng(seed^0x5d44f1a2);
 const choices=SOLID_OPTIONS.map(x=>x[0]).filter(id=>sectionLevelsFor(id).includes(level));
 if(solid==='mixed')solid=choices[r(0,choices.length-1)];
 if(!sectionLevelsFor(solid).includes(level))throw Error('Method not applicable to solid');
 const s=SHAPES[solid],es=edges(s),planes=candidates(solid,difficulty,level),p=planes[r(0,planes.length-1)],{n,w}=p,c=cut(s,n,w,es);
 const vertices:SectionPoint[]=Object.entries(s.v).map(([id,xyz])=>({id,label:label(id),xyz}));
 const points:SectionPoint[]=[...vertices],actual:string[]=[...c.vertices];let k=1;
 for(const edge of es){
  const [a,b]=edge,intersection=c.on.find(q=>q.edge.join(':')===edge.join(':'))?.f,opts=fracOptions(difficulty),wanted=difficulty==='easy'?1:difficulty==='normal'?2:3;
  const fractions:Fraction[]=intersection?[intersection]:[];
  // Same candidate count per edge; no hint from seeing an extra point.
  while(fractions.length<wanted){const left=opts.filter(f=>!fractions.some(g=>fkey(f)===fkey(g)));const x=left[r(0,left.length-1)];fractions.push(x)}
  for(const f of fractions.sort(compareF)){
   const id='P'+k++,name=label(a)+label(b);points.push({id,label:id,xyz:interpolate(s.v[a],s.v[b],f),edge:name,edgeIds:edge,ratio:fkey(f)});
   if(intersection&&fkey(intersection)===fkey(f))actual.push(id);
  }
 }
 const actualPoints=actual.map(id=>points.find(p=>p.id===id)!),actualCoords=actualPoints.map(p=>p.xyz);
 const center=actualCoords.reduce((v,p)=>v.map((x,i)=>x+p[i]/actualCoords.length) as P,[0,0,0] as P),u=cross(n,Math.abs(n[0])<1?[1,0,0]:[0,1,0]),v=cross(n,u);
 const order=(p:SectionPoint)=>Math.atan2(dot(v,sub(p.xyz,center)),dot(u,sub(p.xyz,center)));
 const polygon=[...actualPoints].sort((a,b)=>order(a)-order(b)).map(p=>p.id);
 const independent=triple(actualCoords,n)!;let given=independent.map(i=>actualPoints[i].id);
 const join=(ids:string[])=>ids.map(id=>points.find(p=>p.id===id)!.label).join(', ');
 let suffix='через '+join(given),method='На каждой грани соединяем соседние точки следа.';
 if(level===1)method='На противоположных параллельных гранях следы плоскости параллельны.';
 if(level===2)method='Продолжаем прямую следа до общего ребра и переносим точку на смежную грань.';
 if(level===3)method='На вспомогательной плоскости находим след, затем пересечение с ребром.';
 if(level===4){const d=p.direction!,ids=pair(actualCoords,sub(s.v[d[1]],s.v[d[0]]))!;given=ids.map(i=>actualPoints[i].id);suffix='через '+join(given)+', параллельной '+label(d[0])+label(d[1]);method='Направление '+label(d[0])+label(d[1])+' параллельно плоскости; переносим его через заданные точки.'}
 if(level===5){given=[actualPoints[0].id];suffix='через '+join(given)+', параллельной грани '+s.faces[p.face!].map(label).join('');method='Параллельные плоскости имеют одинаковую нормаль.'}
 if(level===6){given=[actualPoints[0].id];suffix='через '+join(given)+', перпендикулярной прямой '+p.direction!.map(label).join('');method='Нормаль плоскости параллельна указанной прямой.'}
 const figure:SolidFigure={kind:'cutPoly',solid,solidName:s.name,difficulty,vertices,edges:es,faces:s.faces,points,given,cut:polygon,normal:n,offset:w,relation:level===4?{kind:'parallel-line',ids:p.direction!}:level===5?{kind:'parallel-face',ids:s.faces[p.face!]}:level===6?{kind:'perpendicular-line',ids:p.direction!}:{kind:'through'},};
 const selected=points.filter(p=>actual.includes(p.id));
 const exact=(point:SectionPoint)=>{if(!point.edgeIds||!point.ratio)return point.xyz.join('; ');const [a,b]=point.edgeIds,[k,d]=point.ratio.split('/').map(Number);return s.v[a].map((x,i)=>{const f=frac(x*(d-k)+s.v[b][i]*k,d);return f.b===1?String(f.a):fkey(f)}).join('; ')};
 return {instruction:'Выберите все вершины сечения '+s.prep+' плоскостью '+suffix+'.',mode:'many',choices:points.map(p=>({id:p.id,label:p.edge?p.label+' ('+p.edge+', '+p.ratio+')':p.label})),answer:polygon,figure,explanation:method+' Сечение: '+polygon.map(id=>points.find(p=>p.id===id)!.label).join(' → ')+'. Координатная проверка: '+equation(n,w)+'. '+selected.map(p=>p.label+' ('+exact(p)+')').join(', ')+'.'};
}
