import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {questClaimHints} from './oge-quest-claims.js';

test('OGE 19 gives three targeted cues for each original statement set', async () => {
  const html=await readFile(new URL('../../../OGA/19/gaid.html',import.meta.url),'utf8');
  const data=JSON.parse(/<script id="ogeData" type="application\/json">(.*?)<\/script>/s.exec(html)[1]);
  const all=new Set();
  for(const {statement,id} of data.tasks){
    const claims=statement.split(/(?:^|\n)\s*([123])[).]\s*/);
    for(const i of [2,4,6])all.add(claims[i].trim());
    const hints=questClaimHints(statement);
    assert.ok(hints && hints.length===3,id);
    for(const hint of hints)assert.ok(hint.length>=40&&!/^(?:Верно|Неверно|Ответ)\b/iu.test(hint),id);
  }
  assert.equal(data.tasks.length,148);
  assert.equal(all.size,121);
});

test('unknown, partial or repeated numbering falls back to general guidance',()=>{
  assert.equal(questClaimHints(null),null);
  assert.equal(questClaimHints('1) факт\n2) другой'),null);
  assert.equal(questClaimHints('1) неизвестное\n2) ещё\n3) третье'),null);
  assert.equal(questClaimHints('1) неизвестное\n1) что-то\n3) третье'),null);
});
