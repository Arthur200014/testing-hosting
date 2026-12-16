// Display only. The caller owns authorization, freshness and deduplication
// for shared answers. No audio, storage, network, focus or input changes here.
const ns = 'http://www.w3.org/2000/svg';
const sparks = [
  [20, 23, '#ffbe3d', 30, 0],
  [78, 20, '#a98bff', 26, 60],
  [51, 45, '#43d69f', 32, 90],
  [21, 71, '#fb9378', 27, 105],
  [78, 72, '#ffce67', 29, 130],
];
const css = (node, values) => {Object.assign(node.style, values);return node;};
const point = (angle, distance) => [
  +(Math.cos(angle)*distance).toFixed(2), +(Math.sin(angle)*distance).toFixed(2),
];
function graphic(tag, attrs, parent) {
  const node = document.createElementNS(ns,tag);
  Object.entries(attrs).forEach(([name,value])=>node.setAttribute(name,String(value)));
  parent?.append(node);
  return node;
}

function burst(parent,[x,y,color,size],index) {
  const svg = graphic('svg',{viewBox:'-100 -100 200 200',focusable:'false'},parent);
  css(svg,{position:'absolute',left:x+'%',top:y+'%',width:'clamp(72px,'+size+'vmin,244px)',
    height:'auto',translate:'-50% -50%',overflow:'visible'});
  const rays = graphic('g',{stroke:color,fill:'none','stroke-linecap':'round'},svg);
  const angle0 = index * .29;
  const spokes = Array.from({length:12},(_,i)=>{
    const angle = angle0+i*Math.PI/6, inner = point(angle,26+(i%3)*5), outer=point(angle,61+i%4*7);
    return 'M'+inner.join(' ')+'L'+outer.join(' ');
  }).join('');
  graphic('path',{d:spokes,'stroke-width':7,stroke:'#1b342a','stroke-opacity':'.62'},rays);
  graphic('path',{d:spokes,'stroke-width':4.2},rays);
  for(let i=0;i<8;i++){
    const [cx,cy] = point(angle0+i*Math.PI/4+.14,78+i%3*7);
    graphic('circle',{cx,cy,r:i%2?2.8:3.9,fill:color,stroke:'#254137','stroke-width':1},svg);
  }
  graphic('path',{d:'M0-15 4-4 15 0 4 4 0 15-4 4-15 0-4-4Z',fill:'#fff8ca',stroke:'#39644e','stroke-width':1.5},svg);
  return svg;
}

export function createLessonCelebration() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let active;
  function cancel() {
    if(!active)return;
    const {overlay,lifecycle,timer,effects} = active;
    active=undefined;
    clearTimeout(timer);
    lifecycle.abort();
    for(const animation of effects)animation.cancel();
    overlay.remove();
  }
  function play(host=document.body) {
    cancel();
    if(document.hidden||!host?.isConnected||host.closest('dialog:not([open])'))return false;
    const overlay=document.createElement('div'),lifecycle=new AbortController(),effects=[];
    const still=motion.matches||typeof overlay.animate!=='function';
    overlay.dataset.ogeCelebration=still?'still':'motion';
    overlay.setAttribute('aria-hidden','true');
    // Keep the entire screen visible and usable; the wash and sparks are only
    // decoration, including when mounted inside the topmost native dialog.
    css(overlay,{position:'fixed',inset:'0',padding:'0',overflow:'hidden',pointerEvents:'none',
      isolation:'isolate',zIndex:'2147482000',margin:'0'});
    const wash=css(document.createElement('div'),{position:'absolute',inset:'0',
      background:still?'none':'radial-gradient(ellipse at 50% 50%, #fff8cc47, transparent 63%), linear-gradient(125deg,#65e9a43d,#ffde7f36 48%,#ac96ff36)',
      boxShadow:still?'inset 0 0 0 5px #46b887, inset 0 0 0 7px #113d29':
        'inset 0 0 0 4px #63d2a4, inset 0 0 80px #ffe48870'});
    overlay.append(wash);
    if(still) {
      const badge=css(document.createElement('span'),{position:'absolute',insetBlockStart:'max(12px,env(safe-area-inset-top))',
        insetInlineStart:'50%',translate:'-50% 0',padding:'7px 16px',border:'2px solid #163f2e',
        borderRadius:'24px',color:'#163f2e',background:'#e7fff0',font:'800 16px/1.2 system-ui,sans-serif',
        boxShadow:'0 2px 6px #163f2e38'});
      badge.textContent='✓ Верно!';
      overlay.append(badge);
    }
    host.append(overlay);
    if(!still) {
      const easing='cubic-bezier(.16,.76,.35,1)';
      effects.push(wash.animate([
        {opacity:0},{opacity:1,offset:.21},{opacity:.7,offset:.47},{opacity:0},
      ],{duration:900,fill:'both',easing}));
      sparks.forEach((spec,index)=>{
        const sprite=burst(overlay,spec,index);
        effects.push(sprite.animate([
          {transform:'scale(.16)',opacity:0},
          {transform:'scale(.68)',opacity:1,offset:.2},
          {transform:'scale(.94)',opacity:.91,offset:.52},
          {transform:'scale(1.11)',opacity:0},
        ],{duration:720,delay:spec[4],fill:'both',easing}));
      });
    }
    const timer=setTimeout(cancel,still?1280:920);
    active={overlay,lifecycle,timer,effects};
    const options={signal:lifecycle.signal};
    document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();},options);
    host.addEventListener('close',cancel,options);
    motion.addEventListener('change',()=>{if(host.isConnected)play(host);else cancel();},{...options,once:true});
    return true;
  }
  return {play,cancel};
}
