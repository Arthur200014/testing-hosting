import {Component,createElement,lazy,Suspense,type ComponentType,type ComponentProps,type ReactNode} from 'react';
import {ErrorState,LoadingState} from '../ReadState';
import {nativePlayerRuntime} from './StudioNativePlayerRuntime';
declare const __TAS_TEACHER_BUILD__:boolean;
type Players=typeof import('./StudioNativeGamePlayers');
let pending:Promise<Players>|null=null;
let teacherPending:Promise<typeof import('../../teacher/studio/StudioTeacherNativePlayers')>|null=null;
export const loadTeacherNativePlayers=()=>teacherPending??(teacherPending=import('../../teacher/studio/StudioTeacherNativePlayers'));
// The production build replaces the role constant. The test/standalone
// renderer without that constant always selects the student-safe player set.
const load=()=>pending??(pending=typeof __TAS_TEACHER_BUILD__!=='undefined'&&__TAS_TEACHER_BUILD__?
 loadTeacherNativePlayers():import('./StudioNativeGamePlayers'));
class PlayerBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<ErrorState>Не удалось открыть интерактив. Другие материалы и доска остаются доступны. Обновите урок после сохранения изменений.</ErrorState>:this.props.children;}
}
export function deferredNative<K extends keyof Players>(name:K){
 type Props=ComponentProps<Players[K]>;
 const Player=lazy(()=>load().then(m=>({default:m[name] as unknown as ComponentType<Props>}))) as unknown as ComponentType<Props>;
 return function DeferredPlayer(props:Omit<Props,'runtime'>){const bridged={...props,runtime:nativePlayerRuntime} as Props;return <PlayerBoundary><Suspense fallback={<LoadingState>Открываем интерактив…</LoadingState>}>{createElement(Player as unknown as ComponentType<Record<string,unknown>>,bridged as unknown as Record<string,unknown>)}</Suspense></PlayerBoundary>;};
}
