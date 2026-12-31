import {Component,lazy,Suspense,useState,type ComponentProps,type ReactNode} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import {studioAuthorBridge} from './StudioAuthorBridge';
import {loadTeacherNativePlayers} from '../../shared/studio/StudioNativePlayerLoader';

let pending:Promise<typeof import('./StudioAuthorExtras')>|null=null;
const load=()=>pending??(pending=import('./StudioAuthorExtras'));
const Plan=lazy(()=>load().then(m=>({default:m.StudioPlanDialog})));
const Library=lazy(()=>load().then(m=>({default:m.StudioPresetLibrary})));
const Fields=lazy(()=>loadTeacherNativePlayers().then(m=>({default:m.StudioBlockFields})));
const Generation=lazy(()=>load().then(m=>({default:m.StudioGenerationDialog})));
const Receipt=lazy(()=>load().then(m=>({default:m.StudioProvenance})));
const History=lazy(()=>load().then(m=>({default:m.StudioHistoryDetail})));
class AuthorBoundary extends Component<{children:ReactNode},{error:boolean}>{
 state={error:false};
 static getDerivedStateFromError(){return {error:true};}
 render(){return this.state.error?<ErrorState>Не удалось открыть инструмент Studio. Черновик не изменён. Закройте окно и сохраните текущие правки перед обновлением страницы.</ErrorState>:this.props.children;}
}
const Frame=({children}:{children:ReactNode})=><AuthorBoundary><Suspense fallback={<LoadingState>Открываем инструмент Studio…</LoadingState>}>{children}</Suspense></AuthorBoundary>;
export function StudioBlockFields(props:Omit<ComponentProps<typeof Fields>,'shared'>){return <Frame><Fields {...props} shared={studioAuthorBridge}/></Frame>;}
export function StudioGenerationDialog(props:Omit<ComponentProps<typeof Generation>,'shared'>){return <Frame><Generation {...props} shared={studioAuthorBridge}/></Frame>;}
export function StudioPlanDialog(props:Omit<ComponentProps<typeof Plan>,'shared'|'GameFields'>){return <Frame><Plan {...props} shared={studioAuthorBridge} GameFields={StudioBlockFields}/></Frame>;}
export function StudioPresetLibrary(props:Omit<ComponentProps<typeof Library>,'shared'>){return <Frame><Library {...props} shared={studioAuthorBridge}/></Frame>;}
export function StudioProvenance(props:Omit<ComponentProps<typeof Receipt>,'shared'>){
 const [open,setOpen]=useState(props.auto??false);
 if(open)return <Frame><Receipt {...props} auto shared={studioAuthorBridge}/></Frame>;
 return <section className="tas-studio-compose-provenance" aria-label="Происхождение редакции">
  {props.dirty?<p>Несохранённые ручные правки не подтверждены. Квитанция относится только к сохранённой редакции.</p>:props.manual?<p>Последняя редакция сохранена вручную без переноса квитанции.</p>:null}
  <Button onClick={()=>setOpen(true)}>Проверить происхождение</Button>
 </section>;
}

// Detailed history loads only on opening a single assignment; no native player.
export function StudioHistoryDetail(props:Omit<ComponentProps<typeof History>,'shared'>){return <Frame><History {...props} shared={studioAuthorBridge}/></Frame>;}
