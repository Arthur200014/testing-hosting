// MathML and safe local SVG rendering as in the OGE worksheet.
const svgNS='http://www.w3.org/2000/svg', mathNS='http://www.w3.org/1998/Math/MathML';
const allowedSvg=new Set('svg g path line polyline polygon rect circle ellipse text tspan title desc defs pattern marker clipPath use'.split(' '));
const svgAttrs=new Set('viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-opacity fill-opacity opacity transform text-anchor dominant-baseline font-size font-weight font-style font-family color vector-effect preserveAspectRatio id patternUnits patternContentUnits markerWidth markerHeight markerUnits refX refY orient marker-start marker-mid marker-end clip-path href xlink:href paint-order'.split(' '));
const symbols={angle:'∠',triangle:'△',perp:'⟂',parallel:'∥',cdot:'·',times:'×',div:'÷',le:'≤',leq:'≤',ge:'≥',geq:'≥',neq:'≠',ne:'≠',theta:'θ',varphi:'φ',approx:'≈',pi:'π',sin:'sin',cos:'cos',tan:'tan',tg:'tg',cot:'cot',circ:'°',in:'∈',sim:'∼',Rightarrow:'⇒',pm:'±',alpha:'α',beta:'β',gamma:'γ',degree:'°',square:'□',longrightarrow:'⟶',left:'',right:'',infty:'∞',cup:'∪',cap:'∩',varnothing:'∅',emptyset:'∅',iff:'⇔',Longleftrightarrow:'⇔',Longrightarrow:'⇒',leftrightarrow:'↔',rho:'ρ',omega:'ω',Omega:'Ω',Delta:'Δ',ldots:'…',dots:'…',sum:'∑',mid:'∣',to:'→',bigl:'',bigr:''};
function create(tag,txt){const el=document.createElement(tag);if(txt!=null)el.textContent=txt;return el;}
function math(tex){
 const m=document.createElementNS(mathNS,'math');let i=0;
 const node=(name,text)=>{const a=document.createElementNS(mathNS,name);if(text)a.textContent=text;return a;};
 function token(single=false){
   while(/\s/.test(tex[i]||'x'))i++;
   const c=tex[i++];if(!c)return node('mrow');
   if(c==='{')return group('}');
   if(c==='\\'){
     const cmd=/^[A-Za-z]+/.exec(tex.slice(i))?.[0]||tex[i++]||'';if(/^[A-Za-z]+$/.test(cmd))i+=cmd.length;
     if(['dfrac','tfrac','frac'].includes(cmd)){const f=node('mfrac');f.append(token(true),token(true));return f;}
     if(cmd==='sqrt'){const r=node('msqrt');r.append(token(true));return r;}
     if(cmd==='begin'&&tex.startsWith('{cases}',i)){
       const start=i+7,end=tex.indexOf('\\end{cases}',start);
       if(end>=0){
         const row=node('mrow'),fence=node('mo','{'),table=node('mtable');
         fence.setAttribute('stretchy','true');table.setAttribute('columnalign','left');
         for(const line of tex.slice(start,end).split(/\\\\/)){
           const tr=node('mtr');
           for(const cell of line.split('&')){
             const td=node('mtd');td.append(math(cell).firstElementChild);tr.append(td);
           }
           table.append(tr);
         }
         i=end+'\\end{cases}'.length;row.append(fence,table);return row;
       }
     }
     if(['overline','bar','underline'].includes(cmd)){
       const under=cmd==='underline',row=node(under?'munder':'mover'),line=node('mo',under?'_':'¯');
       row.setAttribute(under?'accentunder':'accent','true');line.setAttribute('stretchy','true');
       row.append(token(true),line);return row;
     }
     if(cmd==='mathbb'){
       const t=token(true),letter=t.textContent, mapped={N:'ℕ',Z:'ℤ',Q:'ℚ',R:'ℝ',C:'ℂ',P:'ℙ'}[letter];
       if(mapped)return node('mi',mapped);
       t.setAttribute('mathvariant','double-struck');return t;
     }
     if(cmd==='boxed'||cmd==='phantom'){
       const r=node(cmd==='phantom'?'mphantom':'menclose');if(cmd==='boxed')r.setAttribute('notation','box');
       r.append(token(true));return r;
     }
     if(['text','operatorname','mathrm','mathbf'].includes(cmd)&&tex[i]==='{'){
       i++;const begin=i;let depth=1;
       while(i<tex.length&&depth){if(tex[i]==='{')depth++;if(tex[i]==='}')depth--;i++;}
       const r=node(cmd==='operatorname'?'mi':'mtext',tex.slice(begin,depth?i:i-1));
       r.setAttribute('mathvariant',cmd==='mathbf'?'bold':'normal');return r;
     }
     if(cmd===','||cmd===';'||cmd==='quad'||cmd==='qquad'){const r=node('mspace');r.setAttribute('width','.25em');return r;}
     const value=symbols[cmd]??cmd;
     return node(/^(?:sin|cos|tan|tg|cot)$/.test(value)?'mi':'mo',value);
   }
   if(/[0-9]/.test(c)){const rest=single?'':/^[\d.,]*/.exec(tex.slice(i))[0];i+=rest.length;return node('mn',c+rest);}
   if(/[a-zа-яα-ω]/i.test(c))return node('mi',c);
   return node('mo',c);
 }
 function group(end=''){
   const r=node('mrow');
   while(i<tex.length){
     if(end&&tex[i]===end){i++;break;}
     const t=token();let sub,sup;
     while((tex[i]==='_'&&!sub)||(tex[i]==='^'&&!sup)){
       if(tex[i++]==='_')sub=token(true);else sup=token(true);
     }
     if(sub||sup){
       const script=node(sub&&sup?'msubsup':sub?'msub':'msup');
       script.append(t,...(sub?[sub]:[]),...(sup?[sup]:[]));r.append(script);
     }else r.append(t);
   }
   return r;
 }
 m.append(group());return m;
}
export function rich(node,value){
 node.replaceChildren();
 const text=String(value??'').replace(/\\\(([^]*?)\\\)/g,(_,s)=>'$'+s+'$');
 const chunks=text.split(/(\*\*[^*]+\*\*)/);
 for(const chunk of chunks){
  const bold=chunk.startsWith('**')&&chunk.endsWith('**');
  const target=bold?create('strong'):node;
  const parts=(bold?chunk.slice(2,-2):chunk).split(/(\$[^$\n]+\$[.,;:!?»…)\]]*)/);
  for(let i=0;i<parts.length;i++){
   const part=parts[i];if(!part)continue;
   if(i%2===0){target.append(document.createTextNode(part));continue;}
   const end=part.lastIndexOf('$'),formula=math(part.slice(1,end)),punct=part.slice(end+1);
   if(!punct){target.append(formula);continue;}
   // Keep literal punctuation with its MathML box without consuming the next space.
   const pair=create('span');pair.className='oge-math-punct';pair.append(formula,punct);target.append(pair);
  }
  if(bold)node.append(target);
 }
}
export function diagram(svg,token){
 if(!svg)return null;
 const parsed=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
 if(parsed.localName!=='svg')return null;
 const idMap=new Map([...parsed.querySelectorAll('[id]')].map(e=>[e.id,token+'-'+e.id]));
 function copy(node){
  if(node.nodeType===3)return document.createTextNode(node.data);
  if(node.nodeType!==1||!allowedSvg.has(node.localName))return null;
  const out=document.createElementNS(svgNS,node.localName);
  for(const a of node.attributes){
   if(!svgAttrs.has(a.name)||/[<>]/.test(a.value))continue;
   let v=a.value;
   if(a.name==='id')v=idMap.get(v)||token+'-'+v;
   if(a.name==='href'||a.name==='xlink:href'){if(!v.startsWith('#')||!idMap.has(v.slice(1)))continue;out.setAttribute('href','#'+idMap.get(v.slice(1)));continue;}
   if(/url\(/i.test(v)){const m=/^url\(#([A-Za-z0-9_.:-]+)\)$/.exec(v);if(!m||!idMap.has(m[1]))continue;v='url(#'+idMap.get(m[1])+')';}
   out.setAttribute(a.name,v);
  }
  for(const child of node.childNodes){const c=copy(child);if(c)out.append(c);}
  return out;
 }
 const label=parsed.getAttribute('aria-label');
 const result=copy(parsed);result.removeAttribute('width');result.removeAttribute('height');
 result.setAttribute('role','img');result.setAttribute('aria-label',label||'Чертёж к задаче');return result;
}
