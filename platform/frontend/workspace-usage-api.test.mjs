import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export * from './src/cabinet/teacher/usage/usage-api';",loader:'ts'},format:'esm',bundle:true,platform:'node',write:false});
const {parseWorkspaceUsage,parseFeatureControls,createWorkspaceUsageApi,usagePath,controlsPath}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const at='2026-12-24T00:00:00Z',uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const usage={asOf:at,ai:{budgetDayUtc:'2026-12-24',available:true,provider:'local-deterministic',acceptedToday:7,dailyLimit:50,generationToday:3,generationDailyLimit:10,outstanding:2,outstandingLimit:4,generationOutstanding:1,generationOutstandingLimit:1,reservedTokens:0,reservedCostMicros:0},studio:{lessonCount:2,lessonLimit:100,versionsPerLesson:40},storage:{libraryBytes:100,homeworkReservedBytes:20,combinedBytes:120,combinedLimitBytes:104857600,homeworkLimitBytes:52428800,maxFileBytes:5242880,homeworkReservations:2,homeworkReservationLimit:200},features:{studio:true,localHomeworkEvaluation:true,localLessonGeneration:true,libraryDirectS3:true,homeworkAttachments:true,inAppReminders:true,externalAi:false,externalReminders:false,recordingAvailable:false,saasBillingEnabled:false}};
const defaults={revision:0,homeworkEnabled:true,studioEnabled:true,changedAt:null,changedBy:null,localAvailable:true,recent:[]};
const event={revision:1,homeworkEnabled:false,studioEnabled:true,changedAt:at,changedBy:uid(1),cancelledHomework:2,cancelledStudio:0};
const controls={revision:1,homeworkEnabled:false,studioEnabled:true,changedAt:at,changedBy:uid(1),localAvailable:true,recent:[event]};
test('owner usage projection exact counters, genuine shared quota and unknown fields excluded',()=>{
 assert.deepEqual(parseWorkspaceUsage({...usage,rawPupil:'never exposed'}),usage);
 for(const invalid of [{...usage,ai:{...usage.ai,generationToday:8}},{...usage,ai:{...usage.ai,provider:'external'}},{...usage,storage:{...usage.storage,combinedBytes:121}},{...usage,storage:{...usage.storage,homeworkReservedBytes:-1}},{...usage,features:{...usage.features,recordingAvailable:'yes'}}])assert.throws(()=>parseWorkspaceUsage(invalid));
});
test('default enabled, durable history, consistency of latest owner control record',()=>{
 assert.deepEqual(parseFeatureControls(defaults),defaults);assert.deepEqual(parseFeatureControls(controls),controls);
 for(const invalid of [{...defaults,homeworkEnabled:false},{...controls,recent:[]},{...controls,studioEnabled:false},{...controls,recent:[event,event]},{...controls,changedBy:'bad'}])assert.throws(()=>parseFeatureControls(invalid));
});
test('exact owner paths, GET fresh control and PATCH stable operation body without arbitrary edits',async()=>{
 const calls=[];const api=createWorkspaceUsageApi(async(path,options)=>{calls.push({path,method:options?.method,body:options?.body});return path===usagePath?usage:options?.method==='PATCH'?controls:defaults;});
 await api.usage();await api.controls();const request={operationId:uid(2),expectedRevision:0,homeworkEnabled:false,studioEnabled:true};
 const value=await api.change(request);assert.equal(value.recent[0].cancelledHomework,2);await api.change(request);assert.deepEqual(calls[2],calls[3]);
 assert.equal(calls[0].path,'teacher/workspace-access/usage');assert.equal(calls[1].path,'teacher/workspace-access/feature-controls');assert.deepEqual(calls[2],{path:controlsPath,method:'PATCH',body:request});
 await assert.rejects(api.change({...request,operationId:'bad'}));assert.equal(calls.length,4);
});
