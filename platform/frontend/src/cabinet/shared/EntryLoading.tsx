import type {RefObject} from 'react';

/** Identical geometry to the server-admitted HTML placeholder. */
export function EntryLoading({message='Проверяем вход…',headingRef}:{message?:string;headingRef?:RefObject<HTMLElement>}){
 return <main className="tas-entry-loading-screen" ref={headingRef} aria-label="Открытие кабинета"><section className="tas-entry-boot-panel">
  <p className="tas-entry-boot-brand"><span className="tas-entry-boot-glyph" aria-hidden="true">T</span>Teacher AI Student</p>
  <p className="tas-entry-boot-status" role="status">{message}</p>
  <div className="tas-entry-boot-skeleton" aria-hidden="true"><span/><span/><span/></div>
 </section></main>;
}
export function EntryBusyMark(){return <span className="tas-entry-busy-mark" aria-hidden="true"/>;}
