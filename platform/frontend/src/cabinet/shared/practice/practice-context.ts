import type {Catalog,Track,Topic} from './practice-api';
import {groupPracticeNumbers,practiceTaxonomyOptions} from './practice-presets';

/** Optional explicit context from an authenticated cabinet. Display names never map to tracks. */
export type PracticeContext=Readonly<{
 origin?:'class'|'student'|'lesson'|'calendar'|'home';
 classId?:string;membershipId?:string;lessonId?:string;programId?:string;programCode?:string;
 track?:Track;number?:number;topic?:string;subtopic?:string;label?:string;
 mode?:'constructor'|'bank'|'variants'|'skills';
}>;
export const practiceTrackKey=(t:Track)=>JSON.stringify([t.exam,t.subject]);
const eq=(a:Track,b:Track)=>practiceTrackKey(a)===practiceTrackKey(b);
const codeOf=(code:string|undefined)=>code?.trim().toUpperCase().replace(/-/g,'_')??'';
function matchingExam(code:string):readonly string[]|null {
 switch(code){
 case 'OGE_MATH':return ['ОГЭ'];
 // The original importing contract names the family EGE_MATH; it does not encode the level.
 case 'EGE_MATH':return ['ЕГЭ','ЕГЭ (профильный уровень)','ЕГЭ (базовый уровень)'];
 case 'EGE_PROFILE':case 'EGE_MATH_PROFILE':return ['ЕГЭ (профильный уровень)'];
 case 'EGE_BASE':case 'EGE_MATH_BASE':return ['ЕГЭ (базовый уровень)'];
 default:return null;
 }
}
/** Only an exact supplied track or a single compatible candidate resolves automatically. */
export function resolvePracticeTrack(catalog:Catalog,context?:PracticeContext|null):Track|null {
 if(context?.track)return catalog.tracks.find(t=>eq(t,context.track!))??null;
 const exams=matchingExam(codeOf(context?.programCode));
 if(exams){
  const matches=catalog.tracks.filter(t=>t.subject==='Математика'&&exams.includes(t.exam));
  return matches.length===1?matches[0]!:null;
 }
 return catalog.tracks.length===1?catalog.tracks[0]!:null;
}
export function practiceContextScope(context?:PracticeContext|null):string{
 return JSON.stringify([context?.origin??'',context?.classId??'',context?.membershipId??'',context?.lessonId??'',context?.programId??'',context?.programCode??'',context?.track??null,context?.number??null,context?.topic??null,context?.subtopic??null,context?.mode??'']);
}
export function initialPracticeBank(track:Track,topics:Topic[],context?:PracticeContext|null){
 const groups=groupPracticeNumbers(track,topics);
 const number=groups.some(g=>g.number===context?.number)?String(context!.number):'';
 // Interpret taxonomy only within an explicitly validated number. An unknown subtopic is not replaced with a different one.
 const options=number?practiceTaxonomyOptions(track,topics,Number(number)):[];
 const scope=options.find(o=>o.topic===context?.topic&&(o.subtopic??'')===(context?.subtopic??''))?.value??'';
 return {number,scope};
}
