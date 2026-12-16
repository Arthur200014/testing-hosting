// Exploratory models, not extra exam tasks. Parameters and all outcomes stay
// in this mounted lab; neither the lesson ledger nor the bank is touched.
const deg = Math.PI / 180;
const near = (a,b,t=.5) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];
const polar = ([x,y],r,angle) => [x+r*Math.cos(angle*deg), y+r*Math.sin(angle*deg)];
const number = n => String(n).replace('.',',');
const degrees = n => n+'°';
const norm = value => String(value);

function rootOf(n) {
  for (let k=Math.floor(Math.sqrt(n));k>1;--k) {
    if (n%(k*k)===0) return k*k===n ? String(k) : k+'√'+(n/(k*k));
  }
  return '√'+n;
}

function el(tag,kind,content) {
  const box=document.createElement(tag);
  if (kind) box.className='gl-'+kind;
  if (content!=null) box.textContent=content;
  return box;
}

function drawing(svg) {
  function add(tag,attrs={},text) {
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    if (text!=null) node.textContent=text;
    svg.append(node);
    return node;
  }
  function line(a,b,style='line') {
    add('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],class:'gl-'+style});
  }
  function point([x,y]) {
    add('circle',{cx:x,cy:y,r:4.7,class:'gl-pin'});
  }
  function label([x,y],text,style='name',anchor='middle') {
    add('text',{x,y:y+7,'text-anchor':anchor,class:'gl-'+style},text);
  }
  function path(d,style) { add('path',{d,class:'gl-'+style}); }
  function polygon(vertices) {
    add('polygon',{points:vertices.map(p=>p.join(',')).join(' '),class:'gl-shape'});
  }
  function wedge(o,a,b,r,style='wedge') {
    const xy=p=>Math.atan2(p[1]-o[1],p[0]-o[0])/deg;
    const start=xy(a), end=xy(b), sweep=(end-start+360)%360<=180?1:0;
    path('M'+o+' L'+polar(o,r,start)+' A'+r+' '+r+' 0 0 '+sweep+' '+polar(o,r,end)+' Z',style);
  }
  function marks(a,b,count) {
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    for (const t of [.25,.75]) {
      for (let n=0;n<count;n++) {
        const [x,y]=near(a,b,t+((n+.5)-count/2)*7/length);
        line([x-7*dy/length,y+7*dx/length],[x+7*dy/length,y-7*dx/length],'tick');
      }
    }
  }
  return {add,line,point,label,path,polygon,wedge,marks};
}

const experiments = {
  15: {
    title:'Третий угол', answer:'Угол C в градусах', symbol:'∠C',
    sliders:[['Угол A',30,80,5,degrees],['Угол B',30,80,5,degrees]],
    samples:[[50,70],[45,45],[55,35],[35,40],[70,80]],
    prompt:'Меняй углы A и B. Сколько градусов в угле C?',
    clue:'Углы треугольника в сумме дают 180°.',
    value:(a,b)=>180-a-b,
    proof:(a,b,v)=>'По сумме углов треугольника: ∠C = 180° − '+a+'° − '+b+'° = '+v+'°.',
    draw(d,a,b,result) {
      // Intersect the rays at A and B. Scale both axes equally.
      const ka=1/Math.tan(a*deg),kb=1/Math.tan(b*deg);
      const h=Math.min(176,274/(ka+kb)),w=h*(ka+kb),y=140+h/2;
      const A=[200-w/2,y],B=[200+w/2,y],C=[A[0]+h*ka,y-h];
      d.polygon([A,B,C]);
      d.wedge(A,B,C,25);d.wedge(B,A,C,25);
      d.wedge(C,A,B,28,'gold');
      for (const p of [A,B,C]) d.point(p);
      d.label([A[0]-7,y+27],'A '+degrees(a));
      d.label([B[0]+7,y+27],'B '+degrees(b));
      d.label([C[0],C[1]-24],'C '+(result==null?'?':degrees(result)),'target');
    }
  },
  16: {
    title:'Одна дуга',answer:'Угол ACB в градусах',symbol:'∠ACB',
    sliders:[['∠AOB',60,144,2,degrees],['Точка C',0,100,5,n=>n===50?'внизу':(n<50?'← ':'→ ')+Math.abs(n-50)/5]],
    samples:[[96,50],[120,75],[74,35],[136,95],[90,10]],
    prompt:'Найди ∠ACB в градусах. Сдвинь C по большой дуге. Угол изменится?',
    clue:'Вписанный угол вдвое меньше центрального на той же дуге.',
    value:alpha=>alpha/2,
    proof:(a,b,v)=>'∠ACB = '+a+'° : 2 = '+v+'°. Пока C движется по большой дуге, угол тот же.',
    draw(d,alpha,b,result) {
      const o=[200,140],r=98,aa=-90-alpha/2,ab=-90+alpha/2;
      // The entire range for C remains on the major arc, away from A/B.
      const ac=90+(50-b)/50*(alpha/2-18);
      const A=polar(o,r,aa),B=polar(o,r,ab),C=polar(o,r,ac);
      d.add('circle',{cx:o[0],cy:o[1],r,class:'gl-circle'});
      d.path('M'+A+' A'+r+' '+r+' 0 0 1 '+B,'arc');
      d.line(o,A,'radius');d.line(o,B,'radius');
      d.wedge(o,A,B,23);
      d.line(A,C);d.line(B,C);
      d.wedge(C,A,B,28,'gold');
      for (const p of [A,B,C,o]) d.point(p);
      d.label(polar(o,r+22,aa),'A');
      d.label(polar(o,r+22,ab),'B');
      // Keep the centre label clear of both chords as C moves.
      d.label([200+Math.max(-17,Math.min(17,(50-b)*.65)),159],'O');
      d.label([200,92],degrees(alpha));
      d.label(polar(o,r+21,ac),'C '+(result==null?'?':degrees(result)),'target');
    }
  },
  17: {
    title:'Средняя линия',answer:'Длина средней линии MN',symbol:'MN',
    sliders:[['Снизу',9,16,1,norm],['Сверху',3,8,1,norm]],
    samples:[[12,5],[14,6],[9,8],[16,3],[11,7]],
    prompt:'M и N делят боковые стороны трапеции пополам. Найди MN.',
    clue:'Средняя линия равна полусумме оснований.',
    value:(a,b)=>(a+b)/2,
    proof:(a,b,v)=>'P — середина диагонали. Поэтому MP и PN — средние линии, равные половинам оснований: MN = '+b+'/2 + '+a+'/2 = '+number(v)+'.',
    draw(d,a,b,result) {
      const A=[200-a*10,215],B=[200+a*10,215];
      const C=[190+b*10,65],D=[190-b*10,65];
      const M=near(A,D),N=near(B,C),P=near(A,C);
      d.polygon([A,B,C,D]);
      d.marks(A,D,1);d.marks(B,C,2);
      if(result!=null) d.line(A,C,'radius');
      d.line(M,N,'arc');
      d.label([200,244],a);d.label([190,36],b);
      d.point(M);d.point(N);
      d.label([M[0]-20,M[1]],'M');d.label([N[0]+20,N[1]],'N');
      if (result==null) d.label([195,118],'?','target');
      else {
        d.point(P);
        d.label([P[0]-3,165],'P');
        d.label(near(M,P).map((v,i)=>i?v-20:v),number(b/2),'target');
        d.label(near(P,N).map((v,i)=>i?v-20:v),number(a/2),'target');
      }
    }
  },
  18: {
    title:'Длина по клеткам',answer:'Квадрат длины AB',symbol:'AB²',
    sliders:[['Вправо',2,9,1,n=>n+' кл.'],['Вверх',2,6,1,n=>n+' кл.']],
    samples:[[4,3],[5,4],[2,6],[8,6],[7,2]],
    prompt:'Сторона клетки равна 1. Чему равен квадрат длины AB?',
    clue:'Возведи оба катета в квадрат и сложи результаты.',
    value:(x,y)=>x*x+y*y,
    proof:(x,y,v)=>'По Пифагору: AB² = '+x+'² + '+y+'² = '+v+'. Длина AB = '+rootOf(v)+'.',
    draw(d,x,y,result) {
      const scale=31,A=[54,232],D=[54+x*scale,232],B=[D[0],232-y*scale];
      for(let i=-1;i<=10;i++)d.line([54+scale*i,15],[54+scale*i,263],'grid');
      for(let j=-1;j<=7;j++)d.line([23,232-scale*j],[364,232-scale*j],'grid');
      d.line(A,D,'radius');d.line(D,B,'radius');
      d.path('M'+(D[0]-12)+' '+D[1]+' v-12 h12','tick');
      d.line(A,B,'arc');
      d.point(A);d.point(B);
      d.label([A[0]-18,A[1]+2],'A');
      d.label([B[0]+14,B[1]-15],'B');
      d.label([near(A,D)[0],D[1]+21],x);
      d.label([D[0]+20,near(D,B)[1]],y);
      const center=near(A,B);
      d.label([center[0]-15,center[1]-20],result==null?'?':rootOf(result),'target');
    }
  },
  19: {
    title:'Контрпример',symbol:'AC = BD',
    sliders:[['Ширина',3,9,1,norm],['Высота',3,7,1,norm]],
    samples:[[5,5],[4,4],[6,6],[3,3],[7,7]],
    prompt:'«Если у прямоугольника равны диагонали, то он квадрат». Опровергни это.',
    clue:'Квадрат не опровергает утверждение. Измени одну сторону.',
    value:(x,y)=>x!==y,
    proof:(x,y)=>'По Пифагору AC² = BD² = '+x+'² + '+y+'² = '+(x*x+y*y)+'. Но '+x+' ≠ '+y+'. Это не квадрат.',
    draw(d,x,y,result) {
      const w=x*28,h=y*28;
      const A=[200-w/2,140+h/2],B=[A[0],140-h/2],C=[200+w/2,B[1]],D=[C[0],A[1]];
      d.polygon([A,B,C,D]);
      d.line(A,C,'radius');d.line(B,D,'arc');
      for (const [i,[px,py]] of [A,B,C,D].entries()) {
        const dx=i<2?1:-1, dy=i===0||i===3?-1:1;
        d.path('M'+(px+dx*11)+' '+py+' v'+(dy*11)+' h'+(-dx*11),'tick');
        d.point([px,py]);
        d.label([px-dx*17,py-dy*12],'ABCD'[i]);
      }
      d.label([200,A[1]+23],x);
      d.label([C[0]+21,140],y);
      if(result) d.label([200,140],'AC = BD','target');
    }
  }
};

export function createGeometryLab({host,exam,onClose,onSync,onCorrect}) {
  const spec=experiments[Number(exam)];
  if (!spec || !host || typeof onClose!=='function') throw Error('Нет лаборатории для этого задания');
  const diagram=document.createElementNS('http://www.w3.org/2000/svg','svg');
  diagram.setAttribute('viewBox','0 0 400 280');
  diagram.setAttribute('role','img');
  const d=drawing(diagram);
  const scene=el('div','scene');
  scene.append(diagram);
  const header=el('div','bar'), title=el('h2','title','№'+exam+' · '+spec.title);
  const close=el('button','close','К квесту');
  close.type='button';
  close.dataset.lab='close';
  close.onclick=onClose;
  header.append(title,close);
  const body=el('div','body'), form=el('form','controls'), prompt=el('p','prompt',spec.prompt);
  const numeric=Number(exam)!==19;
  const sliders=spec.sliders.map(([label,min,max,step,display],i)=>{
    const row=el('label','row'),caption=el('span','caption',label);
    const value=el('span','value');
    const control=el('input','range');
    control.type='range';control.min=min;control.max=max;control.step=step;
    control.dataset.lab=i?'second':'first';control.setAttribute('aria-label',label);
    caption.append(value);row.append(caption,control);
    return {row,value,control,display};
  });
  const reply=el('div','reply');
  const field=el('input','answer');
  field.type='text';field.inputMode='decimal';field.maxLength=18;
  field.autocomplete='off';field.enterKeyHint='done';
  field.placeholder=spec.symbol+' = ?';
  field.setAttribute('aria-label',spec.answer||'Ответ');field.dataset.lab='answer';
  const check=el('button','check',numeric?'Проверить':'Проверить пример');
  check.type='submit';check.dataset.lab='check';
  const next=el('button','next','Ещё опыт');
  next.type='button';next.dataset.lab='next';
  if(numeric)reply.append(field);
  reply.append(check,next);
  const message=el('p','feedback');
  message.setAttribute('role','status');
  message.setAttribute('aria-live','polite');
  const hint=el('p','tip',Number(exam)===19?'Меняй ширину и высоту. Сравни диагонали.':'Передвинь ползунки и проверь свой ответ.');
  form.noValidate=true;
  form.append(prompt,...sliders.map(s=>s.row),reply,hint,message);
  body.append(scene,form);
  let sample=0,disposed=false,blank=false;
  const values=()=>sliders.map(s=>s.control.valueAsNumber);
  // Free-form text isn't a shared lesson payload. Keep only the small numeric
  // draft (including a possibly unfinished decimal) that this exercise uses.
  const safeAnswer=text=>typeof text==='string'&&text.length<=18&&/^\d*[.,]?\d*$/.test(text);
  const numberOf=text=>{
    const normalized=text.replace(',','.');
    return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)?Number(normalized):NaN;
  };
  const draft=()=>{
    const raw=field.value.trim();
    return numeric&&safeAnswer(raw)?raw:'';
  };
  const getSync=()=>({sample,values:values(),stage:host.dataset.labState,blank,answer:draft()});
  const emit=()=>{if(!disposed)onSync?.(getSync());};
  function paint() {
    const [a,b]=values(),solved=host.dataset.labState==='solved';
    for (const {control,value,display} of sliders) {
      const shown=display(control.valueAsNumber);
      value.textContent=shown;
      control.setAttribute('aria-valuetext',shown);
    }
    const names=sliders.map(s=>s.control.getAttribute('aria-label')+': '+s.value.textContent);
    diagram.setAttribute('aria-label',spec.title+'. '+names.join(', ')+'.');
    diagram.replaceChildren();
    spec.draw(d,a,b,solved?spec.value(a,b):null);
  }
  function show(state,text='',missing=false) {
    host.dataset.labState=state;
    blank=missing;
    const solved=state==='solved';
    field.hidden=check.hidden=solved;
    next.hidden=!solved;
    hint.hidden=state!=='explore';
    message.textContent=text;
    if(state==='wrong')field.setAttribute('aria-invalid','true');
    else field.removeAttribute('aria-invalid');
    paint();
  }
  function reset() {
    sliders.forEach(({control},i)=>{control.value=spec.samples[sample][i];});
    field.value='';
    show('explore');
  }
  sliders.forEach(({control},i)=>{
    control.oninput=()=>{
      if(disposed)return;
      // C slides on a single arc: keep a correct answer visible so pupils can
      // test the invariance instead of retyping the same angle after each move.
      if(Number(exam)===16&&i===1){paint();emit();return;}
      field.value='';
      show('explore');
      emit();
    };
  });
  field.oninput=()=>{
    if(disposed)return;
    if(host.dataset.labState==='wrong')show('explore');
    emit();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    if(disposed || host.dataset.labState==='solved')return;
    const [a,b]=values(),result=spec.value(a,b);
    const raw=field.value.trim();
    const answer=numberOf(raw);
    const solved=numeric ? answer===result : !!result;
    if(solved) {
      show('solved','Верно! '+spec.proof(a,b,result));
      next.focus({preventScroll:true});
    } else {
      const missing=numeric&&!raw;
      show('wrong',missing?'Введи ответ.':spec.clue,missing);
      if(numeric){field.focus({preventScroll:true});field.select();}
    }
    emit();
    if(solved)onCorrect?.();
  };
  next.onclick=()=>{
    if(disposed)return;
    sample=(sample+1)%spec.samples.length;
    reset();
    emit();
    sliders[0].control.focus({preventScroll:true});
  };
  host.classList.add('geo-lab');
  host.dataset.labExam=String(exam);
  host.replaceChildren(header,body);
  reset();
  sliders[0].control.focus({preventScroll:true});
  return {getSync,applySync(snapshot){
    const {sample:page,values:positions,stage,blank:missing=false,answer=''}=snapshot??{};
    if(disposed||!Number.isInteger(page)||page<0||page>=spec.samples.length||
       !['explore','wrong','solved'].includes(stage)||typeof missing!=='boolean'||!safeAnswer(answer)||
       (!numeric&&answer)||!Array.isArray(positions)||positions.length!==sliders.length||
       !spec.sliders.every(([,min,max,step],i)=>Number.isInteger(positions[i])&&
         positions[i]>=min&&positions[i]<=max&&(positions[i]-min)%step===0))return false;
    const [a,b]=positions,result=spec.value(a,b);
    if(stage==='solved'&&(numeric?numberOf(answer)!==result:!result))return false;
    if(page===sample&&values().every((v,i)=>v===positions[i])&&stage===host.dataset.labState&&
       missing===blank&&draft()===answer)return true;
    sample=page;
    sliders.forEach(({control},i)=>{control.value=positions[i];});
    field.value=answer;
    if(stage==='solved')show('solved','Верно! '+spec.proof(a,b,result));
    else if(stage==='wrong')show('wrong',missing?'Введи ответ.':spec.clue,missing);
    else show('explore');
    return true;
  },destroy(){
    if(disposed)return;
    disposed=true;
    host.replaceChildren();
    host.classList.remove('geo-lab');
    delete host.dataset.labExam;
    delete host.dataset.labState;
  }};
}
