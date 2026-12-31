import type {ScenePresetId} from './studio-composition';
/** Illustration only; text labels and the actual lesson renderer stay independent. */
export function StudioMechanicThumbnail({kind,className=''}:{kind:ScenePresetId;className?:string}){
 return <span aria-hidden="true" className={'tas-mechanic-thumb '+className} data-mechanic-kind={kind}><svg viewBox="0 0 240 130" focusable="false"><path className="tas-mechanic-solid"/><path className="tas-mechanic-line"/><path className="tas-mechanic-accent"/></svg></span>;
}
