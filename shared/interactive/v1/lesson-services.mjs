// Reusable lesson mechanics; content, scoring policy and renderer belong to the material.
const clone=value=>JSON.parse(JSON.stringify(value));
export function createLessonResultDelivery({key, savedKey, api, getItem, setItem, isOnline=()=>navigator.onLine, enabled=()=>true}) {
  const read=(k,fallback)=>{try{return JSON.parse(getItem(k)||'null')??fallback;}catch{return fallback;}};
  const pending=()=>{const value=read(key,[]);return Array.isArray(value)?value:[];};
  const saved=()=>{const value=read(savedKey,{});return value&&typeof value==='object'&&!Array.isArray(value)?value:{};};
  const persist=(k,value)=>setItem(k,JSON.stringify(value));
  let flight=null;
  function flush(){
    if(!enabled()||!isOnline())return Promise.resolve();
    if(flight)return flight;
    flight=(async()=>{
      for(const payload of pending()){
        if(!enabled()||!isOnline())break;
        if(!payload||typeof payload.eventId!=='string'||!payload.eventId)continue;
        try{
          if(!Object.hasOwn(saved(),payload.eventId)){
            const receipt=await api.submitResult(payload);
            if(!receipt?.ok)throw Error('Result not confirmed');
            persist(savedKey,{...saved(),[payload.eventId]:true});
          }
          persist(key,pending().filter(x=>x?.eventId!==payload.eventId));
        }catch{/* Keep the original payload for retry with the same eventId. */}
      }
    })().finally(()=>{flight=null;});
    return flight;
  }
  function enqueue(payload){
    if(!enabled()||!payload||typeof payload.eventId!=='string'||!payload.eventId)return false;
    const queue=pending();
    if(Object.hasOwn(saved(),payload.eventId)||queue.some(x=>x?.eventId===payload.eventId))return false;
    persist(key,[...queue,clone(payload)]);return true;
  }
  return {enqueue,flush,pending};
}

// Compatibility with submitTest: preserve the historical event and scoring fields.
// A material supplies its own metadata and the statistics of the current participant.
export function buildLessonResult({role,person,playerKey,state,material,now=Date.now}){
  const st=state?.stats?.[playerKey];
  if(role!=='student'||!person||!playerKey||!st||!(st.attempts>0))return null;
  const round=state.roundId||state.sessionId;if(!round)return null;
  const max=st.answered??st.completed,score=st.first,finish=state.finishedAt||now(),start=state.startedAt||finish;
  const dur=Math.max(1,Math.round((finish-start)/1000)),percent=max?Math.round(score/max*100):0;
  return {action:'submitTest',...material,eventId:round+'-'+playerKey,studentCode:person.code,studentId:person.studentId||person.code,
    studentName:person.name||state.players?.[playerKey]?.name||'',testDate:new Date(finish).toLocaleDateString('sv-SE'),
    correctCount:score,totalCount:max,score,maxScore:max,percent,scorePercent:percent,startedAt:new Date(start).toISOString(),
    finishedAt:new Date(finish).toISOString(),durationSec:dur,durationSeconds:dur,answeredCount:max,attemptCount:st.attempts,
    studentMode:state.limit,mode:state.limit===2?'two':'one',schemaVersion:1,roomCode:'currentSession'};
}
export function completedLessonRounds(state){
  const rounds=Object.values(state.roundResults||{});
  if(state.status==='finished'&&!state.roundResults?.[state.roundId||state.sessionId])rounds.push(state);
  return rounds;
}
export function finishLessonRound(state,phase,now=Date.now){
  if(phase!=='playing')return false;
  state.status='finished';state.gamePhase='finished';state.finishedAt=now();
  const id=state.roundId||state.sessionId;state.roundId=id;state.roundResults||={};
  state.roundResults[id]={sessionId:state.sessionId,roundId:id,stats:clone(state.stats||{}),players:clone(state.players||{}),startedAt:state.startedAt,finishedAt:state.finishedAt,limit:state.limit};
  return true;
}
export function parseLegacyStudent(data){
  const d=data?.student||data?.data||data,id=d?.studentId||d?.id||d?.studentID||d?.student_id,name=d?.studentName||d?.name||d?.fullName||d?.student_name;
  if(data?.ok!==false&&id&&name)return {name:String(name),studentId:String(id)};
  const message=String(data?.error||data?.message||'');
  throw Object.assign(Error(message||'not confirmed'),{terminal:/не найден|неактив|не действ|not found|inactive|invalid code|unknown student/i.test(message)});
}
export function activeLessonMembers(members,session){
  const active={};for(const [key,m] of Object.entries(members||{})){if(m?.sessionId!==session||m.online!==true)continue;active[m.playerKey||key]=true;}return active;
}
export function createLegacyLessonConnection({load,config,appName,root,enabled=()=>true}){
  let promise=null;
  return {connect(){
    if(!enabled())return Promise.reject(Error('Legacy Firebase disabled in TAS'));
    if(!promise)promise=(async()=>{const [app,sdk]=await load();const database=sdk.getDatabase(app.initializeApp(config,appName));
      return {sdk,database,ref:(path='')=>sdk.ref(database,root+(path?'/'+path:''))};
    })().catch(error=>{promise=null;throw error;});
    return promise;
  }};
}
export async function mutateLegacyLesson({role,session,playerKey,state,normalize,transaction,change,onError=()=>{}}){
  if(!role||!session)return false;
  const initial=state?clone(state):null;let firstCall=true;
  try{
    const tx=await transaction(raw=>{
      const seed=firstCall&&raw==null&&initial?clone(initial):raw;firstCall=false;
      const st=normalize(seed);if(!st||st.sessionId!==session||(role==='student'&&!st.players[playerKey]))return;
      if(!change(st))return;st.revision=(Number(st.revision)||0)+1;return st;
    },{applyLocally:false});
    return tx.committed;
  }catch{onError();return false;}
}
// All callbacks are scoped to one owned subscription generation. UI callbacks
// still decide what to render; the common layer owns transport/presence mechanics.
export function subscribeLegacyLesson({sdk,database,ref,session,playerKey,memberKey,isCurrent,onState,onMembers,onConnection,onError,onDisconnectHandle}){
  const current=()=>isCurrent();
  const state=sdk.onValue(ref('state'),snapshot=>{if(current())onState(snapshot.val());},()=>{if(current())onError();});
  const members=sdk.onValue(ref('members'),snapshot=>{if(current())onMembers(activeLessonMembers(snapshot.val(),session));});
  const connection=sdk.onValue(sdk.ref(database,'.info/connected'),snapshot=>{
    if(!current())return;const connected=snapshot.val()===true;
    if(!onConnection(connected)||!connected)return;
    const node=ref('members/'+memberKey),disconnect=sdk.onDisconnect(node);onDisconnectHandle(disconnect);
    disconnect.remove().then(()=>{if(current())return sdk.set(node,{sessionId:session,playerKey,online:true});}).catch(()=>{});
  });
  return {state,members,connection};
}

export function lessonPlayerKey(code){let h=2166136261;for(const ch of String(code)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return 'p_'+(h>>>0).toString(36);}
// Preserve the original currentSession wire protocol and cold-cache CAS.
export async function claimLegacySeat({sdk,ref,normalize,key,person,saved,now=Date.now}){
  const snap=await sdk.get(ref('state'));if(!snap.exists())throw Error('Учитель ещё не открыл игру.');
  const initial=normalize(clone(snap.val())),expected=initial?.sessionId;
  if(!expected)throw Error('Не удалось прочитать занятие. Учителю нужно открыть новую игру.');
  const ms=await sdk.get(ref('members')),active=activeLessonMembers(ms.val(),expected),at=now();
  let firstCall=true;
  const tx=await sdk.runTransaction(ref('state'),raw=>{
    const seed=firstCall&&raw==null?clone(initial):raw;firstCall=false;
    const st=normalize(seed);if(!st||st.sessionId!==expected)return;
    if(st.players[key]){const p=st.players[key];p.joinedAt=at;if(saved){p.name=person.name;p.verified=true;}st.revision=(Number(st.revision)||0)+1;return st;}
    if(st.status!=='lobby')return;
    for(const [k,p] of Object.entries(st.players)){if(!active[k]&&at-Number(p.joinedAt||0)>20000)delete st.players[k];}
    const limit=Number(st.limit)===2?2:1,taken=new Set(Object.values(st.players).map(p=>Number(p.slot)));
    const slot=Array.from({length:limit},(_,i)=>i+1).find(i=>!taken.has(i));if(!slot)return;
    st.players[key]={slot,name:person.name||'Ученик '+slot,verified:!!saved,joinedAt:at};st.revision=(Number(st.revision)||0)+1;return st;
  },{applyLocally:false});
  let st=normalize(tx.snapshot.val());
  if(!tx.committed||!st?.players[key]){
    const latest=await sdk.get(ref('state'));st=normalize(latest.val());
    if(!st)throw Error('Учитель ещё не открыл игру.');if(st.sessionId!==expected)throw Error('Учитель открыл новое занятие. Нажмите «Подключиться» ещё раз.');
    if(!st.players[key]){if(st.status!=='lobby')throw Error('Игра уже началась. Попросите учителя начать новую игру.');if(Object.keys(st.players).length>=Number(st.limit))throw Error('Все места заняты. Учитель может освободить место в лобби.');throw Error('Не удалось занять место. Нажмите «Подключиться» ещё раз.');}
  }
  if(!st||st.sessionId!==expected||!st.players[key])throw Error('Занятие изменилось. Подключитесь снова.');
  return st;
}
export async function verifyStudentWithRetry({isCurrent,request,onAttempt,onVerified,onTerminal,onRetry,delay=()=>new Promise(r=>setTimeout(r,1200))}){
  let attempt=0;
  while(isCurrent()){
    onAttempt(++attempt);
    try{const person=await request();if(!isCurrent())return;await onVerified(person);return;}
    catch(error){if(!isCurrent())return;if(error.terminal){onTerminal();return;}onRetry();await delay();}
  }
}
