import {createElement,type ReactNode} from 'react';

// Read-only TeX subset -> native MathML. No HTML injection, URL interpretation or
// evaluation. Unsupported syntax remains visible verbatim, not guessed.
type Node={tag:string;attrs?:Record<string,string>;children:(Node|string)[]};
const m=(tag:string,children:(Node|string)[]=[],attrs?:Record<string,string>):Node=>({tag,children,attrs});
const row=(children:Node[])=>children.length===1?children[0]:m('mrow',children);
const symbols:Record<string,string>={alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',theta:'θ',lambda:'λ',mu:'μ',nu:'ν',pi:'π',rho:'ρ',sigma:'σ',phi:'φ',varphi:'φ',omega:'ω',Gamma:'Γ',Delta:'Δ',Theta:'Θ',Pi:'Π',Sigma:'Σ',Omega:'Ω',infty:'∞',partial:'∂',angle:'∠',triangle:'△',perp:'⟂',parallel:'∥',circ:'°',prime:'′',cdot:'·',times:'×',div:'÷',pm:'±',mp:'∓',leq:'≤',le:'≤',geq:'≥',ge:'≥',ne:'≠',neq:'≠',approx:'≈',equiv:'≡',sim:'∼',to:'→',rightarrow:'→',leftarrow:'←',Rightarrow:'⇒',Leftrightarrow:'⇔',in:'∈',notin:'∉',cup:'∪',cap:'∩',setminus:'∖',emptyset:'∅',subset:'⊂',subseteq:'⊆',forall:'∀',exists:'∃',land:'∧',lor:'∨',ldots:'…',dots:'…',cdots:'⋯',sum:'∑',prod:'∏',int:'∫',oint:'∮',langle:'⟨',rangle:'⟩',lvert:'|',rvert:'|',vert:'|',lbrace:'{',rbrace:'}',mid:'|',colon:':','{':'{','}':'}','%':'%','_':'_','#':'#','&':'&','$':'$','|':'∥'};
const functions=new Set(['sin','cos','tg','ctg','tan','cot','arcsin','arccos','arctg','arctan','log','ln','exp','lim','max','min','gcd','det','mod','bmod']);
const greek=/^[α-ωΑ-Ωεφ]$/u;
class Parser{
 pos=0;nodes=0;depth=0;
 constructor(readonly raw:string){}
 peek(){return this.raw[this.pos];} next(){return this.raw[this.pos++];}
 space(){while(/\s/u.test(this.peek()??'')&&this.pos<this.raw.length)this.pos++;}
 budget(){if(++this.nodes>3000||this.depth>32)throw Error('TeX too complex');}
 command(){if(this.next()!=='\\')throw Error('Expected command');const match=this.raw.slice(this.pos).match(/^[A-Za-z]+/);if(match){this.pos+=match[0].length;return match[0];}if(this.pos>=this.raw.length)throw Error('Missing command');return this.next();}
 groupText(){this.space();if(this.next()!=='{')throw Error('Expected text group');let depth=1,text='';while(this.pos<this.raw.length){const c=this.next();if(c==='{')depth++;if(c==='}'&&!--depth)return text;if(c==='}'){}if(c==='\\')throw Error('Unsupported text macro');text+=c;}throw Error('Unclosed text');}
 // A TeX macro argument or script without braces is one token, not a
 // maximal decimal number: \frac12 is 1/2 and x^23 is x² followed by 3.
 group(){this.space();if(this.peek()==='{'){this.next();this.depth++;const nodes=this.list('}');this.depth--;if(this.next()!=='}')throw Error('Unclosed group');return row(nodes);}if(/^\d$/u.test(this.peek()??'')){this.budget();return m('mn',[this.next()]);}return this.atom();}
 delimiter(){this.space();const c=this.peek()==='\\'?symbols[this.command()]:this.next();if(!c||!['(',')','[',']','{','}','|','∥','⟨','⟩','.','/'].includes(c))throw Error('Unsupported delimiter');return c==='.'?m('mrow'):m('mo',[c],{stretchy:'true'});}
 list(end?:string):Node[]{const out:Node[]=[];this.space();while(this.pos<this.raw.length&&this.peek()!==end){let a=this.atom();this.space();let sub:Node|null=null,sup:Node|null=null;while(this.peek()==='_'||this.peek()==='^'){const c=this.next(),value=this.group();if(c==='_'&&!sub)sub=value;else if(c==='^'&&!sup)sup=value;else throw Error('Repeated script');this.space();}
 if(sub&&sup)a=m('msubsup',[a,sub,sup]);else if(sub)a=m('msub',[a,sub]);else if(sup)a=m('msup',[a,sup]);out.push(a);this.space();}return out;}
 environment(name:string):Node{
 const supported=['cases','aligned','align','gathered','matrix','pmatrix','bmatrix','vmatrix','Vmatrix','smallmatrix','array'];
 if(!supported.includes(name))throw Error('Unsupported math environment');
 if(name==='array'){const spec=this.groupText();if(!/^[lcr|]+$/.test(spec))throw Error('Unsupported column specification');}
 const end='\\end{'+name+'}',i=this.raw.indexOf(end,this.pos);if(i<0)throw Error('Unclosed math environment');
 const content=this.raw.slice(this.pos,i);this.pos=i+end.length;
 if(content.includes('\\begin'))throw Error('Nested environment unsupported');
 const rows:string[][]=[['']];let depth=0;
 for(let j=0;j<content.length;j++){const c=content[j];const last=rows[rows.length-1],k=last.length-1;
 if(c==='\\'&&content[j+1]==='\\'&&depth===0){j++;rows.push(['']);continue;}
 if(c==='\\'&&(content[j+1]==='{'||content[j+1]==='}'||content[j+1]==='&')){last[k]+=c+content[++j];continue;}
 if(c==='{')depth++;if(c==='}')depth--;if(depth<0)throw Error('Unbalanced environment');
 if(c==='&'&&depth===0){last.push('');continue;}last[k]+=c;}
 if(depth||rows.length>40||rows.some(r=>r.length>20))throw Error('Invalid environment');
 const table=m('mtable',rows.map(r=>m('mtr',r.map(c=>{const parsed=c.trim()?parsePracticeMath(c):m('mrow');if(!parsed)throw Error('Unsupported cell');return m('mtd',[parsed]);}))),{columnalign:name==='cases'||name==='aligned'||name==='align'?'left':'center'});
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
export function PracticeMath({latex,display=false}:{latex:string;display?:boolean}){
 const node=parsePracticeMath(latex);
 return node?createElement('math',{'aria-label':latex,display:display?'block':'inline',style:{maxWidth:'100%',fontSize:'1.14em',verticalAlign:'middle',overflowWrap:'anywhere'}},render(node)): <span style={{fontFamily:'monospace',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}} title="Исходная формула TeX">{latex}</span>;
}
