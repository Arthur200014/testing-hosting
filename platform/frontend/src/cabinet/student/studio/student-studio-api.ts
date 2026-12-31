import {paperMaximumMoves,readPaperState,readPaperProgress,type PaperCommand} from '../../shared/studio/paper-factory-model';
import {mathSortLimits,readSortState,readSortProgress,type SortCommand} from '../../shared/studio/math-sort-model';
import {proofBridgeLimits,readBridgeState,readBridgeProgress,type BridgeCommand} from '../../shared/studio/proof-bridge-model';
import {safeMaximumMoves,readSafeState,readSafeProgress,type SafeCommand} from '../../shared/studio/safe-quest-model';
import {detectiveMaximumMoves,detectiveRequestBytes,readDetectiveState,readDetectiveProgress,type DetectiveCommand} from '../../shared/studio/detective-model';
import {mazeMaximumMoves,readMazeState,readMazeProgress,type MazeCommand} from '../../shared/studio/maze-model';
import {validateStudioPublishedView,type StudioPublishedView,type StudioMediaType} from '../../shared/studio/document';
import {validStudentId} from '../session-controller';
import type {StudentSessionAdapter} from '../contracts';
import {readBankAssessment,type BankSubmit} from '../../shared/studio/bank-assessment';

type Answer={blockId:string;value:number};
export type StudentStudioStatus='assigned'|'draft'|'submitted';
export type StudentStudioRow={id:string;title:string;version:number;createdAt:string;status:StudentStudioStatus};
export type StudentStudioAttempt={id:string;revision:number;status:'draft'|'submitted';answers:Answer[];submittedAt:string|null;points:number|null;maxPoints:number|null};
export type StudentStudioAssignment={id:string;title:string;version:number;document:StudioPublishedView;attempt:StudentStudioAttempt|null};
export type SaveStudioAttempt={operationId:string;expectedRevision:number;answers:Answer[];submit:boolean};

const base='student/studio/assignments';
const object=(value:unknown):Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value)?value as Record<string,unknown>:{};
const integer=(value:unknown,lo:number,hi:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&lo<=value&&value<=hi;
const datetime=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const malformed=()=>Error('Сервер вернул несовместимые данные урока.');
const title=(value:unknown):value is string=>typeof value==='string'&&!!value.trim()&&[...value].length<=140;
const status=(value:unknown):value is StudentStudioStatus=>value==='assigned'||value==='draft'||value==='submitted';

function row(data:unknown):StudentStudioRow{
 const {id,title:name,version,createdAt,status:state}=object(data);
 if(!validStudentId(id)||!title(name)||!integer(version,1,40)||!datetime(createdAt)||!status(state))throw malformed();
 return {id,title:name,version,createdAt,status:state};
}
export function questionIds(document:StudioPublishedView){
 return document.pages.flatMap(p=>p.blocks.filter(b=>b.type==='numeric-question').map(b=>b.id));
}
function readAttempt(payload:unknown,questions:readonly string[]):StudentStudioAttempt{
 const {id,revision,status,answers,submittedAt,points,maxPoints}=object(payload);
 if(!validStudentId(id)||!integer(revision,1,Number.MAX_SAFE_INTEGER)||(status!=='draft'&&status!=='submitted')||!Array.isArray(answers)||answers.length>questions.length)throw malformed();
 if(status==='draft'&&(submittedAt!==null||points!==null||maxPoints!==null)||
  status==='submitted'&&(!datetime(submittedAt)||!integer(points,0,questions.length)||maxPoints!==questions.length||answers.length!==questions.length))throw malformed();
 const allowed=new Set(questions);
 const items=answers.map(a=>{
  const {blockId,value}=object(a);
  if(typeof blockId!=='string'||!allowed.delete(blockId)||typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e9)throw malformed();
  return {blockId,value};
 });
 return {id,revision,status,answers:items,submittedAt:submittedAt as string|null,points:points as number|null,maxPoints:maxPoints as number|null};
}
const path=(id:string)=>{if(!validStudentId(id))throw malformed();return base+'/'+id;};
export function createStudentStudioApi(session:StudentSessionAdapter){
 return {
  async bankAssessment(id:string,signal:AbortSignal){return readBankAssessment(await session.request(path(id)+'/bank-assessment',undefined,{signal}),id,'student');},
  async submitBankAssessment(id:string,input:BankSubmit,signal:AbortSignal){return readBankAssessment(await session.request(path(id)+'/bank-assessment/submit',input,{signal}),id,'student');},
  async readMedia(id:string,blockId:string,type:StudioMediaType,signal:AbortSignal){
   if(!session.readStudioMedia)throw Error('Материал недоступен.');
   return session.readStudioMedia(id,blockId,type,signal);
  },
  async list(offset:number,signal?:AbortSignal){
   if(!integer(offset,0,10_000))throw malformed();
   const {items,nextOffset}=object(await session.request(base+(offset?'?offset='+offset:''),undefined,{signal}));
   if(!Array.isArray(items)||items.length>30||nextOffset!==null&&(!integer(nextOffset,offset+1,10_000)||items.length===0))throw malformed();
   const rows=items.map(row);
   if(new Set(rows.map(r=>r.id)).size!==rows.length)throw malformed();
   return {items:rows,nextOffset:nextOffset as number|null};
  },
  async assignment(id:string,signal?:AbortSignal):Promise<StudentStudioAssignment>{
   const result=object(await session.request(path(id),undefined,{signal}));
   if(result.id!==id||!title(result.title)||!integer(result.version,1,40)||validateStudioPublishedView(result.document).length)throw malformed();
   const document=result.document as StudioPublishedView;
   if(document.title!==result.title)throw malformed();
   return {id,title:result.title,version:result.version,document,attempt:result.attempt===null?null:readAttempt(result.attempt,questionIds(document))};
  },
  async readMaze(assignment:StudentStudioAssignment,blockId:string,signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='maze'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readMazeProgress(await session.request(path(assignment.id)+'/maze/'+blockId+'/progress',undefined,{signal}),block.config);
  },
  async checkMaze(assignment:StudentStudioAssignment,blockId:string,commands:MazeCommand[],signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='maze'||commands.length>mazeMaximumMoves||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readMazeState(await session.request(path(assignment.id)+'/maze/'+blockId+'/progress',{commands},{signal}),block.config);
  },
  async readSort(assignment:StudentStudioAssignment,blockId:string,signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='math-sort'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readSortProgress(await session.request(path(assignment.id)+'/games/math-sort/'+blockId+'/progress',undefined,{signal}),block.config);
  },
  async checkSort(assignment:StudentStudioAssignment,blockId:string,commands:SortCommand[],signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='math-sort'||commands.length<1||commands.length>mathSortLimits.moves||new TextEncoder().encode(JSON.stringify({commands})).length>mathSortLimits.requestBytes||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readSortState(await session.request(path(assignment.id)+'/games/math-sort/'+blockId+'/progress',{commands},{signal}),block.config);
  },
  async readBridge(assignment:StudentStudioAssignment,blockId:string,signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='proof-bridge'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readBridgeProgress(await session.request(path(assignment.id)+'/games/proof-bridge/'+blockId+'/progress',undefined,{signal}),block.config);
  },
  async checkBridge(assignment:StudentStudioAssignment,blockId:string,commands:BridgeCommand[],signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='proof-bridge'||commands.length<1||commands.length>proofBridgeLimits.moves||new TextEncoder().encode(JSON.stringify({commands})).length>proofBridgeLimits.requestBytes||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readBridgeState(await session.request(path(assignment.id)+'/games/proof-bridge/'+blockId+'/progress',{commands},{signal}),block.config);
  },
  async readFactory(assignment:StudentStudioAssignment,blockId:string,signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='paper-factory'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readPaperProgress(await session.request(path(assignment.id)+'/games/paper-factory/'+blockId+'/progress',undefined,{signal}),block.config);
  },
  async checkFactory(assignment:StudentStudioAssignment,blockId:string,commands:PaperCommand[],signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='paper-factory'||commands.length<1||commands.length>paperMaximumMoves||new TextEncoder().encode(JSON.stringify({commands})).length>16384||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readPaperState(await session.request(path(assignment.id)+'/games/paper-factory/'+blockId+'/progress',{commands},{signal}),block.config);
  },
  async readSafe(assignment:StudentStudioAssignment,blockId:string,signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='safe-quest'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readSafeProgress(await session.request(path(assignment.id)+'/games/safe-quest/'+blockId+'/progress',undefined,{signal}),block.config);
  },
  async checkSafe(assignment:StudentStudioAssignment,blockId:string,commands:SafeCommand[],signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='safe-quest'||commands.length<1||commands.length>safeMaximumMoves||new TextEncoder().encode(JSON.stringify({commands})).length>16384||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readSafeState(await session.request(path(assignment.id)+'/games/safe-quest/'+blockId+'/progress',{commands},{signal}),block.config);
  },
  async readDetective(assignment:StudentStudioAssignment,blockId:string,signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='error-detective'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readDetectiveProgress(await session.request(path(assignment.id)+'/games/error-detective/'+blockId+'/progress',undefined,{signal}),block.config);
  },
  async checkDetective(assignment:StudentStudioAssignment,blockId:string,commands:DetectiveCommand[],signal:AbortSignal){
   const block=assignment.document.pages.flatMap(page=>page.blocks).find(b=>b.id===blockId);
   if(block?.type!=='error-detective'||commands.length<1||commands.length>detectiveMaximumMoves||new TextEncoder().encode(JSON.stringify({commands})).length>detectiveRequestBytes||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(blockId)||/\s/.test(blockId))throw malformed();
   return readDetectiveState(await session.request(path(assignment.id)+'/games/error-detective/'+blockId+'/progress',{commands},{signal}),block.config);
  },
  async save(assignment:StudentStudioAssignment,input:SaveStudioAttempt){
   const response=readAttempt(await session.request(path(assignment.id)+'/attempt',input),questionIds(assignment.document));
   if(response.revision!==input.expectedRevision+1||response.status!==(input.submit?'submitted':'draft')||
     assignment.attempt&&response.id!==assignment.attempt.id)throw malformed();
   return response;
  },
 };
}
export type StudentStudioApi=ReturnType<typeof createStudentStudioApi>;
