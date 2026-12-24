import test from 'node:test';
import assert from 'node:assert/strict';
import {probability5Kinds,probability5InitialState,probability5Reduce,validProbability5Action,validProbability5Ink,validProbability5Cursor} from './probability5-tas-adapter.mjs';
test('all 17 prototype recipes round-trip, only fixed fields and distinct bounded seeds',()=>{
 const state=probability5InitialState();let count=0;
 for(const [chapter,kinds] of Object.entries(probability5Kinds))for(const kind of kinds){
  const value={kind,mode:'two',seeds:[0,2147483647],revealed:[false,true],visStep:[0,4]};
  const a={type:'chapter',chapter,value};assert.ok(validProbability5Action(a));assert.deepEqual(probability5Reduce(state,a)[chapter],value);count++;
  for(const bad of [{...value,correct:true},{...value,answer:'private'},{...value,kind:'wrong'},{...value,seeds:[1,1]},{...value,seeds:[-1,2]},
   {...value,seeds:[1,2147483648]},{...value,visStep:[0,8]},{...value,revealed:[0,true]}])assert.ok(!validProbability5Action({...a,value:bad}));
 }
 assert.equal(count,17);assert.ok(!validProbability5Action({type:'chapter',chapter:'p1',value:{...state.p1,kind:'p05-17'}}));
 assert.ok(!validProbability5Action({type:'chapter',chapter:'p1',value:state.p1,score:1}));
 assert.ok(!validProbability5Action({type:'answer',text:'private'}));
});
test('bounded anchored ink and teacher pull, no arbitrary pads or absolute document coordinates',()=>{
 const state=probability5InitialState(),pull={type:'pull',chapter:'p5',ratio:1000};assert.ok(validProbability5Action(pull));
 assert.equal(probability5Reduce(state,pull).effect.chapter,'p5');assert.equal(probability5Reduce(state,{type:'clearBoard'}).boardEpoch,1);
 assert.ok(!validProbability5Action({...pull,ratio:1001}));assert.ok(!validProbability5Action({...pull,chapter:'document'}));
 const ink={epoch:0,rev:1,anchor:'prob5-grid-p3',color:'#b0392b',width:4,done:true,points:[[0,1000],[600,500]]};assert.ok(validProbability5Ink(ink));
 assert.ok(!validProbability5Ink({...ink,anchor:'document'}));assert.ok(!validProbability5Ink({...ink,points:[[1001,500]]}));
 assert.ok(!validProbability5Ink({...ink,text:'private'}));assert.ok(validProbability5Cursor({anchor:'p3',x:10,y:100,rev:2}));
});
