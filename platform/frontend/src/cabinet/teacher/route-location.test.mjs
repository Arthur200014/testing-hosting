import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./route-location.ts',import.meta.url))],platform:'node',bundle:true,format:'esm',write:false});
const {parseAddress,addressUrl,views}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const member='00000021-0000-4000-8000-000000000021',classId='00000051-0000-4000-8000-000000000051',lessonId='00000031-0000-4000-8000-000000000031';
test('every top-level route round trips, arbitrary unrelated query and legacy board hash survive',()=>{
 for(const view of views){const address={view};const url=new URL(addressUrl(new URL('https://example.invalid/board-pilot/cabinet/teacher.html?test=1#class-board=individual/'+classId),address),'https://example.invalid');assert.deepEqual(parseAddress(url.search),address);assert.equal(url.searchParams.get('test'),'1');assert.equal(url.hash,'#class-board=individual/'+classId);assert.equal(url.pathname,'/board-pilot/cabinet/teacher.html');}
 for(const address of [{view:'library',librarySection:'recordings'},{view:'library',librarySection:'interactives'},{view:'lessons',day:'2026-12-23',mode:'week'},{view:'overview',classId,classKind:'individual',classTab:'summary'},{view:'overview',lessonId,day:'2026-12-23'},{view:'students',memberId:member,studentTab:'results',classId,classKind:'individual',lessonId,classWork:true},{view:'overview',classId,classKind:'individual',legacy:true}]){const result=new URL(addressUrl(new URL('https://example.invalid/teacher.html'),address),'https://example.invalid');assert.deepEqual(parseAddress(result.search),address);}
});
test('unknown, mixed, duplicate and malformed inputs rejected',()=>{
 for(const search of ['?tas-view=home&tas-library=recordings','?tas-view=library&tas-library=unknown','?tas-view=library&tas-library=materials&tas-library=recordings','?tas-view=javascript:void(0)','?tas-view=home&tas-view=results','?tas-view=overview&tas-class=../bad&tas-kind=individual','?tas-view=home&tas-member='+member,'?tas-view=lessons&tas-day=2026-02-31','?tas-view=students&tas-class='+classId+'&tas-kind=individual','?tas-view=students&tas-member='+member+'&tas-class-work=1','?tas-view=overview&tas-class='+classId+'&tas-kind=group&tas-legacy=1','?tas-view=overview&tas-lesson='+lessonId+'&tas-class='+classId+'&tas-kind=individual','?tas-view=students&tas-member='+member+'&tas-student-tab=secret'])assert.equal(parseAddress(search),'invalid',search);
 assert.equal(parseAddress('?other=42'),null);
 const cleared=addressUrl(new URL('https://example.invalid/teacher.html?tas-view=students&tas-member='+member+'&other=42#formula17'),null);assert.equal(cleared,'/teacher.html?other=42#formula17');
});

test('legacy class summary aliases preserve class, authorized pupil return context, and unrelated URL parts',()=>{
 for(const legacyTab of ['schedule','information']){
  const classUrl=new URL('https://example.invalid/teacher.html?test=1&tas-view=overview&tas-class='+classId+'&tas-kind=group&tas-class-tab='+legacyTab+'#outer');
  const address=parseAddress(classUrl.search);
  assert.deepEqual(address,{view:'overview',classId,classKind:'group',classTab:'summary'});
  const canonical=new URL(addressUrl(classUrl,address),'https://example.invalid');
  assert.equal(canonical.searchParams.get('tas-class-tab'),'summary');
  assert.equal(canonical.searchParams.get('test'),'1');
  assert.equal(canonical.hash,'#outer');
  const pupilAddress=parseAddress('?tas-view=students&tas-class='+classId+'&tas-kind=individual&tas-class-tab='+legacyTab+'&tas-lesson='+lessonId+'&tas-member='+member+'&tas-student-tab=results&tas-class-work=1');
  assert.deepEqual(pupilAddress,{view:'students',classId,classKind:'individual',classTab:'summary',lessonId,memberId:member,studentTab:'results',classWork:true});
  assert.equal(new URL(addressUrl(classUrl,{...pupilAddress,classTab:legacyTab}),'https://example.invalid').searchParams.get('tas-class-tab'),'summary');
 }
 assert.equal(parseAddress('?tas-view=overview&tas-class='+classId+'&tas-kind=individual&tas-class-tab=unknown'),'invalid');
});
