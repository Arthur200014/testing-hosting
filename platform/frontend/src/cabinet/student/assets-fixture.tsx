// Local synthetic browser fixture; not a production entrypoint or import.
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {StudentAssetsRoute,type AssetKind} from './assets';
import type {StudentSessionAdapter,StudentSnapshot,StudentActions} from './contracts';
let snapshot:StudentSnapshot={phase:'ready',account:{id:'student-test',workspaceId:'workspace-test',displayName:'Тестовый ученик'},sessionVersion:1};const listeners=new Set<()=>void>();
const auth={Authorization:'Bearer synthetic-only'};
const adapter:StudentSessionAdapter={getSnapshot:()=>snapshot,subscribe:callback=>{listeners.add(callback);return()=>listeners.delete(callback);},async request(path,body,options){const response=await fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{...auth,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:options?.signal});if(!response.ok)throw Object.assign(new Error('Ошибка тестового запроса'),{status:response.status});return response.json();}};
Object.assign(window,{changeFixtureSession:()=>{snapshot={phase:'sign-in',account:null,sessionVersion:2};listeners.forEach(callback=>callback());},openedBoard:null});
const actions:StudentActions={downloadFile:async(id,name)=>{const response=await fetch('/api/v1/files/'+encodeURIComponent(id)+'/content',{headers:auth});if(!response.ok)throw new Error('Файл недоступен.');const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);},openClassBoard:(id,kind)=>Object.assign(window,{openedBoard:{id,kind}})};
function App(){const [kind,setKind]=useState<AssetKind>('files');return <><nav aria-label="Тестовые маршруты">{(['files','recordings','announcements','boards'] as const).map(x=><button type="button" key={x} onClick={()=>setKind(x)}>{x}</button>)}</nav><StudentAssetsRoute kind={kind} session={adapter} actions={actions}/></>;}
createRoot(document.getElementById('root')!).render(<App/>);
