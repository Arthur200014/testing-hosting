import {useEffect,useState} from 'react';
import {nativePageSlice,SOURCES} from './model.js';
import type {ResultsReadClient,SourceMap,SourceName} from './model.js';

const idle={status:'idle'} as const,loading={status:'loading'} as const;
const initial:SourceMap={tests:idle,live:idle,mocks:idle,sessions:idle,practice:idle,native:idle,imported:idle};
type State={context:string;sources:SourceMap};
export function useResults(client:ResultsReadClient,allowWorkspace:boolean,practiceAllowed:boolean,member:string,from:string,revision:number) {
 const context=JSON.stringify([allowWorkspace,practiceAllowed,member,member?from:'',revision]);
 const [state,set]=useState<State>({context:'',sources:initial});
 useEffect(()=>{
   if(!allowWorkspace){set({context,sources:initial});return;}
   const owner=new AbortController(), signal=owner.signal;
   const pending:SourceMap={tests:loading,live:loading,mocks:loading,sessions:loading,practice:practiceAllowed?loading:idle,native:member?loading:idle,imported:member?loading:idle};
   set({context,sources:pending});
   async function load<K extends SourceName>(key:K, work:()=>Promise<NonNullable<SourceMap[K]['value']>>) {
     try {
       const value=await work();
       if(!signal.aborted)set(prev=>prev.context===context?{context,sources:{...prev.sources,[key]:{status:'ready',value}}}:prev);
     }catch {
       if(!signal.aborted)set(prev=>prev.context===context?{context,sources:{...prev.sources,[key]:{status:'error'}}}:prev);
     }
   }
   const query=member?{membershipId:member}:{};
   void load('tests',()=>client.listHistoricalTests(query,signal));
   void load('live',()=>client.listLiveTestAttempts(query,signal));
   void load('mocks',()=>client.listMockResults(query,signal));
   void load('sessions',()=>client.listMockSessions(query,signal));
   if(practiceAllowed)void load('practice',()=>client.getPracticeResults(signal));
   if(member){
     void load('native',()=>nativePageSlice(client,member,from,signal));
     void load('imported',()=>client.listImportedHomeworkAssignments(query,signal));
   }
   return()=>owner.abort();
 },[client,allowWorkspace,practiceAllowed,member,member?from:'',revision,context]);
 const sources=state.context===context?state.sources:initial;
 const pending=allowWorkspace&&(state.context!==context||SOURCES.some(k=>sources[k].status==='loading'));
 return {sources,pending,failed:SOURCES.filter(k=>sources[k].status==='error')};
}
