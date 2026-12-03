import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlanimetryTasAdapter} from './planimetry-tas-adapter.mjs';
const scope='11111111-1111-4111-8111-111111111111',roundId='22222222-2222-4222-8222-222222222222';
function fixture(history=[]){
 const sent=[],callbacks=new Set();
 const channel={session:{id:scope,materialId:'ege-task17-geometry-freehand-v2',mode:'personal'},role:'student',subscribe(stream,fn){assert.equal(stream,'personal');callbacks.add(fn);for(const e of history)fn(e);return()=>callbacks.delete(fn);},async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 return {channel,sent,receive:e=>{for(const fn of callbacks)fn(e);}};
}
const game={roundId,chapter:'all',mode:'all',pool:[0,1],done:[0],attempted:[0],first:[0],mistakes:[],cardId:0,order:[2,1,0,3],selected:2,shelf:0,streak:1,started:true,open:true};
test('planimetry restores real material IDs and quiz separately, rejects unknown IDs and scopes',async()=>{
 const f=fixture([{kind:'page',target:'planimetry:navigation',value:'sheet:2'},{kind:'object',target:'planimetry:game',value:game},{kind:'object',target:'planimetry:quiz:2:1',value:{answers:[true],review:true,startedAt:1}}]);
 const a=createPlanimetryTasAdapter({channel:f.channel,pageCount:4,cardIds:[0,1],chapters:['Треугольники']});
 assert.equal(a.read().page,2);assert.deepEqual(a.read().game,game);assert.deepEqual(a.read().quizzes['2:1'].answers,[true]);
 await assert.rejects(a.game({...game,cardId:99}));await assert.rejects(a.quiz(2,2,{answers:[true],review:true,startedAt:1}));await assert.rejects(a.navigate(5));
 await a.selfcheck('free_2_1',true);assert.equal(f.sent[0].stream,'personal');a.dispose();
});
