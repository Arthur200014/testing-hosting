import {PracticeDuplicateSuppressionPanel} from './PracticeDuplicateSuppressionPanel';
import {PracticeOfficialFipiMembershipPanel} from './PracticeOfficialFipiMembershipPanel';
import {PracticeReviewedClassificationPanel} from './PracticeReviewedClassificationPanel';
import {PracticeReviewedSolutionsPanel} from './PracticeReviewedSolutionsPanel';
import {PracticeBankPurgePanel} from './PracticeBankPurgePanel';
type Request=(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;
type Send=(f:File,p:string|null,s:AbortSignal,k:'metadata')=>Promise<unknown>;
// Mounted only for the existing primary-site workspace owner. The module URL
// is not authorization; all requests retain their existing server-side checks.
export default function PracticeOwnerMaintenance({send,request,onImported}:{send:Send;request:Request;onImported:()=>void}){
 return <><PracticeOfficialFipiMembershipPanel send={send} onImported={onImported}/><PracticeDuplicateSuppressionPanel request={request} onImported={onImported}/><PracticeReviewedClassificationPanel request={request} onImported={onImported}/><PracticeReviewedSolutionsPanel request={request} onImported={onImported}/><PracticeBankPurgePanel request={request} onImported={onImported}/></>;
}
