import {useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
type Props={children:ReactNode;className?:string};
export function LoadingState({children,className}:Props){return <p role="status" data-tas-read-state="loading" className={className}>{children}</p>;}
export function ErrorState({children,className}:Props){return <div role="alert" data-tas-read-state="error" className={className}>{children}</div>;}
// Reveal only a real pending-read completion in its local section, never the first
// mount, theme switch, typing, unchanged refresh, header/rail or a video/board host.
export function useReadReveal(status:string,ref:RefObject<HTMLElement>,scope:string|number='local'){
 const previous=useRef({status,scope});
 useLayoutEffect(()=>{
  const from=previous.current;previous.current={status,scope};
  const node=ref.current;
  if(from.scope!==scope||from.status!=='loading'||status!=='ready'||!node||typeof node.animate!=='function')return;
  const media=window.matchMedia('(prefers-reduced-motion: reduce)'),appearance=node.closest('[data-tas-appearance]');
  const allowed=()=>!media.matches&&!!appearance&&(appearance.getAttribute('data-ui-motion-effective')??appearance.getAttribute('data-motion-effective'))==='on';
  if(!allowed()||node.closest('.tas-student-video-host,.tas-react-lesson-area[data-workspace-view=board],.tas-react-lesson-area[data-workspace-view=room]'))return;
  const animation=node.animate([{opacity:.94},{opacity:1}],{duration:160,easing:'cubic-bezier(.22,1,.36,1)'});
  const stop=()=>{if(!allowed())animation.cancel();};
  const observer=new MutationObserver(stop);observer.observe(appearance!,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective']});media.addEventListener('change',stop);
  return ()=>{animation.cancel();observer.disconnect();media.removeEventListener('change',stop);};
 },[status,ref,scope]);
}
const confirmedNotices=new Set(['Сохранено.','Сохранено успешно.','Занятие сохранено.','ДЗ назначено.','Ответ отправлен.','Результат сохранён.','Занятие завершено.','Класс создан.','Ученик добавлен.','Профиль сохранён.']);
export function noticeReadState(notice:string){return confirmedNotices.has(notice)?'success':notice.startsWith('Не удалось')?'error':undefined;}
