import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const built=await build({stdin:{resolveDir:dirname(fileURLToPath(import.meta.url)),loader:'ts',contents:`export {readNativeGameSummary} from './src/cabinet/teacher/studio/studio-history-api';`},write:false,bundle:true,format:'esm',platform:'node'});
const {readNativeGameSummary}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const date='2026-12-30T12:00:00Z';
const game={blockId:'a',type:'maze',title:'Лабиринт',status:'complete',commands:3,firstCorrect:0,firstWrong:1,correctMoves:1,wrongMoves:1,remediations:1,hints:null,firstActivityAt:date,lastActivityAt:date};
const doc={pages:[{blocks:[{id:'a',type:'maze',config:{label:'Лабиринт'}},{id:'theory',type:'theory'}]}]};
test('native summary uses pinned ids and title, nullable disabled feature, no fake zero status',()=>{
 assert.equal(readNativeGameSummary(null,doc),null);assert.equal(readNativeGameSummary(undefined,doc),null);
 assert.deepEqual(readNativeGameSummary([game],doc),[game]);
 for(const x of [{...game,blockId:'other'},{...game,type:'safe-quest'},{...game,commands:1},{...game,answer:'key'},{...game,firstCorrect:2},{...game,status:'not-started'}, {...game,lastActivityAt:'2020-01-01'}, {...game,remediations:null}])
 assert.throws(()=>readNativeGameSummary([x],doc));
 assert.throws(()=>readNativeGameSummary([],doc));
 const unavailable={...game,status:'unavailable',commands:null,firstCorrect:null,firstWrong:null,correctMoves:null,wrongMoves:null,remediations:null,hints:null,firstActivityAt:null,lastActivityAt:null};
 assert.deepEqual(readNativeGameSummary([unavailable],doc),[unavailable]);
});
