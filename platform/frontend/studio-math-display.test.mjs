import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
 export {splitPracticeMathText,renderPracticeMathText,parsePracticeMath} from './src/cabinet/shared/practice/math';
 export {renderToStaticMarkup} from 'react-dom/server.browser';
`},write:false,bundle:true,format:'esm',platform:'node',jsx:'automatic'});
const {splitPracticeMathText:split,renderPracticeMathText:render,parsePracticeMath:parse,renderToStaticMarkup:markup}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
test('all explicit inline and display delimiters preserve the exact source and math body',()=>{
 const source=String.raw`Текст $x^2$ и \(\frac12\), затем $$\sqrt{49}=7$$ и \[\begin{aligned}x&=1\\y&=2\end{aligned}\].`;
 const parts=split(source);assert.equal(parts.map(p=>p.source).join(''),source);
 assert.deepEqual(parts.filter(p=>p.latex!==undefined).map(p=>[p.latex,p.display]),[['x^2',false],[String.raw`\frac12`,false],[String.raw`\sqrt{49}=7`,true],[String.raw`\begin{aligned}x&=1\\y&=2\end{aligned}`,true]]);
 const html=markup(render(source));assert.equal((html.match(/<math\b/g)||[]).length,4);assert.equal((html.match(/display="block"/g)||[]).length,2);assert.match(html,/<msup>/);assert.match(html,/<mfrac>/);assert.match(html,/<msqrt>/);assert.match(html,/<mtable/);
});
test('escaped dollar, unmatched delimiters and ordinary prose remain readable and unsupported TeX remains literal',()=>{
 assert.equal(markup(render(String.raw`Цена \$5. Обычный текст.`)),'Цена $5. Обычный текст.');
 assert.equal(markup(render('Открытая $ формула')), 'Открытая $ формула');
 for(const source of ['Сколько решений x² = a?','Вычислите 3/4 + 1/4.','https://example.test/x_y','файл_1'])assert.equal(split(source).filter(p=>p.latex!==undefined).length,0,source);
 const unknown=markup(render(String.raw`Проверка $\href{https://evil.test}{click}$`));assert.match(unknown,/data-practice-math-fallback/);assert.doesNotMatch(unknown,/<a\b|href="https:/);
 assert.equal(split(String.raw`\frac{3}{4}`)[0].latex,String.raw`\frac{3}{4}`);assert.equal(split('x_1^2')[0].latex,'x_1^2');
});
test('the actual reported OGE fraction and inequality retain grouping, signs, numbers and exact TeX accessibility labels',()=>{
 const source=String.raw`Найдите значение $\frac{1}{2^{-11}}\cdot\frac{1}{2^{7}}$.`;
 const node=parse(split(source).find(p=>p.latex).latex);const children=node.children;assert.equal(children[0].tag,'mfrac');assert.deepEqual(children[0].children[1].children[1].children.map(n=>n.children[0]),['−','11']);assert.equal(children[2].tag,'mfrac');assert.equal(children[2].children[1].children[1].children[0],'7');
 const result=markup(render(String.raw`Укажите решение \(-3-x<4x+7\).`));assert.match(result,/<mo>−<\/mo>/);assert.match(result,/<mo>&lt;<\/mo>/);assert.match(result,/<mn>7<\/mn>/);assert.match(result,/aria-label="-3-x&lt;4x\+7"/);
});
test('author summary never truncates an open TeX expression or hides the source in editing',()=>{
 const source=String.raw`Решение: $\frac{123456789}{987654321}$, затем пояснение.`;const shown=markup(render(source,18));assert.match(shown,/<mfrac>/);assert.doesNotMatch(shown,/data-practice-math-fallback/);assert.match(shown,/…/);assert.equal(split(source).map(p=>p.source).join(''),source);
});

test('currency prose, file and multi-letter identifiers remain literal; explicit numeric formulas are preserved',()=>{
 for(const source of ['Цена $5 и $7 рублей','Price $5 and $7 each','От $5 до $7 и $10','Цены $5 $7','my_id','MY_ID','AB_CD','file_1','https://example.test/x_y']){
  assert.equal(split(source).filter(p=>p.latex!==undefined).length,0,source);assert.equal(markup(render(source)),source);
 }
 const source='Цена $5 и $7 рублей, затем $x^2$. Числа $5$ и $7$.';
 const parts=split(source);assert.equal(parts.map(p=>p.source).join(''),source);assert.deepEqual(parts.filter(p=>p.latex!==undefined).map(p=>p.latex),['x^2','5','7']);assert.match(markup(render(source)),/Цена \$5 и \$7 рублей/);
 assert.equal(split(String.raw`$5\text{ рублей}$`)[0].latex,String.raw`5\text{ рублей}`);
});
test('only complete adjacent inline chains are joined without stealing a following display delimiter',()=>{
 for(const source of ['$x^2$$y^2$','$x^2$$y^2$$z^2$']){
  const parts=split(source);assert.equal(parts.map(p=>p.source).join(''),source);assert(parts.every(p=>p.display===false&&p.latex));assert.equal((markup(render(source)).match(/<math\b/g)||[]).length,parts.length);
 }
 const display=String.raw`Цена $5. Затем $$\sqrt{49}=7$$`;
 const parts=split(display);assert.equal(parts.map(p=>p.source).join(''),display);assert.deepEqual(parts.filter(p=>p.latex!==undefined).map(p=>[p.latex,p.display]),[[String.raw`\sqrt{49}=7`,true]]);assert.match(markup(render(display)),/Цена \$5/);
});
test('unsupported explicit TeX uses exact source (including delimiters), not silently stripped content',()=>{
 const raw=String.raw`\unsupported{x}`;
 for(const source of ['$'+raw+'$', '$$'+raw+'$$', '\\('+raw+'\\)', '\\['+raw+'\\]']){
  const html=markup(render(source));assert.match(html,/data-practice-math-fallback/);assert(html.includes(source),source);assert.equal(split(source).map(p=>p.source).join(''),source);
 }
});
