import {mountLessonMediaPresentation,type MediaPresentationSnapshot,type MediaPresentationController} from './src/cabinet/lesson/media';
import {recordingCapabilityPath} from './src/cabinet/lesson/recording-capability';
import './src/appearance/tokens.css';
import './src/cabinet/controls.css';
const host=document.getElementById('host')!;
const lesson='00000000-0000-4000-8000-000000000001';
let dispose:(()=>void)|null=null,emit:(()=>void)|null=null,admit:(()=>void)|null=null;
function mount(role:'teacher'|'student'){
 dispose?.();host.replaceChildren();
 const ports=Object.fromEntries(['root','status','controls','settings','play','share','empty'].map(name=>{const el=document.createElement('div');el.id=name;host.append(el);return [name,el];})) as Parameters<typeof mountLessonMediaPresentation>[0];
 const visible={visible:true,disabled:false},hidden={visible:false,disabled:false};
 const device={...visible,state:{enabled:true,preference:true,selectedId:'',devices:[],selectDisabled:false}};
 let snap:MediaPresentationSnapshot={admitted:false,role,layout:'dock',phase:'connected',message:'Связь установлена',primary:{...hidden,label:role==='teacher'?'Начать звонок':'Подключиться'},refresh:{...hidden,label:'Проверить состояние'},mic:device,camera:device,leave:{...visible,label:'Выйти из звонка'},settingsVisible:false,network:{text:'',action:hidden},play:hidden,board:hidden,end:visible,share:visible,shareHref:null,shareRevision:0,roomEmpty:false};
 const listeners=new Set<()=>void>();const nop=()=>{};
 emit=()=>listeners.forEach(fn=>fn());admit=()=>{snap={...snap,admitted:true};emit?.();};
 const shared={getSnapshot:()=>snap,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn);},primary:nop,discover:nop,toggleDevice:nop,selectDevice:nop,setPreference:nop,refreshDevices:nop,leave:nop,disableCameraForNetwork:nop,playRemoteAudio:nop,openBoard:nop};
 const controller:MediaPresentationController=role==='teacher'?{...shared,role,endForEveryone:nop,showShareLink:nop}:{...shared,role};
 dispose=mountLessonMediaPresentation(ports,controller,async signal=>{
  const response=await fetch('/api/v1/'+recordingCapabilityPath(role,lesson),{method:'GET',headers:{Authorization:'Bearer synthetic-'+role},signal});if(!response.ok)throw Error('not admitted');return response.json();
 });
}
Object.assign(window,{mountFixture:mount,admitFixture:()=>admit?.(),closeFixture:()=>{dispose?.();dispose=null;host.replaceChildren();}});
