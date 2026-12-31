import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:"export * from './src/cabinet/shared/studio/studio-feedback-audio';"},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioFeedbackController,createStudioAudioPort,feedbackTone}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const move=(n,overrides={})=>({mechanic:'maze',blockId:'q',operationId:uuid(n),command:'answer',previousCount:0,server:true,...overrides});
function fixture({muted=false,visible=true}={}){
 const calls=[],writes=[];let stored=muted;
 const controller=createStudioFeedbackController({readMuted:()=>stored,writeMuted:value=>{stored=value;writes.push(value);},visible:()=>visible,port:{arm:()=>calls.push('arm'),play:tone=>(calls.push(tone),true),stop:()=>calls.push('stop')}});
 return {controller,calls,writes,setVisible:v=>visible=v,readMuted:()=>stored};
}
test('distinct server-confirmed game outcomes only, not hint, continue, local guesses or non-graded states',()=>{
 for(const [mechanic,command,result,tone] of [
  ['maze','answer','correct','correct'],['maze','answer','wrong','wrong'],['maze','continue','continued',null],
  ['detective','find','correct','correct'],['detective','classify','wrong','wrong'],['detective','repair','correct','correct'],['detective','hint','correct',null],['detective','continue','wrong',null],
  ['proof-bridge','prove','correct','correct'],['proof-bridge','prove','wrong','wrong'],['proof-bridge','hint','wrong',null],['proof-bridge','finish','finished',null],['proof-bridge','finish','correct',null],['proof-bridge','prove','finished',null],
  ['math-sort','place','correct','correct'],['math-sort','place','wrong','wrong'],['math-sort','correct','correct','correct'],['math-sort','correct','wrong','wrong'],['math-sort','hint','wrong',null],['math-sort','finish','finished',null],
  ['safe-quest','answer','clue_earned','correct'],['safe-quest','answer','remedial_solved','correct'],['safe-quest','answer','remedial_required','wrong'],['safe-quest','answer','remedial_retry','wrong'],['safe-quest','open','opened','correct'],['safe-quest','open','wrong_code','wrong'],['safe-quest','answer','opened',null],
 ])assert.equal(feedbackTone(mechanic,command,result),tone);
});
test('default enabled, explicit gesture arms, correct and incorrect only after exact accepted counter, deduplicated operation ID',()=>{
 const {controller,calls,writes}=fixture();assert.equal(controller.enabled(),true);assert.deepEqual(calls,[]);assert.deepEqual(writes,[]);
 assert.equal(controller.begin(move(0,{server:false})),null);assert.equal(controller.begin(move(0,{command:'continue'})),null);
 const first=controller.begin(move(1));assert(first);assert.deepEqual(calls,['arm']);assert.equal(controller.confirm(first,1,'correct'),true);
 assert.equal(controller.confirm(first,1,'correct'),false);assert.equal(controller.begin(move(1)),null);assert.deepEqual(calls,['arm','correct']);
 const second=controller.begin(move(2,{mechanic:'detective',command:'repair',previousCount:3}));
 assert.equal(controller.confirm(second,5,'wrong'),false);assert.deepEqual(calls,['arm','correct','arm']);
 const retry=controller.begin(move(2,{mechanic:'detective',command:'repair',previousCount:3}));
 assert.equal(controller.confirm(retry,4,'wrong'),true);assert.deepEqual(calls,['arm','correct','arm','arm','wrong']);
});
test('explicit retry of lost response can receive first verified sound once; cancel, replay and duplicate pending tickets are silent',()=>{
 const {controller,calls}=fixture(),command=move(3);
 const initial=controller.begin(command);assert.equal(controller.begin(command),null);controller.cancel(initial);
 assert.equal(controller.confirm(initial,1,'correct'),false);
 const retry=controller.begin(command);assert(retry);assert.equal(controller.confirm(retry,1,'correct'),true);
 controller.cancel(retry);assert.equal(controller.begin(command),null);assert.deepEqual(calls,['arm','arm','correct']);
 // GET/reconnect does not arm anything; arbitrary stale receipt without ticket cannot play.
 assert.equal(controller.confirm(null,1,'correct'),false);
});
test('persistent mute stops active effect; old muted/hidden or in-flight toggled receipts are consumed and never replayed',()=>{
 const {controller,calls,writes,setVisible,readMuted}=fixture();const observed=[];const unsubscribe=controller.subscribe(v=>observed.push(v));
 const first=controller.begin(move(4));controller.setEnabled(false);assert.equal(readMuted(),true);assert.equal(controller.confirm(first,1,'correct'),false);
 const second=controller.begin(move(5));controller.setEnabled(true);assert.equal(controller.confirm(second,1,'wrong'),false);
 assert.equal(controller.begin(move(4)),null);assert.equal(controller.begin(move(5)),null);
 setVisible(false);const hidden=controller.begin(move(6));setVisible(true);assert.equal(controller.confirm(hidden,1,'correct'),false);
 const fresh=controller.begin(move(7));assert.equal(controller.confirm(fresh,1,'correct'),true);
 const beforeHide=controller.begin(move(8));setVisible(false);assert.equal(controller.confirm(beforeHide,1,'wrong'),false);setVisible(true);
 assert.equal(controller.begin(move(8)),null);assert.deepEqual(writes,[true,false]);assert.deepEqual(observed,[false,true]);assert.deepEqual(calls,['arm','stop','arm','correct','arm']);unsubscribe();
});
test('Factory emits one distinct sound only for an accepted server calculation, not restore/preview/retry',()=>{
 for(const outcome of ['order_completed','factory_completed','remedial_solved'])assert.equal(feedbackTone('paper-factory','answer',outcome),'correct');
 for(const outcome of ['remedial_required','remedial_retry'])assert.equal(feedbackTone('paper-factory','answer',outcome),'wrong');
 assert.equal(feedbackTone('paper-factory','read','factory_completed'),null);assert.equal(feedbackTone('paper-factory','answer',null),null);
 const {controller,calls}=fixture();const operation=move(90,{mechanic:'paper-factory',previousCount:3});
 assert.equal(controller.begin({...operation,server:false}),null);const lost=controller.begin(operation);controller.cancel(lost);
 const retry=controller.begin(operation);assert.equal(controller.confirm(retry,4,'order_completed'),true);assert.equal(controller.begin(operation),null);
 assert.deepEqual(calls,['arm','arm','correct']);
});
test('stored muted preference and denied storage/autoplay gracefully preserve text-only feedback',()=>{
 const {controller,calls}=fixture({muted:true});assert.equal(controller.enabled(),false);const ticket=controller.begin(move(9));assert.equal(controller.confirm(ticket,1,'correct'),false);assert.deepEqual(calls,[]);
 const fail=createStudioFeedbackController({readMuted(){throw Error('denied');},writeMuted(){throw Error('denied');},visible:()=>true,port:{arm(){throw Error('autoplay');},play(){throw Error('blocked');},stop(){throw Error('closed');}}});
 assert.equal(fail.enabled(),true);assert.equal(fail.confirm(fail.begin(move(10)),1,'wrong'),false);fail.setEnabled(false);assert.equal(fail.enabled(),false);
});
test('WebAudio port opens lazily, never plays while suspended, different original quiet non-musical tones, reduced intensity, no deferred retries',()=>{
 let created=0,reduced=false,contextState='suspended',events=[];
 const fake={
  get state(){return contextState;},currentTime:1,destination:{},
  resume(){events.push('resume');return Promise.resolve();},
  createOscillator(){const osc={type:'',frequency:{setValueAtTime:n=>events.push(['frequency',n]),linearRampToValueAtTime:n=>events.push(['ramp',n])},connect(){},disconnect(){},start(){events.push(['start',osc.type]);},stop(){events.push('stop');}};return osc;},
  createGain(){return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime:n=>events.push(['gain',n]),exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};}
 };
 const port=createStudioAudioPort(()=>{created++;return fake;},()=>reduced);
 assert.equal(port.play('correct'),false);assert.equal(created,0);
 port.arm();assert.equal(created,1);assert.deepEqual(events,['resume']);assert.equal(port.play('correct'),false);
 contextState='running';assert.equal(port.play('correct'),true);assert.ok(events.some(e=>Array.isArray(e)&&e[0]==='start'&&e[1]==='sine'));assert.ok(events.some(e=>Array.isArray(e)&&e[0]==='frequency'&&e[1]===660));
 reduced=true;assert.equal(port.play('wrong'),true);assert.ok(events.some(e=>Array.isArray(e)&&e[0]==='start'&&e[1]==='triangle'));assert.ok(events.some(e=>Array.isArray(e)&&e[0]==='frequency'&&e[1]===245));
 const gains=events.filter(e=>Array.isArray(e)&&e[0]==='gain').map(e=>e[1]);assert(gains[0]<=.05&&gains[1]<gains[0]);port.stop();assert.equal(created,1);
});

test('proof bridge plays only a newly accepted authored prove move; no hint, finish, rejected count or duplicate sound',()=>{
 const {controller,calls}=fixture(),proof=move(101,{mechanic:'proof-bridge',command:'prove',previousCount:4});
 assert.equal(controller.begin({...proof,command:'hint'}),null);
 assert.equal(controller.begin({...proof,command:'finish'}),null);
 assert.equal(controller.begin({...proof,server:false}),null);
 const lost=controller.begin(proof);assert(lost);controller.cancel(lost);assert.equal(controller.confirm(lost,5,'wrong'),false);
 const wrongCount=controller.begin(proof);assert.equal(controller.confirm(wrongCount,6,'correct'),false);
 const retry=controller.begin(proof);assert.equal(controller.confirm(retry,5,'correct'),true);
 assert.equal(controller.begin(proof),null);
 const next=controller.begin(move(102,{mechanic:'proof-bridge',command:'prove',previousCount:5}));
 assert.equal(controller.confirm(next,6,'wrong'),true);
 assert.deepEqual(calls,['arm','arm','arm','correct','arm','wrong']);
});
