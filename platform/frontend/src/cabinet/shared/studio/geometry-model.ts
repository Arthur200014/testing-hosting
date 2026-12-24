/** Native Studio wireframes. All data are immutable geometry coordinates, never code. */
export type StudioGeometryVertex={label:string;x:number;y:number;z:number};
export type StudioGeometryEdge={from:number;to:number};
export type StudioGeometryConfig={label:string;vertices:StudioGeometryVertex[];edges:StudioGeometryEdge[]};

export const studioGeometryLimits={vertices:32,edges:96,coordinate:1_000_000,vertexLabel:8} as const;
export type StudioGeometryPreset='cube'|'cuboid'|'pyramid'|'prism'|'tetrahedron';
export const studioGeometryPresets:ReadonlyArray<{id:StudioGeometryPreset;label:string}>=Object.freeze([
 {id:'cube',label:'Куб'},{id:'cuboid',label:'Прямоугольный параллелепипед'},
 {id:'pyramid',label:'Четырёхугольная пирамида'},{id:'prism',label:'Треугольная призма'},
 {id:'tetrahedron',label:'Правильный тетраэдр'},
]);
type Point3=readonly [number,number,number];
const edges=(pairs:ReadonlyArray<readonly [number,number]>):StudioGeometryEdge[]=>pairs.map(([from,to])=>({from,to}));
const vertices=(points:ReadonlyArray<Point3>,labels:readonly string[]):StudioGeometryVertex[]=>
 points.map(([x,y,z],i)=>({label:labels[i]!,x,y,z}));
const baseSquare=(a:number,b:number):Point3[]=>[[0,0,0],[a,0,0],[a,b,0],[0,b,0]];
const squareEdges=[[0,1],[1,2],[2,3],[3,0]] as const;
function rectangular(a:number,b:number,h:number,label:string):StudioGeometryConfig{
 const base=baseSquare(a,b);
 return {label,vertices:vertices([...base,...base.map(([x,y])=>[x,y,h] as const)],['A','B','C','D','A₁','B₁','C₁','D₁']),
  edges:edges([...squareEdges,...squareEdges.map(([a,b])=>[a+4,b+4] as const),[0,4],[1,5],[2,6],[3,7]])};
}
export function createStudioGeometryPreset(type:StudioGeometryPreset):StudioGeometryConfig{
 switch(type){
  case 'cube':return rectangular(2,2,2,'Куб ABCDA₁B₁C₁D₁');
  case 'cuboid':return rectangular(4,2,3,'Прямоугольный параллелепипед');
  case 'pyramid':return {label:'Пирамида SABCD',vertices:vertices([...baseSquare(2,2),[1,1,3]],['A','B','C','D','S']),
   edges:edges([...squareEdges,[0,4],[1,4],[2,4],[3,4]])};
  case 'prism':return {label:'Треугольная призма ABCA₁B₁C₁',vertices:vertices([[0,0,0],[4,0,0],[1,2,0],[0,0,3],[4,0,3],[1,2,3]],['A','B','C','A₁','B₁','C₁']),
   edges:edges([[0,1],[1,2],[2,0],[3,4],[4,5],[5,3],[0,3],[1,4],[2,5]])};
  // Edge length 2. Irrational values round to ordinary double precision.
  case 'tetrahedron':return {label:'Правильный тетраэдр ABCD',vertices:vertices([[0,0,0],[2,0,0],[1,Math.sqrt(3),0],[1,1/Math.sqrt(3),Math.sqrt(8/3)]],['A','B','C','D']),
   edges:edges([[0,1],[1,2],[2,0],[0,3],[1,3],[2,3]])};
 }
}
export const geometryViewport={width:480,height:360,padding:48} as const;
export type StudioGeometryCamera=Readonly<{azimuth:number;elevation:number}>;
export const defaultStudioGeometryCamera:StudioGeometryCamera=Object.freeze({azimuth:45,elevation:35});
export const studioGeometryViews=Object.freeze({
 volume:defaultStudioGeometryCamera,
 top:{azimuth:-90,elevation:90},
 side:{azimuth:-90,elevation:0},
});
type ProjectedVertex=Readonly<{label:string;x:number;y:number;depth:number}>;
export type StudioGeometryProjection=Readonly<{
 vertices:ProjectedVertex[];scale:number;center:Point3;width:number;height:number;
}>;

/** True orthographic projection with a rotation-invariant enclosing sphere.
 *  Azimuth around Z; positive elevation looks down from above. Center/radius
 *  are independent of rotation, preserving relative dimensions (not perspective).
 */
export function projectStudioGeometry(points:readonly StudioGeometryVertex[],camera:StudioGeometryCamera):StudioGeometryProjection{
 if(points.length<2||points.length>studioGeometryLimits.vertices||![camera.azimuth,camera.elevation].every(Number.isFinite)||
    points.some(p=>![p.x,p.y,p.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=studioGeometryLimits.coordinate)))throw Error('Invalid Studio geometry');
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y),zs=points.map(p=>p.z);
 const middle=(ns:number[])=>(Math.min(...ns)+Math.max(...ns))/2;
 const center:Point3=[middle(xs),middle(ys),middle(zs)];
 const offsets=points.map(p=>({label:p.label,x:p.x-center[0],y:p.y-center[1],z:p.z-center[2]}));
 const radius=Math.max(...offsets.map(p=>Math.hypot(p.x,p.y,p.z)));
 if(!Number.isFinite(radius)||radius<=0)throw Error('Degenerate Studio geometry');
 // Normalize the angles before sin/cos (finite extreme angle is still safe).
 const az=((camera.azimuth%360)+360)%360*Math.PI/180;
 const el=Math.max(-90,Math.min(90,camera.elevation))*Math.PI/180;
 const ca=Math.cos(az),sa=Math.sin(az),ce=Math.cos(el),se=Math.sin(el);
 const {width,height,padding}=geometryViewport;
 const scale=(Math.min(width,height)/2-padding)/radius;
 if(!Number.isFinite(scale))throw Error('Invalid geometry scale');
 return {scale,center,width,height,vertices:offsets.map(p=>{
  const right=-sa*p.x+ca*p.y,up=-ca*se*p.x-sa*se*p.y+ce*p.z,depth=ca*ce*p.x+sa*ce*p.y+se*p.z;
  return {label:p.label,x:width/2+scale*right,y:height/2-scale*up,depth};
 })};
}

/** Combine visually coincident labels on axial views. Coordinates and all
 * original vertices remain available in the accessible coordinate list. */
export function groupedStudioGeometryLabels(projection:StudioGeometryProjection){
 const groups:Array<{x:number;y:number;labels:string[]}>=[];

 for(const p of projection.vertices){
  const found=groups.find(g=>Math.hypot(p.x-g.x,p.y-g.y)<1e-7);
  if(found)found.labels.push(p.label);
  else groups.push({x:p.x,y:p.y,labels:[p.label]});
 }
 return groups;
}
