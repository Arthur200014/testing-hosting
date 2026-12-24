import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNumericReviewApi} from './src/cabinet/teacher/homework/numeric-review-api.ts';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const assignment=id(4),submission=id(5),jobId=id(6),task=id(7),stamp='2026-12-24T00:00:00Z';
const rubric={schemaVersion:1,kind:'numeric',expectedAnswer:'1/2',tolerance:'0'};
const goodEvidence={evaluatorVersion:'numeric-v1',outcome:'match',normalizedAnswer:'0.5',suggestedScorePercent:100,messageCode:'within_tolerance'};
const makeJob=(evidence=goodEvidence)=>({id:jobId,state:'ready',submissionId:submission,rubricVersion:1,promptVersion:'numeric-v1',evaluatorVersion:'numeric-v1',provider:'local-deterministic',model:'numeric-v1',inputSha256:'a'.repeat(64),rubricSha256:'b'.repeat(64),evidence,createdAt:stamp,completedAt:stamp});
const makeReview=(request=makeJob(),status='evaluated',decision=null)=>({assignmentId:assignment,submissionId:submission,rubricVersion:1,rubric,status,available:true,request,decision});
test('numeric API invokes only scoped task/assignment routes and does not send original homework or scores',async()=>{
 const calls=[],api=createNumericReviewApi(async(path,options={})=>{
  calls.push({path,body:options.body,method:options.method??'GET'});
  if(path.endsWith('/rubrics')&&options.method==='POST')return {version:2,createdAt:stamp,rubric};
  if(path.endsWith('/rubrics'))return {canPublish:true,items:[{version:1,createdAt:stamp,kind:'numeric'}],latestVersion:1};
  if(path.endsWith('/rubrics/1'))return {version:1,createdAt:stamp,rubric};
  if(path.endsWith('/review'))return makeReview();
  if(path.endsWith('/evaluation'))return {requestId:jobId,code:null};
  if(path.endsWith('/cancel'))return {id:jobId,state:'cancelled'};
  assert.fail('Unexpected path '+path);
 });
 assert.equal((await api.rubrics(task)).latestVersion,1);
 assert.deepEqual((await api.rubric(task,1)).rubric,rubric);
 assert.equal((await api.publish(task,{requestId:id(8),expectedVersion:1,rubric})).version,2);
 assert.equal((await api.review(assignment)).request.evidence.suggestedScorePercent,100);
 assert.equal(await api.enqueue(assignment,id(9)),jobId);
 await api.cancel(assignment,jobId);
 assert.deepEqual(calls.filter(x=>x.method==='POST').map(x=>x.body),[{requestId:id(8),expectedVersion:1,rubric},{operationId:id(9)},undefined]);
 await assert.rejects(api.review('../other'));
 assert.equal(calls.length,6);
});
test('zero differs from unknown, malformed or cross-submission recommendations fail closed',async()=>{
 const wrong={...goodEvidence,outcome:'mismatch',suggestedScorePercent:0,messageCode:'outside_tolerance'},manual={...goodEvidence,outcome:'manual_review',normalizedAnswer:null,suggestedScorePercent:null,messageCode:'unrecognized_numeric_answer'};
 const parse=value=>createNumericReviewApi(async()=>value).review(assignment);
 assert.equal((await parse(makeReview(makeJob(wrong)))).request.evidence.suggestedScorePercent,0);
 assert.equal((await parse(makeReview(makeJob(manual)))).request.evidence.suggestedScorePercent,null);
 for(const value of [
  {...makeReview(),assignmentId:id(99)},
  makeReview({...makeJob(),submissionId:id(99)}),
  makeReview(makeJob({...goodEvidence,suggestedScorePercent:500})),
  makeReview(makeJob({...manual,suggestedScorePercent:0})),
  makeReview({...makeJob(),state:'running'}),
  makeReview({...makeJob(),provider:'unknown-provider'}),
  makeReview(makeJob(),'graded',{evaluationId:id(99),decision:'accepted',scorePercent:100,reviewedAt:stamp}),
  makeReview(makeJob(),'graded',{evaluationId:jobId,decision:'accepted',scorePercent:73,reviewedAt:stamp})
 ])await assert.rejects(parse(value));
 const historical=await parse(makeReview(makeJob(),'graded',{evaluationId:jobId,decision:'overridden',scorePercent:73,reviewedAt:stamp}));
 assert.equal(historical.decision.scorePercent,73);assert.equal(historical.request.evidence.suggestedScorePercent,100);
});
test('a submitted attachment can require manual review despite a pinned numeric rubric',async()=>{
 const parse=value=>createNumericReviewApi(async()=>value).review(assignment);
 const pinned=makeReview(null,'manual_only');
 assert.deepEqual(await parse(pinned),pinned);
 const unpinned={...pinned,rubricVersion:null,rubric:null};
 assert.deepEqual(await parse(unpinned),unpinned);
 await assert.rejects(parse({...pinned,submissionId:null}));
 await assert.rejects(parse({...pinned,request:makeJob()}));
 await assert.rejects(parse({...pinned,rubric:null}));
});
