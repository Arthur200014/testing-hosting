import {createStudioBlock,createParameterLesson,studioLimits,studioMediaLimits,studioRegistry,type StudioBlock,type StudioBlockType,type StudioDocument,type StudioPage} from '../../shared/studio/document';
import {studioDrawingLimits} from '../../shared/studio/drawing-model';
import {createMazeRow,writeMazeComposition,type MazeAuthorBlock} from './studio-maze-author';

// A scene preset is an authoring-time declaration. It compiles into the existing
// v1 page + block order, without writing new layout fields into a pinned revision.
// A future renderer mechanic is listed only if the shared registry supports it.
type PresetBlockType=StudioBlockType|'maze'|'error-detective'|'safe-quest'|'proof-bridge';
export const scenePresets=[
 {id:'explanation',title:'Теория',description:'Короткое объяснение или разобранный пример.',slots:['theory'],category:'Объяснение'},
 {id:'guided-check',title:'Теория и задача',description:'Объяснение → числовой ответ с проверкой.',slots:['theory','numeric-question'],category:'Практика'},
 {id:'numeric',title:'Числовая задача',description:'Условие и собственный ключ ответа.',slots:['numeric-question'],category:'Практика'},
 {id:'pairs',title:'Сопоставление',description:'Соединить понятия или формулы. Локальная тренировка.',slots:['matching'],category:'Игра'},
 {id:'proof',title:'Шаги доказательства',description:'Дано, цель и план рассуждения. Ручная проверка.',slots:['proof-practice'],category:'Практика'},
 {id:'parameter',title:'График и параметр',description:'Разобраться с графиком и проверить вывод.',slots:['theory','graph','numeric-question'],category:'Исследование'},
 {id:'planar',title:'Чертёж и решение',description:'Геометрическая фигура и поле для построения.',slots:['geometry','drawing'],category:'Исследование'},
 {id:'spatial',title:'Стереометрия',description:'Вращаемая фигура и вопрос для ученика.',slots:['geometry-3d','numeric-question'],category:'Исследование'},
 {id:'material',title:'Материал и решение',description:'Файл из библиотеки с собственной задачей.',slots:['media','numeric-question'],category:'Практика'},
 {id:'maze',title:'Лабиринт ответов',description:'Решение открывает шаг; ошибка ведёт к объяснению.',slots:['maze'],category:'Игра'},
 {id:'detective',title:'Математический детектив',description:'Найдите ошибку в решении и объясните исправление.',slots:['error-detective'],category:'Игра'},
 {id:'math-sort',title:'Математическая сортировка',description:'Распредели карточки по математическим категориям и исправляй ошибки.',slots:['math-sort'],category:'Игра'},
 {id:'proof-bridge',title:'Мост доказательств',description:'Соедини доказанные утверждения, теоремы и цели.',slots:['proof-bridge'],category:'Игра'},
 {id:'safe',title:'Математический сейф',description:'Решай независимые задания и собирай код.',slots:['safe-quest'],category:'Игра'},
 {id:'factory',title:'Математическая фабрика',description:'Выполни связанные заказы на бумагу, управляй складом и кассой.',slots:['paper-factory'],category:'Игра'},
] as const satisfies readonly {id:string;title:string;description:string;slots:readonly PresetBlockType[];category:string}[];
export type ScenePreset=typeof scenePresets[number];
export type ScenePresetId=ScenePreset['id'];
export type IdFactory=()=>string;
export const activeScenePresets=()=>scenePresets.filter(p=>p.slots.every(type=>Object.hasOwn(studioRegistry,type)));
export function scenePresetById(id:ScenePresetId):ScenePreset|undefined{return activeScenePresets().find(p=>p.id===id);}

// Slot prompts are not answer keys. In a content-neutral authoring preset,
// an unfinished exercise must fail the existing document validator rather than
// silently become a valid numeric task with the usual default answer of zero.
function makeSlot(type:PresetBlockType,makeId:IdFactory):StudioBlock{
 if(!Object.hasOwn(studioRegistry,type))throw Error('Недоступный тип блока');
 const block=createStudioBlock(type as StudioBlockType,makeId());
 if(type==='maze'){const maze=block as unknown as MazeAuthorBlock;const finish={id:makeId(),kind:'finish' as const,text:'Маршрут завершён.'};return writeMazeComposition(maze,{rows:[createMazeRow(makeId)],finish}) as unknown as StudioBlock;}
 switch(block.type){
  case 'theory':return {...block,config:{text:''}};
  case 'numeric-question':return {...block,config:{prompt:''},rubric:{correctAnswer:NaN,tolerance:0}};
  case 'matching':return {...block,config:{prompt:'Соотнесите элементы.',pairs:[{id:makeId(),left:'',right:''},{id:makeId(),left:'',right:''}]}};
  case 'proof-practice':return {...block,config:{given:'',goal:'',steps:[{id:makeId(),label:''}]}};
  default:return block;
 }
}
export function createScene(preset:ScenePreset,makeId:IdFactory):StudioPage{
 const id=makeId();
 // The explicitly named parameter example is a complete, verified starter.
 // It is distinct from the otherwise content-neutral manual scene templates.
 if(preset.id==='parameter')return createParameterLesson(id,[makeId(),makeId(),makeId()]).pages[0]!;
 return {id,blocks:preset.slots.map(type=>makeSlot(type,makeId))};
}
export function createComposition(preset:ScenePreset,makeId:IdFactory):StudioDocument{
 const page=createScene(preset,makeId);
 return {schemaVersion:1,title:preset.id==='parameter'?'Параметр как уровень графика':preset.title,pages:[page]};
}
export function sceneName(page:StudioPage):string{
 return activeScenePresets().find(p=>p.slots.length===page.blocks.length&&p.slots.every((type,i)=>type===page.blocks[i]?.type))?.title??'Своя сцена';
}
export function slotName(type:PresetBlockType):string{
 const roles:Record<string,string>={theory:'Объяснение','numeric-question':'Условие и ответ',graph:'График',geometry:'Чертёж','geometry-3d':'Пространственная фигура','proof-practice':'Доказательство',matching:'Пары',drawing:'Поле решения',media:'Учебный материал',maze:'Маршрут и вопросы','error-detective':'Разбор ошибки','safe-quest':'Код и задания','paper-factory':'Склад и заказы','proof-bridge':'Утверждения и основания','math-sort':'Карточки и корзины'};
 return roles[type]??'Компонент';
}
export function slotSummary(block:StudioBlock):string{
 // A short content summary never displays private numeric keys or pair answers.
 const config=block.config as Record<string,unknown>;
 const value=typeof config.prompt==='string'?config.prompt:typeof config.text==='string'?config.text:typeof config.label==='string'?config.label:typeof config.title==='string'?config.title:typeof config.given==='string'?config.given:'';
 return value.trim().replace(/\s+/g,' ').slice(0,120)||'Заполните содержимое';
}
function blockTotals(document:StudioDocument){
 const all=document.pages.flatMap(p=>p.blocks);
 return {all:all.length,drawing:all.filter(b=>b.type==='drawing').length,media:all.filter(b=>b.type==='media').length};
}
export function mayAppendBlocks(document:StudioDocument,types:readonly PresetBlockType[],pageId?:string):boolean{
 if(types.length<1||types.length>studioLimits.blocksPerPage||types.some(type=>!Object.hasOwn(studioRegistry,type)))return false;
 const counts=blockTotals(document),page=pageId===undefined?undefined:document.pages.find(p=>p.id===pageId);
 if(pageId!==undefined&&!page)return false;
 if(page&&page.blocks.length+types.length>studioLimits.blocksPerPage)return false;
 if(!page&&document.pages.length>=studioLimits.pages)return false;
 return counts.all+types.length<=studioLimits.totalBlocks&&counts.drawing+types.filter(t=>t==='drawing').length<=studioDrawingLimits.blocks&&counts.media+types.filter(t=>t==='media').length<=studioMediaLimits.blocks;
}
export function insertScene(document:StudioDocument,afterId:string,page:StudioPage):StudioDocument{
 const index=document.pages.findIndex(p=>p.id===afterId);
 if(index<0||document.pages.some(p=>p.id===page.id)||!mayAppendBlocks(document,page.blocks.map(b=>b.type)))return document;
 const used=new Set(document.pages.flatMap(p=>[p.id,...p.blocks.map(b=>b.id)])),nextIds=[page.id,...page.blocks.map(b=>b.id)];
 if(new Set(nextIds).size!==nextIds.length||nextIds.some(id=>used.has(id)))return document;
 return {...document,pages:[...document.pages.slice(0,index+1),page,...document.pages.slice(index+1)]};
}
export function moveScene(document:StudioDocument,pageId:string,offset:-1|1):StudioDocument{
 const index=document.pages.findIndex(p=>p.id===pageId),to=index+offset;
 if(index<0||to<0||to>=document.pages.length)return document;
 const pages=[...document.pages];pages.splice(to,0,pages.splice(index,1)[0]!);
 return {...document,pages};
}
export function copyScene(document:StudioDocument,pageId:string,makeId:IdFactory):{document:StudioDocument;pageId:string}|null{
 const original=document.pages.find(p=>p.id===pageId);
 if(!original||!mayAppendBlocks(document,original.blocks.map(b=>b.type)))return null;
 // Deep copied configs retain only block-local point/step/node identifiers;
 // new document-wide page/block IDs prevent cross-scene attempts from aliasing.
 const page:StudioPage={id:makeId(),blocks:original.blocks.map(block=>({...structuredClone(block),id:makeId()}))};
 const next=insertScene(document,pageId,page);
 return next===document?null:{document:next,pageId:page.id};
}

// Reuse a saved lesson as an independent local draft. The source document and
// its published revisions remain unchanged. Internal config IDs are local to blocks.
export function copyLesson(document:StudioDocument,makeId:IdFactory):StudioDocument{
 const title=[...'Копия: '+document.title].slice(0,studioLimits.title).join('');
 return {schemaVersion:1,title,pages:document.pages.map(page=>({id:makeId(),blocks:page.blocks.map(block=>({...structuredClone(block),id:makeId()}))}))};
}
