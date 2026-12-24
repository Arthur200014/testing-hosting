import {createStudentWorkspaceMount} from './src/cabinet/student/workspace/index';
import type {StudentSessionAdapter,StudentSnapshot} from './src/cabinet/student/contracts';
import {getStudentSubmissionController} from './src/cabinet/student/writer';
import {homeworkAttachmentDigest,type HomeworkAttachmentEnvelope} from './src/cabinet/shared/homework/attachments';
const uid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),lessonId=uid(1),assignmentId=uid(2);
let snapshot:StudentSnapshot={phase:'ready',account:{id:uid(4),workspaceId:uid(5),displayName:'Fixture'},sessionVersion:1};
const listeners=new Set<()=>void>();const posts:unknown[]=[];let file:File|null=null,uploads=0,reads=0,submitted=false;
let wire:HomeworkAttachmentEnvelope={assignmentId,submissionId:null,available:true,maxBytes:5242880,attachment:null};
const session:StudentSessionAdapter={getSnapshot:()=>snapshot,subscribe:fn=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
 async request(path,body){
  if(path==='student/lessons/'+lessonId+'/workspace-content')return {lessonId,materials:[],assignments:[{id:assignmentId,title:'Фото ответа',prompt:'Пришлите решение.',submitted,graded:false}]};
  if(path==='homework/native/submissions'){
   const input=body as {assignmentId:string;submissionId:string;answer:string;attachmentIds:string[]};
   if(input.assignmentId!==assignmentId||input.answer!==''||input.attachmentIds.length!==1||input.attachmentIds[0]!==wire.attachment?.id)throw Error('wrong submission');
   posts.push(structuredClone(input));if(posts.length===1)throw Object.assign(Error('unknown receipt'),{status:503});
   submitted=true;wire={...wire,submissionId:input.submissionId,available:false,attachment:{...wire.attachment!,state:'sealed'}};return {};
  }
  throw Error('unexpected path '+path);
 },
 homeworkAttachments:{
  async list(id){if(id!==assignmentId)throw Error('scope');return wire;},
  async upload(id,attachmentId,next){if(id!==assignmentId)throw Error('scope');uploads++;file=next;wire={...wire,attachment:{id:attachmentId,fileName:next.name,contentType:'image/png',sizeBytes:next.size,sha256:await homeworkAttachmentDigest(next),state:'staged'}};return wire;},
  async remove(){throw Error('unexpected removal');},
  async read(id,attachment){if(id!==assignmentId||attachment.id!==wire.attachment?.id||!file)throw Error('scope');reads++;return file;}
 }};
const writer=getStudentSubmissionController(session);
const host=document.getElementById('host')!;
const mount=createStudentWorkspaceMount({session,enabled:true,actions:{download:async()=>{throw Error('unexpected download')},submitAnswer:async(id,assignment,answer,attachmentIds)=>{if(id!==lessonId)throw Error('scope');await writer.submit(assignment,answer,attachmentIds);}}})(lessonId,host,()=>{})!;
mount.select('tasks');
Object.assign(window,{selectFixture:(kind:'tasks'|'materials'|'room'|'board')=>mount.select(kind),fixtureState:()=>({posts,uploads,reads,wire}),closeFixture:()=>mount.dispose(),switchFixtureAccount:()=>{snapshot={phase:'sign-in',account:null,sessionVersion:2};listeners.forEach(f=>f());}});
