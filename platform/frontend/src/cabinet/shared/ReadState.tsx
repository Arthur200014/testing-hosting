import {useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import {revealReadContent} from './motion';
type Props={children:ReactNode;className?:string};
export type LoadingVariant='compact'|'list'|'cards'|'grid'|'chart';
// A cold read owns only the space of the pending content. Shape stays visible
// from the first paint, pulse waits briefly, and readiness never waits for it.
export function LoadingState({children,className,variant='compact',rows}:Props&{variant?:LoadingVariant;rows?:number}){
 if(variant==='compact')return <p role="status" data-tas-read-state="loading" className={className}>{children}</p>;
 const count=Math.max(1,Math.min(variant==='grid'?42:6,rows??(variant==='grid'?21:variant==='chart'?1:3)));
 return <div role="status" data-tas-read-state="loading" data-tas-read-variant={variant} className={'tas-read-placeholder'+(className?' '+className:'')}>
  <span className="tas-read-status">{children}</span><div className="tas-read-shapes" aria-hidden="true">{Array.from({length:count},(_,i)=><span className="tas-read-shape" key={i}/>)}</div>
 </div>;
}
export function ErrorState({children,className}:Props){return <div role="alert" data-tas-read-state="error" className={className}>{children}</div>;}
// Reveal only a real pending-read completion, never theme/typing/repeated ready
// refreshes or the live video/board host.
export function useReadReveal(status:string,ref:RefObject<HTMLElement>,scope:string|number='local'){
 const previous=useRef({status,scope}),seen=useRef(-1);
 useLayoutEffect(()=>{
  const from=previous.current;previous.current={status,scope};
  const node=ref.current;
  if(from.scope!==scope||from.status!=='loading'||status!=='ready'||!node||typeof node.animate!=='function')return;
  if(node.closest('.tas-student-video-host,.tas-react-lesson-area[data-workspace-view=board],.tas-react-lesson-area[data-workspace-view=room]'))return;
  return revealReadContent(node,seen);
 },[status,ref,scope]);
}
const confirmedNotices=new Set(['Сохранено.','Сохранено успешно.','Занятие сохранено.','ДЗ назначено.','Ответ отправлен.','Результат сохранён.','Занятие завершено.','Класс создан.','Ученик добавлен.','Профиль сохранён.']);
export function noticeReadState(notice:string){return confirmedNotices.has(notice)?'success':notice.startsWith('Не удалось')?'error':undefined;}
