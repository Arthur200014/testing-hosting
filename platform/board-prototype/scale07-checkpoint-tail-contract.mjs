// Test-only projections: keep no ciphertext, credentials, or raw scene in the report.
const need=(value,code)=>{if(!value)throw Error(code);};
const same=(a,b)=>a.workspace===b.workspace&&a.board===b.board;
export function validateColdReplay({origin,join,after,reply},expected){
  const {workspace,board,base,head,cutoverHead,revision}=expected;
  need(typeof workspace==='string'&&workspace.length>0&&typeof board==='string'&&board.length>0&&
    typeof revision==='string'&&revision.length>0&&base===1&&cutoverHead===2&&head===3,'FRESH_REPLAY_FIXTURE_INVALID');
  need(origin==='http://127.0.0.1:18082'&&join?.target==='Join'&&join.routeOwner==='b'&&
    join.routeGeneration===2&&join.routeRevision===revision&&join.role==='editor'&&same(join,{workspace,board}),'FRESH_REPLAY_JOIN_MISMATCH');
  need(after===0&&reply?.ok===true&&reply.head===head&&reply.next===head&&reply.more===false,'FRESH_REPLAY_CURSOR_MISMATCH');
  const checkpoint=reply.checkpoint,tail=reply.frames;
  need(checkpoint?.kind==='checkpoint'&&checkpoint.seq===base&&same(checkpoint,expected),'FRESH_REPLAY_CHECKPOINT_MISSING');
  need(Array.isArray(tail)&&tail.length===head-base&&tail.every((v,i)=>v&&v.kind==null&&v.seq===base+1+i&&same(v,expected)),'FRESH_REPLAY_TAIL_MISSING');
  return {after:0,base,tail:tail.map(f=>f.seq),head,owner:'b',generation:2};
}

export const checkpointRef='refs/heads/ci/scale07-checkpoint-tail-once-20261212';
export const checkpointWorkflow='.github/workflows/scale07-checkpoint-tail-once.yml';
const repo='Arthur200014/testing-hosting';
export function requireCheckpointRoute(env,event){
  const source=env.SCALE07_HANDOFF_SHA, trigger=env.GITHUB_SHA;
  need(env.SCALE07_CHECKPOINT_TAIL==='1'&&env.GITHUB_ACTIONS==='true'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&
    env.GITHUB_REPOSITORY===repo&&env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_REF===checkpointRef&&
    env.GITHUB_WORKFLOW_REF===repo+'/'+checkpointWorkflow+'@'+checkpointRef,'CHECKPOINT_RUNNER_SCOPE_INVALID');
  need(/^[a-f0-9]{40}$/.test(source??'')&&/^[a-f0-9]{40}$/.test(trigger??'')&&source!==trigger&&
    event?.repository?.full_name===repo&&event.repository.fork===false&&event.ref===checkpointRef&&
    event.created===false&&event.deleted===false&&event.forced===false&&event.before===source&&
    event.after===trigger&&event.head_commit?.id===trigger,'CHECKPOINT_PUSH_SCOPE_INVALID');
}
