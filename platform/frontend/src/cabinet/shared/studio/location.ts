/** A Studio room hash addresses only an authenticated cabinet route.
 * No token, content, learner ID, or authority to join is encoded here. */
const pattern=/^#studio-session=([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
export function studioSessionId(hash:string){
 const id=hash.length===52?pattern.exec(hash)?.[1]?.toLowerCase():undefined;
 return id&&id!=='00000000-0000-0000-0000-000000000000'?id:null;
}
