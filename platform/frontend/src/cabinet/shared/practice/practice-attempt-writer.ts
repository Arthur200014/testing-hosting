import type {AttemptDetail,AttemptSave,PracticeApi} from './practice-api';
import type {OrderedTableRows} from './practice-ordered-table';

export type AnswerDraft={answer:string;rows?:OrderedTableRows;feedback:string|null};
export type AttemptWriterState={detail:AttemptDetail;draft:AnswerDraft|null;busy:'draft'|'action'|null;error:'retry'|'conflict'|null};
type Command={kind:'save';input:AttemptSave}|{kind:'finish';version:number};
export const attemptAnswerDraft=(detail:AttemptDetail,position:number):AnswerDraft=>{
 const entry=detail.answers.find(a=>a.position===position);
 const feedback=entry?.checked?entry.kind==='manual'?'Нужна ручная проверка — сравните с разбором.':entry.correct===true?'Верно!':entry.correct===false?detail.status==='completed'?'Неверно.':'Пока неверно. Можно попробовать ещё раз.':null:null;
 return {answer:entry?.answer??'',...(entry?.rows?{rows:entry.rows}:{}),feedback};
};
const payload=(draft:AnswerDraft)=>draft.rows?{rows:draft.rows}:{answer:draft.answer};
/** At most one authenticated write at a time; keep the latest edit while it runs.
 * Retrying a failed acknowledgement repeats the same CAS command, never silently overwrites another session. */
export function createAttemptWriter(api:Pick<PracticeApi,'saveAttempt'|'finishAttempt'|'attempt'>,initial:AttemptDetail){
 let state:AttemptWriterState={detail:initial,draft:null,busy:null,error:null},next:AnswerDraft|null=null,failed:Command|null=null;
 const listeners=new Set<()=>void>();
 function publish(patch:Partial<AttemptWriterState>){state={...state,...patch};listeners.forEach(f=>f());}
 async function execute(command:Command,mode:'draft'|'action'){
  if(state.busy)return;publish({busy:mode,error:null});
  try{
   const detail=command.kind==='save'?await api.saveAttempt(state.detail.id,command.input):await api.finishAttempt(state.detail.id,command.version);
   failed=null;publish({detail,busy:null,error:null,draft:next?state.draft:null});pump();
  }catch(e){failed=command;publish({busy:null,error:e&&typeof e==='object'&&'status'in e&&e.status===409?'conflict':'retry'});}
 }
 function pump(){if(state.busy||state.error||!next)return;const d=next;next=null;const index=state.detail.index;void execute({kind:'save',input:{version:state.detail.version,index,position:index,...payload(d)}},'draft');}
 function canAct(){return state.detail.status==='in_progress'&&!state.busy&&!state.error&&!next;}
 return {
  getSnapshot:()=>state,subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},
  edit(draft:AnswerDraft){if(state.detail.status!=='in_progress'||state.busy==='action'||state.error)return;next=draft;publish({draft});pump();},
  check(draft:AnswerDraft){if(!canAct())return;const index=state.detail.index;void execute({kind:'save',input:{version:state.detail.version,index,position:index,...payload(draft),check:true}},'action');},
  move(index:number){if(!canAct()&&state.detail.status!=='completed'||state.busy||state.error||index<0||index>=state.detail.tasks.length||index===state.detail.index)return;
   if(state.detail.status==='completed'){publish({detail:{...state.detail,index}});return;}
   void execute({kind:'save',input:{version:state.detail.version,index}},'action');},
  finish(){if(canAct())void execute({kind:'finish',version:state.detail.version},'action');},
  retry(){if(!state.busy&&failed&&state.error==='retry')void execute(failed,'action');},
  async reload(){if(state.busy)return;publish({busy:'action'});try{const detail=await api.attempt(state.detail.id,new AbortController().signal);next=null;failed=null;publish({detail,busy:null,error:null,draft:null});}catch{publish({busy:null,error:'conflict'});}},
  canLeave:()=>!state.busy&&!state.error&&!next,
 };
}
