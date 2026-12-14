// Observation only: one bounded row per round, no payloads, actor IDs, retries or timers.
export const ROUND_HISTORY_LIMIT=24;
export function connectionPopulation(online,connectedBefore){
  return online?'renew':connectedBefore?'reconnectSetup':'initialJoin';
}
export function createDrawTrace(now){
  const history=[];
  let started=null,stopped=null,round=null,omittedRounds=0;
  const delta=(to,from)=>Math.max(0,Math.round(to-from));
  function startDraw(at=now()){started=at;}
  function startRound(number,at=now()){
    round={number,at,barrierAt:null,latestAt:-Infinity,latest:null,longestRenew:null,finished:0};
  }
  function startRoom(index,kind,step){
    if(!round)return null;
    const owner=round,start=now();let since=start,label=step,longest=null,renew=null,ended=false;
    function next(name,at=now()){
      const ms=delta(at,since);
      if(!longest||ms>longest.ms)longest={step:label,ms};
      since=at;label=name;
    }
    function finish(ok){
      if(ended)return;
      ended=true;const at=now();next(null,at);owner.finished++;
      const rec={room:index,kind,ok,finishedAtMs:delta(at,owner.at),workMs:delta(at,start),longestStep:longest,longestRenew:renew};
      if(at>owner.latestAt){owner.latestAt=at;owner.latest=rec;}
    }
    function startRenew(){
      const began=now();let current='identity',last=began,ended=false;
      const stages={identity:null,permit:null,openTransport:null};
      function shift(name,at=now()){
        if(ended)return;
        if(current)stages[current]=delta(at,last);current=name;last=at;
      }
      return {step:shift,finish(ok){if(ended)return;const at=now();shift(null,at);ended=true;
        const rec={room:index,ok,elapsedMs:delta(at,began),...stages};
        if(!renew||rec.elapsedMs>renew.elapsedMs)renew=rec;
        if(!owner.longestRenew||rec.elapsedMs>owner.longestRenew.elapsedMs)owner.longestRenew=rec;
      }};
    }
    return {step:next,finish,startRenew};
  }
  function endBarrier(at=now()){if(round)round.barrierAt=at;}
  function endRound(at=now()){
    if(!round)return;
    const {at:begin,number,barrierAt,finished,latest,longestRenew}=round;
    if(history.length===ROUND_HISTORY_LIMIT){history.shift();omittedRounds++;}
    history.push({round:number,elapsedMs:delta(at,begin),barrierMs:barrierAt===null?null:delta(barrierAt,begin),
      afterBarrierMs:barrierAt===null?null:delta(at,barrierAt),finishedRooms:finished,latestFinisher:latest,longestRenew});
    round=null;
  }
  function stopDraw(at=now()){if(started===null||stopped!==null)return;endRound(at);stopped=at;}
  function snapshot(){return {drawElapsedMs:started===null||stopped===null?null:delta(stopped,started),
    limit:ROUND_HISTORY_LIMIT,omittedRounds,rounds:history.slice()};}
  return {startDraw,startRound,startRoom,endBarrier,endRound,stopDraw,snapshot};
}
