/** Allowlisted, read-only view addresses; never encode drafts, auth or mutation intents. */
export const views=['home','overview','students','lessons','boards','homework','library','studio','practice','results','report','invoices','subscriptions','profile','workspaceAccess'] as const;
export type View=typeof views[number];
export const studentTabs=['attendance','tasks','results','feedback','classes','profile'] as const;
export const librarySections=['materials','recordings','interactives'] as const;
export type LibrarySection=typeof librarySections[number];
const classTabs=['summary','materials','program','homework','payment'] as const;
// Old schedule/information bookmarks still point to the same class and its unified overview.
export function canonicalClassTab(value:unknown):typeof classTabs[number]|undefined{
 if(value==='schedule'||value==='information')return 'summary';
 return classTabs.find(tab=>tab===value);
}
export type Address={view:View;classId?:string;classKind?:'individual'|'group';legacy?:boolean;classTab?:string;lessonId?:string;memberId?:string;studentTab?:typeof studentTabs[number];day?:string;mode?:'day'|'week'|'month';classWork?:boolean;librarySection?:LibrarySection};
const keys=['tas-view','tas-class','tas-kind','tas-legacy','tas-class-tab','tas-lesson','tas-member','tas-student-tab','tas-day','tas-mode','tas-class-work','tas-library'] as const;
const isId=(v:string|null):v is string=>!!v&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const isDay=(v:string|null):v is string=>!!v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function parseAddress(search:string):Address|null|'invalid'{
 const p=new URLSearchParams(search);
 if(!keys.some(k=>p.has(k)))return null;
 if(keys.some(k=>p.getAll(k).length>1))return 'invalid';
 const view=p.get('tas-view') as View;
 if(!views.includes(view))return 'invalid';
 const result:Address={view};
 const classId=p.get('tas-class'),kind=p.get('tas-kind'),legacy=p.get('tas-legacy'),classTab=p.get('tas-class-tab'),lesson=p.get('tas-lesson'),member=p.get('tas-member'),studentTab=p.get('tas-student-tab'),day=p.get('tas-day'),mode=p.get('tas-mode'),classWork=p.get('tas-class-work'),librarySection=p.get('tas-library');
 if(classId!==null||kind!==null||legacy!==null||classTab!==null){
  const tab=canonicalClassTab(classTab);
  if((view!=='overview'&&view!=='students')||(view==='overview'&&lesson!==null)||!isId(classId)||(kind!=='individual'&&kind!=='group')||(legacy!==null&&(legacy!=='1'||kind!=='individual'))||(classTab!==null&&!tab))return 'invalid';
  Object.assign(result,{classId,classKind:kind,...(legacy?{legacy:true}:{}),...(tab?{classTab:tab}:{})});
 }
 if(lesson!==null){if((view!=='overview'&&!(view==='students'&&result.classId))||!isId(lesson))return 'invalid';result.lessonId=lesson;}
 if(member!==null||studentTab!==null){if(view!=='students'||!isId(member)||(studentTab!==null&&!studentTabs.includes(studentTab as typeof studentTabs[number])))return 'invalid';result.memberId=member;if(studentTab)result.studentTab=studentTab as Address['studentTab'];}
 if(view==='students'&&result.classId&&!result.memberId)return 'invalid';
 if(classWork!==null){if(classWork!=='1'||view!=='students'||!result.classId||result.legacy||!['tasks','results'].includes(result.studentTab??''))return 'invalid';result.classWork=true;}
 if(day!==null){if(!(view==='lessons'||view==='overview'&&lesson)||!isDay(day))return 'invalid';result.day=day;}
 if(mode!==null){if(view!=='lessons'||!['day','week','month'].includes(mode))return 'invalid';result.mode=mode as Address['mode'];}
 if(librarySection!==null){if(view!=='library'||!librarySections.includes(librarySection as LibrarySection))return 'invalid';result.librarySection=librarySection as LibrarySection;}
 return result;
}
export function addressUrl(url:URL,address:Address|null):string{
 const copy=new URL(url.href);for(const k of keys)copy.searchParams.delete(k);
 if(address){copy.searchParams.set('tas-view',address.view);const values=[address.classId,address.classKind,address.legacy?'1':undefined,canonicalClassTab(address.classTab),address.lessonId,address.memberId,address.studentTab,address.day,address.mode,address.classWork?'1':undefined,address.librarySection];for(let i=0;i<values.length;i++)if(values[i])copy.searchParams.set(keys[i+1],values[i]!);}
 return copy.pathname+copy.search+copy.hash;
}
type Entry={v:1;marker:string;index:number};
const stateKey='tasTeacherNav';
function entryOf(state:unknown):Entry|null{
 const e=(state as Record<string,unknown>|null)?.[stateKey] as Partial<Entry>|undefined;
 return e?.v===1&&typeof e.marker==='string'&&Number.isSafeInteger(e.index)&&e.index!>=0?e as Entry:null;
}
/** Browser history is written only on a controller commit. Pop traversals never push. */
export function createRouteHistory(browser:Window){
 let marker='',accepted:Entry|null=null,recover:number|null=null;
 const state=(entry:Entry|null)=>({...browser.history.state,[stateKey]:entry});
 const owned=(entry:Entry|null)=>!!entry&&entry.marker===marker;
 const currentAddress=()=>parseAddress(browser.location.search);
 const begin=(nextMarker:string,address:Address)=>{
  marker=nextMarker;recover=null;
  const previous=entryOf(browser.history.state);
  accepted={v:1,marker,index:previous?.index??0};
  browser.history.replaceState(state(accepted),'',addressUrl(new URL(browser.location.href),address));
 };
 const write=(address:Address,replace=false)=>{
  if(!accepted||recover!==null)return;
  const href=addressUrl(new URL(browser.location.href),address);
  const current=browser.location.pathname+browser.location.search+browser.location.hash;
  if(href===current)return;
  accepted={...accepted,index:accepted.index+(replace?0:1)};
  if(replace)browser.history.replaceState(state(accepted),'',href);
  else browser.history.pushState(state(accepted),'',href);
 };
 const clear=()=>{
  const previous=entryOf(browser.history.state);accepted=null;marker='';recover=null;
  browser.history.replaceState(state(previous?{...previous,marker:''}:null),'',addressUrl(new URL(browser.location.href),null));
 };
 const inspectPop=(event:PopStateEvent)=>{
  const target=entryOf(event.state);
  if(!accepted)return {kind:'ignore'} as const;
  if(recover!==null){if(owned(target)&&target!.index===recover){recover=null;return {kind:'ignore'} as const;}if(owned(target)){browser.history.go(recover-target!.index);return {kind:'ignore'} as const;}recover=null;}
  if(!owned(target))return {kind:'foreign',target} as const;
  if(target!.index===accepted.index)return {kind:'same'} as const;
  return {kind:'owned',target:target!,address:currentAddress()} as const;
 };
 const reject=(target:Entry)=>{
  if(!accepted)return false;
  const delta=accepted.index-target.index;
  if(delta){recover=accepted.index;browser.history.go(delta);return true;}return false;
 };
 const accept=(target:Entry,address:Address)=>{
  if(!owned(target))return;
  accepted=target;recover=null;
  browser.history.replaceState(state(accepted),'',addressUrl(new URL(browser.location.href),address));
 };
 function goBackTo(index:number|null){
  if(!accepted||recover!==null||index===null||index<0||index>=accepted.index)return false;
  browser.history.go(index-accepted.index);
  return true;
 }
 return {currentAddress,begin,write,clear,inspectPop,reject,accept,goBackTo,currentIndex:()=>accepted?.index??null};
}
