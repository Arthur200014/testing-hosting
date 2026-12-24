import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export * from './src/cabinet/student/homework-attachments'; export * from './src/cabinet/student/writer'; export * from './src/cabinet/shared/homework/attachments';",loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {getHomeworkAttachmentController,getStudentSubmissionController,disposeHomeworkAttachmentController,parseHomeworkAttachments,homeworkAttachmentDigest}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'), assignment=uid(2), id=uid(3);
const file=new File(['%PDF-1.4\n%%EOF\n'],'notes.pdf',{type:'application/pdf'});
const sha256=await homeworkAttachmentDigest(file);
const meta=(id,state='staged')=>({id,fileName:file.name,contentType:file.type,sizeBytes:file.size,sha256,state});
const envelope=(attachment=null,submissionId=null,available=!submissionId)=>({assignmentId:assignment,submissionId,available,maxBytes:5242880,attachment});
const unavailable=()=>Object.assign(Error('unknown'),{status:503,code:'attachment_storage_unavailable'});
function fixture(){
 let snapshot={phase:'ready',account:{id:uid(4),workspaceId:uid(5)},sessionVersion:1}, wire=envelope(), fail='none';
 const listeners=new Set(),uploads=[],removes=[],submissions=[];
 const session={getSnapshot:()=>snapshot,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},
  homeworkAttachments:{
   async list(assignmentId){assert.equal(assignmentId,assignment);if(fail==='list')throw unavailable();return wire;},
   async upload(assignmentId,id,received){assert.equal(assignmentId,assignment);uploads.push(id);assert.equal(await homeworkAttachmentDigest(received),sha256);wire=envelope(meta(id,fail==='reserve'?'uploading':'staged'));if(fail==='reserve'||fail==='lost')throw unavailable();return wire;},
   async remove(assignmentId,id){assert.equal(assignmentId,assignment);assert.equal(wire.attachment.id,id);removes.push(id);wire=envelope();return wire;},
   async read(){throw Error('not selected')}},
  async request(path,body){assert.equal(path,'homework/native/submissions');submissions.push(body);if(fail==='submit')throw unavailable();if(body.attachmentIds)wire=envelope(meta(body.attachmentIds[0],'sealed'),body.submissionId);return {};}
 };
 return {session,uploads,removes,submissions,setFail(value){fail=value;},setWire(value){wire=value;},switchAccount(){snapshot={phase:'ready',account:{id:uid(6),workspaceId:uid(5)},sessionVersion:2};listeners.forEach(fn=>fn());}};
}
test('strict role, identity, sealed binding, limits and MIME admission',()=>{
 assert.deepEqual(parseHomeworkAttachments(envelope(meta(id)),assignment,'student'),envelope(meta(id)));
 assert.deepEqual(parseHomeworkAttachments(envelope(meta(id,'sealed'),uid(4)),assignment,'teacher'),envelope(meta(id,'sealed'),uid(4)));
 for(const value of [envelope(meta(id,'sealed')),envelope({...meta(id),fileName:'../notes.pdf'}),envelope({...meta(id),sizeBytes:5242881}),envelope({...meta(id),contentType:'text/html'}),envelope({...meta(id),sha256:'X'.repeat(64)}),envelope(meta(id),uid(9)),{...envelope(),assignmentId:uid(8)}])assert.throws(()=>parseHomeworkAttachments(value,assignment,'student'));
 assert.throws(()=>parseHomeworkAttachments(envelope(meta(id)),assignment,'teacher'));
 assert.equal(parseHomeworkAttachments(envelope({...meta(id),fileName:'x'.repeat(196)+'.pdf'}),assignment,'student').attachment.fileName.length,200);
 for(const name of ['x:y.pdf','x<y.pdf','x🤍.pdf','x'.repeat(197)+'.pdf'])assert.throws(()=>parseHomeworkAttachments(envelope({...meta(id),fileName:name}),assignment,'student'));
});
test('recover confirmed upload after lost receipt; one shared durable staged selection; explicit remove',async()=>{
 const f=fixture(),controller=getHomeworkAttachmentController(f.session);assert.equal(controller,getHomeworkAttachmentController(f.session));await controller.load(assignment);
 controller.select(assignment,file);const pending=controller.getSnapshot(assignment).pending.id;
 assert.throws(()=>controller.selection(assignment));f.setFail('lost');await controller.upload(assignment);
 assert.deepEqual(f.uploads,[pending]);assert.deepEqual(controller.selection(assignment),[pending]);assert.equal(controller.getSnapshot(assignment).pending,undefined);
 await controller.remove(assignment);assert.deepEqual(f.removes,[pending]);assert.deepEqual(controller.selection(assignment),[]);
 controller.dispose();
});
test('unconfirmed reservation is non-submittable; exact ID retained across reload; different bytes never reach transport',async()=>{
 const f=fixture();let c=getHomeworkAttachmentController(f.session);await c.load(assignment);
 c.select(assignment,file);f.setFail('reserve');await c.upload(assignment);const reserved=f.uploads[0];assert.equal(c.getSnapshot(assignment).envelope.attachment.state,'uploading');assert.throws(()=>c.selection(assignment));
 c.dispose();c=getHomeworkAttachmentController(f.session);await c.load(assignment);assert.throws(()=>c.selection(assignment));
 const wrong=new File(['x'.repeat(file.size)],file.name,{type:file.type});c.select(assignment,wrong);f.setFail('none');await c.upload(assignment);assert.deepEqual(f.uploads,[reserved]);await c.remove(assignment);
 c.select(assignment,file);f.setFail('reserve');await c.upload(assignment);const second=f.uploads.at(-1);c.dispose();c=getHomeworkAttachmentController(f.session);await c.load(assignment);f.setFail('none');c.select(assignment,file);await c.upload(assignment);assert.equal(f.uploads.at(-1),second);assert.deepEqual(c.selection(assignment),[second]);
 f.switchAccount();assert.equal(c.getSnapshot(assignment).phase,'idle');assert.deepEqual(c.pendingIds(),[]);c.dispose();
});
test('same native writer retries exact blank answer/file/submission ID; conflicting retries fail; legacy text payload unchanged',async()=>{
 const f=fixture(),c=getHomeworkAttachmentController(f.session),w=getStudentSubmissionController(f.session);f.setWire(envelope(meta(id)));await c.load(assignment);
 assert.equal(w,getStudentSubmissionController(f.session));f.setFail('submit');await assert.rejects(w.submit(assignment,'',[id]),e=>e.reason==='uncertain');
 const first=f.submissions[0];assert.deepEqual(first.attachmentIds,[id]);assert.equal(first.answer,'');
 await assert.rejects(w.submit(assignment,'changed',[id]),e=>e.reason==='pending');await assert.rejects(w.submit(assignment,'',[uid(9)]),e=>e.reason==='pending');assert.equal(f.submissions.length,1);
 f.setFail('none');await w.submit(assignment,'',[id]);assert.deepEqual(f.submissions[1],first);assert.equal(w.get(assignment).accepted,true);
 await w.submit(assignment,'',[id]);assert.equal(f.submissions.length,2);
 w.confirm(assignment);await w.submit(uid(10),'old text');assert.equal(Object.hasOwn(f.submissions[2],'attachmentIds'),false);assert.equal(f.submissions[2].answer,'old text');
 w.dispose();disposeHomeworkAttachmentController(f.session);
});
