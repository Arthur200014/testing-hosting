// Author-side structural contract for the coordinated native maze mechanic.
// This module never grades an attempt. Published/learner views are not accepted.
export type MazeQuestion={id:string;kind:'question';prompt:string;answerKind:'numeric';next:string;wrong:string}|{id:string;kind:'question';prompt:string;answerKind:'choice';options:{id:string;label:string}[];next:string;wrong:string};
export type MazeCorrection={id:string;kind:'correction';text:string;returnTo:string};
export type MazeFinish={id:string;kind:'finish';text:string};
export type MazeAnswer={nodeId:string;kind:'numeric';correctAnswer:number;tolerance:number}|{nodeId:string;kind:'choice';correctChoice:string};
export type MazeAuthorBlock={id:string;type:'maze';version:1;config:{label:string;start:string;nodes:(MazeQuestion|MazeCorrection|MazeFinish)[]};rubric:{answers:MazeAnswer[]}};
export type MazeRow={question:MazeQuestion;correction:MazeCorrection;answer:MazeAnswer};
export type MazeComposition={rows:MazeRow[];finish:MazeFinish};
export const mazeAuthorLimits={questions:8,label:140,prompt:1000,text:600,options:6,optionLabel:200} as const;

// Follow the canonical correct path, not physical array order. An invalid or
// unsupported graph is not silently rewritten through the editor.
export function readMazeComposition(block:MazeAuthorBlock):MazeComposition|null{
 const nodes=new Map(block.config.nodes.map(node=>[node.id,node])),answers=new Map(block.rubric.answers.map(answer=>[answer.nodeId,answer]));
 if(nodes.size!==block.config.nodes.length||answers.size!==block.rubric.answers.length)return null;
 const rows:MazeRow[]=[],seen=new Set<string>();let next=block.config.start;
 while(rows.length<=mazeAuthorLimits.questions){
  const question=nodes.get(next);if(!question||seen.has(next))return null;
  if(question.kind==='finish')return rows.length&&seen.size+1===nodes.size&&answers.size===rows.length?{rows,finish:question}:null;
  if(question.kind!=='question')return null;
  const correction=nodes.get(question.wrong),answer=answers.get(question.id);
  if(!correction||correction.kind!=='correction'||correction.returnTo!==question.id||seen.has(correction.id)||!answer||answer.kind!==question.answerKind)return null;
  rows.push({question,correction,answer});seen.add(question.id);seen.add(correction.id);next=question.next;
 }
 return null;
}
export function writeMazeComposition(block:MazeAuthorBlock,composition:MazeComposition):MazeAuthorBlock{
 const {rows,finish}=composition;
 if(rows.length<1||rows.length>mazeAuthorLimits.questions)throw Error('Количество этапов вне допустимых границ.');
 const nodes=rows.flatMap((row,index)=>[
  {...row.question,next:rows[index+1]?.question.id??finish.id,wrong:row.correction.id},
  {...row.correction,returnTo:row.question.id},
 ]);
 return {...block,config:{...block.config,start:rows[0]!.question.id,nodes:[...nodes,finish]},rubric:{...block.rubric,answers:rows.map(row=>({...row.answer,nodeId:row.question.id}))}};
}
export function createMazeRow(makeId:()=>string):MazeRow{
 const questionId=makeId(),correctionId=makeId();
 return {question:{id:questionId,kind:'question',prompt:'',answerKind:'numeric',next:'',wrong:correctionId},correction:{id:correctionId,kind:'correction',text:'',returnTo:questionId},answer:{nodeId:questionId,kind:'numeric',correctAnswer:NaN,tolerance:0}};
}
export function changeMazeAnswerKind(row:MazeRow,kind:'numeric'|'choice',makeId:()=>string):MazeRow{
 if(row.question.answerKind===kind)return row;
 const {id,kind:nodeKind,prompt,next,wrong}=row.question;
 if(kind==='numeric')return {...row,question:{id,kind:nodeKind,prompt,next,wrong,answerKind:'numeric'},answer:{nodeId:id,kind:'numeric',correctAnswer:NaN,tolerance:0}};
 return {...row,question:{id,kind:nodeKind,prompt,next,wrong,answerKind:'choice',options:[{id:makeId(),label:''},{id:makeId(),label:''}]},answer:{nodeId:id,kind:'choice',correctChoice:''}};
}
