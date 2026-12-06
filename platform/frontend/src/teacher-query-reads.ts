import {QueryClient} from '@tanstack/query-core';

const staleTime=30_000;
// Only explicitly bounded read resources enter the first query pilot.
// Legacy forms, mutations, login/refresh tokens, scoped/restricted roles and direct file reads stay outside.
const supports=(key:string)=>key==='homeStudents'||key.startsWith('homeDebts:')||key.startsWith('calendarLessons:');
const queryKey=(generation:number,key:string,version:number)=>['tas-teacher-read',generation,key,version] as const;
export function createTeacherQueryReads(){
 const client=new QueryClient({defaultOptions:{queries:{
  staleTime,gcTime:Infinity,retry:false,networkMode:'always',structuralSharing:false,
  refetchOnWindowFocus:false,refetchOnReconnect:false,refetchOnMount:false
 }}});
 return {
  supports,
  fresh(generation:number,key:string,version:number,projection:unknown){
   const state=client.getQueryState(queryKey(generation,key,version));
   return !!state&&state.data!==undefined&&state.data===projection&&!state.isInvalidated&&Date.now()-state.dataUpdatedAt<staleTime;
  },
  read(generation:number,key:string,version:number,read:()=>Promise<unknown>,force=false){
   if(!supports(key))return Promise.reject(new Error('Unsupported query resource'));
   return client.fetchQuery({queryKey:queryKey(generation,key,version),queryFn:read,staleTime:force?0:staleTime});
  },
  updatedAt(generation:number,key:string,version:number){return client.getQueryState(queryKey(generation,key,version))?.dataUpdatedAt??0;},
  remove(generation:number,key:string){client.removeQueries({queryKey:['tas-teacher-read',generation,key]});},
  clear(){client.clear();},
  // No raw query data, credentials, or cache serialization surface.
  size(){return client.getQueryCache().getAll().length;}
 };
}
