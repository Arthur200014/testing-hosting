import {createStudioApi} from './studio-api';
import type {StudioDocument} from '../../shared/studio/document';

type Request=<T>(path:string,options?:{method?:'GET'|'POST'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
type Json=Record<string,unknown>;
export type StudioHistoryClassKind='individual'|'group';
type Assignment={
 id:string;studioLessonId:string;version:number;classKind:StudioHistoryClassKind;classId:string;
 recipientMembershipId:string;lessonId:string|null;createdAt:string;
};
export type StudioHistoryStatus='assigned'|'draft'|'submitted';
type Score={status:StudioHistoryStatus;submittedAt:string|null;points:number|null;maxPoints:number|null};
export type StudioHistoryRow=Assignment&Score&{title:string};
export type StudioHistoryQuestion={id:string;prompt:string;answer:number|null};
export type GameType='maze'|'error-detective'|'safe-quest'|'proof-bridge'|'paper-factory'|'math-sort';
export type GameSummary={blockId:string;type:GameType;title:string;status:'not-started'|'in-progress'|'complete'|'unavailable';
 commands:number|null;firstCorrect:number|null;firstWrong:number|null;correctMoves:number|null;wrongMoves:number|null;
 remediations:number|null;hints:number|null;firstActivityAt:string|null;lastActivityAt:string|null};
export type StudioHistoryDetail={row:StudioHistoryRow;questions:StudioHistoryQuestion[];nativeGames:GameSummary[]|null};

const endpoint='studio/assignments';
const record=(x:unknown):Json=>typeof x==='object'&&x!==null&&!Array.isArray(x)?x as Json:{};
const isId=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const integer=(x:unknown,lo:number,hi:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&lo<=x&&x<=hi;
const datetime=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const title=(x:unknown):x is string=>typeof x==='string'&&!!x.trim()&&[...x].length<=140;
const malformed=()=>Error('Сервер вернул несовместимые данные назначения.');

function assignment(value:unknown):Assignment{
 const {id,studioLessonId,version,classKind,classId,recipientMembershipId,lessonId,createdAt}=record(value);
 if(!isId(id)||!isId(studioLessonId)||!integer(version,1,40)||(classKind!=='individual'&&classKind!=='group')||
  !isId(classId)||!isId(recipientMembershipId)||(lessonId!==null&&!isId(lessonId))||!datetime(createdAt))throw malformed();
 return {id,studioLessonId,version,classKind,classId,recipientMembershipId,lessonId,createdAt};
}
function score(value:unknown):Score{
 const {status,submittedAt,points,maxPoints}=record(value);
 if(status==='assigned'||status==='draft'){
  if(submittedAt!==null||points!==null||maxPoints!==null)throw malformed();
  return {status,submittedAt:null,points:null,maxPoints:null};
 }
 if(status!=='submitted'||!datetime(submittedAt)||!integer(maxPoints,0,128)||!integer(points,0,maxPoints))throw malformed();
 return {status,submittedAt,points,maxPoints};
}
const sameAssignment=(a:Assignment,b:Assignment)=>a.id===b.id&&a.studioLessonId===b.studioLessonId&&a.version===b.version&&
 a.classKind===b.classKind&&a.classId===b.classId&&a.recipientMembershipId===b.recipientMembershipId&&
 a.lessonId===b.lessonId&&Date.parse(a.createdAt)===Date.parse(b.createdAt);

// Validate against the same immutable document already loaded for history.
export function readNativeGameSummary(value:unknown,document:StudioDocument):GameSummary[]|null{
 if(value==null)return null;
 const types:readonly GameType[]=['maze','error-detective','safe-quest','proof-bridge','paper-factory','math-sort'];
 const blocks=document.pages.flatMap(p=>p.blocks.filter(b=>types.includes(b.type as GameType)));
 if(!Array.isArray(value)||value.length!==blocks.length)throw malformed();
 const keys=['blockId','type','title','status','commands','firstCorrect','firstWrong','correctMoves','wrongMoves','remediations','hints','firstActivityAt','lastActivityAt'];
 return value.map((raw,i)=>{
  const x=record(raw),block=blocks[i],config=record(block.config);
  if(Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k))||x.blockId!==block.id||x.type!==block.type||
    x.title!==(config.label??config.title)||!title(x.title)||!['not-started','in-progress','complete','unavailable'].includes(String(x.status)))throw malformed();
  const counts=['commands','firstCorrect','firstWrong','correctMoves','wrongMoves','remediations','hints'];
  if(x.status==='unavailable'){
   if(counts.some(k=>x[k]!==null)||x.firstActivityAt!==null||x.lastActivityAt!==null)throw malformed();
  }else{
   const n=x.commands;if(!integer(n,0,80)||!integer(x.firstCorrect,0,n)||!integer(x.firstWrong,0,n)||
     !integer(x.correctMoves,0,n)||!integer(x.wrongMoves,0,n)||x.firstCorrect>x.correctMoves||x.firstWrong>x.wrongMoves||
     x.correctMoves+x.wrongMoves>n)throw malformed();
   const remediation=['maze','safe-quest','paper-factory','math-sort'].includes(String(x.type)),hint=['error-detective','proof-bridge','math-sort'].includes(String(x.type));
   if(remediation?!integer(x.remediations,0,n):x.remediations!==null)throw malformed();
   if(hint?!integer(x.hints,0,n):x.hints!==null)throw malformed();
   if(x.status==='not-started'){
    if(n!==0||x.firstActivityAt!==null||x.lastActivityAt!==null)throw malformed();
   }else if(n===0||!datetime(x.firstActivityAt)||!datetime(x.lastActivityAt)||Date.parse(x.firstActivityAt)>Date.parse(x.lastActivityAt))throw malformed();
  }
  return x as unknown as GameSummary;
 });
}

export function createStudioHistoryApi(request:Request){
 const versions=createStudioApi(request);
 return {
  async list(classKind:StudioHistoryClassKind,classId:string,offset:number,studioLessonId?:string,signal?:AbortSignal){
   if((classKind!=='individual'&&classKind!=='group')||!isId(classId)||!integer(offset,0,3000)||
    offset%30!==0||(studioLessonId!==undefined&&!isId(studioLessonId)))throw malformed();
   const query=new URLSearchParams({classKind,classId,offset:String(offset)});
   if(studioLessonId)query.set('studioLessonId',studioLessonId);
   const {items,nextOffset}=record(await request<unknown>(endpoint+'?'+query,{signal}));
   if(!Array.isArray(items)||items.length>30||nextOffset!==null&&(nextOffset!==offset+30||nextOffset>3000||items.length!==30))throw malformed();
   const seen=new Set<string>();
   const rows:StudioHistoryRow[]=items.map(item=>{
    const row=assignment(item),name=record(item).title;
    if(row.classKind!==classKind||row.classId!==classId||studioLessonId&&row.studioLessonId!==studioLessonId||
      !title(name)||seen.has(row.id))throw malformed();
    seen.add(row.id);
    return {...row,title:name,...score(item)};
   });
   return {items:rows,nextOffset:nextOffset as number|null};
  },
  async detail(expected:StudioHistoryRow,signal?:AbortSignal):Promise<StudioHistoryDetail>{
   if(!isId(expected.id))throw malformed();
   // Recheck the assignment and current class authorization before asking for
   // the exact historical document. Never request a mutable latest draft.
   const response=record(await request<unknown>(endpoint+'/'+expected.id,{signal}));
   const row=assignment(response.assignment),name=response.title;
   if(!sameAssignment(row,expected)||!title(name)||name!==expected.title)throw malformed();
   const version=await versions.version(row.studioLessonId,row.version,signal);
   if(version.document.title!==name)throw malformed();
   const nativeGames=readNativeGameSummary(response.nativeGames,version.document);
   const questions=version.document.pages.flatMap(page=>page.blocks.flatMap(block=>block.type==='numeric-question'?
    [{id:block.id,prompt:block.config.prompt,answer:null as number|null}]:[]));
   if(response.attempt===null)return {row:{...row,title:name,status:'assigned',submittedAt:null,points:null,maxPoints:null},questions,nativeGames};
   const attempt=record(response.attempt),result=score(attempt);
   const {id,revision,answers}=attempt;
   if(!isId(id)||!integer(revision,1,10000)||result.status==='assigned'||
    !Array.isArray(answers)||answers.length>questions.length||
    result.status==='submitted'&&(result.maxPoints!==questions.length||answers.length!==questions.length))throw malformed();
   const remaining=new Map(questions.map(q=>[q.id,q]));
   for(const a of answers){
    const {blockId,value}=record(a),q=typeof blockId==='string'?remaining.get(blockId):undefined;
    if(!q||typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e9)throw malformed();
    q.answer=value;remaining.delete(q.id);
   }
   return {row:{...row,title:name,...result},questions,nativeGames};
  }
 };
}
export type StudioHistoryApi=ReturnType<typeof createStudioHistoryApi>;
