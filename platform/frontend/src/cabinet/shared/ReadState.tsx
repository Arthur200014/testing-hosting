import type {ReactNode} from 'react';
type Props={children:ReactNode;className?:string};
export function LoadingState({children,className}:Props){return <p role="status" className={className}>{children}</p>;}
export function ErrorState({children,className}:Props){return <div role="alert" className={className}>{children}</div>;}
