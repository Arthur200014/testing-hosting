import type {ReactNode} from 'react';
import type {Block} from './practice-api';
import {PracticeMath} from './math';
import {practiceTextBoundary} from './practice-text';

type Line={kind:'flow'|'display'|'asset';blocks:Block[]};
const dash=/^\s*[—–]/;
const marker=/^[\t ]*[абвгд]\)(?=\s|$)/;
const punctuation=/^[,.;:!?…]+/;
const connector=/^[\s,.;:!?…\-–—]+$/;
const displayMath=(b:Block,previous:Block|undefined)=>b.type==='math'&&(b.display||previous?.type==='text'&&/(?:уравнение|неравенство|выражение|формуле|формулой|система уравнений)\s*:?\s*$/i.test(previous.text)&&/[=<>+^\\-]/.test(b.latex)||/\\begin\{(?:array|cases|aligned|(?:[pbBvV]?matrix))\}/.test(b.latex));

// Presentation only: source blocks and TeX are never changed. Keep real rows and
// explicit a)/b)/numbered paragraphs, not newlines inside a native formula.
export function practiceStatementLines(source:readonly Block[],solution=false):Line[]{
 const lines:Line[]=[];let flow:Block[]=[];let bullet=false;
 const flush=()=>{if(flow.length){lines.push({kind:'flow',blocks:flow});flow=[];}};
 for(const b of source){
  if(b.type==='text'){
   const last=lines.at(-1),previous=flow.at(-1);let text=b.text;
   if(!flow.length&&last?.kind==='display'){
    const trailing=text.match(punctuation)?.[0];if(trailing){last.blocks.push({type:'text',text:trailing});text=text.slice(trailing.length);}
   }
   if(previous?.type==='text'&&dash.test(text)&&/[:;]\s*$/.test(previous.text)){flush();bullet=true;}
   if(previous?.type==='text'&&!connector.test(previous.text)&&!connector.test(text)&&practiceTextBoundary(previous,{type:'text',text})&& !/^\s*[,.;:!?…]/.test(text))flush();
   bullet=bullet||/[:.]\s*[—–]\s/.test(text);
   const parts=text.split(bullet?/\r?\n+|(?<=[:;.])(?=[\t ]*[—–]\s)|(?<=[.!?…])(?=[\t ]*(?:[абвгд]\)[\t ]|(?:Найдите|Определите|Вычислите|На сколько|Сколько|Каков[ао]?|Как(?:ую|ой|ая|ое|ие|их)|Чему|Известно)[\t ]))/:/\r?\n+|(?<=[.!?…])(?=[\t ]*[абвгд]\)[\t ])/);
   for(let i=0;i<parts.length;i++){const part=parts[i];if(i||marker.test(part)){flush();if(i&&!dash.test(part))bullet=false;}if(part.trim()||part&&flow.length)flow.push({type:'text',text:part});}
  }else if(solution?b.type==='math'&&b.display:displayMath(b,flow.at(-1))){flush();lines.push({kind:'display',blocks:[b]});}
  else if(b.type==='image'||b.type==='attachment'){flush();lines.push({kind:'asset',blocks:[b]});}
  else flow.push(b);
 }
 flush();return lines;
}
export function practiceStatementSpacing(previous:Block|undefined,next:Block){
 if(!previous||next.type==='math'&&next.latex==='^{-1}')return '';
 if(previous.type==='math'&&next.type==='math')return /(?<!\\)[,;]\s*$/.test(previous.latex)?' ':'';
 if(previous.type==='text'&&(/[\s([{«]$/.test(previous.text)||!previous.text))return '';
 if(next.type==='text'&&(/^[\s,.;:!?…%)\]}»°]/.test(next.text)||!next.text))return '';
 return ' ';
}
export function PracticeStatement({blocks,renderAsset,className='',solution=false}:{solution?:boolean;blocks:readonly Block[];renderAsset:(b:Extract<Block,{type:'image'|'attachment'}>)=>ReactNode;className?:string}){
 return <div className={'practice-statement '+className}>{practiceStatementLines(blocks,solution).map((line,i)=>line.kind==='asset'?<div className="practice-statement-asset" key={i}>{renderAsset(line.blocks[0] as Extract<Block,{type:'image'|'attachment'}>)}</div>:line.kind==='display'?<div className="practice-statement-display" key={i}><div>{line.blocks.map((b,j)=>b.type==='math'?<PracticeMath key={j} latex={b.latex} display/>:b.type==='text'?<span key={j}>{b.text}</span>:null)}</div></div>:<p key={i}>{line.blocks.map((b,j)=><span key={j}>{practiceStatementSpacing(line.blocks[j-1],b)}{b.type==='text'?b.text:b.type==='math'?<span className="practice-statement-inline"><PracticeMath latex={b.latex==='^{-1}'?'{}'+b.latex:b.latex} display={false}/></span>:null}</span>)}</p>)}</div>;
}
