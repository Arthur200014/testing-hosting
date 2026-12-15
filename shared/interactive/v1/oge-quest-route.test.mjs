import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseTopicQuestCards,createQuestRouteLink,readQuestRoute,withoutRepeatedQuestClaims} from './oge-quest-route.js';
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


test('claims use normalized content to prefer novelty; thin pools still work',()=>{
  const existing={id:'a',statement:'Проверь.\n1) Факт один.\n2) Факт два.\n3) Факт три.'};
  const overlaps={id:'b',statement:'1) Факт  два.\n2) Новый факт.\n3) И ещё один.'};
  const disjoint={id:'c',statement:'1) Иной факт.\n2) Второй иной факт.\n3) Третий иной факт.'};
  assert.deepEqual(withoutRepeatedQuestClaims([overlaps,disjoint],[existing]),[disjoint]);
  assert.deepEqual(withoutRepeatedQuestClaims([overlaps],[existing]),[overlaps]);
});

test('both current №19 formats can draw nine unrepeated statements', async()=>{
  const {readFile}=await import('node:fs/promises');
  const html=await readFile(new URL('../../../OGA/19/gaid.html',import.meta.url),'utf8');
  const {tasks}=JSON.parse(/<script id="ogeData" type="application\/json">(.*?)<\/script>/s.exec(html)[1]);
  const noRepeat=route=>{
    assert.equal(route.length,3);
    const statements=route.flatMap(card=>card.statement.split(/(?:^|\n)\s*([123])[).]\s*/).filter((_,i)=>[2,4,6].includes(i)).map(s=>s.normalize('NFC').trim().replace(/\s+/gu,' ')));
    assert.equal(new Set(statements).size,9);
  };
  for(const start of tasks){
    const own=tasks.filter(t=>t.prototypeId===start.prototypeId);
    for(const random of [()=>0,()=>0.5,()=>0.99999]){
      noRepeat(chooseTopicQuestCards(own,start.id,[],random,true));
      const first=own.find(t=>t.id!==start.id);
      const others=tasks.filter(t=>t.prototypeId!==start.prototypeId);
      const second=withoutRepeatedQuestClaims(others,[first]);
      const choice=second[Math.floor(random()*second.length)];
      const thirds=withoutRepeatedQuestClaims(tasks.filter(t=>t!==first&&t!==choice),[first,choice]);
      noRepeat([first,choice,thirds[Math.floor(random()*thirds.length)]]);
    }
  }
});
