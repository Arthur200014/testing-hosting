// B14: approved liquid-mirror composition and bounded click-wave profile.
// The prototype's independent hover pressure/diagnostic layers are not shipped.
export const VERTEX=`attribute vec2 pos;varying vec2 uv;void main(){uv=pos*.5+.5;gl_Position=vec4(pos,0.,1.);}`

// One shader behind all content. Compact Hermite crests have zero value AND slope at
// their boundary, so entering, overlapping and leaving the viewport cannot pop.
export const FRAGMENT=`
precision mediump float;
varying vec2 uv;
uniform vec2 viewport;
uniform vec2 cursor;
uniform float mode;
uniform vec4 phase;
uniform vec3 detailPhase;
uniform vec4 waves[4];
uniform sampler2D paletteLut;
uniform float gradeRow;
float lobe(float x){
 float a=max(0.,1.-abs(x));
 return a*a*(3.-2.*a);
}
// Actual four-term field from B7; phases are wrapped independently on the CPU.
vec2 film(vec2 p){
 vec2 a=vec2(4.0,6.35), b=vec2(-7.3,1.8), c=vec2(4.1,-13.4), d=vec2(16.3,8.2);
 float q=dot(vec2(1.34,2.4),p)+phase.x;
 float n=q+.69*cos(1.7*p.x-2.85*p.y+phase.y);
 float w=sin(n)*1.21;
 float V=cos(n)*1.21;
 vec2 dn=vec2(1.34,2.4)-.69*sin(1.7*p.x-2.85*p.y+phase.y)*vec2(1.7,-2.85);
 vec2 slope=.126*cos(dot(a,p)+w-phase.z)*(a+V*dn);
 slope+=.085*cos(dot(b,p)+.56*w+phase.w)*(b+.56*V*dn);
 slope+=.035*cos(dot(c,p)+.50*w+detailPhase.x)*(c+.50*V*dn);
 slope+=.020*cos(dot(d,p)-.24*w-detailPhase.y)*(d-.24*V*dn);
 return slope;
}
vec3 metal(vec2 grad,float m){
 vec3 n=normalize(vec3(-grad*.65,1.));
 vec3 reflection=reflect(vec3(.172,-.205,-.963),n);
 float w=max(0.,dot(vec3(-.25,.887,.38),reflection));
 float w2=w*w, w4=w2*w2;
 float s=max(0.,dot(vec3(.208,.554,.805),reflection)), s2=s*s,s4=s2*s2;
 float h=max(0.,dot(vec3(-.63,-.50,.6),reflection)), h2=h*h,h4=h2*h2;
 vec3 lo=mix(vec3(.029,.049,.088),vec3(.049,.041,.093),m);
 vec3 cold=mix(vec3(.36,.52,.65),vec3(.43,.42,.65),m);
 return lo+cold*(.41*w4*w2+.115*s4*s4)+vec3(.063,.124,.198)*h4*h2*.56;
}
// Original B7 mirror illumination, with integer powers expanded (same curve).
vec3 mirrorToneB7(vec2 grad,float m){
 vec3 n=normalize(vec3(-grad*.74,1.));
 vec3 reflection=reflect(normalize(vec3(.18,-.21,-1.)),n);
 float ribbon=dot(normalize(vec3(-.26,.91,.39)),reflection);
 float silver=max(0.,ribbon);
 float silver2=silver*silver,silver4=silver2*silver2;
 float chrome=max(0.,dot(normalize(vec3(.21,.56,.81)),reflection));
 float chrome2=chrome*chrome,chrome4=chrome2*chrome2,chrome8=chrome4*chrome4;
 float sheen=max(0.,dot(normalize(vec3(-.63,-.50,.6)),reflection));float sheen2=sheen*sheen,sheen4=sheen2*sheen2;
 float violet=smoothstep(.03,.92,ribbon);
 vec3 lo=mix(vec3(.027,.051,.092),vec3(.045,.037,.103),m);
 vec3 hi=mix(vec3(.37,.56,.68),vec3(.51,.43,.75),m);
 return lo+hi*(.18*chrome8*chrome2*chrome+.62*silver4*silver2*silver)+vec3(.06,.14,.22)*.82*sheen4*sheen2*sheen+vec3(.09,.036,.10)*violet*.36*m;
}
vec3 textureB7(vec3 color,vec2 q,vec2 p){
 float vignette=1.-.33*length(q*vec2(.55,.93));
 color+=vec3(.057,.092,.13)*exp(-length((p-vec2(-.43,.34))*vec2(.6,1.5))*2.2);
 // The fine texture belongs to B7, not a cursor effect. Float precision is
 // explicit so a large pixel coordinate cannot overflow on mobile.
 #ifdef GL_FRAGMENT_PRECISION_HIGH
 highp vec2 pixel=gl_FragCoord.xy;
 highp float grain=fract(sin(dot(pixel,vec2(12.9898,78.233)))*43758.5453)-.5;
 return color*vignette+grain*.015;
 #else
 return color*vignette;
 #endif
}
vec3 crest(vec2 p,vec4 w,float scale){
 vec2 delta=p-w.xy;
 float dist=length(delta);
 float d=dist-w.z;
 float width=(36.+.011*w.z)*scale;
 float gap=(25.+.014*w.z)*scale;
 float u=d/width,v=(d+gap)/(width*1.12),q=(d+2.1*gap)/(width*1.24);
 float height=lobe(u)+.57*lobe(v)+.23*lobe(q);
 float shade=lobe(u-.29)-.66*lobe(u+.52)+.51*(lobe(v-.31)-.62*lobe(v+.42))+.21*(lobe(q-.21)-lobe(q+.39));
 return vec3(delta/max(dist,2.)*shade*.33,shade*.63+height*.48)*w.w;
}
void main(){
 float ar=viewport.x/viewport.y;
 vec2 p=uv*viewport;
 vec2 uvWorld=(uv-.5)*vec2(ar,1.);
 vec2 c=(cursor-.5)*vec2(ar,1.);
 // Cap cursor displacement separately from the input cursor itself. This is a soft
 // pressure field, never an instantaneous transplanted reflection.
 vec2 q=uvWorld+c*vec2(.150,.110);
 vec2 raw=film(q);
 float scale=clamp(min(viewport.x,viewport.y)/840.,.59,1.18);
 vec3 wave=vec3(0.);
 for(int i=0;i<4;i++){if(waves[i].w>0.0007)wave+=crest(p,waves[i],scale);}
 wave=wave/(1.+.62*abs(wave));
 // Exact B7 ambient composition; hold the separately approved B8/B13 click
 // profile and amplitude cap. Skip the incremental click lighting when idle.
 vec3 baseTone=mirrorToneB7(raw,mode);
 vec3 base=textureB7(baseTone,uvWorld,q);
 vec3 softLens=vec3(0.);
 if(abs(wave.x)+abs(wave.y)+abs(wave.z)>.0005){
  vec3 lens=(metal(raw+wave.xy,mode)-metal(raw,mode))*.81;
  lens+=vec3(.132,.195,.242)*wave.z;
  softLens=lens/(vec3(1.)+abs(lens)*7.0);
 }
 vec3 rgb=clamp(base+softLens,0.,1.);
 if(gradeRow>.0){
  float reflectance=dot(rgb,vec3(.2126,.7152,.0722));
  float level=clamp(reflectance*3.2,0.,1.);
  rgb=texture2D(paletteLut,vec2((level*255.+.5)/256.,gradeRow)).rgb;
 }
 gl_FragColor=vec4(rgb,1.);
}`
