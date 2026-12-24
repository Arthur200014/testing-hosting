import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simpsons16Fields,simpsons16Anchors,parseSimpsons16Units,validSimpsons16Action,simpsons16InitialState,simpsons16Reduce} from './simpsons16-tas-adapter.mjs';
test('nine bounded fixed-point fields, whole progression length and strict decimal grammar',()=>{
 for(const [field,[min,max,initial]] of Object.entries(simpsons16Fields)){
  const valid=units=>validSimpsons16Action({type:'number',field,units});assert.ok(valid(min)&&valid(max)&&valid(initial));assert.ok(!valid(min-1)&&!valid(max+1)&&!valid(1.5)&&!valid('1000')&&!valid(Infinity));
 }
 assert.equal(parseSimpsons16Units('pBase','12.345'),12345);assert.equal(parseSimpsons16Units('d','-12.345'),-12345);assert.equal(parseSimpsons16Units('n','100'),100000);
 for(const text of ['1e3','1.2345','1,1','Infinity','NaN','text',' 1','12.','', '9999999999999999999999'])assert.equal(parseSimpsons16Units('pBase',text),null);
 assert.equal(parseSimpsons16Units('n','3.5'),null);assert.equal(parseSimpsons16Units('n','101'),null);assert.equal(parseSimpsons16Units('pBase','-1'),null);
 for(const payload of [{type:'number',field:'constructor',units:0},{type:'number',field:'pBase',units:0,answer:'private'},{type:'mode',mode:'inc',score:100},{type:'answer',text:'private'},{type:'focus',anchor:'unknown',ratio:0}])assert.equal(validSimpsons16Action(payload),false);
 for(const anchor of simpsons16Anchors)assert.ok(validSimpsons16Action({type:'focus',anchor,ratio:1000}));assert.ok(!validSimpsons16Action({type:'focus',anchor:simpsons16Anchors[0],ratio:1001}));
});
test('private reducer copies the calculator state; raw practice answers never accepted',()=>{
 const shared=simpsons16InitialState(),own=simpsons16Reduce(shared,{type:'number',field:'pBase',units:800125});assert.equal(shared.values.pBase,600000);assert.equal(own.values.pBase,800125);
 const changed=simpsons16Reduce(own,{type:'mode',mode:'dec'});assert.equal(changed.mode,'dec');assert.equal(own.mode,'inc');assert.equal(simpsons16Reduce(changed,{type:'answer',text:'private'}),changed);
 assert.equal(simpsons16Reduce(changed,{type:'clearBoard'}).boardEpoch,1);assert.equal(changed.boardEpoch,0);
});
