import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertSingleReactRuntime,poolRepeatedLiterals} from './react-cabinets-build.mjs';
const literal='Одинаковая длинная строка с 🐈';
const q=JSON.stringify(literal);
const specifier='data:text/javascript,export default 7';
const run=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('only safe string expression contexts are pooled; Unicode and ES module semantics survive',async()=>{
 const code=`/*! legal notice */\n"use strict";\nexport const vals=[];const $T0='collision';function collect(x){vals.push(x);return x;}\nexport async function go(){"nested directive";const x=collect(${q}),y=collect(${q}),z=collect(${q});return {result:[${q},${q},${q}],a:${q},b:${q},c:${q},x,y,z,collision:$T0,${q}:8,mod:[(await import('${specifier}')).default,(await import('${specifier}')).default,(await import('${specifier}')).default]};}`;
 const pooled=await poolRepeatedLiterals(code);assert.ok(Buffer.byteLength(pooled)<Buffer.byteLength(code));
 assert.equal(pooled,await poolRepeatedLiterals(code),'deterministic bytes');
 assert.ok(pooled.startsWith('/*! legal notice */\n"use strict";'));assert.ok(pooled.includes('"nested directive";'));
 assert.equal(pooled.split(`import('${specifier}')`).length-1,3,'dynamic import literal unchanged');
 assert.ok(pooled.includes(q+':8'),'object property key unchanged');assert.ok(pooled.includes("const $T0='collision'"));
 const a=await run(code),b=await run(pooled);assert.deepEqual(await a.go(),await b.go());assert.deepEqual(a.vals,b.vals);
});
test('direct eval is a fail-closed skip, small literals remain untouched',async()=>{
 const unsafe=`const a=[${q},${q},${q}];eval('a');export {a};`;assert.equal(await poolRepeatedLiterals(unsafe),unsafe);
 const tiny=`export const a=['hello','hello','hello'];`;assert.equal(await poolRepeatedLiterals(tiny),tiny);
});
test('module import/export names and original raw escape values remain exact',async()=>{
 const code=`import value from '${specifier}';export {value};export const rows=[${q},${q},${q},'long\\u0020string with escaped contents','long string with escaped contents','long string with escaped contents'];`;
 const pooled=await poolRepeatedLiterals(code);assert.ok(pooled.includes(`import value from '${specifier}'`));assert.deepEqual((await run(code)).rows,(await run(pooled)).rows);
});

test('React graph admits one package identity and rejects a recursive node_modules alias before rendering',()=>{
 const root='/workspace/platform/frontend/node_modules';
 const clean=[root+'/react/index.js',root+'/react/cjs/react.production.min.js',root+'/react-dom/client.js',root+'/react-dom/cjs/react-dom.production.min.js','\0'+root+'/react/index.js?commonjs-es-import'];
 assert.doesNotThrow(()=>assertSingleReactRuntime(clean,'teacher'));
 assert.throws(()=>assertSingleReactRuntime([...clean,root+'/node_modules/react/index.js'],'teacher'),/Expected one react package identity.*found 2/);
 assert.throws(()=>assertSingleReactRuntime([...clean,root+'/other/node_modules/react-dom/client.js'],'student'),/Expected one react-dom package identity.*found 2/);
 assert.throws(()=>assertSingleReactRuntime(clean.filter(id=>!id.includes('/react-dom/')),'student'),/Expected one react-dom package identity.*found 0/);
});

test('profitable pairs preserve raw escapes, imports and identifiers; small pairs remain unchanged',async()=>{
 const source=`import value from '${specifier}';export {value};const $T0='collision';export const rows=["first\\u0020long string with a literal value","first long string with a literal value", $T0];`;
 const pooled=await poolRepeatedLiterals(source);
 assert.ok(Buffer.byteLength(pooled)<Buffer.byteLength(source));
 assert.ok(pooled.includes(`import value from '${specifier}'`));
 assert.ok(pooled.includes("const $T0='collision'"));
 assert.deepEqual((await run(pooled)).rows,(await run(source)).rows);
 const small=`export const rows=['short','short'];`;assert.equal(await poolRepeatedLiterals(small),small);
});
