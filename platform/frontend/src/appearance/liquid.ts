import {FRAGMENT, VERTEX} from './b14-shaders.js';
import {THEMES, type ThemeId} from './preferences.js';

export type LiquidConfig = Readonly<{
  themeId: ThemeId;
  enabled: boolean;
  active: boolean;
}>;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const ease = (v: number) => {
  const x = clamp(v, 0, 1);
  return x*x*(3-2*x);
};
const TURN = 2*Math.PI;
const LUT_ROWS = 16;
type Wave = {x: number; y: number; born: number; speed: number};
const DEFAULT: LiquidConfig = { themeId: 'mirror', enabled: false, active: false };

function buildLut() {
  const values = new Uint8Array(256*LUT_ROWS*4);
  for (let row=1; row<THEMES.length; row++) {
    const grade = THEMES[row].grade;
    for (let x=0; x<256; x++) {
      const v=x/255, low=ease((v-.025)/(.43-.025)), high=ease((v-.39)/(.91-.39));
      const i=(row*256+x)*4;
      for (let c=0; c<3; c++) {
        const middle=grade[c]*(1-low)+grade[c+4]*low;
        values[i+c]=Math.round(255*(middle*(1-high)+grade[c+8]*high));
      }
      values[i+3]=255;
    }
  }
  return values;
}

function acquire(canvas: HTMLCanvasElement) {
  const gl=canvas.getContext('webgl', {
    alpha:false, antialias:false, depth:false, stencil:false,
    preserveDrawingBuffer:false, powerPreference:'low-power',
  });
  if (!gl) return null;
  let vs: WebGLShader | null=null, fs: WebGLShader | null=null;
  let program: WebGLProgram | null=null, buffer: WebGLBuffer | null=null, lut: WebGLTexture | null=null;
  const dispose = () => {
    gl.deleteBuffer(buffer);
    gl.deleteTexture(lut);
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    vs=fs=program=buffer=lut=null;
  };
  const shader=(type: number, source: string) => {
    const item=gl.createShader(type);
    if(!item) throw new Error('B14 shader allocation');
    gl.shaderSource(item, source);
    gl.compileShader(item);
    if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) {
      gl.deleteShader(item);
      throw new Error('B14 shader compile');
    }
    return item;
  };
  try {
    vs=shader(gl.VERTEX_SHADER,VERTEX);
    fs=shader(gl.FRAGMENT_SHADER,FRAGMENT);
    program=gl.createProgram();
    buffer=gl.createBuffer();
    lut=gl.createTexture();
    if (!program||!buffer||!lut) throw new Error('B14 render allocation');
    gl.attachShader(program,vs);
    gl.attachShader(program,fs);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error('B14 shader link');
    gl.useProgram(program);
    gl.deleteShader(vs); vs=null;
    gl.deleteShader(fs); fs=null;
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const pos=gl.getAttribLocation(program,'pos');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
    const uniform=(name: string)=>gl.getUniformLocation(program!,name);
    const loc={
      viewport:uniform('viewport'),cursor:uniform('cursor'),mode:uniform('mode'),
      phase:uniform('phase'),detailPhase:uniform('detailPhase'),waves:uniform('waves[0]'),
      gradeRow:uniform('gradeRow'),
    };
    gl.uniform1f(loc.mode,0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,lut);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,LUT_ROWS,0,gl.RGBA,gl.UNSIGNED_BYTE,buildLut());
    gl.uniform1i(uniform('paletteLut'),0);
    return {gl,loc,dispose};
  } catch {
    dispose(); return null;
  }
}

export function startLiquid(canvas: HTMLCanvasElement, interactionRoot: HTMLElement) {
  const noOp = () => {};
  let ctx: ReturnType<typeof acquire> = null;
  try { ctx=acquire(canvas); } catch { /* Browser may disable canvas access entirely. */ }
  canvas.dataset.running='false';
  if (!ctx) {
    canvas.dataset.engine='fallback';
    return {set: (_value: LiquidConfig, _forcePaint=false) => noOp(), dispose:noOp};
  }
  const {gl,loc,dispose:disposeGl}=ctx;
  let config=DEFAULT;
  const waveState=new Float32Array(16), waves: Array<Wave|null>=[null,null,null,null];
  let raf: number|null=null, dead=false, printing=false, inputs=false, updateViewport=true, repaint=true;
  let running=false, runningSince=0, accumulated=0, deadline=0, lastFrame=0;
  const coarse=window.matchMedia('(pointer: coarse)');
  let width=1,height=1,mobile=coarse.matches;
  let touchTap:{id:number;x:number;y:number;at:number}|null=null;
  let cx=.44,cy=.63,targetX=cx,targetY=cy,lastWave=-10000;

  const canPaint=()=>!dead&&config.active&&!printing&&!document.hidden;
  const moving=()=>canPaint()&&config.enabled;
  const revokeFrame=()=>{if(raf!==null){cancelAnimationFrame(raf);raf=null;}};
  const schedule=()=>{if(raf===null&&canPaint()&&(running||repaint||updateViewport))raf=requestAnimationFrame(loop);};
  const resize=()=>{updateViewport=true;schedule();};
  const clearTap=()=>{touchTap=null;};
  const movedTooFar=(e:PointerEvent,p:{x:number;y:number})=>Math.hypot(e.clientX-p.x,e.clientY-p.y)>10;
  const pointer=(e: PointerEvent)=>{
    if(e.pointerType==='touch'){
      if(touchTap?.id===e.pointerId&&movedTooFar(e,touchTap))clearTap();
      return;
    }
    if(!running||mobile)return;
    targetX=clamp(e.clientX/width,0,1);
    targetY=clamp(1-e.clientY/height,0,1);
  };
  const emitWave=(clientX:number,clientY:number)=>{
    if(!running)return;
    const at=performance.now();
    if(at-lastWave<75)return;
    const slot=waves.findIndex(w=>!w||at-w.born>=1750);
    if(slot<0)return;
    const x=clamp(clientX,0,width),y=clamp(clientY,0,height);
    waves[slot]={x,y,born:at,speed:(Math.hypot(Math.max(x,width-x),Math.max(y,height-y))+58)/1.50};
    lastWave=at;
  };
  const press=(e: PointerEvent)=>{
    if(!running)return;
    // Touch start alone is not a tap: cancel on scroll, travel, timeout, multi-touch or pointercancel.
    if(e.pointerType==='touch'){
      if(!e.isPrimary||e.button!==0||touchTap){clearTap();return;}
      touchTap={id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()};
      return;
    }
    if(e.isPrimary&&e.button===0)emitWave(e.clientX,e.clientY);
  };
  const release=(e:PointerEvent)=>{
    if(e.pointerType!=='touch'||touchTap?.id!==e.pointerId)return;
    const tap=touchTap;clearTap();
    if(e.isPrimary&&e.button===0&&performance.now()-tap.at<=500&&!movedTooFar(e,tap))emitWave(e.clientX,e.clientY);
  };
  const bindInputs=(enabled: boolean)=>{
    if(inputs===enabled)return;
    inputs=enabled;
    if(enabled){
      interactionRoot.addEventListener('pointermove',pointer,{passive:true,capture:true});
      interactionRoot.addEventListener('pointerdown',press,{capture:true,passive:true});
      interactionRoot.addEventListener('pointerup',release,{capture:true,passive:true});
      interactionRoot.addEventListener('pointercancel',clearTap,{capture:true,passive:true});
      document.addEventListener('scroll',clearTap,{capture:true,passive:true});
      window.addEventListener('blur',clearTap);
    }else{
      clearTap();
      interactionRoot.removeEventListener('pointermove',pointer,true);
      interactionRoot.removeEventListener('pointerdown',press,true);
      interactionRoot.removeEventListener('pointerup',release,true);
      interactionRoot.removeEventListener('pointercancel',clearTap,true);
      document.removeEventListener('scroll',clearTap,true);
      window.removeEventListener('blur',clearTap);
    }
  };
  const refresh=()=>{
    const now=moving();
    if(now!==running){
      const t=performance.now();
      if(now)runningSince=t;
      else {
        accumulated+=Math.max(0,t-runningSince);
        waves.fill(null);
        lastWave=-10000;
        if(!config.enabled){cx=targetX=.44;cy=targetY=.63;}
      }
      running=now;
      lastFrame=0;
      deadline=0;
      repaint=true;
      canvas.dataset.running=running?'true':'false';
    }
    bindInputs(running);
    if(!canPaint())revokeFrame();
    else schedule();
  };
  const visibility=()=>{repaint=true;updateViewport=true;refresh();};
  const startPrint=()=>{printing=true;refresh();};
  const endPrint=()=>{printing=false;repaint=true;refresh();};
  const lost=()=>{
    dead=true;
    running=false;
    revokeFrame();
    bindInputs(false);
    canvas.dataset.running='false';
    canvas.dataset.engine='fallback';
  };
  function loop(ts: number) {
    raf=null;
    if(!canPaint())return;
    const dt=lastFrame?clamp((ts-lastFrame)/1000,0,.064):0;
    const interval=1000/((updateViewport?(window.innerWidth<740||coarse.matches):mobile)?30:60);
    if(!repaint&&!updateViewport&&(!running||ts+1<deadline)){schedule();return;}
    lastFrame=ts;
    deadline=deadline?deadline+interval*Math.max(1,Math.floor((ts-deadline)/interval)+1):ts+interval;
    if(updateViewport){
      width=Math.max(1,window.innerWidth);height=Math.max(1,window.innerHeight);
      mobile=width<740||coarse.matches;
      const ratio=Math.min(mobile?.64:.68,Math.sqrt((mobile?139000:284000)/(width*height)),760/width,565/height);
      canvas.width=Math.max(2,Math.round(width*ratio));
      canvas.height=Math.max(2,Math.round(height*ratio));
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.uniform2f(loc.viewport,width,height);
      updateViewport=false;
    }
    const t=(accumulated+(running?Math.max(0,ts-runningSince):0))/1000;
    if(running){
      const a=1-Math.exp(-dt/.145),dx=(targetX-cx)*a,dy=(targetY-cy)*a;
      const speed=Math.min(1,1.13*dt/Math.max(.00001,Math.hypot(dx,dy)));
      cx+=dx*speed;cy+=dy*speed;
    }
    waveState.fill(0);
    if(running)waves.forEach((w,i)=>{
      if(!w)return;
      const age=Math.max(0,(ts-w.born)/1000);
      if(age>=1.75){waves[i]=null;return;}
      const strike=ease(age/.115)*(1-ease((age-1.10)/.65))*Math.exp(-age*.52);
      const n=i*4;
      waveState[n]=w.x;waveState[n+1]=height-w.y;waveState[n+2]=age*w.speed;waveState[n+3]=strike;
    });
    gl.uniform2f(loc.cursor,cx,cy);
    gl.uniform4f(loc.phase,.51*t%TURN,.17*t%TURN,.29*t%TURN,.20*t%TURN);
    gl.uniform3f(loc.detailPhase,.26*t%TURN,.33*t%TURN,.85*t%TURN);
    gl.uniform4fv(loc.waves,waveState);
    const row=THEMES.findIndex(v=>v.id===config.themeId);
    gl.uniform1f(loc.gradeRow,row<1?0:(row+.5)/LUT_ROWS);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(canvas.dataset.engine!=='webgl')canvas.dataset.engine='webgl';
    if(canvas.dataset.themeId!==config.themeId)canvas.dataset.themeId=config.themeId;
    repaint=false;
    schedule();
  }

  window.addEventListener('resize',resize,{passive:true});
  coarse.addEventListener('change',resize);
  window.addEventListener('beforeprint',startPrint);
  window.addEventListener('afterprint',endPrint);
  document.addEventListener('visibilitychange',visibility);
  canvas.addEventListener('webglcontextlost',lost);
  return {
    set(next: LiquidConfig, forcePaint=false) {
      if(forcePaint||next.themeId!==config.themeId||next.active!==config.active)repaint=true;
      config=next;refresh();
    },
    dispose() {
      dead=true;running=false;revokeFrame();bindInputs(false);
      canvas.dataset.running='false';
      window.removeEventListener('resize',resize);
      coarse.removeEventListener('change',resize);
      window.removeEventListener('beforeprint',startPrint);
      window.removeEventListener('afterprint',endPrint);
      document.removeEventListener('visibilitychange',visibility);
      canvas.removeEventListener('webglcontextlost',lost);
      disposeGl();
    },
  };
}
