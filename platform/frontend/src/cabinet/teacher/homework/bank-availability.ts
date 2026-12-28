import {bankIdLimit,validPracticeBankId,invalid,integer} from '../../shared/practice/practice-transport';
import type {Bank,BankAvailability,PracticeQuery,PracticeTransport,Track} from '../../shared/practice/practice-api';
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:(()=>{throw invalid();})();
const string=(x:unknown,max=300):string=>typeof x==='string'&&x.trim()&&x.length<=max?x:(()=>{throw invalid();})();
const array=<T>(x:unknown,max:number,read:(v:unknown)=>T):T[]=>Array.isArray(x)&&x.length<=max?x.map(read):(()=>{throw invalid();})();
const track=(x:unknown):Track=>{const o=obj(x);return {exam:string(o.exam,120),subject:string(o.subject,160)};};
const bank=(x:unknown):Bank=>{const o=obj(x);return {id:string(o.id,160),title:string(o.title)};};
export function parseBankAvailability(x:unknown):BankAvailability{
 const o=obj(x),total=integer(o.total,0,10_000_000),selectedTotal=integer(o.selectedTotal,0,total);
 const banks=array(o.banks,300,v=>{const r=obj(v);if(!validPracticeBankId(r.id))throw invalid();return {id:r.id,title:string(r.title),groupId:string(r.groupId,100),count:integer(r.count,1,total)};});
 const groups=array(o.groups,300,v=>{const r=obj(v);return {...bank(v),count:integer(r.count,1,total),bankIds:array(r.bankIds,300,id=>{if(!validPracticeBankId(id))throw invalid();return id;})};});
 const seen=new Set<string>(),byId=new Map(banks.map(b=>[b.id,b]));
 if(byId.size!==banks.length||new Set(groups.map(g=>g.id)).size!==groups.length)throw invalid();
 for(const g of groups){let sum=0;if(!g.bankIds.length)throw invalid();for(const id of g.bankIds){const b=byId.get(id);if(!b||b.groupId!==g.id||seen.has(id)||b.count>g.count)throw invalid();seen.add(id);sum+=b.count;}if(g.count>sum)throw invalid();}
 if(seen.size!==banks.length)throw invalid();
 const relatedSource=o.relatedSource==null?null:(()=>{const r=obj(o.relatedSource);return {exam:string(r.exam,120),title:string(r.title),count:integer(r.count,0,total)};})();
 return {...track(o),total,selectedTotal,banks,groups,relatedSource};
}
/** Only the constructor needs this additional read. Keep it out of the
 * eager teacher entry without changing the existing authenticated transport. */
export function createPracticeBankAvailability(transport:PracticeTransport){
 return async(q:PracticeQuery&Track,signal:AbortSignal)=>{
  const p=new URLSearchParams();
  for(const key of ['exam','subject','number','topic','subtopic','bankId','difficulty','search','includeRelatedProfile'] as const){const value=q[key];if(value!==undefined)p.set(key,String(value));}
  const ids=q.bankIds??[];if(ids.length>bankIdLimit||ids.some(v=>!validPracticeBankId(v)))throw invalid();
  for(const id of new Set(ids.map(v=>v.trim()).sort()))p.append('bankIds',id);
  return parseBankAvailability(await transport.request('practice/bank-availability?'+p.toString(),{signal}));
 };
}
