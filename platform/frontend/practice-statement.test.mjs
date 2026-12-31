import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`export * from './src/cabinet/shared/practice/practice-statement';export * from './src/cabinet/shared/practice/math';`},write:false,bundle:true,format:'esm',platform:'node'});
const {practiceStatementLines:lines,practiceStatementSpacing:space,parsePracticeMath:parse}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const t=text=>({type:'text',text}),m=latex=>({type:'math',latex,display:false});
const visible=line=>line.blocks.map((b,i)=>space(line.blocks[i-1],b)+(b.type==='text'?b.text:b.latex??b.assetId)).join('');
const strip=text=>text.replace(/\s/g,'');
const content=blocks=>blocks.map(b=>b.type==='text'?strip(b.text):b.type==='math'?['math',b.latex]:[b.type,b.assetId]).filter(v=>v!=='');
const invariant=blocks=>{const before=JSON.stringify(blocks);const actual=lines(blocks);const normalize=list=>content(list).reduce((out,p)=>{if(typeof p==='string'&&typeof out.at(-1)==='string')out[out.length-1]+=p;else out.push(p);return out;},[]);assert.deepEqual(normalize(actual.flatMap(x=>x.blocks)),normalize(blocks));assert.equal(JSON.stringify(blocks),before);return actual;};
test('native condition spaces separate names, not punctuation, and explicit Cyrillic subparts get their own paragraphs',()=>{
 const source=[t('В пирамиде'),m('SABCD'),t('вершина'),m('A'),t('и'),m('C'),t('опущены'),m('AP'),t('. а) Докажите, что'),m('P'),t('—'),t('середина'),m('BQ'),t('. б) Найдите угол')];
 const result=invariant(source);assert.deepEqual(result.map(x=>x.kind),['flow','flow','flow']);assert.deepEqual(result.map(visible).map(v=>v.trim()),['В пирамиде SABCD вершина A и C опущены AP.','а) Докажите, что P — середина BQ.','б) Найдите угол']);
 assert.equal(space(m('x,'),m('y')),' ');assert.equal(space(m('x'),m('y')),'');assert.equal(space(t('('),m('x')),'');assert.equal(space(m('x'),t(').')),'');
});
test('structural markers never split numeric labels, units, or ordinary prose; explicit existing rows retained',()=>{
 const source=[t('В школе'),m('No'),t('1. Какова высота тела (в В)? а) Первый пункт. б) Второй пункт. в) Третий.')];
 const result=invariant(source);assert.equal(result.length,4);assert.match(visible(result[0]),/No 1\. Какова/);assert.match(visible(result[0]),/\(в В\)/);
 const legacy=[t('Запросы выполнялись в сети Интернет.'),t('Запрос — число страниц:'),t('Крейсер & Линкор — 400'),t('Линкор — 1800\nОтдельная строка'),t('Последняя строка.')];assert.deepEqual(invariant(legacy).map(visible),['Запросы выполнялись в сети Интернет.','Запрос — число страниц:','Крейсер & Линкор — 400','Линкор — 1800','Отдельная строка','Последняя строка.']);
});
test('finance lists and their final question get rows; symbol definitions stay inline',()=>{
 const source=[t('Условия его возврата таковы:'),t('—'),t('каждый год долг растёт;'),t('—'),t('долг выплачен полностью. Найдите сумму.')];
 assert.deepEqual(invariant(source).map(visible).map(x=>x.trim()),['Условия его возврата таковы:','— каждый год долг растёт;','— долг выплачен полностью.','Найдите сумму.']);
 const variable=[t('где'),m('m'),t('—'),t('масса (в кг),'),m('v'),t('— скорость.')];assert.equal(invariant(variable).length,1);assert.equal(visible(lines(variable)[0]),'где m — масса (в кг), v — скорость.');
});
test('named equation, native system and table each get own display; punctuation stays with formula, inline vertices stay inline',()=>{
 const source=[t('а) Решите уравнение'),m('x^2=2'),t('. б) Найдите корни.'),m(String.raw`\left\{\begin{aligned}x=1\\y=2\end{aligned}\right.`),t('.'),{type:'math',display:true,latex:String.raw`\begin{array}{cc}\text{100 \%}&\text{0 \%}\end{array}`},{type:'image',assetId:'diagram'}];
 const result=invariant(source);assert.deepEqual(result.map(x=>x.kind),['flow','display','flow','display','display','asset']);assert.equal(result[1].blocks.at(-1).text,'.');assert.equal(result[3].blocks.at(-1).text,'.');
 const formula=String.raw`\begin{array}{cc}\text{100 \%}&\text{0 \%}\end{array}`;assert.ok(parse(formula));assert.match(JSON.stringify(parse(formula)),/100 %/);
 for(const x of [String.raw`\text{\href{https://evil.test}{click}}`,String.raw`\text{\input{file}}`,String.raw`\text{\unknown}`])assert.equal(parse(x),null);
});

test('legacy embedded finance lists split without changing glyphs or splitting a variable definition',()=>{
 const result=invariant([t('Условия его возврата таковы: — каждый январь долг растёт; — с февраля платежи; — в июле долг выплачен. Найдите сумму.')]);
 assert.deepEqual(result.map(visible).map(x=>x.trim()),['Условия его возврата таковы:','— каждый январь долг растёт;','— с февраля платежи;','— в июле долг выплачен.','Найдите сумму.']);
 assert.equal(invariant([t('где m — масса; v — скорость.')]).length,1);
 assert.deepEqual(invariant([t('Условия возврата таковы. — долг'),m('r'),t('%; — выплаты. Какую сумму?')]).map(visible).map(x=>x.trim()),['Условия возврата таковы.','— долг r%;','— выплаты.','Какую сумму?']);
 const mixed=invariant([t('Условия таковы: — каждый январь'),m('r'),t('%; — выплаты равны'),m('P'),t('; — долг погашен. Найдите сумму.')]);
 assert.deepEqual(mixed.map(visible).map(x=>x.trim()),['Условия таковы:','— каждый январь r%;','— выплаты равны P;','— долг погашен.','Найдите сумму.']);
});

test('standalone unit exponent is native MathML and stays adjacent to prose',()=>{
 const b=m('^{-1}'); assert.equal(space(t(' с'),b),'');assert.ok(parse('{}'+b.latex)); assert.deepEqual(invariant([t('частота в с'),b,t('.')]).flatMap(x=>x.blocks),[t('частота в с'),b,t('.')]);
});

// Solution paragraphs respect explicit display flags; only presentation changes.
test('solution paragraphs split subparts without changing content or implicit math display',()=>{
 const original=[t('а) Решаем. б) Подставляем.'),t('Уравнение:'),m('x^2=1'),t('.'),{...m('x=1'),display:true},t(' Ответ.')];
 const before=JSON.stringify(original),result=lines(original,true);assert.equal(JSON.stringify(original),before);assert.equal(result.filter(x=>x.kind==='display').length,1);assert.equal(result.find(x=>x.kind==='display').blocks[0].latex,'x=1');assert.equal(result[0].blocks[0].text,'а) Решаем.');assert.match(result[1].blocks[0].text,/б\) Подставляем/);
 const compact=xs=>xs.flatMap(x=>x.type==='text'?x.text.replace(/\s/g,''):[x.latex]).join('');assert.equal(compact(result.flatMap(x=>x.blocks)),compact(original));
});
