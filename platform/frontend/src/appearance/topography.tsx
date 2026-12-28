/*! Adapted from Animate UI Topography Background, pinned 43ac1f4d356eb0c2fd162a45d0b4e735a948a5fb
 * https://github.com/imskyleen/animate-ui/blob/43ac1f4d356eb0c2fd162a45d0b4e735a948a5fb/apps/v2/registry/backgrounds/topography/index.tsx
 * TAS uses the original gradient-noise / connected contour algorithm with an account-local, bounded 2D renderer.
 *
 * MIT + Commons Clause License Condition
 *
 * Copyright (c) 2025 Elliot Sutton
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, and distribute the Software **as part of an application, website, or product**, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * ## Commons Clause Restriction
 *
 * You may use this Software, including for any commercial purpose, **so long as you do not sell or redistribute the components themselves in their original form—whether alone or in a bundle.**
 *
 * ## No Warranty
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {ThemeId} from './preferences';

// Keep the reference's fine index contours, time-varying field and local peak,
// but avoid a second Motion runtime or a full-viewport WebGL shader in TAS.
const RELAX=2,FEATURE=280,RANGE=.95,LEVELS=16,STEP=2*RANGE/LEVELS;
const PERMUTATION = (() => {
  const table = Array.from({ length: 256 }, (_, i) => i);
  let seed = 1013;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [table[i], table[j]] = [table[j]!, table[i]!];
  }
  return Uint8Array.from([...table, ...table]);
})();

function fade(t: number) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function grad(hash: number, x: number, y: number, z: number) {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

function noise(x: number, y: number, z: number) {
  const p = PERMUTATION;
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const Z = Math.floor(z) & 255;
  x -= Math.floor(x);
  y -= Math.floor(y);
  z -= Math.floor(z);
  const u = fade(x);
  const v = fade(y);
  const w = fade(z);
  const A = p[X]! + Y;
  const AA = p[A]! + Z;
  const AB = p[A + 1]! + Z;
  const B = p[X + 1]! + Y;
  const BA = p[B]! + Z;
  const BB = p[B + 1]! + Z;
  return lerp(
    lerp(
      lerp(grad(p[AA]!, x, y, z), grad(p[BA]!, x - 1, y, z), u),
      lerp(grad(p[AB]!, x, y - 1, z), grad(p[BB]!, x - 1, y - 1, z), u),
      v,
    ),
    lerp(
      lerp(grad(p[AA + 1]!, x, y, z - 1), grad(p[BA + 1]!, x - 1, y, z - 1), u),
      lerp(
        grad(p[AB + 1]!, x, y - 1, z - 1),
        grad(p[BB + 1]!, x - 1, y - 1, z - 1),
        u,
      ),
      v,
    ),
    w,
  );
}

type Contours = {
  segments: Float64Array;
  count: number;
  used: Uint8Array;
  first: Int32Array;
  second: Int32Array;
  points: Float64Array;
  scratch: Float64Array;
};

function createContours(edges: number): Contours {
  return {
    segments: new Float64Array(0),
    count: 0,
    used: new Uint8Array(0),
    first: new Int32Array(edges).fill(-1),
    second: new Int32Array(edges).fill(-1),
    points: new Float64Array(0),
    scratch: new Float64Array(0),
  };
}

function addSegment(
  c: Contours,
  edgeA: number,
  xA: number,
  yA: number,
  edgeB: number,
  xB: number,
  yB: number,
) {
  if ((c.count + 1) * 6 > c.segments.length) {
    const capacity = Math.max(256, c.count * 2);
    const segments = new Float64Array(capacity * 6);
    segments.set(c.segments);
    c.segments = segments;
    c.used = new Uint8Array(capacity);
    c.points = new Float64Array(capacity * 4 + 16);
    c.scratch = new Float64Array(capacity * 4 + 16);
  }
  const o = c.count * 6;
  const s = c.segments;
  s[o] = edgeA;
  s[o + 1] = xA;
  s[o + 2] = yA;
  s[o + 3] = edgeB;
  s[o + 4] = xB;
  s[o + 5] = yB;
  c.count++;
}

function link(c: Contours, edge: number, segment: number) {
  if (c.first[edge]! < 0) c.first[edge] = segment;
  else c.second[edge] = segment;
}

function neighbour(c: Contours, edge: number, segment: number) {
  const a = c.first[edge]!;
  const next = a === segment ? c.second[edge]! : a;
  return next >= 0 && !c.used[next] ? next : -1;
}

function traceLevel(path: Path2D, c: Contours) {
  const s = c.segments;
  const pts = c.points;
  for (let i = 0; i < c.count; i++) {
    c.used[i] = 0;
    link(c, s[i * 6]!, i);
    link(c, s[i * 6 + 3]!, i);
  }
  const middle = (pts.length >> 2) << 1;
  for (let start = 0; start < c.count; start++) {
    if (c.used[start]) continue;
    c.used[start] = 1;
    const o = start * 6;
    let head = middle;
    let tail = middle;
    pts[tail++] = s[o + 1]!;
    pts[tail++] = s[o + 2]!;
    pts[tail++] = s[o + 4]!;
    pts[tail++] = s[o + 5]!;
    let current = start;
    let edge = s[o + 3]!;
    for (;;) {
      const next = neighbour(c, edge, current);
      if (next < 0) break;
      c.used[next] = 1;
      const n = next * 6;
      const far = s[n] === edge ? 3 : 0;
      pts[tail++] = s[n + far + 1]!;
      pts[tail++] = s[n + far + 2]!;
      edge = s[n + far]!;
      current = next;
    }
    const closed = edge === s[o] && tail - head > 6;
    if (closed) tail -= 2;
    else {
      current = start;
      edge = s[o]!;
      for (;;) {
        const next = neighbour(c, edge, current);
        if (next < 0) break;
        c.used[next] = 1;
        const n = next * 6;
        const far = s[n] === edge ? 3 : 0;
        pts[--head] = s[n + far + 2]!;
        pts[--head] = s[n + far + 1]!;
        edge = s[n + far]!;
        current = next;
      }
    }
    smooth(path, pts, head, tail, closed, c.scratch);
  }
  for (let i = 0; i < c.count; i++) {
    const from = s[i * 6]!;
    const to = s[i * 6 + 3]!;
    c.first[from] = c.second[from] = -1;
    c.first[to] = c.second[to] = -1;
  }
  c.count = 0;
}

function relax(
  pts: Float64Array,
  start: number,
  n: number,
  closed: boolean,
  scratch: Float64Array,
) {
  for (let pass = 0; pass < RELAX; pass++) {
    scratch.set(pts.subarray(start, start + n * 2));
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const a = ((i - 1 + n) % n) * 2;
      const b = ((i + 1) % n) * 2;
      pts[start + i * 2] =
        (scratch[a]! + 2 * scratch[i * 2]! + scratch[b]!) / 4;
      pts[start + i * 2 + 1] =
        (scratch[a + 1]! + 2 * scratch[i * 2 + 1]! + scratch[b + 1]!) / 4;
    }
  }
}

function at(pts: Float64Array, start: number, n: number, i: number) {
  return start + ((i + n) % n) * 2;
}

function smooth(
  path: Path2D,
  pts: Float64Array,
  start: number,
  end: number,
  closed: boolean,
  scratch: Float64Array,
) {
  const n = (end - start) / 2;
  if (n < 2) return;
  if (n > 3) relax(pts, start, n, closed, scratch);
  if (closed && n > 2) {
    const last = at(pts, start, n, -1);
    path.moveTo(
      (pts[last]! + pts[start]!) / 2,
      (pts[last + 1]! + pts[start + 1]!) / 2,
    );
    for (let i = 0; i < n; i++) {
      const p = at(pts, start, n, i);
      const q = at(pts, start, n, i + 1);
      path.quadraticCurveTo(
        pts[p]!,
        pts[p + 1]!,
        (pts[p]! + pts[q]!) / 2,
        (pts[p + 1]! + pts[q + 1]!) / 2,
      );
    }
    return;
  }
  path.moveTo(pts[start]!, pts[start + 1]!);
  for (let i = 1; i < n - 1; i++) {
    const p = start + i * 2;
    path.quadraticCurveTo(
      pts[p]!,
      pts[p + 1]!,
      (pts[p]! + pts[p + 2]!) / 2,
      (pts[p + 1]! + pts[p + 3]!) / 2,
    );
  }
  path.lineTo(pts[end - 2]!, pts[end - 1]!);
}


const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
type State={shown:boolean;running:boolean;theme:ThemeId};
function startTerrain(canvas:HTMLCanvasElement,layer:HTMLElement){
  const context=canvas.getContext('2d',{alpha:true});
  if(!context){layer.dataset.engine='fallback';return {set:()=>{},dispose:()=>{}};}
  layer.dataset.engine='canvas2d';
  let width=0,height=0,ratio=1,cellSize=12,cols=0,rows=0,stride=0;
  let field=new Float32Array(0), contours=createContours(0), levelLow=new Int16Array(0),levelHigh=new Int16Array(0);
  let bucketStart=new Int32Array(0),bucketCells=new Int32Array(0),fill=new Int32Array(0);
  let state:State={shown:false,running:false,theme:'mirror'},frame=0,last=0,clock=0,painted=false;
  let x=0,y=0,hillX=0,hillY=0,hillAmount=0,raised=0,minorOpacity=.32,majorOpacity=.60,color='#bbdef1';
  let renderCost=0,frames=0;
  const mobile=()=>window.matchMedia('(pointer:coarse)').matches||width<740;
  const readPalette=()=>{
    const css=getComputedStyle(layer),ink=css.getPropertyValue('--tas-accent').trim();
    if(ink)color=ink;
    const light=css.colorScheme==='light';minorOpacity=light?.24:.31;majorOpacity=light?.49:.58;
  };
  const resize=()=>{
    if(!state.shown)return false;
    const w=window.innerWidth,h=window.innerHeight;
    if(w===width&&h===height)return false;
    width=w;height=h;
    // Bound the raster to 1.5M physical pixels and the terrain to ~6,000
    // cells on the main thread; contour geometry stays in CSS pixels.
    ratio=Math.min(1.5,window.devicePixelRatio||1,Math.sqrt(1500000/Math.max(1,w*h)));
    canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
    cellSize=Math.max(10,Math.sqrt(w*h/6000));cols=Math.ceil(w/cellSize);rows=Math.ceil(h/cellSize);stride=cols+1;
    field=new Float32Array(stride*(rows+1));levelLow=new Int16Array(rows*cols);levelHigh=new Int16Array(rows*cols);
    contours=createContours(field.length*2+4);
    if(!painted){x=hillX=w/2;y=hillY=h/2;}
    return true;
  };
  function draw(delta:number){
    if(!state.shown||!width||!height)return;
    const start=performance.now(), smooth=1-Math.exp(-delta/.12),elevationSmooth=1-Math.exp(-delta/.20);
    hillX+=(x-hillX)*smooth;hillY+=(y-hillY)*smooth;hillAmount+=(raised-hillAmount)*elevationSmooth;
    // Unlike the previous translated SVG, z changes the relief itself. A rate
    // of 0.09 terrain units/sec is ~1.8× Animate UI's default, observable at rest.
    const z=.31+clock*.09,lift=hillAmount*1.35;
    let i=0;
    for(let row=0;row<=rows;row++){
      const py=row*cellSize,ny=py/FEATURE;
      for(let col=0;col<=cols;col++){
        const px=col*cellSize,nx=px/FEATURE;
        let value=noise(nx,ny,z)*1.1+noise(nx*2.1,ny*2.1,z*1.7)*.45;
        if(lift>.002)value+=lift*Math.exp(-Math.hypot(px-hillX,py-hillY)/98);
        field[i++]=value;
      }
    }
    const minor=new Path2D(),major=new Path2D();
    let lowest=Infinity,highest=-Infinity;
    for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
      const p=row*stride+col,a=field[p],b=field[p+1],c=field[p+stride+1],d=field[p+stride];
      const first=Math.ceil((Math.min(a,b,c,d)+RANGE)/STEP),lastLevel=Math.floor((Math.max(a,b,c,d)+RANGE)/STEP),cell=row*cols+col;
      levelLow[cell]=first;levelHigh[cell]=lastLevel;lowest=Math.min(lowest,first);highest=Math.max(highest,lastLevel);
    }
    const span=highest-lowest+1;
    if(bucketStart.length<span+1){bucketStart=new Int32Array(span+1);fill=new Int32Array(span);}
    bucketStart.fill(0,0,span+1);let entries=0;
    for(let cell=0;cell<rows*cols;cell++)for(let level=levelLow[cell];level<=levelHigh[cell];level++){bucketStart[level-lowest+1]++;entries++;}
    for(let k=0;k<span;k++)bucketStart[k+1]+=bucketStart[k];
    if(bucketCells.length<entries)bucketCells=new Int32Array(Math.max(256,entries*2));
    fill.set(bucketStart.subarray(0,span));
    for(let cell=0;cell<rows*cols;cell++)for(let level=levelLow[cell];level<=levelHigh[cell];level++)bucketCells[fill[level-lowest]++]=cell;
      for (let level = lowest; level <= highest; level++) {
        const v = level * STEP - RANGE;
        const end = bucketStart[level - lowest + 1]!;
        for (let e = bucketStart[level - lowest]!; e < end; e++) {
          {
            const cell = bucketCells[e]!;
            const row = (cell / cols) | 0;
            const col = cell - row * cols;
            const i = row * stride + col;
            const a = field[i]!;
            const b = field[i + 1]!;
            const c = field[i + stride + 1]!;
            const d = field[i + stride]!;
            const code =
              (a > v ? 8 : 0) |
              (b > v ? 4 : 0) |
              (c > v ? 2 : 0) |
              (d > v ? 1 : 0);
            if (code === 0 || code === 15) continue;
            const x = col * cellSize;
            const y = row * cellSize;
            const top = x + ((v - a) / (b - a)) * cellSize;
            const right = y + ((v - b) / (c - b)) * cellSize;
            const bottom = x + ((v - d) / (c - d)) * cellSize;
            const left = y + ((v - a) / (d - a)) * cellSize;
            const T = i * 2;
            const B = T + stride * 2;
            const L = T + 1;
            const R = T + 3;
            const k = contours;
            switch (code) {
              case 1:
              case 14:
                addSegment(k, L, x, left, B, bottom, y + cellSize);
                break;
              case 2:
              case 13:
                addSegment(k, B, bottom, y + cellSize, R, x + cellSize, right);
                break;
              case 3:
              case 12:
                addSegment(k, L, x, left, R, x + cellSize, right);
                break;
              case 4:
              case 11:
                addSegment(k, T, top, y, R, x + cellSize, right);
                break;
              case 6:
              case 9:
                addSegment(k, T, top, y, B, bottom, y + cellSize);
                break;
              case 7:
              case 8:
                addSegment(k, L, x, left, T, top, y);
                break;
              case 5:
              case 10: {
                const center = (a + b + c + d) / 4 > v;
                if ((code === 5) === center) {
                  addSegment(k, L, x, left, T, top, y);
                  addSegment(k, B, bottom, y + cellSize, R, x + cellSize, right);
                } else {
                  addSegment(k, L, x, left, B, bottom, y + cellSize);
                  addSegment(k, T, top, y, R, x + cellSize, right);
                }
                break;
              }
            }
          }
        }
        traceLevel(level % 5 === 0 ? major : minor, contours);
      }


    context!.setTransform(ratio,0,0,ratio,0,0);context!.clearRect(0,0,width,height);
    context!.strokeStyle=color;context!.lineCap='round';context!.lineJoin='round';
    context!.globalAlpha=minorOpacity;context!.lineWidth=1;context!.stroke(minor);
    context!.globalAlpha=majorOpacity;context!.lineWidth=1.5;context!.stroke(major);context!.globalAlpha=1;
    const cost=performance.now()-start;renderCost=frames++===0?cost:renderCost*.85+cost*.15;painted=true;
  }
  function tick(now:number){
    frame=0;if(!state.running||!state.shown)return;
    const interval=renderCost>16?50:(mobile()?1000/24:1000/30);
    if(!last||now-last>=interval-1){const delta=last?Math.min(.08,(now-last)/1000):0;last=now;clock+=delta;draw(delta);}
    if(state.running&&state.shown)frame=requestAnimationFrame(tick);
  }
  const stop=()=>{if(frame)cancelAnimationFrame(frame);frame=0;last=0;};
  const onResize=()=>{if(resize())draw(0);};
  const follow=(event:PointerEvent)=>{
    if(!state.running||event.pointerType==='touch'||!window.matchMedia('(hover:hover) and (pointer:fine)').matches)return;
    x=clamp(event.clientX,0,width);y=clamp(event.clientY,0,height);raised=1;
  };
  const leave=()=>{raised=0;};
  const parent=layer.parentElement;
  parent?.addEventListener('pointermove',follow,{passive:true});parent?.addEventListener('pointerleave',leave,{passive:true});
  window.addEventListener('resize',onResize,{passive:true});window.addEventListener('blur',leave);
  return {
    set(next:State){
      const repaint=!painted||next.theme!==state.theme||next.shown!==state.shown||next.running!==state.running;
      const prior=state;state=next;layer.dataset.running=next.running&&next.shown?'true':'false';
      if(!next.running){stop();raised=0;hillAmount=0;}
      if(next.shown){if(next.theme!==prior.theme||!painted)readPalette();const resized=resize();if(repaint||resized)draw(0);}
      if(next.running&&next.shown&&!frame)frame=requestAnimationFrame(tick);else if(!next.shown)stop();
    },
    dispose(){stop();parent?.removeEventListener('pointermove',follow);parent?.removeEventListener('pointerleave',leave);window.removeEventListener('resize',onResize);window.removeEventListener('blur',leave);}
  };
}
const readVisible=()=>typeof document!=='undefined'&&!document.hidden;
const subscribeVisible=(listener:()=>void)=>{document.addEventListener('visibilitychange',listener);return()=>document.removeEventListener('visibilitychange',listener);};
export function TopographyBackdrop({enabled,active,theme}:{enabled:boolean;active:boolean;theme:ThemeId}){
  const visible=useSyncExternalStore(subscribeVisible,readVisible,()=>false);
  const [lesson,setLesson]=useState(false),[printing,setPrinting]=useState(false);
  const layer=useRef<HTMLSpanElement>(null),canvas=useRef<HTMLCanvasElement>(null);
  const terrain=useRef<ReturnType<typeof startTerrain>|null>(null);
  useEffect(()=>{
    const detect=()=>setLesson(!!document.querySelector('dialog.tas-react-lesson-dialog[open]'));
    const before=()=>setPrinting(true),after=()=>setPrinting(false);
    detect();document.addEventListener('tas:lesson-backdrop-change',detect);
    window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);
    return()=>{document.removeEventListener('tas:lesson-backdrop-change',detect);window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};
  },[]);
  const shown=active&&!lesson&&!printing,running=shown&&enabled&&visible;
  useLayoutEffect(()=>{
    if(!canvas.current||!layer.current)return;
    try{terrain.current=startTerrain(canvas.current,layer.current);}catch{layer.current.dataset.engine='fallback';}
    return()=>{terrain.current?.dispose();terrain.current=null;};
  },[]);
  useLayoutEffect(()=>terrain.current?.set({shown,running,theme}),[shown,running,theme]);
  return <span ref={layer} className="tas-topography" data-tas-topography="" data-running="false" hidden={!shown} aria-hidden="true"><canvas ref={canvas} data-tas-topography-canvas="" className="tas-topography-map"/></span>;
}
