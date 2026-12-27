// Local synthetic browser fixture; not a production entrypoint or import.
import {createRoot} from 'react-dom/client';
import {StudentWorksRoute} from './works';
import type {StudentSessionAdapter,StudentSnapshot} from './contracts';
let snapshot:StudentSnapshot={phase:'ready',account:{id:'student-test',workspaceId:'workspace-test',displayName:'Тестовый ученик'},sessionVersion:1};
const listeners=new Set<()=>void>();
const adapter:StudentSessionAdapter={getSnapshot:()=>snapshot,subscribe:callback=>{listeners.add(callback);return()=>listeners.delete(callback);},async request(path,body,options){const response=await fetch('/api/v1/'+path,{method:options?.method??(body===undefined?'GET':'POST'),headers:{Authorization:'Bearer synthetic-only',...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:options?.signal});if(!response.ok)throw Object.assign(new Error('Ошибка тестового запроса'),{status:response.status});return response.json();}};
Object.assign(window,{changeFixtureSession:()=>{snapshot={phase:'sign-in',account:null,sessionVersion:2};listeners.forEach(callback=>callback());}});
createRoot(document.getElementById('root')!).render(<StudentWorksRoute session={adapter}/>);
