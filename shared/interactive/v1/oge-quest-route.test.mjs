import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseTopicQuestCards,createQuestRouteLink,readQuestRoute} from './oge-quest-route.js';
const page = 'https://example.test/OGA/15/gaid.html';
const ids = ['OGE-15.1', 'OGE-15.2.3', 'OGE-15.19.1'];
const has = id => ids.includes(id);
test('ordered public IDs round-trip and drop all lesson parameters',()=>{
  const link = createQuestRouteLink(page+'?room=should-not-be-shared#person',ids,15);
  assert.deepEqual(readQuestRoute(link,15,has),ids);
  assert.ok(link.startsWith(page+'?quest='));
  assert.ok(!link.includes('room') && !link.includes('person'));
});
test('unsupported origin, tampered, cross-exam, duplicate and absent tasks are ignored',()=>{
  const context = page+'?quest=';
  for(const param of ['OGE-16.1,OGE-15.2.3,OGE-15.19.1','OGE-15.1,OGE-15.1,OGE-15.19.1',
    'OGE-15.1,OGE-15.2.3,OGE-15.19.9','OGE-15.1,OGE-15.2.3',
    'OGE-15.1,OGE-15.2.3,OGE-15.19.1&quest=other']){
    assert.equal(readQuestRoute(context+param,15,has),null);
  }
  assert.equal(createQuestRouteLink('file:///guide.html',ids,15),null);
  assert.equal(createQuestRouteLink('https://person:token@example.test/guide',ids,15),null);
  assert.equal(createQuestRouteLink(page,ids,19),null);
  assert.equal(readQuestRoute('',15,has),null);
});

test('same-topic routes never borrow, deduplicate, and prefer alternatives',()=>{
  const group=['A','B','C','D','E'].map(id=>({id,prototypeId:'same'}));
  const select=(cards,prior=[])=>chooseTopicQuestCards(cards,'A',prior,()=>0)?.map(t=>t.id)??null;
  assert.equal(select([group[0],group[1],group[1]]),null);
  assert.deepEqual(select(group.slice(0,3)),['B','C','A']);
  assert.deepEqual(select([...group,group[1]],['B','C']),['D','E','B']);
  assert.deepEqual(select(group),['B','C','D']);
  assert.deepEqual(group.map(t=>t.id),['A','B','C','D','E']);
});
