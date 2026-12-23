import {createRoot} from 'react-dom/client';
import {useEffect,useRef} from 'react';
import {installActionTooltips} from '../src/cabinet/action-tooltip';
import {mountLessonMediaPresentation,type MediaPresentationSnapshot,type MediaPresentationController} from '../src/cabinet/lesson/media';
import '../src/appearance/tokens.css';
import '../src/cabinet/controls.css';

function Fixture(){
 const host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const doc=document, parent=host.current!, ports=Object.fromEntries(['root','status','controls','settings','play','share','empty'].map(name=>{const el=doc.createElement('div');el.id=name;parent.append(el);return [name,el];})) as Parameters<typeof mountLessonMediaPresentation>[0];
  const visible={visible:true,disabled:false}, hidden={visible:false,disabled:false};
  const device={...visible,state:{enabled:true,preference:true,selectedId:'',devices:[],selectDisabled:false}};
  const snap:MediaPresentationSnapshot={admitted:true,role:'teacher',layout:'dock',phase:'connected',message:'Связь установлена',primary:{...hidden,label:'Начать звонок'},refresh:{...hidden,label:'Проверить состояние'},mic:device,camera:device,leave:{...visible,label:'Выйти из звонка'},settingsVisible:false,network:{text:'',action:hidden},play:hidden,board:hidden,end:visible,share:visible,shareHref:null,shareRevision:0,roomEmpty:false};
  const nop=()=>{},count=(kind:string)=>{document.body.dataset[kind]=String(+(document.body.dataset[kind]||0)+1);};
  const controller:MediaPresentationController={role:'teacher',getSnapshot:()=>snap,subscribe:()=>nop,primary:nop,discover:nop,toggleDevice:nop,selectDevice:nop,setPreference:nop,refreshDevices:nop,leave:()=>count('leave'),disableCameraForNetwork:nop,playRemoteAudio:nop,openBoard:nop,endForEveryone:()=>count('end'),showShareLink:nop};
  const dispose=mountLessonMediaPresentation(ports,controller),clean=installActionTooltips(doc);
  parent.dataset.interactionMounted='true';
  return ()=>{delete parent.dataset.interactionMounted;dispose();clean();parent.replaceChildren();};
 },[]);
 return <main data-tas-appearance data-theme-id="mirror"><button type="button" className="tas-action-icon" title="Следующий день" aria-label="Следующий день">→</button><button type="button">Другой элемент</button><div ref={host}/></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
