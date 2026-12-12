import test from 'node:test';
import assert from 'node:assert/strict';
import {validateColdReplay,requireCheckpointRoute,checkpointRef,checkpointWorkflow} from './scale07-checkpoint-tail-contract.mjs';

const expected={workspace:'private-workspace',board:'board-transfer',base:1,cutoverHead:2,head:3,revision:'g2-revision'};
function observed(){
  const {workspace,board,revision}=expected;
  return {origin:'http://127.0.0.1:18082',after:0,
    join:{target:'Join',workspace,board,role:'editor',routeOwner:'b',routeGeneration:2,routeRevision:revision},
    reply:{ok:true,checkpoint:{workspace,board,kind:'checkpoint',seq:1},frames:[{workspace,board,seq:2},{workspace,board,seq:3}],
      head:3,next:3,more:false}};
}
test('durable B/g2 returns a nonempty checkpoint plus exact pre/post-cutover tail from zero',()=>{
  assert.deepEqual(validateColdReplay(observed(),expected),{after:0,base:1,tail:[2,3],head:3,owner:'b',generation:2});
});
const negative=[
  ['wrong listener',x=>{x.origin='http://127.0.0.1:18081';},'JOIN_MISMATCH'],
  ['unrelated preview lane',x=>{x.join.target='JoinPreview';},'JOIN_MISMATCH'],
  ['stale owner',x=>{x.join.routeOwner='a';},'JOIN_MISMATCH'],
  ['stale generation',x=>{x.join.routeGeneration=1;},'JOIN_MISMATCH'],
  ['stale revision',x=>{x.join.routeRevision='g1-revision';},'JOIN_MISMATCH'],
  ['foreign join',x=>{x.join.board='board-neighbour';},'JOIN_MISMATCH'],
  ['warm cursor',x=>{x.after=2;},'CURSOR_MISMATCH'],
  ['partial page',x=>{x.reply.more=true;},'CURSOR_MISMATCH'],
  ['wrong final head',x=>{x.reply.head=4;},'CURSOR_MISMATCH'],
  ['missing checkpoint despite full history',x=>{x.reply.checkpoint=null;x.reply.frames.unshift({workspace:expected.workspace,board:expected.board,seq:1});},'CHECKPOINT_MISSING'],
  ['wrong checkpoint base',x=>{x.reply.checkpoint.seq=2;},'CHECKPOINT_MISSING'],
  ['foreign checkpoint',x=>{x.reply.checkpoint.workspace='other';},'CHECKPOINT_MISSING'],
  ['missing tail',x=>{x.reply.frames.pop();},'TAIL_MISSING'],
  ['duplicate tail',x=>{x.reply.frames[1].seq=2;},'TAIL_MISSING'],
  ['out-of-order tail',x=>{x.reply.frames.reverse();},'TAIL_MISSING'],
  ['foreign tail',x=>{x.reply.frames[1].board='board-neighbour';},'TAIL_MISSING'],
  ['checkpoint masquerades as tail',x=>{x.reply.frames[0].kind='checkpoint';},'TAIL_MISSING'],
];
for(const [title,alter,code] of negative)test('rejects '+title,()=>{
  const x=observed();alter(x);assert.throws(()=>validateColdReplay(x,expected),new RegExp('^Error: FRESH_REPLAY_'+code+'$'));
});

const repo='Arthur200014/testing-hosting',source='a'.repeat(40),trigger='b'.repeat(40);
function route(){
  return [{SCALE07_CHECKPOINT_TAIL:'1',SCALE07_HANDOFF_SHA:source,GITHUB_SHA:trigger,
    GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_REPOSITORY:repo,GITHUB_RUN_ATTEMPT:'1',
    GITHUB_EVENT_NAME:'push',GITHUB_REF:checkpointRef,GITHUB_WORKFLOW_REF:repo+'/'+checkpointWorkflow+'@'+checkpointRef},
    {repository:{full_name:repo,fork:false},ref:checkpointRef,created:false,deleted:false,forced:false,before:source,after:trigger,head_commit:{id:trigger}}];
}
test('isolated one-shot push only',()=>assert.doesNotThrow(()=>requireCheckpointRoute(...route())));
for(const [title,alter] of [
  ['old route',e=>{e.GITHUB_REF='refs/heads/ci/scale07-native-functional-once-20261211';}],
  ['workflow re-run',e=>{e.GITHUB_RUN_ATTEMPT='2';}],
  ['pull request',e=>{e.GITHUB_EVENT_NAME='pull_request';}],
  ['unrelated workflow',e=>{e.GITHUB_WORKFLOW_REF=repo+'/.github/workflows/wrong.yml@'+checkpointRef;}],
  ['missing opt-in',e=>{delete e.SCALE07_CHECKPOINT_TAIL;}],
  ['self-hosted runner',e=>{e.RUNNER_ENVIRONMENT='self-hosted';}],
  ['fork',(_,p)=>{p.repository.fork=true;}],['initial branch creation',(_,p)=>{p.created=true;}],
  ['deleted branch',(_,p)=>{p.deleted=true;}],['forced update',(_,p)=>{p.forced=true;}],
  ['unexpected source',(_,p)=>{p.before='c'.repeat(40);}],['unexpected trigger',(_,p)=>{p.after=source;}],
  ['unrelated payload ref',(_,p)=>{p.ref='refs/heads/main';}],
  ['unrelated push head',(_,p)=>{p.head_commit.id=source;}],
])test('one-shot fails closed: '+title,()=>{
  const [e,p]=route();alter(e,p);assert.throws(()=>requireCheckpointRoute(e,p),/CHECKPOINT_(RUNNER|PUSH)_SCOPE_INVALID/);
});
