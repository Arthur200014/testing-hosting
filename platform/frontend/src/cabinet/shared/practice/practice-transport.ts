import {readVerifiedMediaResponse,validStudioMediaId} from '../studio/media-binary';
import {practiceOdsMime,readPracticeOdsResponse} from './practice-ods';

// Cabinet transport-only helpers. Task parsing and answer editors remain in the lazy Practice module.
export type TaskRef={id:string;revision:number};
export type AssetRef=({kind:'task';id:string;revision:number;assetId:string}|{kind:'skill';id:string;assetId:string})&{attachment?:true|'ods'};
export const invalid=()=>new Error('Сервер вернул несовместимые данные банка задач.');
export const integer=(x:unknown,min:number,max:number):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max?x:(()=>{throw invalid();})();
export const id=(x:unknown):string=>typeof x==='string'&&validStudioMediaId(x)?x:(()=>{throw invalid();})();
export const safeAttachmentName=(x:unknown):string=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}\.(?:txt|ods)$/.test(x)&&!x.includes('..')&&!x.slice(0,-4).endsWith(' ')?x:(()=>{throw invalid();})();
export const assetId=(x:unknown):string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x:(()=>{throw invalid();})();
type StimulusConflict={code:'insufficient_stimulus_group';reason?:'ambiguous_selections'|'no_compatible_family';numbers?:number[]};
/** Only the deliberate HTTP 409 conflict is admitted. Raw server text is never shown. */
export function practiceStimulusConflict(status:number,data:unknown):StimulusConflict|undefined{
 if(status!==409||!data||typeof data!=='object'||!('code' in data)||data.code!=='insufficient_stimulus_group')return;
 const result:StimulusConflict={code:'insufficient_stimulus_group'};
 if('reason' in data&&(data.reason==='ambiguous_selections'||data.reason==='no_compatible_family'))result.reason=data.reason;
 if('numbers' in data&&Array.isArray(data.numbers)&&data.numbers.length>=2&&data.numbers.length<=50&&
    data.numbers.every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=1000)&&new Set(data.numbers).size===data.numbers.length)
  result.numbers=[...data.numbers].sort((a,b)=>a-b);
 return result;
}
export const practiceAttachmentKind=(name:string):true|'ods'=>safeAttachmentName(name).endsWith('.ods')?'ods':true;
export const practiceAssetAccept=(attachment?:true|'ods')=>attachment==='ods'?practiceOdsMime:attachment===true?'text/plain':'image/png,image/jpeg';
/** Exact revision only; never consume a URL provided by external task content. */
export function practiceAssetPath(asset:AssetRef){return asset.kind==='task'?'practice/tasks/'+id(asset.id)+'/assets/'+assetId(asset.assetId)+'?revision='+integer(asset.revision,1,Number.MAX_SAFE_INTEGER):'practice/skills/'+id(asset.id)+'/assets/'+assetId(asset.assetId);}
// A narrow allow-list for the existing student session owner. Reject malformed or duplicate query keys.
export function isPracticeRead(path:string){if(path.length>2500||path.includes('#')||path.includes('\\'))return false;const [p,q,...rest]=path.split('?');if(rest.length)return false;
 const params=new URLSearchParams(q);if(new Set(params.keys()).size!==[...params.keys()].length)return false;
 const validKeys=(keys:string[])=>[...params].every(([k,v])=>keys.includes(k)&&v.length<=500);
 const revision=()=>params.size<=1&&validKeys(['revision'])&&(params.size===0||/^[1-9]\d{0,14}$/.test(params.get('revision')??''));
 if(p==='practice/catalog')return !q;
 if(p==='practice/tasks')return validKeys(['exam','subject','number','topic','subtopic','bankId','difficulty','search','offset','limit']);
 if(p==='practice/variants')return validKeys(['exam','subject','bankId','difficulty','search','offset','limit','collectionId']);
 if(p==='practice/skills')return validKeys(['exam','subject','category','search','offset','limit']);
 const m=p.match(/^practice\/(tasks|variants|skills)\/([a-f0-9-]{36})(\/solution)?$/i);
 return !!m&&validStudioMediaId(m[2])&&(m[1]==='tasks'?revision():!m[3]&&!q);
}
export function isPracticeWrite(path:string){if(path==='practice/variants')return true;const m=path.match(/^practice\/tasks\/([a-f0-9-]{36})\/check$/i);return !!m&&validStudioMediaId(m[1]);}
/** The requested block fixes its media class; text is always a download. */
export function readPracticeMediaResponse(response:Response,signal:AbortSignal,hash:string,attachment:boolean|'ods'=false):Promise<Blob>{
 if(attachment==='ods')return readPracticeOdsResponse(response,signal,assetId(hash));
 const type=response.headers.get('content-type')?.split(';')[0].trim();
 if(attachment?type!=='text/plain':type!=='image/png'&&type!=='image/jpeg'){void response.body?.cancel().catch(()=>{});return Promise.reject(Error('Формат материала недоступен.'));}
 return readVerifiedMediaResponse(response,type as 'image/png'|'image/jpeg'|'text/plain',signal,assetId(hash));
}
