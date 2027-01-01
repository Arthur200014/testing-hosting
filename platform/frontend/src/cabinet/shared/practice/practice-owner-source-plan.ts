export type SourcePlan={plan:string|null;descriptorSha256:string;source:{pdfSha256:string;pdfBytes:number;title:string;edition:string;exam:string;physicalPages:number;sourceKind?:string;sourceIndexKind?:string;representation?:string;officialFipiPerCardIdentityVerified?:boolean;officialPublic?:{sourceDocumentUrl:string;sourceZipSha256:string;zipMember:string;documentKind:string;year:number}|null};canApply:boolean;expiresAt:string;alreadyRegistered:boolean;bankId:string};
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function sourceBankId(source:SourcePlan['source']):string|null{
 if(source.sourceKind==='official-public-exam-document'){
  const o=source.officialPublic;if(source.sourceIndexKind!=='native-official-public-task-v1'||source.representation!=='native-pdf'||source.officialFipiPerCardIdentityVerified!==false||!o||!sha(o.sourceZipSha256)||typeof o.zipMember!=='string'||!o.zipMember.trim()||!['official-demonstration-variant','official-open-exam-variant'].includes(o.documentKind)||!Number.isSafeInteger(o.year)||String(o.year)!==source.edition)return null;
  try{const u=new URL(o.sourceDocumentUrl);if(u.protocol!=='https:'||u.hostname!=='doc.fipi.ru'||u.username||u.password||u.port||u.search||u.hash||!u.pathname.endsWith('.zip'))return null;}catch{return null;}
  return 'official-public-pdf-sha256:'+source.pdfSha256;
 }
 if(source.officialPublic!=null||source.sourceIndexKind==='native-official-public-task-v1')return null;
 // Existing source categories and old response shape retain their original namespace.
 if(source.sourceKind!=null&&!['author-collection','exam-project','authorial-task-collection'].includes(source.sourceKind))return null;
 return 'user-pdf-sha256:'+source.pdfSha256;
}
export function readSourcePlan(x:unknown,fileSize:number,pdfSha256:string,descriptorSha256:string,now=Date.now()):SourcePlan{
 const p=x as SourcePlan|null;if(!p||!p.source||!sha(p.source.pdfSha256)||!sha(p.descriptorSha256)||p.source.pdfSha256!==pdfSha256||p.descriptorSha256!==descriptorSha256||p.source.pdfBytes!==fileSize||typeof p.source.title!=='string'||typeof p.source.edition!=='string'||typeof p.source.exam!=='string'||!Number.isSafeInteger(p.source.physicalPages)||p.source.physicalPages<1||typeof p.bankId!=='string'||p.bankId!==sourceBankId(p.source)||typeof p.canApply!=='boolean'||typeof p.alreadyRegistered!=='boolean'||typeof p.expiresAt!=='string'||!Number.isFinite(Date.parse(p.expiresAt))||Date.parse(p.expiresAt)<=now)throw Error('Источник не подтверждён сервером.');
 if(p.canApply?(typeof p.plan!=='string'||!/^\d{9,14}:[a-f0-9]{64}:[a-f0-9]{64}:[a-f0-9]{64}$/.test(p.plan)||p.plan.split(':')[1]!==p.source.pdfSha256||p.plan.split(':')[2]!==p.descriptorSha256):p.plan!==null)throw Error('План источника не совпадает.');return p;
}
