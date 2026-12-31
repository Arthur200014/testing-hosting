import {createElement,type ReactNode} from 'react';

// Read-only TeX subset -> native MathML. No HTML injection, URL interpretation or
// evaluation. Unsupported syntax remains visible verbatim, not guessed.
type Node={tag:string;attrs?:Record<string,string>;children:(Node|string)[]};
const m=(tag:string,children:(Node|string)[]=[],attrs?:Record<string,string>):Node=>({tag,children,attrs});
const row=(children:Node[])=>children.length===1?children[0]:m('mrow',children);
const symbols:Record<string,string>={alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',eta:'η',theta:'θ',lambda:'λ',mu:'μ',nu:'ν',pi:'π',rho:'ρ',sigma:'σ',tau:'τ',upsilon:'υ',phi:'φ',varphi:'φ',omega:'ω',Gamma:'Γ',Delta:'Δ',Theta:'Θ',Pi:'Π',Sigma:'Σ',Omega:'Ω',infty:'∞',partial:'∂',angle:'∠',triangle:'△',diamond:'⋄',perp:'⟂',parallel:'∥',circ:'°',prime:'′',cdot:'·',times:'×',div:'÷',pm:'±',mp:'∓',leq:'≤',leqslant:'≤',le:'≤',geq:'≥',geqslant:'≥',ge:'≥',ne:'≠',neq:'≠',approx:'≈',equiv:'≡',sim:'∼',to:'→',rightarrow:'→',leftarrow:'←',Rightarrow:'⇒',Leftrightarrow:'⇔',Longleftrightarrow:'⇔',iff:'⇔',longleftrightarrow:'⟷',leftrightarrow:'↔',implies:'⇒',vee:'∨',blacksquare:'■',in:'∈',notin:'∉',cup:'∪',cap:'∩',setminus:'∖',emptyset:'∅',subset:'⊂',subseteq:'⊆',forall:'∀',exists:'∃',land:'∧',lor:'∨',ldots:'…',dots:'…',cdots:'⋯',sum:'∑',prod:'∏',int:'∫',oint:'∮',langle:'⟨',rangle:'⟩',lceil:'⌈',rceil:'⌉',frown:'⌢',lvert:'|',rvert:'|',vert:'|',lbrace:'{',rbrace:'}',mid:'|',colon:':','{':'{','}':'}','%':'%','_':'_','#':'#','&':'&','$':'$','|':'∥'};
const functions=new Set(['sin','cos','tg','ctg','tan','cot','arcsin','arccos','arctg','arctan','log','lg','ln','exp','lim','max','min','gcd','det','mod','bmod','deg']);
const greek=/^[α-ωΑ-Ωεφ]$/u;
// These exact source-export token joins have been independently audited against
// the mathematical readings. Never split arbitrary unsupported command names.
const joinedSourceTokens:Readonly<Record<string,string>>={nuT:'nu',upsilonT:'upsilon',cdotx:'cdot',cdotb:'cdot',cdotr:'cdot',cdotl:'cdot',quadx:'quad',quadt:'quad'};
class Parser{
 pos=0;nodes=0;depth=0;
 constructor(readonly raw:string){}
 peek(){return this.raw[this.pos];} next(){return this.raw[this.pos++];}
 space(){while(/\s/u.test(this.peek()??'')&&this.pos<this.raw.length)this.pos++;}
 budget(){if(++this.nodes>3000||this.depth>32)throw Error('TeX too complex');}
 command(){if(this.next()!=='\\')throw Error('Expected command');const match=this.raw.slice(this.pos).match(/^[A-Za-z]+/);if(match){const prefix=Object.hasOwn(joinedSourceTokens,match[0])?joinedSourceTokens[match[0]]:match[0];this.pos+=prefix.length;return prefix;}if(this.pos>=this.raw.length)throw Error('Missing command');return this.next();}
 groupText(){this.space();if(this.next()!=='{')throw Error('Expected text group');let depth=1,text='';while(this.pos<this.raw.length){const c=this.next();if(c==='{')depth++;if(c==='}'&&!--depth)return text;if(c==='}'){}if(c==='\\'){if(this.peek()!=='%')throw Error('Unsupported text macro');text+=this.next();continue;}text+=c;}throw Error('Unclosed text');}
 // Preserve exact mathematical contents while adapting only verified decorative
 // source wrappers to native MathML. Raw groups are balanced, not executed.
 rawGroup(){this.space();if(this.next()!=='{')throw Error('Expected raw group');let d=1,start=this.pos;while(this.pos<this.raw.length){const c=this.next();if(c==='\\'&&this.pos<this.raw.length&&['{','}'].includes(this.peek())){this.next();continue;}if(c==='{')d++;else if(c==='}'&&!--d)return this.raw.slice(start,this.pos-1);}throw Error('Unclosed raw group');}
 parseSub(raw:string){const p=new Parser(raw);p.depth=this.depth+1;const v=p.list();if(p.pos!==raw.length||!v.length)throw Error('Unsupported nested math');return row(v);}
 // Source uses colors to repeat a phantom expression under its real expression.
 // Strip the overlay only when both expressions are byte-equivalent after trim.
 sourceOverlay(){const overlay=this.rawGroup();const p=new Parser(overlay);const expect=(value:string)=>{if(!p.raw.startsWith(value,p.pos))throw Error('Unexpected overlay');p.pos+=value.length;};
 expect('\\mkern1.5mu');expect('\\color');const color=p.rawGroup();if(!/^#[0-9A-Fa-f]{6}$/.test(color))throw Error('Invalid source color');const mode=p.command();if(!['underbrace','underlinesegment'].includes(mode))throw Error('Unsupported overlay');const inner=new Parser(p.rawGroup());if(inner.command()!=='phantom')throw Error('Unsupported overlay');const hidden=inner.rawGroup();if(inner.raw.slice(inner.pos)!=='\\mkern-3mu'||p.pos!==overlay.length)throw Error('Unexpected overlay');const visible=this.rawGroup();if(hidden.trim()!==visible.trim())throw Error('Overlay mismatch');return m('munder',[this.parseSub(visible),m('mo',[mode==='underbrace'?'⏟':'_'],{stretchy:'true',mathcolor:color})],{accentunder:'true'});}
 sourceColor(grouped:boolean){const color=this.rawGroup();if(!/^(?:#[0-9A-Fa-f]{6}|red|black|blue|green)$/.test(color))throw Error('Invalid decorative color');let content=this.rawGroup(),fg='#2B2B2B';if(grouped&&content.startsWith('$')&&content.endsWith('$'))content=content.slice(1,-1);if(grouped&&content.startsWith('\\color')){const p=new Parser(content);p.command();fg=p.rawGroup();if(!/^#[0-9A-Fa-f]{6}$/.test(fg))throw Error('Invalid decorative color');content=p.raw.slice(p.pos);}return m('mstyle',[this.parseSub(content)],grouped?{mathbackground:color,mathcolor:fg}:{mathcolor:color});}
 // A TeX macro argument or script without braces is one token, not a
 // maximal decimal number: \frac12 is 1/2 and x^23 is x² followed by 3.
 group(){this.space();if(this.peek()==='{'){this.next();this.depth++;const nodes=this.list('}');this.depth--;if(this.next()!=='}')throw Error('Unclosed group');return row(nodes);}if(/^\d$/u.test(this.peek()??'')){this.budget();return m('mn',[this.next()]);}return this.atom();}
 delimiter(){this.space();const c=this.peek()==='\\'?symbols[this.command()]:this.next();if(!c||!['(',')','[',']','{','}','|','∥','⟨','⟩','⌈','⌉','.','/'].includes(c))throw Error('Unsupported delimiter');return c==='.'?m('mrow'):m('mo',[c],{stretchy:'true'});}
 list(end?:string):Node[]{const out:Node[]=[];this.space();while(this.pos<this.raw.length&&this.peek()!==end){let a=this.atom();this.space();let sub:Node|null=null,sup:Node|null=null;while(this.peek()==='_'||this.peek()==='^'){const c=this.next(),value=this.group();if(c==='_'&&!sub)sub=value;else if(c==='^'&&!sup)sup=value;else throw Error('Repeated script');this.space();}
 if(sub&&sup)a=m('msubsup',[a,sub,sup]);else if(sub)a=m('msub',[a,sub]);else if(sup)a=m('msup',[a,sup]);out.push(a);this.space();}return out;}
 environment(name:string):Node{
 const supported=['cases','aligned','align','gathered','matrix','pmatrix','bmatrix','vmatrix','Vmatrix','smallmatrix','array'];
 if(!supported.includes(name))throw Error('Unsupported math environment');
 const spec=name==='array'?this.groupText():'';if(name==='array'&&!/^[lcr|]+$/.test(spec))throw Error('Unsupported column specification');
 const end='\\end{'+name+'}';let i=this.pos,stack:string[]=[name];while(i<this.raw.length){const token=this.raw.slice(i).match(/^\\(begin|end)\{([A-Za-z]+)\}/);if(token){if(token[1]==='begin')stack.push(token[2]);else{if(stack.pop()!==token[2])throw Error('Mismatched environment');if(!stack.length)break;}i+=token[0].length;}else i++;}
 if(stack.length||!this.raw.startsWith(end,i))throw Error('Unclosed math environment');const content=this.raw.slice(this.pos,i);this.pos=i+end.length;
 const rows:string[][]=[['']],rules=new Set<number>();let depth=0,envDepth=0;
 for(let j=0;j<content.length;j++){const c=content[j];const last=rows[rows.length-1],k=last.length-1;const token=content.slice(j).match(/^\\(begin|end)\{([A-Za-z]+)\}/);
 if(token){envDepth+=token[1]==='begin'?1:-1;if(envDepth<0)throw Error('Unbalanced nested environment');last[k]+=token[0];j+=token[0].length-1;continue;}
 if(name==='array'&&!depth&&!envDepth&&last.length===1&&!last[0].trim()&&/^\\hline(?![A-Za-z])/.test(content.slice(j))){if(rows.length<2||rules.has(rows.length-1))throw Error('Unsupported outer or repeated rule');rules.add(rows.length-1);j+=5;continue;}
 if(c==='\\'&&content[j+1]==='\\'&&depth===0&&envDepth===0){j++;const spacer=content.slice(j+1).match(/^\[(?:\d+(?:\.\d+)?)?(?:mm|pt|em|ex|mu)?\]/);if(spacer)j+=spacer[0].length;rows.push(['']);continue;}
 if(c==='\\'&&(content[j+1]==='{'||content[j+1]==='}'||content[j+1]==='&')){last[k]+=c+content[++j];continue;}
 if(c==='{')depth++;if(c==='}')depth--;if(depth<0)throw Error('Unbalanced environment');if(c==='&'&&depth===0&&envDepth===0){last.push('');continue;}last[k]+=c;}
 if(envDepth)throw Error('Unbalanced nested environment');
 if(depth||rows.length>40||rows.some(r=>r.length>20)||rules.has(rows.length-1)&&rows.at(-1)?.every(c=>!c.trim()))throw Error('Invalid environment');
 const columns=spec.split(/[lcr]/).slice(1,-1);
 const table=m('mtable',rows.map((r,y)=>m('mtr',r.map((c,x)=>{const parsed=c.trim()?this.parseSub(c):m('mrow');if(!parsed)throw Error('Unsupported cell');return m('mtd',[parsed],rules.size?{...(rules.has(y)?{'data-math-hline':''}:{}),...(x&&columns[x-1]?.includes('|')?{'data-math-vline':''}:{})}:undefined);}))),{columnalign:name==='cases'||name==='aligned'||name==='align'?'left':'center'});
 const braces:Record<string,[string,string]>={cases:['{',''],pmatrix:['(',')'],bmatrix:['[',']'],vmatrix:['|','|'],Vmatrix:['∥','∥']};const pair=braces[name];return pair?m('mrow',[m('mo',[pair[0]],{stretchy:'true'}),table,...(pair[1]?[m('mo',[pair[1]],{stretchy:'true'})]:[])]):table;
 }
 atom():Node{this.budget();this.space();const c=this.peek();if(!c)throw Error('Missing token');if(c==='{')return this.group();
 if(c==='\\'){const cmd=this.command();
 if(cmd==='begin')return this.environment(this.groupText());
 if(cmd==='overset'||cmd==='stackrel'){const top=this.group(),base=this.group();return m('mover',[base,top]);}
 if(cmd==='underset'){const bottom=this.group(),base=this.group();return m('munder',[base,bottom]);}
 if(cmd==='frac'||cmd==='dfrac'||cmd==='tfrac')return m('mfrac',[this.group(),this.group()]);
 if(cmd==='sqrt'){this.space();if(this.peek()==='['){this.next();this.depth++;const index=row(this.list(']'));this.depth--;if(this.next()!==']')throw Error('Unclosed root');return m('mroot',[this.group(),index]);}return m('msqrt',[this.group()]);}
 if(cmd==='left'||cmd==='right'||cmd==='big'||cmd==='Big'||cmd==='bigg'||cmd==='Bigg'||cmd==='bigl'||cmd==='bigr'||cmd==='Bigl'||cmd==='Bigr')return this.delimiter();
 if(cmd==='text'||cmd==='textrm'||cmd==='textnormal'||cmd==='operatorname')return m(cmd==='operatorname'?'mi':'mtext',[this.groupText()],{mathvariant:'normal'});
 if(['mathrm','mathbf','mathit','mathsf','mathbb','mathcal','boldsymbol'].includes(cmd))return m('mstyle',[this.group()],{mathvariant:cmd==='mathbf'||cmd==='boldsymbol'?'bold':cmd==='mathbb'?'double-struck':cmd==='mathcal'?'script':cmd==='mathit'?'italic':cmd==='mathsf'?'sans-serif':'normal'});
 if(cmd==='overline'||cmd==='bar'||cmd==='vec'||cmd==='hat'||cmd==='widehat')return m('mover',[this.group(),m('mo',[cmd==='vec'?'→':cmd==='hat'||cmd==='widehat'?'^':'¯'])],{accent:'true'});
 if(cmd==='boxed')return m('menclose',[this.group()],{notation:'box'});
 if(cmd==='cancel')return m('menclose',[this.group()],{notation:'updiagonalstrike'});
 if(cmd==='underbrace'){const base=this.group();const brace=m('munder',[base,m('mo',['⏟'],{stretchy:'true'})],{accentunder:'true'});this.space();if(this.peek()==='_'){this.next();return m('munder',[brace,this.group()]);}return brace;}
 if(cmd==='mathrlap')return this.sourceOverlay();
 if(cmd==='colorbox')return this.sourceColor(true);
 if(cmd==='textcolor')return this.sourceColor(false);
 if(cmd==='underline')return m('munder',[this.group(),m('mo',['_'])],{accentunder:'true'});
 if(cmd==='binom'||cmd==='dbinom'||cmd==='tbinom')return m('mrow',[m('mo',['(']),m('mfrac',[this.group(),this.group()],{linethickness:'0'}),m('mo',[')'])]);
 if(functions.has(cmd))return m('mi',[cmd==='bmod'?'mod':cmd],{mathvariant:'normal'});
 if(Object.prototype.hasOwnProperty.call(symbols,cmd)){const sym=symbols[cmd];return m(greek.test(sym)?'mi':'mo',[sym]);}
 if(['quad','qquad',' ',':',',',';','!'].includes(cmd))return m('mspace',[],{width:cmd==='qquad'?'2em':cmd==='quad'?'1em':'0.18em'});
 if(['displaystyle','textstyle','scriptstyle','limits','nolimits'].includes(cmd))return m('mrow');
 throw Error('Unsupported command');
 }
 if(c==='}'||c==='^'||c==='_'||c==='$'||c==='&')throw Error('Unexpected token');
 const num=this.raw.slice(this.pos).match(/^\d+(?:[.,]\d+)?/);if(num){this.pos+=num[0].length;return m('mn',[num[0]]);}
 this.next();if(/^[a-zA-Zα-ωΑ-Ω]$/u.test(c))return m('mi',[c]);
 if(/[+\-=<>×÷·−±≤≥≠≈∞()\[\]!:;.,|/%°′'∠]/u.test(c))return m('mo',[c==='-'?'−':c]);
 // Non-mathematical letters in a source expression remain literal.
 return m('mtext',[c]);
 }
}
export function parsePracticeMath(input:string):Node|null{
 let latex=input.trim();if(latex.length>8000)return null;
 if(latex.startsWith('$$')&&latex.endsWith('$$'))latex=latex.slice(2,-2);else if(latex.startsWith('$')&&latex.endsWith('$'))latex=latex.slice(1,-1);else if((latex.startsWith('\\(')&&latex.endsWith('\\)'))||(latex.startsWith('\\[')&&latex.endsWith('\\]')))latex=latex.slice(2,-2);
 try{const p=new Parser(latex);const children=p.list();if(p.pos!==latex.length||!children.length)return null;return row(children);}catch{return null;}
}
function render(n:Node,index=0):ReactNode{return createElement(n.tag,{key:index,...n.attrs},...n.children.map((v,i)=>typeof v==='string'?v:render(v,i)));}
export function PracticeMath({latex,display=false,fallbackSource=latex}:{latex:string;display?:boolean;fallbackSource?:string}){
 const node=parsePracticeMath(latex);
 return node?createElement('math',{'aria-label':latex,display:display?'block':'inline',style:{maxWidth:'100%',fontSize:'1.14em',verticalAlign:'middle',overflowWrap:'anywhere'}},render(node)): <span style={{fontFamily:'monospace',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}} data-practice-math-fallback="true" title="Исходная формула TeX">{fallbackSource}</span>;
}

// A Studio field may contain prose and explicit TeX together. Use the same
// safe MathML parser everywhere; never interpret HTML or guess a math span
// from ordinary prose. Raw, math-only TeX is also accepted for formula cards.
type MixedMathPart={source:string;latex?:string;display?:boolean};
function escaped(source:string,index:number){let slash=0;while(index>0&&source[--index]==='\\')slash++;return slash%2===1;}
// A dollar before an amount in ordinary prose is not a TeX opening marker.
// A numeric inline formula is still valid when its delimiters are unambiguous.
function currencyPair(body:string,following:string){return /^\d/.test(body)&&(/\d/.test(following)||(/\s/.test(body)&&/[А-Яа-яЁё]|(?:^|\s)[A-Za-z]{2,}/.test(body)&&!/\\[A-Za-z]/.test(body)));}
// $$ between two inline expressions is ambiguous with a display opening.
// Join only a complete chain of independently valid, tightly delimited TeX.
function adjacentInline(source:string,from:number,to:number){
 const parts:MixedMathPart[]=[];
 for(;;){
  const latex=source.slice(from+1,to);
  if(to>=source.length||latex!==latex.trim()||currencyPair(latex,source[to+1]??'')||!parsePracticeMath(latex))return null;
  parts.push({source:source.slice(from,to+1),latex,display:false});
  if(source[to+1]!=='$')return {parts,end:to+1};
  from=to+1;for(to=from+1;to<source.length;to++)if(source[to]==='$'&&!escaped(source,to))break;
 }
}

export function splitPracticeMathText(source:string):MixedMathPart[]{
 const parts:MixedMathPart[]=[];let start=0;
 for(let i=0;i<source.length;i++){
  if(escaped(source,i))continue;
  const open=source.startsWith('$$',i)?'$$':source[i]==='$'?'$':source.startsWith('\\(',i)?'\\(':source.startsWith('\\[',i)?'\\[':null;
  if(!open)continue;
  const close=open==='\\('? '\\)':open==='\\['?'\\]':open;
  let end=i+open.length;
  for(;end<source.length;end++){
   if(!source.startsWith(close,end)||escaped(source,end))continue;
   break;
  }
  const latex=source.slice(i+open.length,end);
  if(end>=source.length||!latex.trim()){i+=open.length-1;continue;}
  if(open==='$'){
   if(currencyPair(latex,source[end+1]??''))continue;
   if(source[end+1]==='$'){
    const chain=adjacentInline(source,i,end);if(!chain)continue;
    if(i>start)parts.push({source:source.slice(start,i)});parts.push(...chain.parts);start=chain.end;i=start-1;continue;
   }
  }
  if(i>start)parts.push({source:source.slice(start,i)});
  start=end+close.length;parts.push({source:source.slice(i,start),latex,display:open==='$$'||open==='\\['});i=start-1;
 }
 if(start<source.length)parts.push({source:source.slice(start)});
 if(parts.every(p=>p.latex===undefined)){
  const raw=source.trim();
  // Delimit prose explicitly. A standalone expression with a TeX script or
  // command may be pasted directly, but not a filename/URL or sentence.
  if(/[\\^_]/.test(raw)&&!/[А-Яа-яЁё]|https?:|[A-Za-z]{3,}/.test(raw.replace(/\\[A-Za-z]+/g,''))&&(/\\[A-Za-z]+/.test(raw)||!/[A-Za-z]{2,}/.test(raw))&&parsePracticeMath(raw))return [{source,latex:raw,display:false}];
 }
 return parts;
}
const literalMathText=(source:string)=>source.replace(/\\\$/g,(value,index:number)=>escaped(source,index)?value:'$');
/** React nodes stay in a single text flow even inside a flex option/button. */
export function renderPracticeMathText(source:string,maximum=Infinity):ReactNode{
 const parts=splitPracticeMathText(source);
 if(source.length>maximum){let used=0;const kept:MixedMathPart[]=[];for(const p of parts){if(used>=maximum)break;const shown=p.latex===undefined?{source:p.source.slice(0,maximum-used)}:p;kept.push(shown);used+=shown.source.length;}if(used<source.length)kept.push({source:'…'});return renderMathParts(kept);}
 return renderMathParts(parts);
}
function renderMathParts(parts:MixedMathPart[]):ReactNode{
 if(parts.every(p=>p.latex===undefined))return literalMathText(parts.map(p=>p.source).join(''));
 return <span style={{minWidth:0,maxWidth:'100%',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}} data-studio-math-text="">{parts.map((p,i)=>p.latex===undefined?literalMathText(p.source):<span key={i} style={{display:p.display?'block':'inline-block',maxWidth:'100%',overflowX:'auto',verticalAlign:'middle',whiteSpace:'normal',fontSize:'1.2em'}}><PracticeMath latex={p.latex} display={p.display} fallbackSource={p.source}/></span>)}</span>;
}
