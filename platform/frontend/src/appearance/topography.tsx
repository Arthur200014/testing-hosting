import {useEffect, useRef, useState, useSyncExternalStore} from 'react';

// A quiet topographic map in the spirit of Animate UI's topography background
// (https://animate-ui.com/docs/backgrounds/topography), with no WebGL/frame loop.
// This independently authored scalar field is sampled once, not per animation frame.
// The result is a real set of connected contour isolines (not nested decorative circles).
const COLS=96, ROWS=64, WIDTH=1200, HEIGHT=800, LEVELS=18;
type Point=readonly [number,number];
type Edge=Readonly<{id:string;point:Point}>;
const hill=(x:number,y:number,cx:number,cy:number,sx:number,sy:number)=>Math.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2));
function elevation(x:number,y:number){
  const u=x+.065*Math.sin(y*7.9+x*3.1),v=y+.065*Math.cos(x*7.3-y*2.7);
  return .88*hill(u,v,.16,.17,.29,.29)+.82*hill(u,v,.78,.70,.34,.25)
    -.63*hill(u,v,.51,.28,.21,.33)+.45*hill(u,v,1.08,-.03,.22,.33)
    -.29*hill(u,v,.07,.87,.24,.21)+.08*Math.sin(u*19+v*9)*Math.cos(v*10-u*5);
}
function contourMap(){
  const sample=Array.from({length:ROWS+1},(_,y)=>Array.from({length:COLS+1},(_,x)=>elevation(x/COLS,y/ROWS)));
  const minimum=Math.min(...sample.flat()), maximum=Math.max(...sample.flat());
  const paths:string[]=[];
  for(let i=1;i<=LEVELS;i++){
    const level=minimum+(maximum-minimum)*(i+.35)/(LEVELS+1);
    const nodes=new Map<string,{point:Point;adj:Set<string>}>();
    const connect=(a:Edge,b:Edge)=>{
      for(const edge of [a,b])if(!nodes.has(edge.id))nodes.set(edge.id,{point:edge.point,adj:new Set()});
      nodes.get(a.id)!.adj.add(b.id);nodes.get(b.id)!.adj.add(a.id);
    };
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
      const val=[sample[y][x],sample[y][x+1],sample[y+1][x+1],sample[y+1][x]];
      const grid:Point[]=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]];
      const ids=[`h:${x}:${y}`,`v:${x+1}:${y}`,`h:${x}:${y+1}`,`v:${x}:${y}`];
      const edges:Edge[]=[];
      for(let j=0;j<4;j++){
        const k=(j+1)%4;
        if((val[j]>level)===(val[k]>level))continue;
        const t=(level-val[j])/(val[k]-val[j]);
        edges.push({id:ids[j],point:[(grid[j][0]+t*(grid[k][0]-grid[j][0]))*WIDTH/COLS,(grid[j][1]+t*(grid[k][1]-grid[j][1]))*HEIGHT/ROWS]});
      }
      if(edges.length===2)connect(edges[0],edges[1]);
      else if(edges.length===4){
        // Resolve saddle cells consistently; every crossing belongs to one curve.
        const centerHigh=elevation((x+.5)/COLS,(y+.5)/ROWS)>level;
        if(centerHigh===(val[0]>level)){connect(edges[0],edges[1]);connect(edges[2],edges[3]);}
        else{connect(edges[0],edges[3]);connect(edges[1],edges[2]);}
      }
    }
    const result:string[]=[];
    const coordinate=([x,y]:Point)=>`${x.toFixed(1)} ${y.toFixed(1)}`;
    // Open chains start on the map edge; closed chains are traced afterwards.
    const visited=new Set<string>();
    const visit=(start:string)=>{
      if(visited.has(start))return;
      let id:string|undefined=start;const points:Point[]=[];let closed=false;
      while(id!==undefined){
        const node:{point:Point;adj:Set<string>}=nodes.get(id)!;visited.add(id);points.push(node.point);
        const next:string|undefined=[...node.adj].find(n=>!visited.has(n));
        if(next===undefined&&points.length>2&&node.adj.has(start))closed=true;
        id=next;
      }
      if(points.length<2)return;
      // A quadratic through interpolated midpoints softens tiny grid corners.
      let path='M'+coordinate(points[0]);
      for(let j=1;j<points.length-1;j++){
        const next=points[j+1],p=points[j];
        path+=' Q'+coordinate(p)+' '+coordinate([(p[0]+next[0])/2,(p[1]+next[1])/2]);
      }
      path+=' L'+coordinate(points.at(-1)!)+(closed?' Z':'');
      result.push(path);
    };
    for(const [id,node] of nodes)if(node.adj.size===1)visit(id);
    for(const id of nodes.keys())visit(id);
    paths.push(result.join(' '));
  }
  return paths;
}
let map:string[]|undefined;
const readVisible=()=>typeof document!=='undefined'&&!document.hidden;
const subscribeVisible=(listener:()=>void)=>{document.addEventListener('visibilitychange',listener);return()=>document.removeEventListener('visibilitychange',listener);};

export function TopographyBackdrop({enabled,active}:{enabled:boolean;active:boolean}){
  const visible=useSyncExternalStore(subscribeVisible,readVisible,()=>false);
  const [lesson,setLesson]=useState(false),[printing,setPrinting]=useState(false);
  const layer=useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    const detect=()=>setLesson(!!document.querySelector('dialog.tas-react-lesson-dialog[open]'));
    const before=()=>setPrinting(true),after=()=>setPrinting(false);
    detect();document.addEventListener('tas:lesson-backdrop-change',detect);
    window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);
    return()=>{document.removeEventListener('tas:lesson-backdrop-change',detect);window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};
  },[]);
  const shown=active&&!lesson&&!printing;
  const running=shown&&enabled&&visible;
  useEffect(()=>{
    const el=layer.current, parent=el?.parentElement;
    if(!el||!parent||!running||!window.matchMedia('(hover: hover) and (pointer: fine)').matches)return;
    let raf=0,x=0,y=0;
    const draw=()=>{raf=0;el.style.setProperty('--topo-x',`${x.toFixed(1)}px`);el.style.setProperty('--topo-y',`${y.toFixed(1)}px`);};
    const follow=(event:PointerEvent)=>{
      if(event.pointerType==='touch')return;
      x=(Math.min(1,Math.max(0,event.clientX/Math.max(1,innerWidth)))-.5)*22;
      y=(Math.min(1,Math.max(0,event.clientY/Math.max(1,innerHeight)))-.5)*18;
      if(!raf)raf=requestAnimationFrame(draw);
    };
    const leave=()=>{x=y=0;if(!raf)raf=requestAnimationFrame(draw);};
    parent.addEventListener('pointermove',follow,{passive:true});parent.addEventListener('pointerleave',leave,{passive:true});
    return()=>{if(raf)cancelAnimationFrame(raf);parent.removeEventListener('pointermove',follow);parent.removeEventListener('pointerleave',leave);el.style.removeProperty('--topo-x');el.style.removeProperty('--topo-y');};
  },[running]);
  const lines=map??(map=contourMap());
  return <span ref={layer} className="tas-topography" data-tas-topography="" data-running={running?'true':'false'} hidden={!shown} aria-hidden="true">
    <span className="tas-topography-tilt"><svg className="tas-topography-map" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMid slice" focusable="false">
      {lines.map((d,i)=><path key={i} d={d} data-index-contour={(i+1)%5===0?'true':undefined} vectorEffect="non-scaling-stroke"/>)}</svg></span>
  </span>;
}
