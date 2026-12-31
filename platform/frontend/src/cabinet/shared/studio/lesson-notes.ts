import {annotationSurfaceParts} from './annotation-model';
import type {StudioVisibleBlock,StudioPublishedView} from './document';
import {validStudioInkSnapshot,type StudioInkSnapshot} from './drawing-model';
import type {StudioRuntimeSnapshot,StudioVisibleInk} from './realtime-state';

type NoteInk=Readonly<{label:string;layers:readonly StudioInkSnapshot[]}>;
type NoteBlock=Readonly<{heading:string;text:string;ink:readonly NoteInk[]}>;
export type LessonNotes=Readonly<{title:string;version:number;pages:readonly {number:number;blocks:readonly NoteBlock[]}[]}>;
export type LessonNotesSelection=Readonly<{pageId?:string;surface?:string}>;
const own=(ink:StudioVisibleInk|undefined)=>ink?.own??[];
// Every published block has a deliberately bounded, text-only public projection.
// Never clone a DOM, raw document, rubric, media URL, IDs, player state or answer history.
function description(block:StudioVisibleBlock,parameters:Readonly<Record<string,number>>):[string,string]{
 switch(block.type){
  case 'theory':return ['Теория',block.config.text];
  case 'numeric-question':return ['Задача',block.config.prompt];
  case 'graph':{
   const p=block.config.parameter,value=parameters[block.id];
   return ['График',block.config.label+(p?'\nПараметр '+p.label+': '+(Number.isFinite(value)?value:p.initial):'')];
  }
  case 'geometry':return ['Геометрия',block.config.label+'\nТочки: '+block.config.points.map(p=>p.label).join(', ')];
  case 'geometry-3d':return ['Пространственная фигура','Интерактивная модель открывается в оригинале урока.'];
  case 'drawing':return [block.config.label,block.config.prompt];
  case 'media':return ['Материал',block.config.label+'\nФайл доступен отдельно в самом уроке.'];
  case 'proof-practice':return ['Доказательство',block.config.given+'\n'+block.config.goal];
  case 'matching':return ['Сопоставление',block.config.prompt];
  case 'maze':return ['Лабиринт',block.config.label+'\nИгровые задания остаются в оригинале урока.'];
  case 'error-detective':return ['Детектив','Игровые задания и проверка остаются в оригинале урока.'];
  case 'safe-quest':return ['Сейф',block.config.label+'\nИгровые задания остаются в оригинале урока.'];
  default:return ['Интерактивный материал','Задание остаётся в оригинале урока.'];
 }
}
export function noteSurfaces(document:StudioPublishedView,snapshot:StudioRuntimeSnapshot,role:'teacher'|'student'){
 const keys=new Set([...Object.keys(snapshot.sharedAnnotations),...(role==='student'?Object.keys(snapshot.personalAnnotations):[])]);
 return [...keys].sort().map(key=>({key,parts:annotationSurfaceParts(document,key)})).filter((entry):entry is {key:string;parts:NonNullable<ReturnType<typeof annotationSurfaceParts>>}=>!!entry.parts&&entry.parts.sceneIndex!==undefined);
}
export function buildLessonNotes(document:StudioPublishedView,version:number,snapshot:StudioRuntimeSnapshot,role:'teacher'|'student',selection:LessonNotesSelection={}):LessonNotes{
 if(snapshot.status!=='ready'||!Number.isSafeInteger(version)||version<1||version>40)throw Error('Дождитесь сохранения изменений.');
 const surface=selection.surface?annotationSurfaceParts(document,selection.surface):null;
 if(selection.surface&&(!surface||!noteSurfaces(document,snapshot,role).some(s=>s.key===selection.surface)))throw Error('Этап недоступен.');
 const page=document.pages.findIndex(p=>p.id===selection.pageId);
 if(selection.pageId&&page<0||surface&&selection.pageId&&surface.pageIndex!==page)throw Error('Страница недоступна.');
 let points=0;
 function layer(strokes:unknown):StudioInkSnapshot{
  if(!validStudioInkSnapshot(strokes))throw Error('Не удалось проверить рисунки.');
  points+=strokes.reduce((n,stroke)=>n+stroke.length,0);
  if(points>40000)throw Error('Много рисунков. Выберите отдельную страницу или этап.');
  return strokes.map(stroke=>stroke.map(([x,y])=>[x,y] as const));
 }
 function merge(result:NoteInk[],label:string,shared:StudioVisibleInk|undefined,personal:StudioVisibleInk|undefined){
  // Shared peers are already admitted to the current classroom stream. They
  // stay anonymous and are composed in the same coordinates, not split into
  // unrelated drawings. Private peers never enter the export.
  const common=[layer(own(shared)),...(shared?.peers??[]).map(layer)].filter(x=>x.length);
  if(common.length)result.push({label:label+' · общий экран',layers:common});
  if(role==='student'){const mine=layer(own(personal));if(mine.length)result.push({label:label+' · мои личные линии',layers:[mine]});}
 }
 const pages=document.pages.flatMap((p,pi)=>{
  if(surface&&pi!==surface.pageIndex||selection.pageId&&pi!==page)return [];
  const blocks=p.blocks.flatMap((b,bi)=>{
   if(surface&&bi!==surface.blockIndex)return [];
   const [heading,text]=description(b,snapshot.sharedParameters);const ink:NoteInk[]=[];
   if(!surface&&b.type==='drawing')merge(ink,'Поле рисования',snapshot.sharedInk[b.id],snapshot.personalInk[b.id]);
   const keys=new Set([...Object.keys(snapshot.sharedAnnotations),...(role==='student'?Object.keys(snapshot.personalAnnotations):[])]);
   for(const key of [...keys].sort()){
    const parsed=annotationSurfaceParts(document,key);if(!parsed||parsed.pageIndex!==pi||parsed.blockIndex!==bi||selection.surface&&key!==selection.surface)continue;
    merge(ink,parsed.sceneIndex===undefined?'Поверх задания':'Игровой этап '+(parsed.sceneIndex+1),snapshot.sharedAnnotations[key],snapshot.personalAnnotations[key]);
   }
   return [{heading,text,ink}];
  });
  return [{number:pi+1,blocks}];
 });
 return {title:document.title,version,pages};
}
const escape=(text:string)=>text.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
function inkSvg(layers:readonly StudioInkSnapshot[]){if(!layers.every(validStudioInkSnapshot))throw Error('Не удалось проверить рисунки.');return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Рисунок" viewBox="0 0 1000 600">'+layers.flatMap(strokes=>strokes.map(s=>s.length===1?`<circle cx="${s[0]![0]}" cy="${s[0]![1]}" r="3"/>`:`<polyline points="${s.map(([x,y])=>x+','+y).join(' ')}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`)).join('')+'</svg>';}
export function printLessonNotes(notes:LessonNotes){
 // Inert self-contained HTML. No executable script, remote resources, IDs,
 // credentials or injected attributes. Browser print can save it as PDF.
 return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>'+escape(notes.title)+'</title><style>@page{size:A4;margin:16mm}body{font:15px/1.5 system-ui,sans-serif;color:#14202b;background:white;max-width:760px;margin:32px auto;padding:0 12px}h1{font-size:26px;margin:0}h2{font-size:20px;border-bottom:1px solid #c9cdd2}h3{font-size:16px;margin-bottom:4px}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}article{margin:14px 0}figure{break-inside:avoid;margin:12px 0}svg{display:block;width:100%;max-height:210px;border:1px solid #aeb8c2;color:#253242}figcaption{font-size:13px;font-weight:600}small{color:#394956}@media print{body{margin:0;padding:0}}</style></head><body><header><h1>'+escape(notes.title)+'</h1><p>Опубликованная версия '+notes.version+'</p><small>Текстовый конспект и рисунки. Доска, интерактивные модели, прикреплённые файлы и результаты игр остаются в оригинале урока. Для PDF откройте «Печать» → «Сохранить как PDF».</small></header>'+notes.pages.map(p=>'<section><h2>Страница '+p.number+'</h2>'+p.blocks.map(b=>'<article><h3>'+escape(b.heading)+'</h3><p>'+escape(b.text)+'</p>'+b.ink.map(i=>'<figure><figcaption>'+escape(i.label)+'</figcaption>'+inkSvg(i.layers)+'</figure>').join('')+'</article>').join('')+'</section>').join('')+'</body></html>';
}
