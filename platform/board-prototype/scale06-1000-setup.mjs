// Scheduling for the disposable 1000 profile only. No permit, socket, or draw work here.
import assert from 'node:assert/strict';

// One FIFO for every student (including browser callbacks and renewals). No catch-up
// burst on a late wake and no retry of a rejected exchange. Never log identities.
export function createStudentLane({stamp,wait,phase}){
  let tail=Promise.resolve(),last=-Infinity,pending=0,closed=false,failure=null;
  const phases=new Map();
  function check(signal){
    signal?.throwIfAborted();
    if(failure)throw failure;
    if(closed)throw Error('Student admission closed');
  }
  function enqueue(invoke,signal){
    const key=phase(),queued=stamp();
    if(!phases.has(key))phases.set(key,{queued:0,peakWaiting:0,dispatched:0,succeeded:0,failed:0,cancelled:0,maxQueueMs:0,maxRequestMs:0});
    const row=phases.get(key);
    row.queued++;row.peakWaiting=Math.max(row.peakWaiting,++pending);
    const next=tail.then(async()=>{
      try{
        check(signal);
        for(let left; (left=800-(stamp()-last))>0;){
          await wait(Math.ceil(left));check(signal);
        }
      }catch(error){row.cancelled++;throw error;}
      finally{pending--;}
      const started=stamp();row.dispatched++;row.maxQueueMs=Math.max(row.maxQueueMs,Math.round(started-queued));
      try{
        // invoke synchronously starts fetch. Anchor the NEXT gap after that
        // dispatch, not before request construction. Still await the body.
        const request=invoke();last=stamp();
        const value=await request;row.succeeded++;return value;
      }catch(error){row.failed++;failure=error;throw error;}
      finally{row.maxRequestMs=Math.max(row.maxRequestMs,Math.round(stamp()-started));}
    });
    tail=next.catch(()=>{});return next;
  }
  async function close(){closed=true;await tail;}
  function verify(){
    assert.ok(closed&&pending===0&&!failure,'Student login failure or incomplete drain');
    for(const row of phases.values()){
      assert.equal(row.queued,row.dispatched);assert.equal(row.dispatched,row.succeeded);
      assert.equal(row.failed+row.cancelled,0);
    }
  }
  return {enqueue,close,verify,snapshot:()=>Object.fromEntries(phases)};
}

export async function prepareScale1000({rooms,participants,login,checkRoom,denied,joinRoom,verifyJoined,phase}){
  const pupils=rooms.map(r=>r.members.filter(p=>p.role==='student'));
  const subjects=new Set();
  function register(p){
    assert.ok(typeof p.subject==='string'&&p.subject&&!subjects.has(p.subject),'Missing or duplicate authenticated identity');
    subjects.add(p.subject);
  }
  async function admit(p,signal){await login(p,signal);register(p);}
  assert.equal(rooms.length,250);assert.equal(participants.length,1000);
  assert.equal(new Set(rooms.flatMap(r=>r.members)).size,1000);
  for(const p of participants)if(p.role==='teacher')register(p);
  assert.equal(subjects.size,2);

  // The full roster, both workspaces and all lessons already exist. Authenticate
  // the same first pupil before the same two denials in every room, in room order.
  await phase('same-workspace and cross-workspace permit isolation',async()=>{
    for(const [i,r] of rooms.entries()){await admit(pupils[i][0]);await checkRoom(r);}
    assert.equal(denied(),500);
  });
  await phase('authenticate remaining pupils except final seat in each room',async()=>{
    for(const members of pupils)for(const p of members.slice(1,-1))await admit(p);
  });
  await phase('join 992 real protocol clients and 8 Chromium editors',async()=>{
    // Overlap one serialized opener with the existing paced FIFO, never two
    // opening rooms. Only the finite 250 ready-room references can queue.
    const stop=new AbortController();
    let opening=Promise.resolve();
    try{
      for(const [i,r] of rooms.entries()){
        stop.signal.throwIfAborted();
        await admit(pupils[i].at(-1),stop.signal);
        opening=opening.then(async()=>{if(!stop.signal.aborted)await joinRoom(r);})
          .catch(error=>stop.abort(error));
      }
    }catch(error){stop.abort(error);}
    await opening;stop.signal.throwIfAborted();
    assert.equal(subjects.size,1000);
    assert.ok(participants.every(p=>subjects.has(p.subject)));
    assert.equal(new Set(participants.map(p=>p.subject)).size,1000);
    verifyJoined();
  });
}
