import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
async function compiled(file){
 const r=await build({entryPoints:[fileURLToPath(new URL(file,import.meta.url))],platform:'node',bundle:true,format:'esm',write:false,loader:{'.css':'empty'}});
 return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'));
}
const {parseWork}=await compiled('./NativeHomeworkReview.tsx');
const {createClassPageNavigation}=await compiled('../classes/detail/integration.ts');
const item={itemId:'pin',taskId:'task',revision:1,number:8,topic:'Степени',statement:[{type:'text',text:'Решите'}],answerKind:'exact',choices:null,draft:{answer:'2',drawing:null,rows:null},result:{correct:true,points:1}};
const source={id:'assignment',title:'Работа',attempt:{id:'attempt',version:1,submittedAt:'2026-12-27T00:00:00Z'},items:[item,{...item,itemId:'manual',answerKind:'manual'},{...item,itemId:'choice',answerKind:'choice',choices:['1','2']}]};
const parsed=parseWork(source);assert.deepEqual(parsed.items[0].choices,[]);assert.deepEqual(parsed.items[1].choices,[]);assert.deepEqual(parsed.items[2].choices,['1','2']);assert.equal(source.items[0].choices,null);
assert.throws(()=>parseWork({...source,items:[{...item,choices:[42]}]}),/Неверные данные/);
const id='11111111-2222-3333-4444-555555555555', member='11111111-2222-3333-4444-555555555556', group='11111111-2222-3333-4444-555555555557';
const sent=[];const nav=createClassPageNavigation({homework:i=>sent.push(i),hasHomeworkAssignment:()=>false});
const target={key:'group',id:group,kind:'group',archived:false,revision:1,title:'Группа'};
const row={id,membershipId:member,groupClassId:group,structured:true};
assert.equal(nav.detail.canOpenHomework(row),true);nav.detail.openHomework(target,row);assert.deepEqual(sent.pop(),{kind:'open',key:id,memberId:member,structured:true,readonly:false});
nav.detail.openHomework({...target,archived:true},row);assert.equal(sent.pop().readonly,true);
nav.detail.openHomework({...target,id:member},row);assert.equal(sent.length,0);
assert.equal(nav.detail.canOpenHomework({...row,structured:false}),false);nav.detail.openHomework(target,{...row,structured:false});assert.equal(sent.length,0);
assert.equal(nav.results.canOpenHomework({...row,source:'native'}),true);nav.results.homework({...row,source:'native'});assert.equal(sent.pop().structured,true);
nav.results.homework({...row,source:'imported'});assert.equal(sent.length,0);
nav.detail.assign(target);assert.equal(sent[0].recipientKind,'group');assert.equal(sent[0].recipientId,group);
console.log('Native review real-style null choices and scoped direct entries passed; legacy and cross-class denied.');
