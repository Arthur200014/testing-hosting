import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionPage,collectionPager} from './tas-collection.mjs';
test('finite pages clamp and keep independent state',()=>{const rows=Array.from({length:17},(_,i)=>i),state={classes:99};const p=collectionPage(rows,state,'classes');assert.equal(p.page,3);assert.deepEqual(p.items,[12,13,14,15,16]);assert.match(collectionPager(p),/13–17 из 17/);assert.match(collectionPager(p),/Предыдущая страница/);assert.equal(collectionPage(rows,state,'boards').page,1);assert.equal(collectionPager(collectionPage([],state,'classes')),'');});
