import {useEffect,useRef} from 'react';
export type RegisterLeaveGuard=(guard:()=>boolean)=>()=>void;
/** Keep one registration for the lifetime of a mounted form; never serialize its draft. */
export function useLeaveGuard(register:RegisterLeaveGuard|undefined,guard:()=>boolean){
 const latest=useRef(guard);latest.current=guard;
 useEffect(()=>register?.(()=>latest.current()),[register]);
}
