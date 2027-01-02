import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {odsMime,syntheticPracticeOds} from './practice-ods-fixture.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/practice/practice-api';
 export * from './src/cabinet/shared/practice/practice-attempt-writer';
 export * from './src/cabinet/teacher/homework/bank-availability';
 export * from './src/cabinet/shared/practice/practice-ordered-table';
 export * from './src/cabinet/shared/practice/practice-presets';
 export * from './src/cabinet/shared/practice/math';
 export * from './src/cabinet/shared/practice/practice-text';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {parseAttempt,createAttemptWriter,attemptAnswerDraft,practiceTextBoundary,practiceStimulusConflict,practiceVariantErrorMessage,practiceAnswerLimit,practiceAnswerForCheck,practicePresetPlan,groupPracticeNumbers,practiceNumberLabel,practiceTaxonomyOptions,parseCatalog,parseBankAvailability,createPracticeBankAvailability,parseTask,parseSolution,parseOrderedTableSpec,validateOrderedTable,blankOrderedTable,parsePracticeMath,createPracticeApi,isPracticeRead,isPracticeWrite,practiceAssetPath,practiceAttachmentKind,practiceAssetAccept,readPracticeMediaResponse}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const id='aabbccdd-1111-2222-3333-444455556666',revision=1,hash='abcdef0123456789'.repeat(4);
const task={id,revision,sourceId:'synthetic-1',exam:'ЕГЭ',subject:'Математика',number:1,topic:'Теория',subtopic:'',banks:[],statement:[{type:'text',text:'Исходный текст '},{type:'math',latex:'x^2'},{type:'text',text:'\n'},{type:'image',assetId:hash,alt:'Рисунок'}],answerKind:'exact'};
test('structured task and optional catalog provenance, no executable content admitted',()=>{
 assert.equal(parseTask(task).statement[2].text,'\n');
 const linked=parseTask({...task,provider:'exam-bank',stimulusId:'paper-set-1',stimulusPosition:3});
 assert.equal(linked.provider,'exam-bank');assert.equal(linked.stimulusId,'paper-set-1');assert.equal(linked.stimulusPosition,3);
 assert.throws(()=>parseTask({...task,stimulusPosition:0}));
 assert.throws(()=>parseTask({...task,provider:''}));
 assert.equal(parseTask(task).stimulusId,undefined);
 assert.equal(parseTask({...task,statement:[{type:'text',text:'<img onerror=alert(1)>'}]}).statement[0].text,'<img onerror=alert(1)>');
 assert.throws(()=>parseTask({...task,statement:[{type:'html',text:'<script>evil()</script>'}]}));
 assert.throws(()=>parseTask({...task,statement:[{type:'image',assetId:'https://example.test/x.svg'}]}));
 const catalog=parseCatalog({tracks:[{exam:'ЕГЭ',subject:'Математика'}],banks:[],topics:[],difficulties:['2'],variantCollections:[{exam:'ЕГЭ',subject:'Математика',bankId:null,collectionId:'collection-1',title:'Сборник',count:3}],skillCategories:[]});
 assert.equal(catalog.variantCollections[0].collectionId,'collection-1');
});
test('native MathML parser preserves fractions, roots, scripts and systems, rejects unapproved TeX commands',()=>{
 const expressions=[String.raw`\frac{x^2}{\sqrt{3}}\leq 1`,String.raw`\log_{2}(x-1)`,String.raw`\begin{cases}x+y=3\\x-y=1\end{cases}`,String.raw`\begin{aligned}x&=2\\y&=3\end{aligned}`];
 for(const expr of expressions)assert.ok(parsePracticeMath(expr),expr);
 assert.match(JSON.stringify(parsePracticeMath(expressions[0])),/mfrac/);
 assert.match(JSON.stringify(parsePracticeMath(expressions[2])),/mtable/);
 for(const expr of [String.raw`\href{https://evil.test}{click}`,String.raw`\begin{unknown}x\end{unknown}`,'{x^2'])assert.equal(parsePracticeMath(expr),null);
});
test('unbraced TeX macro arguments and scripts consume one digit token',()=>{
 const mn=value=>({tag:'mn',children:[String(value)]});
 const mi=value=>({tag:'mi',children:[value]});
 function structure(n){assert.ok(n);return{tag:n.tag,children:n.children.map(v=>typeof v==='string'?v:structure(v))};}
 assert.deepEqual(structure(parsePracticeMath(String.raw`\frac12`)),{tag:'mfrac',children:[mn(1),mn(2)]});
 assert.deepEqual(structure(parsePracticeMath(String.raw`\frac43\cdot15`)),{tag:'mrow',children:[{tag:'mfrac',children:[mn(4),mn(3)]},{tag:'mo',children:['·']},mn(15)]});
 assert.deepEqual(structure(parsePracticeMath(String.raw`\frac{12}{34}`)),{tag:'mfrac',children:[mn(12),mn(34)]});
 assert.deepEqual(structure(parsePracticeMath(String.raw`\sqrt2`)),{tag:'msqrt',children:[mn(2)]});
 assert.deepEqual(structure(parsePracticeMath(String.raw`\sqrt25`)),{tag:'mrow',children:[{tag:'msqrt',children:[mn(2)]},mn(5)]});
 assert.deepEqual(structure(parsePracticeMath(String.raw`\sqrt{25}`)),{tag:'msqrt',children:[mn(25)]});
 assert.deepEqual(structure(parsePracticeMath('x^23')),{tag:'mrow',children:[{tag:'msup',children:[mi('x'),mn(2)]},mn(3)]});
 assert.deepEqual(structure(parsePracticeMath('x^{23}')),{tag:'msup',children:[mi('x'),mn(23)]});
 assert.deepEqual(structure(parsePracticeMath('x_12')),{tag:'mrow',children:[{tag:'msub',children:[mi('x'),mn(1)]},mn(2)]});
 assert.deepEqual(structure(parsePracticeMath(String.raw`f\prime(x)`)).children[1],{tag:'mo',children:['′']});
 assert.deepEqual(structure(parsePracticeMath('12.5')),{tag:'mn',children:['12.5']});
 for(const expr of [String.raw`\frac1`,String.raw`\frac1\href{https://evil.test}{click}`,String.raw`\sqrt\html{x}`,String.raw`\frac{1}{\unknown}`])assert.equal(parsePracticeMath(expr),null,expr);
});
test('authorized path allowlist and explicit solution reads, no answer or ledger write on listing',async()=>{
 assert.ok(isPracticeRead('practice/variants?collectionId=fixture'));
 assert.ok(isPracticeRead('practice/tasks/'+id+'/solution?revision=1'));
 assert.ok(isPracticeWrite('practice/tasks/'+id+'/check'));
 for(const path of ['practice/tasks/../../grades','practice/tasks?bankId=1&bankId=2','practice/tasks?role=teacher','practice/variants?studentId=1','https://foreign.test/','practice/tasks/'+id+'/assets/'+hash])assert.equal(isPracticeRead(path),false,path);
 assert.equal(isPracticeWrite('grades'),false);
 assert.equal(practiceAssetPath({kind:'task',id,revision,assetId:hash}),'practice/tasks/'+id+'/assets/'+hash+'?revision=1');
 const calls=[];const api=createPracticeApi({request:async(path,opts)=>{calls.push({path,body:opts.body});return path.startsWith('practice/tasks?')?{items:[task],total:1,offset:0,limit:10}:path.endsWith('/check')?{kind:'exact',correct:true}:task;},readAsset:()=>Promise.reject(Error())});
 const signal=new AbortController().signal;
 await api.tasks({offset:0,limit:10},signal);assert.equal(calls.length,1);assert.equal(calls[0].body,undefined);
 await api.check({id,revision},'2',signal);assert.deepEqual(calls[1].body,{revision,answer:'2'});
 await assert.rejects(api.task({id,revision:2},signal));
});
test('bank union preserves repeated bank IDs and rejects scope widening or duplicate other keys',async()=>{
 const paths=['practice/catalog','practice/tasks','practice/variants'];
 for(const path of paths){assert.ok(isPracticeRead(path+'?bankIds=qa-a&bankIds=qa-b'));assert.ok(isPracticeRead(path+'?bankId=legacy&bankIds=qa-a'));assert.equal(isPracticeRead(path+'?bankIds='),false);assert.equal(isPracticeRead(path+'?bankIds='+('a'.repeat(121))),false);assert.equal(isPracticeRead(path+'?'+new URLSearchParams(Array.from({length:51},(_,i)=>['bankIds','b'+i]))),false);}
 for(const path of ['practice/tasks?bankIds=a&role=teacher','practice/tasks?bankIds=a&provider=p','practice/tasks?bankIds=a&number=1&number=2','practice/tasks?bankId=a&bankId=b&bankIds=c','practice/skills?bankIds=a','practice/tasks/'+id+'?bankIds=a'])assert.equal(isPracticeRead(path),false,path);
 const calls=[],track={exam:'ЕГЭ',subject:'Математика'},catalog={tracks:[track],banks:[],topics:[]};
 const api=createPracticeApi({request:async(path,opts)=>{calls.push({path,body:opts.body});if(path.startsWith('practice/catalog'))return catalog;if(path.startsWith('practice/tasks?'))return {items:[task],total:1,offset:0,limit:10};if(path.startsWith('practice/variants?'))return {items:[],total:0,offset:0,limit:10};return {id,title:'Смешанный набор',...track,taskCount:1,tasks:[{id,revision}],personal:true,minutes:null};},readAsset:async()=>new Blob()});
 const signal=new AbortController().signal;
 await api.catalog(signal,['qa-b','qa-a','qa-a']);await api.tasks({...track,bankIds:['qa-b','qa-a'],number:1,limit:10},signal);await api.variants({...track,bankIds:['qa-a','qa-b'],limit:10},signal);
 for(const call of calls)assert.deepEqual(new URL(call.path,'https://example.test/').searchParams.getAll('bankIds'),['qa-a','qa-b']);
 assert.equal(new URL(calls[1].path,'https://example.test/').searchParams.get('number'),'1');
 await api.createVariant({id,title:'Смешанный набор',...track,selections:[{number:1,count:1}],bankIds:['qa-a','qa-b']},signal);assert.deepEqual(calls.at(-1).body.bankIds,['qa-a','qa-b']);
 await api.tasks({...track,bankIds:[],limit:10},signal);assert.equal(new URL(calls.at(-1).path,'https://example.test/').searchParams.has('bankIds'),false);
 const before=calls.length;await assert.rejects(api.tasks({...track,bankIds:['']},signal));assert.equal(calls.length,before);
});
test('scoped bank availability preserves authoritative union counts and related source',async()=>{
 const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'},relatedExam='ЕГЭ (профильный уровень, сборник Ященко 2027)';
 const fixture={...track,total:4,selectedTotal:3,banks:[{id:'raw-a',title:'ЕГКР',groupId:'egkr',count:2},{id:'raw-b',title:'ЕГКР (из варианта)',groupId:'egkr',count:2}],groups:[{id:'egkr',title:'ЕГКР',count:3,bankIds:['raw-a','raw-b']}],relatedSource:{exam:relatedExam,title:'Ященко 2027',count:1}};
 const parsed=parseBankAvailability(fixture);assert.equal(parsed.groups[0].count,3);assert.equal(parsed.selectedTotal,3);assert.equal(parsed.relatedSource.exam,relatedExam);
 assert.throws(()=>parseBankAvailability({...fixture,selectedTotal:5}));
 assert.throws(()=>parseBankAvailability({...fixture,banks:[...fixture.banks,fixture.banks[0]]}));
 assert.throws(()=>parseBankAvailability({...fixture,groups:[{...fixture.groups[0],bankIds:['raw-a','unknown']}]}));
 assert.throws(()=>parseBankAvailability({...fixture,groups:[{...fixture.groups[0],count:1}]}));
 assert.ok(isPracticeRead('practice/bank-availability?exam=e&subject=m&bankIds=raw-a&bankIds=raw-b&includeRelatedProfile=true'));
 assert.ok(isPracticeRead('practice/tasks?exam=e&subject=m&includeRelatedProfile=true'));
 assert.equal(isPracticeRead('practice/variants?includeRelatedProfile=true'),false);
 assert.equal(isPracticeRead('practice/bank-availability?includeRelatedProfile=other'),false);
 assert.equal(isPracticeRead('practice/bank-availability?studentId=1'),false);
 const calls=[];const transport={request:async(path,opts)=>{calls.push({path,body:opts.body});return path.startsWith('practice/bank-availability')?fixture:{items:[],total:4,offset:8,limit:10};},readAsset:async()=>new Blob()};const api=createPracticeApi(transport),availability=createPracticeBankAvailability(transport);
 const signal=new AbortController().signal;
 await availability({...track,bankIds:['raw-b','raw-a'],includeRelatedProfile:true},signal);
 await api.tasks({...track,bankIds:['raw-a','raw-b'],includeRelatedProfile:true,offset:8,limit:10},signal);
 for(const c of calls){const params=new URL(c.path,'https://example.test/').searchParams;assert.deepEqual(params.getAll('bankIds'),['raw-a','raw-b']);assert.equal(params.get('includeRelatedProfile'),'true');assert.equal(c.body,undefined);}
});
test('practice images require raster MIME, byte integrity and expected hash',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=','base64');
 const digest=createHash('sha256').update(png).digest('hex'),signal=new AbortController().signal;
 const response=type=>new Response(png,{headers:{'content-type':type}});
 assert.equal((await readPracticeMediaResponse(response('image/png'),signal,digest)).size,png.length);
 await assert.rejects(readPracticeMediaResponse(response('image/png'),signal,hash));
 await assert.rejects(readPracticeMediaResponse(response('image/svg+xml'),signal,digest));
});

test('constructor never represents incomplete or unknown programmes as a full exam',()=>{
 const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
 const topic=(number,topic='A')=>({...track,number,topic,subtopic:null,count:1});
 const topics=Array.from({length:19},(_,i)=>topic(i+1));
 const plan=practicePresetPlan(track,topics.filter(t=>t.number!==7));
 assert.equal(plan.full,null);assert.deepEqual(plan.missing,[7]);assert.equal(plan.available.length,18);
 assert.ok(plan.available.every(v=>Object.keys(v).sort().join(',')==='count,number'));
 assert.equal(practicePresetPlan(track,topics.filter(t=>t.number!==7),1).full,null);
 assert.deepEqual(practicePresetPlan(track,topics.filter(t=>t.number!==7),2).full,Array.from({length:7},(_,i)=>({number:i+13,count:1})));
 const unknown={exam:'ЕГЭ',subject:'Математика'};
 const fallback=practicePresetPlan(unknown,topics.map(t=>({...t,...unknown})));
 assert.equal(fallback.expected,null);assert.equal(fallback.full,null);assert.equal(fallback.available.length,19);
 const complete=practicePresetPlan(track,[...topics,topic(1,'B')]);
 assert.deepEqual(complete.full,Array.from({length:19},(_,i)=>({number:i+1,count:1})));
});
test('preset request leaves all topic choices to server bank filter',async()=>{
 const track={exam:'custom',subject:'example'};
 const topics=['first topic (bank A)','second topic (bank B)'].map(topic=>({...track,number:4,topic,count:1,subtopic:null}));
 const selections=practicePresetPlan(track,topics).available,calls=[];
 const api=createPracticeApi({request:async(path,opts)=>{calls.push({path,body:opts.body});return {id,personal:true,title:'Fixture',...track,taskCount:1,tasks:[{id,revision}],minutes:null};},readAsset:()=>Promise.reject(Error())});
 await api.createVariant({id,title:'Fixture',...track,selections,bankId:'bank-b'},new AbortController().signal);
 assert.deepEqual(calls,[{path:'practice/variants',body:{id,title:'Fixture',...track,selections:[{number:4,count:1}],bankId:'bank-b'}}]);
});

test('manual answer keeps 8000-character multiline drafts, short answers retain prior 1000 limit and trim',()=>{
 assert.equal(practiceAnswerLimit('manual'),8000);
 assert.equal(practiceAnswerLimit('exact'),1000);
 assert.equal(practiceAnswerLimit('choice'),1000);
 const essay='  '+('я'.repeat(7995))+'\n\t ';
 assert.equal(essay.length,8000);
 assert.equal(practiceAnswerForCheck('manual',essay),essay);
 assert.equal(practiceAnswerForCheck('exact','  ЁЛКА ЙОД  '),'ЁЛКА ЙОД');
 assert.equal(practiceAnswerForCheck('choice',' A '),'A');
});

test('generic stimulus conflict validates exact status/code, reason and numbers without raw server text',()=>{
 const code='insufficient_stimulus_group',legacy=Object.assign(new Error('opaque'),{status:409,code});
 assert.match(practiceVariantErrorMessage(legacy),/общим условием/);
 assert.doesNotMatch(practiceVariantErrorMessage(legacy),/ОГЭ|1–5|insufficient_stimulus_group|opaque/);
 const oge={status:409,code,reason:'ambiguous_selections',numbers:[1,2,3,4,5],message:'<script>evil</script>'};
 const info={status:409,code,reason:'no_compatible_family',numbers:[21,19,20],message:'sensitive source text'};
 assert.deepEqual(practiceStimulusConflict(409,oge),{code,reason:'ambiguous_selections',numbers:[1,2,3,4,5]});
 assert.deepEqual(practiceStimulusConflict(409,info),{code,reason:'no_compatible_family',numbers:[19,20,21]});
 assert.match(practiceVariantErrorMessage(oge),/№ 1–5.*по одному.*не повторяя номер/);
 assert.match(practiceVariantErrorMessage(info),/№ 19–21.*Измените банки, тему или сложность.*один номер/);
 assert.doesNotMatch(practiceVariantErrorMessage(info),/ОГЭ|1–5|sensitive|no_compatible_family/);
 assert.equal(practiceStimulusConflict(500,oge),undefined);
 assert.equal(practiceStimulusConflict(409,{...oge,code:'other'}),undefined);
 for(const numbers of [['1','2'],[1,1],[1,0],[1,1001],[1,1.5],[1,Infinity],[1],Array.from({length:51},(_,i)=>i+1),'<script>evil</script>']){
  const invalid={status:409,code,reason:'ambiguous_selections',numbers};
  assert.deepEqual(practiceStimulusConflict(409,invalid),{code,reason:'ambiguous_selections'});
  assert.doesNotMatch(practiceVariantErrorMessage(invalid),/№|script|Infinity/);
 }
 assert.deepEqual(practiceStimulusConflict(409,{...info,reason:'<img onerror=evil()>'}),{code,numbers:[19,20,21]});
 assert.match(practiceVariantErrorMessage({...info,reason:'untrusted'}),/Проверьте выбранные номера/);
 assert.doesNotMatch(practiceVariantErrorMessage({...info,reason:'<img onerror=evil()>'}),/img|evil/);
 assert.match(practiceVariantErrorMessage({status:500,code}),/Вариант не собран/);
 assert.match(practiceVariantErrorMessage({status:409,code,numbers:[2,4,9]}),/№ 2, 4, 9/);
});

test('practice image queue stays below server concurrency, skips cancelled queued reads, and releases failed slots',async()=>{
 const refs=Array.from({length:10},(_,i)=>({kind:'task',id,revision,assetId:hash,tag:i}));
 const controllers=refs.map(()=>new AbortController()),started=[],pending=[];let active=0,maxActive=0;
 const api=createPracticeApi({request:async()=>{throw Error('unexpected request')},readAsset:(ref,signal)=>new Promise((resolve,reject)=>{
  started.push(ref.tag);active++;maxActive=Math.max(maxActive,active);
  pending.push(()=>{active--;ref.tag===3?reject(Error('fixture failure')):resolve(new Blob([String(ref.tag)],{type:'image/png'}));});
 })});
 const result=refs.map((ref,i)=>api.asset(ref,controllers[i].signal).then(()=>true,()=>false));
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(started,[0,1]);
 controllers[2].abort();assert.equal(await result[2],false);
 while(pending.length){pending.shift()();await new Promise(resolve=>setImmediate(resolve));}
 assert.deepEqual(await Promise.all(result),[true,true,false,false,true,true,true,true,true,true]);
 assert.deepEqual(started,[0,1,3,4,5,6,7,8,9]);assert.equal(maxActive,2);assert.equal(active,0);
});
test('source skill TeX supports semantic commands and rejects non-equivalent decorative overlays',()=>{
 const expressions=[
  [String.raw`a\geqslant 0,\ b\leqslant 2\Longleftrightarrow x\in\mathbb{R}`,['≥','≤','⇔']],
  [String.raw`\boxed{x^2=1}\implies x=\pm1\quad\blacksquare`,['menclose','⇒','■']],
  [String.raw`\deg P=2\quad\underbrace{q(x)}_{\text{частное}}`,['deg','munder','частное']],
  [String.raw`\textcolor{red}{\cancel{x^2=4}}`,['menclose','updiagonalstrike']],
  [String.raw`\left[\begin{array}{l}\begin{cases}x>0,\\x<2\end{cases}\\[5mm]\begin{cases}x<0,\\x>-2\end{cases}\end{array}\right.`,['mtable','stretchy']],
  [String.raw`\mathrlap{\mkern1.5mu\color{#1EBE64}\underlinesegment{\phantom{f(x)}\mkern-3mu}}{f(x)}\cdot\colorbox{#FFE3A6}{$\color{#2B2B2B}(x+y)$}`,['munder','f','x','y']],
 ];
 for(const [expr,expected] of expressions){const tree=parsePracticeMath(expr);assert.ok(tree,expr);for(const token of expected)assert.ok(JSON.stringify(tree).includes(token),token);}
 for(const expr of [
  String.raw`\mathrlap{\mkern1.5mu\color{#1EBE64}\underbrace{\phantom{x}\mkern-3mu}}{y}`,
  String.raw`\colorbox{url(evil)}{x}`,
  String.raw`\textcolor{red}{\href{https://evil.test}{click}}`,
  String.raw`\begin{array}{l}\begin{cases}x=1\end{array}\end{cases}`
 ])assert.equal(parsePracticeMath(expr),null,expr);
});

// Source-converted skills can contain hundreds of structured math/text blocks.
test('skill theory accepts valid long imported sections, still rejects oversized or invalid blocks',async()=>{
 const base={id,title:'Long original lesson',exam:'ЕГЭ',subject:'Математика',category:'Алгебра',taskCount:0,tasks:[]};
 const blocks=Array.from({length:304},(_,i)=>i%2?{type:'math',latex:'x^2+1'}:{type:'text',text:'Proof step'});
 let fixture={...base,theory:blocks};const api=createPracticeApi({request:async()=>fixture,readAsset:async()=>{throw Error('not needed')}});
 assert.equal((await api.skill(id,new AbortController().signal)).theory.length,304);
 fixture={...base,theory:Array.from({length:1024},()=>({type:'text',text:'step'}))};assert.equal((await api.skill(id,new AbortController().signal)).theory.length,1024);
 fixture={...base,theory:Array.from({length:1025},()=>({type:'text',text:'step'}))};await assert.rejects(api.skill(id,new AbortController().signal));
 fixture={...base,theory:[{type:'html',text:'unsafe'}]};await assert.rejects(api.skill(id,new AbortController().signal));
});

test('constructor groups alternative source-bank topics under one canonical exam number',()=>{
 const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
 const topic=(number,topic,subtopic,count)=>({...track,number,topic,subtopic,count});
 const rows=[topic(1,'Простая планиметрия',null,2),topic(1,'Планиметрия','Углы фигуры',18),topic(7,'Логарифмы',null,12),topic(7,'Вычисления и преобразования','Логарифмы',45),topic(7,'Тригонометрия',null,8),topic(19,'Свойства чисел',null,9),topic(19,'Числа и их свойства','Последовательности',5),{...topic(1,'Чужой номер',null,99),exam:'ОГЭ'},topic(9,'Пустая',null,0)];
 const grouped=groupPracticeNumbers(track,rows);
 assert.deepEqual(grouped.map(g=>[g.number,g.label,g.total]),[[1,'Планиметрия',20],[7,'Вычисления и преобразования',65],[19,'Числа и их свойства',14]]);
 assert.deepEqual(grouped[1].groups.map(g=>[g.topic,g.total]),[['Вычисления и преобразования',45],['Логарифмы',12],['Тригонометрия',8]]);
 assert.equal(grouped[1].groups[0].parts[0],rows[3]); // exact server selection keys retained
 assert.deepEqual(practicePresetPlan(track,rows).available,[{number:1,count:1},{number:7,count:1},{number:19,count:1}]);
});
test('OGE numbered practical groups and unfamiliar tracks use stable labels without merging distinct source selectors',()=>{
 const track={exam:'ОГЭ',subject:'Математика'};
 const rows=[{...track,number:2,topic:'Тарифы',subtopic:'Схема 001',count:3},{...track,number:2,topic:'Практико-ориентированные задачи',subtopic:'Дачный участок',count:5}];
 assert.deepEqual(groupPracticeNumbers(track,rows).map(g=>[g.number,g.label,g.total]),[[2,'Практико-ориентированные задачи',8]]);
 const unknown={exam:'Неизвестный',subject:'Тесты'};
 assert.equal(groupPracticeNumbers(unknown,[{...unknown,number:1,topic:'Б',subtopic:null,count:2},{...unknown,number:1,topic:'А',subtopic:null,count:2}])[0].label,null);
});

test('Yaschenko 2027 study collection has independent 20-position structure and cannot change the standard 19-position profile track',()=>{
 const collection={exam:'ЕГЭ (профильный уровень, сборник Ященко 2027)',subject:'Математика'};
 const official={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
 const topic=(track,number)=>({...track,number,topic:'Тема источника',subtopic:null,count:1});
 const rows=[...Array.from({length:20},(_,i)=>topic(collection,i+1)),...Array.from({length:19},(_,i)=>topic(official,i+1))];
 const y=practicePresetPlan(collection,rows),p=practicePresetPlan(official,rows);
 assert.equal(y.isCollection,true);assert.equal(y.hasParts,false);assert.equal(y.full.length,20);
 assert.equal(p.isCollection,false);assert.equal(p.hasParts,true);assert.equal(p.full.length,19);
 assert.equal(groupPracticeNumbers(collection,rows)[5].label,'Математическое ожидание');
 assert.equal(groupPracticeNumbers(collection,rows)[16].label,'Исследование функций');
 assert.equal(groupPracticeNumbers(official,rows).length,19);
 assert.equal(practicePresetPlan(collection,rows.filter(t=>!(t.exam===collection.exam&&t.number===20))).full,null);
});

test('verified legacy mathematical symbols and exact glued source tokens render without extending arbitrary TeX commands',()=>{
 const pairs=[
  [String.raw`a\iff b`,String.raw`a\Leftrightarrow b`],
  [String.raw`A=\alpha\nuT`,String.raw`A=\alpha\nu T`],
  [String.raw`A=\alpha\upsilonT`,String.raw`A=\alpha\upsilon T`],
  [String.raw`x\cdotb_0`,String.raw`x\cdot b_0`],
  [String.raw`x_1,\quadx_2`,String.raw`x_1,\quad x_2`],
  [String.raw`t_1,\quadt_2`,String.raw`t_1,\quad t_2`],
 ];
 for(const [old,normalized] of pairs){assert.ok(parsePracticeMath(old),old);assert.deepEqual(parsePracticeMath(old),parsePracticeMath(normalized));}
 assert.ok(parsePracticeMath(String.raw`\left\lceil 7/5\right\rceil=2`));
 assert.ok(parsePracticeMath(String.raw`\overset{\frown}{ADC}=287^\circ`));
 assert.ok(parsePracticeMath(String.raw`\eta=2\tau`));
 assert.ok(parsePracticeMath(String.raw`a\longleftrightarrow b`));
 for(const latex of [String.raw`\quadfoo`,String.raw`\cdotjavascript`,String.raw`\href{https://evil.test}{click}`,String.raw`\nuTest`])assert.equal(parsePracticeMath(latex),null);
});

// Supplementary exercise pins are separate from immutable source skill tasks.
test('skill practice pins are validated, separated from source exercises and backward compatible',async()=>{
 const base={id,title:'Skill',exam:'ЕГЭ',subject:'Математика',category:'Алгебра',taskCount:0,tasks:[],theory:[]};
 const supplementary={id:'aabbccdd-1111-2222-3333-444455556667',revision:4};
 let fixture=base;const api=createPracticeApi({request:async()=>fixture,readAsset:async()=>{throw Error('not needed')}});
 const signal=new AbortController().signal;
 assert.deepEqual((await api.skill(id,signal)).practiceTasks,[]);
 assert.equal((await api.skill(id,signal)).nativeTrainerId,null);
 for(const nativeTrainerId of ['absolute-logs','probability-moments']){fixture={...base,nativeTrainerId};assert.equal((await api.skill(id,signal)).nativeTrainerId,nativeTrainerId);}
 for(const nativeTrainerId of ['other',null,42,'https://external.test']){fixture={...base,nativeTrainerId};assert.equal((await api.skill(id,signal)).nativeTrainerId,null);}
 fixture=base;
 fixture={...base,practiceTasks:[supplementary]};const result=await api.skill(id,signal);assert.deepEqual(result.practiceTasks,[supplementary]);assert.deepEqual(result.tasks,[]);assert.equal(result.taskCount,0);
 for(const invalid of [[supplementary,supplementary],[{...supplementary,revision:0}],[{...supplementary,id:'https://external.test'}],null,Array(11).fill(supplementary)]){fixture={...base,practiceTasks:invalid};await assert.rejects(api.skill(id,signal));}
 fixture={...base,taskCount:1,tasks:[{id,revision}],practiceTasks:[supplementary]};assert.deepEqual((await api.skill(id,signal)).tasks,[{id,revision}]);
});

test('decimal logarithm is natively rendered for all practice tracks',()=>{
 const result=parsePracticeMath(String.raw`\lg(25x + 60) = 2`);assert.ok(result);assert.match(JSON.stringify(result),/"lg"/);assert.equal(parsePracticeMath(String.raw`\lgfoo(x)`),null);
});

test('practice attachment is validated as a safe download-only text block with exact content hash',async()=>{
 const raw={type:'attachment',assetId:hash,alt:'17.txt'};
 assert.deepEqual(parseTask({...task,statement:[raw]}).statement,[raw]);
 for(const name of ['../17.txt','a/b.txt','evil.html','..txt','a..b.txt','bad .txt','x.txt\n','/17.txt','x\u202etxt'])assert.throws(()=>parseTask({...task,statement:[{...raw,alt:name}]}));
 const bytes=Buffer.from('1\n2\n3\n'),digest=createHash('sha256').update(bytes).digest('hex'),signal=new AbortController().signal;
 const response=(data,type)=>new Response(data,{headers:{'content-type':type}});
 assert.equal((await readPracticeMediaResponse(response(bytes,'text/plain; charset=utf-8'),signal,digest,true)).size,bytes.length);
 await assert.rejects(readPracticeMediaResponse(response(bytes,'text/plain'),signal,digest));
 await assert.rejects(readPracticeMediaResponse(response(bytes,'text/html'),signal,digest,true));
 await assert.rejects(readPracticeMediaResponse(response(bytes,'text/plain'),signal,hash,true));
 for(const data of [Buffer.from([0xff,0xff]),Buffer.from([1,0,2]),Buffer.alloc(1024*1024+1,49)])await assert.rejects(readPracticeMediaResponse(response(data,'text/plain'),signal,createHash('sha256').update(data).digest('hex'),true));
});


test('other subjects use number-only titles and retain complete scoped taxonomy without accidental first-topic labels',()=>{
 const track={exam:'ЕГЭ',subject:'Обществознание'};
 const long='1.8 Типы обществ. Постиндустриальное (информационное) общество и его особенности. Роль массовой коммуникации в современном обществе';
 const rows=[{...track,number:4,topic:long,subtopic:'Одинаковая',count:21},{...track,number:4,topic:'Другая тема',subtopic:'Одинаковая',count:2},{...track,number:4,topic:'Без подтемы',subtopic:null,count:1},{...track,number:8,topic:long,subtopic:'Одинаковая',count:3},{...track,number:9,topic:'Задание № 9',subtopic:null,count:97},{...track,number:2,topic:'Пустая',subtopic:null,count:0},{...track,number:4,topic:'Чужая программа',subtopic:'Одинаковая',count:99,exam:'ОГЭ'}];
 const grouped=groupPracticeNumbers(track,rows);assert.deepEqual(grouped.map(g=>[practiceNumberLabel(g.number,g.label),g.total]),[['№ 4',24],['№ 8',3],['№ 9',97]]);
 assert.equal(grouped[0].groups[0].parts[0],rows[0]);assert.equal(grouped[2].groups[0].parts[0].topic,'Задание № 9');
 const scoped=practiceTaxonomyOptions(track,rows,4),same=scoped.filter(x=>x.subtopic==='Одинаковая');assert.equal(same.length,2);assert.notEqual(same[0].value,same[1].value);assert.deepEqual(same.map(x=>[x.topic,x.subtopic]),[[long,'Одинаковая'],['Другая тема','Одинаковая']]);
 assert.ok(scoped.some(x=>x.topic==='Без подтемы'&&!x.subtopic));assert.ok(!scoped.some(x=>x.topic==='Чужая программа'||x.topic==='Задание № 9'));assert.equal(practiceTaxonomyOptions(track,rows).filter(x=>x.topic===long&&x.subtopic==='Одинаковая').length,1);
 const math={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};assert.equal(practiceNumberLabel(7,groupPracticeNumbers(math,[{...math,number:7,topic:'Другой источник',subtopic:null,count:2}])[0].label),'№ 7 · Вычисления и преобразования');
});

test('plain text block boundaries preserve separate rows without changing inline math or explicit source line breaks',()=>{
 const text=t=>({type:'text',text:t}),math={type:'math',latex:'x^2',display:false},image={type:'image',assetId:hash,alt:'diagram'},attachment={type:'attachment',assetId:hash,alt:'data.txt'};
 assert.equal(practiceTextBoundary(undefined,text('Начало')),'');
 assert.equal(practiceTextBoundary(text('Интернет.'),text('Запрос — число страниц:')),'\n');
 assert.equal(practiceTextBoundary(text('Крейсер & Линкор — 400'),text('Линкор — 1800')),'\n');
 for(const p of [text('строка\n'),text('строка\r\n  '),math,image,attachment])assert.equal(practiceTextBoundary(p,text('Далее')),'');
 for(const t of ['\nДалее',' \r\nДалее'])assert.equal(practiceTextBoundary(text('строка'),text(t)),'');
 const blocks=[text('Пусть '),math,text(' — число.'),text('Следующая строка.\n'),text('Существующая строка.')];
 const before=JSON.stringify(blocks);
 assert.deepEqual(blocks.map((b,i)=>b.type==='text'?practiceTextBoundary(blocks[i-1],b)+b.text:b.latex),['Пусть ','x^2',' — число.','\nСледующая строка.\n','Существующая строка.']);
 assert.equal(JSON.stringify(blocks),before);
});

test('ODS practice attachments are safe exact-type, bounded, authenticated-hash downloads only',async()=>{
 const raw={type:'attachment',assetId:hash,alt:'task-65492.ods'};
 assert.deepEqual(parseTask({...task,statement:[raw]}).statement,[raw]);
 assert.equal(practiceAttachmentKind(raw.alt),'ods');
 assert.equal(practiceAttachmentKind('17.txt'),true);
 assert.equal(practiceAssetAccept('ods'),odsMime);
 assert.equal(practiceAssetAccept(true),'text/plain');
 assert.equal(practiceAssetAccept(undefined),'image/png,image/jpeg');
 for(const name of ['../x.ods','a/b.ods','evil.zip','bad..name.ods','bad .ods','x.ods\n','/x.ods','x.ODS','Задание.ods','a\u202e.ods','a.ods.exe','a'.repeat(81)+'.ods'])assert.throws(()=>parseTask({...task,statement:[{...raw,alt:name}]}));
 const bytes=syntheticPracticeOds(),digest=createHash('sha256').update(bytes).digest('hex'),signal=new AbortController().signal;
 const response=(data,type=odsMime,extra={})=>new Response(data,{headers:{'content-type':type,...extra}});
 const read=(r,h=digest,a='ods',sig=signal)=>readPracticeMediaResponse(r,sig,h,a);
 const blob=await read(response(bytes,odsMime,{'content-length':String(bytes.length)}));
 assert.equal(blob.type,odsMime);assert.deepEqual(Buffer.from(await blob.arrayBuffer()),bytes);
 await assert.rejects(read(response(bytes,'application/zip')));
 await assert.rejects(read(response(bytes,'text/plain')));
 await assert.rejects(read(response(bytes,'text/html')));
 await assert.rejects(read(response(bytes),hash));
 await assert.rejects(read(response(bytes),digest,true));
 await assert.rejects(read(response(bytes),digest,false));
 await assert.rejects(read(response(bytes,odsMime,{'content-length':String(bytes.length+1)})));
 await assert.rejects(read(response(bytes,odsMime,{'content-length':'1048577'})));
 const invalid=Buffer.from(bytes);invalid[30]=120;
 await assert.rejects(read(response(invalid),createHash('sha256').update(invalid).digest('hex')));
 const oversized=Buffer.concat([bytes,Buffer.alloc(1024*1024)]);
 await assert.rejects(read(response(oversized),createHash('sha256').update(oversized).digest('hex')));
 await assert.rejects(read(response(Buffer.alloc(0)),createHash('sha256').update(Buffer.alloc(0)).digest('hex')));
 const aborted=new AbortController();aborted.abort();
 await assert.rejects(read(response(bytes),digest,'ods',aborted.signal));
 await assert.rejects(read(new Response(bytes,{status:403,headers:{'content-type':odsMime}})));
});

test('ordered-table public task parses only bounded public spec; private answer fields rejected',()=>{
 const t={...task,answerKind:'ordered-table',answerSpec:{columns:2,maxRows:4,requiredRows:3}};
 assert.deepEqual(parseTask(t).answerSpec,{columns:2,maxRows:4,requiredRows:3});
 assert.deepEqual(parseTask({...t,answerSpec:{columns:8,maxRows:50,requiredRows:null}}).answerSpec,{columns:8,maxRows:50});
 assert.deepEqual(parseTask({...task,answerSpec:null}),parseTask(task));
 for(const answerSpec of [undefined,{}, {columns:9,maxRows:1},{columns:0,maxRows:2},{columns:2,maxRows:51},{columns:2,maxRows:2,requiredRows:3},{columns:2,maxRows:2,requiredRows:0},{columns:2.5,maxRows:2},{columns:2,maxRows:2,acceptedTables:[[['private']]]}])assert.throws(()=>parseTask({...t,answerSpec}));
 assert.throws(()=>parseTask({...t,acceptedTables:[[['private']]]}));
 assert.throws(()=>parseTask({...t,choices:['private']}));
 assert.throws(()=>parseTask({...task,answerSpec:t.answerSpec}));
});
test('ordered table enforces rectangular order, nonempty cells, raw UTF16 and exact blank-tail semantics',()=>{
 const fixed=parseOrderedTableSpec({columns:2,maxRows:5,requiredRows:3}),variable=parseOrderedTableSpec({columns:2,maxRows:5});
 assert.deepEqual(blankOrderedTable(fixed),[['',''],['',''],['','']]);
 assert.deepEqual(blankOrderedTable(variable),[['','']]);
 const rows=[['  А','−2'],['3  4','x'],['😀','0'],[' ',' ']];
 assert.deepEqual(validateOrderedTable(fixed,rows),{rows:rows.slice(0,3),issue:null});
 for(const omitted of [[['a','b']], [['a','b'],['',''],['c','d']], [['a','b'],['c','']], [['a']], [['a','b','c']], [['','']]])assert.equal(validateOrderedTable(fixed,omitted).rows,null);
 for(const bad of ['a\tb','a\nb','\u0000','\u0085','\ufffd','\ud800','a'.repeat(129),'😀'.repeat(65)])assert.equal(validateOrderedTable(variable,[[bad,'b']]).rows,null);
 assert.equal(validateOrderedTable(variable,[['a','b'],['',''],['c','d']]).rows,null);
 assert.deepEqual(validateOrderedTable(variable,[['a','b'],['','']]).rows,[['a','b']]);
 assert.deepEqual(validateOrderedTable(variable,[['\ufeff','b']]).rows,[['\ufeff','b']]);
 assert.equal(validateOrderedTable({columns:8,maxRows:50},Array.from({length:8},()=>Array(8).fill('a'.repeat(128)))).issue,'total');
});
test('ordered-table answer data is admitted only by explicit reveal and verified shape',()=>{
 const spec={columns:2,maxRows:2,requiredRows:2},a={kind:'ordered-table',spec,acceptedTables:[[['x','1'],['y','2']],[['a','1'],['b','2']]]};
 assert.deepEqual(parseSolution({answer:a,solutions:[]}).answer,a);
 for(const acceptedTables of [[],[[['x','1']]],[ [['x','1'],['y','']] ],Array(17).fill(a.acceptedTables[0])])assert.throws(()=>parseSolution({answer:{...a,acceptedTables},solutions:[]}));
 assert.throws(()=>parseSolution({answer:{...a,accepted:['private']},solutions:[]}));
 assert.throws(()=>parseSolution({answer:{kind:'exact',accepted:['2'],acceptedTables:a.acceptedTables},solutions:[]}));
});
test('ordered check transmits rows exclusively through exact revision and no invalid network calls',async()=>{
 const ordered=parseTask({...task,answerKind:'ordered-table',answerSpec:{columns:2,maxRows:3}});
 const calls=[],signal=new AbortController().signal;
 const api=createPracticeApi({request:async(path,opts)=>{calls.push({path,body:opts.body});return {kind:'ordered-table',correct:true};},readAsset:()=>Promise.reject(Error())});
 await api.check(ordered,[['  А','−2'],['','']],signal);
 assert.deepEqual(calls,[{path:'practice/tasks/'+id+'/check',body:{revision,rows:[['  А','−2']]}}]);
 await assert.rejects(api.check(ordered,'a b',signal));await assert.rejects(api.check(ordered,[['a','']],signal));await assert.rejects(api.check({id,revision},[['a','b']],signal));assert.equal(calls.length,1);
 const leakApi=createPracticeApi({request:async()=>({kind:'ordered-table',correct:true,acceptedTables:[[['private']]]}),readAsset:()=>Promise.reject(Error())});
 await assert.rejects(leakApi.check(ordered,[['a','b']],signal));
});

test('teacher exact linked kit fetches only the clicked provider/stimulus and revision, never a variant or private answer',async()=>{
 const group=Array.from({length:5},(_,i)=>({...task,id:'aabbccdd-1111-2222-3333-44445555666'+i,revision:2,exam:'ОГЭ',number:i+1,provider:'bank-zadach',stimulusId:'paper:set-7',stimulusPosition:i+1,banks:[{bankId:'official',title:'Банк',sourceRef:null,year:null}]}));
 let returned=group,reads=[];
 const api=createPracticeApi({request:async(path,opts)=>{reads.push([path,opts.body]);return {items:returned,total:returned.length,offset:0,limit:5};},readAsset:async()=>new Blob()});
 const signal=new AbortController().signal;
 const selected=await api.linkedFamily(parseTask(group[2]),'official',signal);
 assert.deepEqual(selected.map(t=>t.id),group.map(t=>t.id));assert.equal(reads.length,1);assert.equal(reads[0][1],undefined);
 const url=new URL(reads[0][0],'https://example.test/');assert.equal(url.pathname,'/practice/tasks');assert.equal(url.searchParams.get('provider'),'bank-zadach');assert.equal(url.searchParams.get('stimulusId'),'paper:set-7');assert.equal(url.searchParams.get('bankId'),'official');
 assert.equal(isPracticeRead(reads[0][0]),false); // Student transport cannot call the teacher-only filter.
 // An exact linked family may span the selected banks, but never a third bank.
 returned=group.map((t,i)=>i%2?{...t,banks:[{...t.banks[0],bankId:'extra'}]}:t);
 const mixed=await api.linkedFamily(parseTask(group[2]),['official','extra'],signal);assert.equal(mixed.length,5);
 const multiUrl=new URL(reads.at(-1)[0],'https://example.test/');assert.deepEqual(multiUrl.searchParams.getAll('bankIds'),['extra','official']);assert.equal(isPracticeRead(reads.at(-1)[0]),false);
 await assert.rejects(api.linkedFamily(parseTask(group[2]),['official'],signal));

 for(const bad of [
  group.slice(0,4),
  [...group.slice(0,4),{...group[4],provider:'foreign'}],
  [...group.slice(0,4),{...group[4],stimulusId:'other'}],
  [...group.slice(0,4),{...group[4],stimulusPosition:4}],
  [...group.slice(0,4),{...group[4],banks:[]}],
  group.map((t,i)=>i===2?{...t,revision:3}:t),
  group.map((t,i)=>i===2?{...t,accepted:['private']}:t),
  group.map((t,i)=>i===4?{...t,id:group[0].id}:t)
 ]){returned=bad;await assert.rejects(api.linkedFamily(parseTask(group[2]),'official',signal));}
 const before=reads.length;
 await assert.rejects(api.linkedFamily({...parseTask(group[2]),provider:undefined},undefined,signal));assert.equal(reads.length,before);
});

// Native authored theory, not arbitrary TeX: only middle row rules in an array.
test('native theory arrays retain exact row and column separators and diamond operator',()=>{
 const table=parsePracticeMath(String.raw`\begin{array}{c|cc}x&-3&2\\\hline x-2&-&+\\x+3&+&+\\\hline F(x)&-&+\end{array}`);
 assert.ok(table);assert.equal(table.tag,'mtable');assert.equal(table.children.length,4);
 const cells=table.children.map(row=>row.children);assert.equal(cells.flat().length,12);
 assert.deepEqual(cells.map(row=>row.map(cell=>Object.keys(cell.attrs??{}))),[[[],['data-math-vline'],[]],[['data-math-hline'],['data-math-hline','data-math-vline'],['data-math-hline']],[[],['data-math-vline'],[]],[['data-math-hline'],['data-math-hline','data-math-vline'],['data-math-hline']]]);
 assert.match(JSON.stringify(parsePracticeMath(String.raw`F(x)\diamond 0`)),/⋄/);
 const untreated=parsePracticeMath(String.raw`\begin{array}{c|c}x&y\\1&2\end{array}`);assert.ok(untreated);assert.doesNotMatch(JSON.stringify(untreated),/data-math-/);
 for(const source of [String.raw`\hline`,String.raw`\begin{aligned}x\\\hline y\end{aligned}`,String.raw`\begin{array}{c}\hline x\end{array}`,String.raw`\begin{array}{c}x\\\hline\end{array}`,String.raw`\begin{array}{c}x\\\hline\hline y\end{array}`,String.raw`\begin{array}{c}x\\\hlinebad y\end{array}`,String.raw`\begin{array}{c}x\hline y\end{array}`])assert.equal(parsePracticeMath(source),null,source);
});

// Native source solution mathematics, strict data-only MathML.
test('native solution congruences, arrows, numeric tags and grouped colors',()=>{
 const pmod=parsePracticeMath(String.raw`x\equiv 1\pmod{7}`);assert.ok(pmod);assert.match(JSON.stringify(pmod),/"mod"/);
 const vector=parsePracticeMath(String.raw`\overrightarrow{AB}`);assert.equal(vector.tag,'mover');assert.equal(vector.children[1].attrs.stretchy,'true');assert.equal(vector.children[1].children[0],'→');
 const transition=parsePracticeMath(String.raw`\xrightarrow{x\to0}`);assert.equal(transition.tag,'mover');assert.equal(transition.children[0].children[0],'⟶');
 assert.deepEqual(parsePracticeMath(String.raw`\tag{12}`).children,['(12)']);
 assert.equal(parsePracticeMath(String.raw`\color{orange}{x}`).attrs.mathcolor,'orange');
 for(const [cmd,sym] of Object.entries({vdots:'⋮',nearrow:'↗',searrow:'↘',Longrightarrow:'⟹',longrightarrow:'⟶',cong:'≅',mapsto:'↦'}))assert.deepEqual(parsePracticeMath('\\'+cmd).children,[sym]);
 for(const expr of [String.raw`\tag{evil}`,String.raw`\tag{1234}`,String.raw`\color{url(javascript:evil)}{x}`,String.raw`\color{orange}{\href{https://evil.test}{x}}`,String.raw`\xrightarrow{\href{https://evil.test}{x}}`,String.raw`\xrightarrow[below]{above}`,String.raw`\xrightarrow x`])assert.equal(parsePracticeMath(expr),null);
});

const attemptId='aabbccdd-1111-2222-3333-444455556699',stamp='2027-01-02T10:00:00Z';
const initialAttempt={id:attemptId,title:'Тренировка',minutes:30,index:0,version:1,status:'in_progress',createdAt:stamp,updatedAt:stamp,completedAt:null,tasks:[{id,revision,placementId:attemptId}],answers:[],result:{total:1,answered:0,correct:0,incorrect:0,manual:0,unchecked:0}};
test('only scoped attempt paths admitted; pinned revisions and partial drafts preserved',async()=>{
 for(const path of ['practice/attempts','practice/attempts?offset=0&limit=30','practice/attempts/'+attemptId])assert.equal(isPracticeRead(path),true,path);
 for(const path of ['practice/attempts?studentId=1','practice/attempts?offset=x','practice/attempts?offset=0&offset=1','practice/attempts/'+attemptId+'?role=teacher','practice/attempts/'+attemptId+'/save'])assert.equal(isPracticeRead(path),false,path);
 for(const path of ['practice/attempts','practice/attempts/'+attemptId+'/save','practice/attempts/'+attemptId+'/finish'])assert.ok(isPracticeWrite(path));
 assert.equal(isPracticeWrite('practice/attempts/'+attemptId+'/finish?studentId=2'),false);
 const partial={position:0,kind:'ordered-table',checked:false,correct:null,rows:[['','18']]};
 const detail={...initialAttempt,answers:[partial],result:{...initialAttempt.result,answered:1,unchecked:1}};
 const parsed=parseAttempt(detail);assert.deepEqual(parsed.tasks,initialAttempt.tasks);assert.deepEqual(attemptAnswerDraft(parsed,0).rows,partial.rows);
 assert.throws(()=>parseAttempt({...detail,answers:[partial,partial]}));assert.throws(()=>parseAttempt({...detail,result:{...detail.result,total:2}}));
 const calls=[],api=createPracticeApi({request:async(path,opts)=>{calls.push({path,body:opts.body});return path.includes('?offset=')?{items:[detail],total:1,offset:0,limit:30}:detail;},readAsset:async()=>new Blob()});
 const signal=new AbortController().signal;await api.attempts(0,signal);await api.attempt(attemptId,signal);await api.createAttempt({id:attemptId,title:detail.title,tasks:detail.tasks});await api.saveAttempt(attemptId,{version:1,index:0,position:0,rows:partial.rows});
 assert.deepEqual(calls.at(-1),{path:'practice/attempts/'+attemptId+'/save',body:{version:1,index:0,position:0,rows:partial.rows}});
});
test('coalesces rapid edits, uses authoritative versions and retries exact lost acknowledgement',async()=>{
 const calls=[],replies=[],api={saveAttempt:(key,input)=>{assert.equal(key,attemptId);calls.push(input);return new Promise((resolve,reject)=>replies.push({resolve,reject}));},finishAttempt:async()=>{throw Error('not expected');},attempt:async()=>parseAttempt(initialAttempt)};
 const w=createAttemptWriter(api,parseAttempt(initialAttempt)),tick=()=>new Promise(resolve=>setImmediate(resolve)),draft=answer=>({answer,feedback:null});
 w.edit(draft('1'));w.edit(draft('12'));w.edit(draft('123'));assert.equal(calls.length,1);assert.equal(w.getSnapshot().draft.answer,'123');assert.equal(w.canLeave(),false);
 replies[0].reject(Error('lost receipt'));await tick();assert.equal(w.getSnapshot().error,'retry');w.retry();assert.deepEqual(calls[1],calls[0]);
 replies[1].resolve({...initialAttempt,version:2,answers:[{position:0,answer:'1',checked:false,correct:null,kind:'exact'}]});await tick();assert.equal(calls.length,3);assert.equal(calls[2].version,2);assert.equal(calls[2].answer,'123');
 replies[2].resolve({...initialAttempt,version:3,answers:[{position:0,answer:'123',checked:false,correct:null,kind:'exact'}]});await tick();assert.equal(w.canLeave(),true);assert.equal(attemptAnswerDraft(w.getSnapshot().detail,0).answer,'123');
 w.check(draft('123'));replies[3].reject(Object.assign(Error('conflict'),{status:409}));await tick();assert.equal(w.getSnapshot().error,'conflict');w.retry();assert.equal(calls.length,4);await w.reload();assert.equal(w.getSnapshot().error,null);assert.equal(w.canLeave(),true);
});
