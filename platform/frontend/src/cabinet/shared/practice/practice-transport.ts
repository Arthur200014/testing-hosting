import {readVerifiedMediaResponse,validStudioMediaId} from '../studio/media-binary';
import {practiceOdsMime,readPracticeOdsResponse} from './practice-ods';

// Cabinet transport-only helpers. Task parsing and answer editors remain in the lazy Practice module.
export type TaskRef={id:string;revision:number;placementId?:string};
export type AssetRef=(({kind:'task';assetId:string}&TaskRef)|{kind:'skill';id:string;assetId:string})&{attachment?:true|'ods'};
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
export function practiceAssetPath(asset:AssetRef){return asset.kind==='task'?'practice/tasks/'+id(asset.id)+'/assets/'+assetId(asset.assetId)+'?revision='+integer(asset.revision,1,Number.MAX_SAFE_INTEGER)+(asset.placementId!==undefined?'&placementId='+id(asset.placementId):''):'practice/skills/'+id(asset.id)+'/assets/'+assetId(asset.assetId);}
// A narrow allow-list for the existing student session owner. Repeated bankIds
// are admitted only for these scoped filters; all other duplicate keys remain forbidden.
export const bankIdLimit=50;
export const validPracticeBankId=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=120&&!/[\u0000-\u001f\u007f-\u009f]/.test(v);
export function isPracticeRead(path:string){if(path.length>8000||path.includes('#')||path.includes('\\'))return false;const [p,q,...rest]=path.split('?');if(rest.length)return false;
 const params=new URLSearchParams(q),bankRoute=['practice/catalog','practice/tasks','practice/variants','practice/bank-availability'].includes(p),banks=params.getAll('bankIds'),other=[...params.keys()].filter(k=>k!=='bankIds');
 if(new Set(other).size!==other.length||banks.length&&(!bankRoute||banks.length+(params.get('bankId')?1:0)>bankIdLimit||banks.some(v=>!validPracticeBankId(v)))||bankRoute&&!!params.get('bankId')&&!validPracticeBankId(params.get('bankId'))||path.length>2500&&!banks.length)return false;
 const validKeys=(keys:string[])=>[...params].every(([k,v])=>keys.includes(k)&&v.length<=500);
 const revision=()=>validKeys(['revision','placementId'])&&(!params.size||/^[1-9]\d{0,14}$/.test(params.get('revision')??'')&&(!params.has('placementId')||validStudioMediaId(params.get('placementId')??'')));
 if(p==='practice/attempts')return validKeys(['offset','limit'])&&[...params.values()].every(v=>/^\d{1,8}$/.test(v));
 if(/^practice\/attempts\/[a-f0-9-]{36}$/i.test(p))return !q&&validStudioMediaId(p.split('/')[2]);
 if(p==='practice/catalog')return validKeys(['bankId','bankIds']);
 const related=()=>!params.has('includeRelatedProfile')||['true','false'].includes(params.get('includeRelatedProfile')??'');
 if(p==='practice/tasks')return related()&&validKeys(['exam','subject','number','topic','subtopic','bankId','bankIds','difficulty','search','offset','limit','includeRelatedProfile']);
 if(p==='practice/bank-availability')return related()&&validKeys(['exam','subject','number','topic','subtopic','bankId','bankIds','difficulty','search','includeRelatedProfile']);
 if(p==='practice/variants')return validKeys(['exam','subject','bankId','bankIds','difficulty','search','offset','limit','collectionId']);
 if(p==='practice/skills')return validKeys(['exam','subject','category','search','offset','limit']);
 const m=p.match(/^practice\/(tasks|variants|skills)\/([a-f0-9-]{36})(\/solution)?$/i);
 return !!m&&validStudioMediaId(m[2])&&(m[1]==='tasks'?revision():!m[3]&&!q);
}
export function isPracticeWrite(path:string){if(path==='practice/variants'||path==='practice/attempts')return true;const attempt=path.match(/^practice\/attempts\/([a-f0-9-]{36})\/(save|finish)$/i);if(attempt)return validStudioMediaId(attempt[1]);const m=path.match(/^practice\/tasks\/([a-f0-9-]{36})\/check$/i);return !!m&&validStudioMediaId(m[1]);}
/** The requested block fixes its media class; text is always a download. */
export function readPracticeMediaResponse(response:Response,signal:AbortSignal,hash:string,attachment:boolean|'ods'=false):Promise<Blob>{
 if(attachment==='ods')return readPracticeOdsResponse(response,signal,assetId(hash));
 const type=response.headers.get('content-type')?.split(';')[0].trim();
 if(attachment?type!=='text/plain':type!=='image/png'&&type!=='image/jpeg'){void response.body?.cancel().catch(()=>{});return Promise.reject(Error('Формат материала недоступен.'));}
 return readVerifiedMediaResponse(response,type as 'image/png'|'image/jpeg'|'text/plain',signal,assetId(hash));
}
