// One local, best-effort audio feedback engine for native Studio games.
// The caller must arm it synchronously from a real user command and confirm
// only after the existing authenticated checker and state validators succeed.
// No effects in render/read/reconnect paths, no media downloads, music or scores.
export type FeedbackTone='correct'|'wrong';
export type FeedbackMechanic='maze'|'detective'|'safe-quest'|'paper-factory'|'proof-bridge'|'math-sort';
export type FeedbackMove={mechanic:FeedbackMechanic;blockId:string;operationId:string;command:string;previousCount:number;server:boolean};
type FeedbackPort={arm:()=>void;play:(tone:FeedbackTone)=>boolean;stop:()=>void};
type FeedbackEnvironment={readMuted:()=>boolean;writeMuted:(muted:boolean)=>void;visible:()=>boolean;port:FeedbackPort};
type FeedbackTicket=Readonly<{key:string;move:Readonly<FeedbackMove>;epoch:number;audible:boolean}>;

const operationId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const graded=(mechanic:FeedbackMechanic,command:string)=>mechanic==='maze'?command==='answer':mechanic==='detective'?['find','classify','repair'].includes(command):mechanic==='proof-bridge'?command==='prove':mechanic==='math-sort'?(command==='place'||command==='correct'):mechanic==='safe-quest'&&(command==='answer'||command==='open')||mechanic==='paper-factory'&&command==='answer';
export function feedbackTone(mechanic:FeedbackMechanic,command:string,result:unknown):FeedbackTone|null{
 if(!graded(mechanic,command))return null;
 if(mechanic==='maze'||mechanic==='detective'||mechanic==='proof-bridge'||mechanic==='math-sort')return result==='correct'||result==='wrong'?result:null;
 if(mechanic==='paper-factory')return result==='order_completed'||result==='factory_completed'||result==='remedial_solved'?'correct':result==='remedial_required'||result==='remedial_retry'?'wrong':null;
 if(command==='open')return result==='opened'?'correct':result==='wrong_code'?'wrong':null;
 return result==='clue_earned'||result==='remedial_solved'?'correct':result==='remedial_required'||result==='remedial_retry'?'wrong':null;
}
export function createStudioFeedbackController(env:FeedbackEnvironment){
 let muted=false,epoch=0;
 try{muted=env.readMuted()===true;}catch{}
 const listeners=new Set<(enabled:boolean)=>void>(),pending=new Map<string,FeedbackTicket>(),consumed=new Set<string>();
 const visible=()=>{try{return env.visible();}catch{return false;}};
 const setEnabled=(enabled:boolean)=>{
  if(muted===!enabled)return;
  muted=!enabled;epoch++;
  try{env.writeMuted(muted);}catch{}
  if(muted)try{env.port.stop();}catch{}
  for(const listener of listeners)try{listener(enabled);}catch{}
 };
 return {
  enabled:()=>!muted,
  setEnabled,
  subscribe(listener:(enabled:boolean)=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
  begin(move:FeedbackMove):FeedbackTicket|null{
   // Only server-backed graded user commands can arm audio. Private teacher
   // preview, hint, continue, hydration and arbitrary local guesses stay silent.
   if(move.server!==true||!graded(move.mechanic,move.command)||!move.blockId||move.blockId.length>64||!operationId.test(move.operationId)||!Number.isSafeInteger(move.previousCount)||move.previousCount<0||move.previousCount>=10000)return null;
   const key=move.mechanic+':'+move.blockId+':'+move.operationId.toLowerCase();
   if(consumed.has(key)||pending.has(key)||pending.size>=32)return null;
   const ticket:FeedbackTicket=Object.freeze({key,move:Object.freeze({...move}),epoch,audible:!muted&&visible()});
   pending.set(key,ticket);
   if(ticket.audible)try{env.port.arm();}catch{}
   return ticket;
  },
  confirm(ticket:FeedbackTicket|null,acceptedCount:number,result:unknown):boolean{
   if(!ticket||pending.get(ticket.key)!==ticket)return false;
   pending.delete(ticket.key);
   if(acceptedCount!==ticket.move.previousCount+1)return false;
   // A validated accepted receipt is consumed even when muted, off-screen or
   // audio is blocked by autoplay; unmuting never replays old feedback.
   consumed.add(ticket.key);
   while(consumed.size>2048)consumed.delete(consumed.values().next().value!);
   const tone=feedbackTone(ticket.move.mechanic,ticket.move.command,result);
   if(!tone||!ticket.audible||ticket.epoch!==epoch||muted||!visible())return false;
   try{return env.port.play(tone);}catch{return false;}
  },
  cancel(ticket:FeedbackTicket|null){if(ticket&&pending.get(ticket.key)===ticket)pending.delete(ticket.key);}
 };
}

type ContextFactory=()=>AudioContext|null;
/** Only this port touches WebAudio. Two quiet, non-musical single-tone chirps:
 * higher upward sine for accepted, lower falling triangle for incorrect. */
export function createStudioAudioPort(createContext:ContextFactory,reduced:()=>boolean):FeedbackPort{
 let context:AudioContext|null=null,voice:{osc:OscillatorNode;gain:GainNode}|null=null;
 function stop(){
  const current=voice;voice=null;
  if(!current)return;
  try{current.gain.gain.value=0;current.osc.stop();}catch{}
  try{current.osc.disconnect();current.gain.disconnect();}catch{}
 }
 return {
  arm(){
   try{
    if(!context||context.state==='closed')context=createContext();
    if(context&&context.state==='suspended')void context.resume().catch(()=>{});
   }catch{}
  },
  play(tone){
   // Do not wait for resume asynchronously or schedule delayed feedback.
   // Browser autoplay blocks are best-effort; status text still works.
   if(!context||context.state!=='running')return false;
   stop();
   try{
    const osc=context.createOscillator(),gain=context.createGain(),now=context.currentTime;
    const correct=tone==='correct',length=correct ? .105 : .145,volume=(reduced() ? .024 : .042)*(correct ? 1 : .8);
    osc.type=correct?'sine':'triangle';
    osc.frequency.setValueAtTime(correct?660:245,now);
    osc.frequency.linearRampToValueAtTime(correct?880:165,now+length);
    gain.gain.setValueAtTime(.0001,now);gain.gain.linearRampToValueAtTime(volume,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+length);
    osc.connect(gain);gain.connect(context.destination);voice={osc,gain};
    osc.onended=()=>{try{osc.disconnect();gain.disconnect();}catch{}if(voice?.osc===osc)voice=null;};
    osc.start(now);osc.stop(now+length+.01);return true;
   }catch{stop();return false;}
  },
  stop
 };
}
const storageKey='tas.studio.feedback.muted.v1';
const port=createStudioAudioPort(()=>{
 if(typeof window==='undefined')return null;
 const ctor=window.AudioContext??(window as Window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
 return ctor?new ctor():null;
},()=>typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
export const studioFeedback=createStudioFeedbackController({
 readMuted:()=>typeof window!=='undefined'&&window.localStorage.getItem(storageKey)==='1',
 writeMuted:muted=>{if(typeof window!=='undefined')window.localStorage.setItem(storageKey,muted?'1':'0');},
 visible:()=>typeof document!=='undefined'&&document.visibilityState==='visible',
 port
});
