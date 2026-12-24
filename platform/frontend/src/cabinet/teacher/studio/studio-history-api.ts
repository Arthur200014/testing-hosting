import {createStudioApi} from './studio-api';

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
export type StudioHistoryDetail={row:StudioHistoryRow;questions:StudioHistoryQuestion[]};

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
   const questions=version.document.pages.flatMap(page=>page.blocks.flatMap(block=>block.type==='numeric-question'?
    [{id:block.id,prompt:block.config.prompt,answer:null as number|null}]:[]));
   if(response.attempt===null)return {row:{...row,title:name,status:'assigned',submittedAt:null,points:null,maxPoints:null},questions};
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
   return {row:{...row,title:name,...result},questions};
  }
 };
}
export type StudioHistoryApi=ReturnType<typeof createStudioHistoryApi>;
