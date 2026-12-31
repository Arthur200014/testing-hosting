import {createPaperFactory,validatePaperConfig,validatePaperRubric,type StudioPaperFactory,type VisiblePaperFactory} from './paper-factory-model';
export type {StudioPaperFactory,VisiblePaperFactory} from './paper-factory-model';
import {createStudioMathSort,validateSortConfig,validateSortPublicConfig,validateSortRubric,type SortConfig,type StudioMathSort,type StudioVisibleMathSort} from './math-sort-model';
export type {StudioMathSort,StudioVisibleMathSort} from './math-sort-model';
import {createStudioProofBridge,validateBridgeConfig,validateBridgePublicConfig,validateBridgeRubric,type BridgeConfig,type StudioProofBridge,type StudioVisibleProofBridge} from './proof-bridge-model';
export type {StudioProofBridge,StudioVisibleProofBridge} from './proof-bridge-model';
import {createSafeQuest,validateSafeConfig,validateSafeRubric,type SafeConfig,type StudioSafeQuest,type VisibleSafeQuest} from './safe-quest-model';
export type {StudioSafeQuest,VisibleSafeQuest} from './safe-quest-model';
import {createStudioDetective,validateDetectiveConfig,validateDetectivePublicConfig,validateDetectiveRubric,type DetectiveConfig,type StudioDetective,type StudioVisibleDetective} from './detective-model';
export type {StudioDetective,StudioVisibleDetective} from './detective-model';
import {createStudioMaze,validateMazeConfig,validateMazeRubric,type MazeConfig,type StudioMaze,type StudioVisibleMaze} from './maze-model';
export type {StudioMaze,StudioVisibleMaze} from './maze-model';
import {studioDrawingLimits,type StudioDrawingConfig} from './drawing-model';
import {createStudioGeometryPreset,studioGeometryLimits as studioGeometry3DLimits,type StudioGeometryConfig as StudioGeometry3DConfig} from './geometry-model';
/** Declarative SA-10 v1. Keep parity with studio-document-v1.schema.json and StudioDocument.cs. */
export type StudioPoint={x:number;y:number};
export type StudioParameter={label:string;min:number;max:number;step:number;initial:number};
type StudioBlockBase<T extends string,C>={id:string;type:T;version:1;config:C};
export type StudioTheory=StudioBlockBase<'theory',{text:string}>;
export type StudioGraph=StudioBlockBase<'graph',{label:string;points:StudioPoint[];parameter?:StudioParameter}>;
export type StudioGeometryPoint={id:string;label:string;x:number;y:number};
export type StudioGeometryConfig={label:string;points:StudioGeometryPoint[];lines:{from:string;to:string}[];circles:{center:string;radius:number}[]};
export type StudioGeometry=StudioBlockBase<'geometry',StudioGeometryConfig>;
export const studioGeometryLimits={points:32,lines:48,circles:16,label:24,coordinate:10000,minRadius:1e-6} as const;
export type StudioGeometry3D=StudioBlockBase<'geometry-3d',StudioGeometry3DConfig>;
export type StudioProofPracticeConfig={given:string;goal:string;steps:{id:string;label:string;hint?:string}[]};
export type StudioMatchingConfig={prompt:string;pairs:{id:string;left:string;right:string}[]};
export type StudioProofPractice=StudioBlockBase<'proof-practice',StudioProofPracticeConfig>;
export type StudioMatching=StudioBlockBase<'matching',StudioMatchingConfig>;
export const studioPracticeLimits={proofText:1600,steps:16,stepLabel:300,hint:500,gamePrompt:1000,pairs:12,pairText:200} as const;
export type StudioDrawing=StudioBlockBase<'drawing',StudioDrawingConfig>;
export type StudioMediaType='application/pdf'|'image/png'|'image/jpeg';
export type StudioVisibleMediaConfig={label:string;contentType:StudioMediaType};
export type StudioMediaConfig=StudioVisibleMediaConfig&{fileId:string;sha256:string};
export type StudioMedia=StudioBlockBase<'media',StudioMediaConfig>;
export type StudioVisibleMedia=StudioBlockBase<'media',StudioVisibleMediaConfig>;
export const studioMediaLimits={blocks:8,label:140} as const;
export type StudioNumericPrompt=StudioBlockBase<'numeric-question',{prompt:string}>;
export type StudioRubric={correctAnswer:number;tolerance:number};
export type StudioQuestion=StudioNumericPrompt&{rubric:StudioRubric};
export type StudioBlock=StudioTheory|StudioGraph|StudioGeometry|StudioGeometry3D|StudioProofPractice|StudioMatching|StudioDrawing|StudioMedia|StudioQuestion|StudioMaze|StudioDetective|StudioSafeQuest|StudioProofBridge|StudioPaperFactory|StudioMathSort;
export type StudioVisibleBlock=StudioTheory|StudioGraph|StudioGeometry|StudioGeometry3D|StudioProofPractice|StudioMatching|StudioDrawing|StudioVisibleMedia|StudioNumericPrompt|StudioVisibleMaze|StudioVisibleDetective|VisibleSafeQuest|StudioVisibleProofBridge|VisiblePaperFactory|StudioVisibleMathSort;
export type StudioBlockType=StudioBlock['type'];
export type StudioPage={id:string;blocks:StudioBlock[]};
export type StudioDocument={schemaVersion:1;title:string;pages:StudioPage[]};
export type StudioPublishedView={schemaVersion:1;title:string;pages:{id:string;blocks:StudioVisibleBlock[]}[]};
export type StudioDocumentIssue=Readonly<{code:string;path:string}>;
export const studioLimits={bytes:64*1024,pages:16,blocksPerPage:24,totalBlocks:128,id:64,title:140,text:8000,prompt:2000,points:64} as const;
const magnitude=1_000_000_000;
const identifier=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const unsafe=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:\/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?\/?>|[!?])/;
const loneSurrogate=/[\uD800-\uDFFF]/u;
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const issue=(code:string,path:string):StudioDocumentIssue=>({code,path});
const range=(value:unknown,min:number,max:number):value is number=>
 typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max&&(value===0||Math.abs(value)>=1e-12);
const count=(value:unknown,min:number,max:number):value is unknown[]=>Array.isArray(value)&&value.length>=min&&value.length<=max;
function shape(value:unknown,path:string,required:readonly string[],optional?:string):StudioDocumentIssue|undefined{
 if(!object(value))return issue('shape',path);
 if(Object.keys(value).some(key=>!required.includes(key)&&key!==optional))return issue('unexpected_field',path);
 const missing=required.find(key=>!Object.hasOwn(value,key));
 return missing?issue('missing_field',path+'.'+missing):undefined;
}
function text(value:unknown,path:string,max:number):StudioDocumentIssue|undefined{
 if(typeof value!=='string'||value.trim().length===0||loneSurrogate.test(value)||[...value].length>max)return issue('invalid_text',path);
 return unsafe.test(value)?issue('unsafe_text',path):undefined;
}
function validId(value:unknown,path:string,ids:Set<string>):StudioDocumentIssue|undefined{
 // JS $ matches before a trailing line break; reject it explicitly.
 if(typeof value!=='string'||!identifier.test(value)||/\s/.test(value))return issue('invalid_id',path);
 if(ids.has(value))return issue('duplicate_id',path);
 ids.add(value);
}
const isStepCount=(count:number,min:number)=>{
 const n=Math.round(count);
 return n>=min&&n<=1000&&Math.abs(count-n)<=1e-8;
};
function parameter(value:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(value,path,['label','min','max','step','initial']);
 if(malformed)return malformed;
 const {label,min,max,step,initial}=value as Record<string,unknown>;
 const labelIssue=text(label,path+'.label',40);
 if(labelIssue)return labelIssue;
 if(!range(min,-100,100)||!range(max,-100,100)||!range(step,0,200)||!range(initial,-100,100)||
 min>=max||step<=0||initial<min||initial>max||!isStepCount((max-min)/step,1)||!isStepCount((initial-min)/step,0))return issue('invalid_parameter',path);
}
function theory(config:unknown,path:string):StudioDocumentIssue|undefined{
 return shape(config,path,['text'])??text((config as Record<string,unknown>).text,path+'.text',studioLimits.text);
}
function question(config:unknown,path:string):StudioDocumentIssue|undefined{
 return shape(config,path,['prompt'])??text((config as Record<string,unknown>).prompt,path+'.prompt',studioLimits.prompt);
}
function graph(config:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,['label','points'],'parameter');
 if(malformed)return malformed;
 const value=config as Record<string,unknown>;
 const labelIssue=text(value.label,path+'.label',140);
 if(labelIssue)return labelIssue;
 if(!count(value.points,2,studioLimits.points))return issue('limit',path+'.points');
 let prev=-Infinity;
 for(const [index,entry] of value.points.entries()){
  const pointPath=path+'.points['+index+']';
  const malformedPoint=shape(entry,pointPath,['x','y']);
  if(malformedPoint)return malformedPoint;
  const {x,y}=entry as Record<string,unknown>;
  if(!range(x,-magnitude,magnitude))return issue('invalid_number',pointPath+'.x');
  if(!range(y,-magnitude,magnitude))return issue('invalid_number',pointPath+'.y');
  if(x<=prev)return issue('unordered_points',pointPath+'.x');
  prev=x;
 }
 if(Object.hasOwn(value,'parameter'))return parameter(value.parameter,path+'.parameter');
}
function geometry(config:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,['label','points','lines','circles']);
 if(malformed)return malformed;
 const value=config as Record<string,unknown>,limit=studioGeometryLimits;
 const labelIssue=text(value.label,path+'.label',140);
 if(labelIssue)return labelIssue;
 if(!count(value.points,1,limit.points))return issue('limit',path+'.points');
 if(!count(value.lines,0,limit.lines))return issue('limit',path+'.lines');
 if(!count(value.circles,0,limit.circles))return issue('limit',path+'.circles');
 // Point identifiers, labels and non-overlapping positions are local to a diagram.
 const ids=new Set<string>(),labels=new Set<string>(),positions=new Set<string>();
 for(const [index,entry] of value.points.entries()){
  const pointPath=path+'.points['+index+']';
  const pointShape=shape(entry,pointPath,['id','label','x','y']);
  if(pointShape)return pointShape;
  const {id,label,x,y}=entry as Record<string,unknown>;
  const idIssue=validId(id,pointPath+'.id',ids);
  if(idIssue)return idIssue;
  const badLabel=text(label,pointPath+'.label',limit.label);
  if(badLabel)return badLabel;
  const name=label as string;
  if(labels.has(name))return issue('duplicate_label',pointPath+'.label');
  labels.add(name);
  if(!range(x,-limit.coordinate,limit.coordinate))return issue('invalid_number',pointPath+'.x');
  if(!range(y,-limit.coordinate,limit.coordinate))return issue('invalid_number',pointPath+'.y');
  const position=x+'|'+y;
  if(positions.has(position))return issue('coincident_point',pointPath);
  positions.add(position);
 }
 const lines=new Set<string>();
 for(const [index,entry] of value.lines.entries()){
  const linePath=path+'.lines['+index+']';
  const lineShape=shape(entry,linePath,['from','to']);
  if(lineShape)return lineShape;
  const {from,to}=entry as Record<string,unknown>;
  if(typeof from!=='string'||typeof to!=='string'||!ids.has(from)||!ids.has(to)||from===to)return issue('invalid_reference',linePath);
  const key=[from,to].sort().join('|'); // point IDs cannot contain "|" 
  if(lines.has(key))return issue('duplicate_shape',linePath);
  lines.add(key);
 }
 const circles=new Set<string>();
 for(const [index,entry] of value.circles.entries()){
  const circlePath=path+'.circles['+index+']';
  const circleShape=shape(entry,circlePath,['center','radius']);
  if(circleShape)return circleShape;
  const {center,radius}=entry as Record<string,unknown>;
  if(typeof center!=='string'||!ids.has(center))return issue('invalid_reference',circlePath+'.center');
  if(!range(radius,limit.minRadius,limit.coordinate))return issue('invalid_number',circlePath+'.radius');
  const key=center+'|'+radius;
  if(circles.has(key))return issue('duplicate_shape',circlePath);
  circles.add(key);
 }
}
function geometry3d(config:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,['label','vertices','edges']);
 if(malformed)return malformed;
 const value=config as Record<string,unknown>,limit=studioGeometry3DLimits;
 const labelIssue=text(value.label,path+'.label',120);
 if(labelIssue)return labelIssue;
 if(!count(value.vertices,2,limit.vertices))return issue('limit',path+'.vertices');
 if(!count(value.edges,1,limit.edges))return issue('limit',path+'.edges');
 const labels=new Set<string>(),positions=new Set<string>();
 for(const [index,entry] of value.vertices.entries()){
  const p=path+'.vertices['+index+']';
  const malformed=shape(entry,p,['label','x','y','z']);
  if(malformed)return malformed;
  const {label,x,y,z}=entry as Record<string,unknown>;
  const invalid=text(label,p+'.label',limit.vertexLabel);
  if(invalid)return invalid;
  const name=label as string;
  if(labels.has(name))return issue('duplicate_label',p+'.label');
  labels.add(name);
  if(!range(x,-limit.coordinate,limit.coordinate))return issue('invalid_number',p+'.x');
  if(!range(y,-limit.coordinate,limit.coordinate))return issue('invalid_number',p+'.y');
  if(!range(z,-limit.coordinate,limit.coordinate))return issue('invalid_number',p+'.z');
  const key=x+'|'+y+'|'+z;
  if(positions.has(key))return issue('coincident_point',p);
  positions.add(key);
 }
 const edges=new Set<string>();
 for(const [index,entry] of value.edges.entries()){
  const p=path+'.edges['+index+']';
  const malformed=shape(entry,p,['from','to']);
  if(malformed)return malformed;
  const {from,to}=entry as Record<string,unknown>;
  if(typeof from!=='number'||typeof to!=='number'||!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=value.vertices.length||to>=value.vertices.length||from===to)
   return issue('invalid_reference',p);
  const key=Math.min(from,to)+'|'+Math.max(from,to);
  if(edges.has(key))return issue('duplicate_shape',p);
  edges.add(key);
 }
}
function proofPractice(config:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,['given','goal','steps']);
 if(malformed)return malformed;
 const value=config as Record<string,unknown>,limit=studioPracticeLimits;
 const textIssue=text(value.given,path+'.given',limit.proofText)??text(value.goal,path+'.goal',limit.proofText);
 if(textIssue)return textIssue;
 if(!count(value.steps,1,limit.steps))return issue('limit',path+'.steps');
 const ids=new Set<string>();
 for(const [index,entry] of value.steps.entries()){
  const p=path+'.steps['+index+']';
  const malformed=shape(entry,p,['id','label'],'hint');
  if(malformed)return malformed;
  const {id,label,hint}=entry as Record<string,unknown>;
  const invalid=validId(id,p+'.id',ids)??text(label,p+'.label',limit.stepLabel)??(Object.hasOwn(entry as object,'hint')?text(hint,p+'.hint',limit.hint):undefined);
  if(invalid)return invalid;
 }
}
function matching(config:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,['prompt','pairs']);
 if(malformed)return malformed;
 const value=config as Record<string,unknown>,limit=studioPracticeLimits;
 const promptIssue=text(value.prompt,path+'.prompt',limit.gamePrompt);
 if(promptIssue)return promptIssue;
 if(!count(value.pairs,2,limit.pairs))return issue('limit',path+'.pairs');
 const ids=new Set<string>(),lefts=new Set<string>(),rights=new Set<string>();
 for(const [index,entry] of value.pairs.entries()){
  const p=path+'.pairs['+index+']';
  const malformed=shape(entry,p,['id','left','right']);
  if(malformed)return malformed;
  const {id,left,right}=entry as Record<string,unknown>;
  const invalid=validId(id,p+'.id',ids)??text(left,p+'.left',limit.pairText)??text(right,p+'.right',limit.pairText);
  if(invalid)return invalid;
  const l=left as string,r=right as string;
  if(lefts.has(l))return issue('duplicate_label',p+'.left');
  if(rights.has(r))return issue('duplicate_label',p+'.right');
  lefts.add(l);rights.add(r);
 }
}
function drawing(config:unknown,path:string):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,['label','prompt','grid']);
 if(malformed)return malformed;
 const value=config as Record<string,unknown>;
 return text(value.label,path+'.label',140)??text(value.prompt,path+'.prompt',1000)??(typeof value.grid!=='boolean'?issue('shape',path+'.grid'):undefined);
}
export function isStudioMediaType(value:unknown):value is StudioMediaType{
 return value==='application/pdf'||value==='image/png'||value==='image/jpeg';
}
function mediaConfig(config:unknown,path:string,student=false):StudioDocumentIssue|undefined{
 const malformed=shape(config,path,student?['label','contentType']:['label','contentType','fileId','sha256']);
 if(malformed)return malformed;
 const value=config as Record<string,unknown>;
 const labelIssue=text(value.label,path+'.label',studioMediaLimits.label);
 if(labelIssue)return labelIssue;
 if(!isStudioMediaType(value.contentType))return issue('invalid_media_type',path+'.contentType');
 if(student)return;
 const {fileId,sha256}=value;
 if(typeof fileId!=='string'||fileId.length!==36||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(fileId)||fileId==='00000000-0000-0000-0000-000000000000')
  return issue('invalid_file_reference',path+'.fileId');
 if(typeof sha256!=='string'||sha256.length!==64||!/^[a-f0-9]{64}$/.test(sha256))return issue('invalid_digest',path+'.sha256');
}
function templatePoints():StudioPoint[]{
 return Array.from({length:49},(_,index)=>{const x=(index-24)/8;return {x,y:x*x};});
}
/** Single authoring registry shared by editor type picker and renderer's exhaustive block switch. */
export const studioRegistry={
 'paper-factory':{version:1,label:'Математическая фабрика',validate:validatePaperConfig,create:createPaperFactory},
 'math-sort':{version:1,label:'Математическая сортировка',validate:validateSortConfig,create:createStudioMathSort},
 'proof-bridge':{version:1,label:'Мост доказательств',validate:validateBridgeConfig,create:createStudioProofBridge},
 'safe-quest':{version:1,label:'Квест · сейф',validate:validateSafeConfig,create:createSafeQuest},
 'error-detective':{version:1,label:'Детектив ошибок',validate:validateDetectiveConfig,create:createStudioDetective},
 maze:{version:1,label:'Лабиринт ответов',validate:validateMazeConfig,create:createStudioMaze},
 theory:{version:1,label:'Теория',validate:theory,create:(id:string):StudioTheory=>({id,type:'theory',version:1,config:{text:'Запишите объяснение понятия или разбор примера.'}})},
 'numeric-question':{version:1,label:'Вопрос с числом',validate:question,create:(id:string):StudioQuestion=>({id,type:'numeric-question',version:1,config:{prompt:'Введите числовой ответ.'},rubric:{correctAnswer:0,tolerance:0}})},
 geometry:{version:1,label:'Геометрический чертёж',validate:geometry,create:(id:string):StudioGeometry=>({id,type:'geometry',version:1,config:{
  label:'Треугольник ABC, вписанный в окружность',
  points:[{id:'p-a',label:'A',x:-3,y:0},{id:'p-b',label:'B',x:3,y:0},{id:'p-c',label:'C',x:0,y:3},{id:'p-o',label:'O',x:0,y:0}],
  lines:[{from:'p-a',to:'p-b'},{from:'p-b',to:'p-c'},{from:'p-c',to:'p-a'}],
  circles:[{center:'p-o',radius:3}]
 }})},
 'geometry-3d':{version:1,label:'Стереометрия',validate:geometry3d,create:(id:string):StudioGeometry3D=>({id,type:'geometry-3d',version:1,config:createStudioGeometryPreset('cube')})},
 'proof-practice':{version:1,label:'Практика доказательства',validate:proofPractice,create:(id:string):StudioProofPractice=>({id,type:'proof-practice',version:1,config:{
  given:'В треугольнике ABC стороны AB и AC равны.',goal:'Докажите, что углы при основании BC равны.',
  steps:[{id:'altitude',label:'Проведите высоту AD к основанию BC.',hint:'Укажите прямые углы при D.'},{id:'triangles',label:'Докажите равенство прямоугольных треугольников ABD и ACD.',hint:'Сравните гипотенузы AB, AC и общий катет AD.'},{id:'conclude',label:'Сделайте вывод об углах ABC и ACB.'}]
 }})},
 matching:{version:1,label:'Сопоставление',validate:matching,create:(id:string):StudioMatching=>({id,type:'matching',version:1,config:{prompt:'Соотнесите термин и определение.',
  pairs:[{id:'median',left:'Медиана',right:'Соединяет вершину с серединой противоположной стороны'},{id:'altitude',left:'Высота',right:'Перпендикуляр из вершины к прямой противоположной стороны'},{id:'bisector',left:'Биссектриса',right:'Делит угол при вершине на два равных угла'}]}})},
 drawing:{version:1,label:'Поле для рисования',validate:drawing,create:(id:string):StudioDrawing=>({id,type:'drawing',version:1,config:{label:'Чертёж',prompt:'Выполните построение на поле.',grid:true}})},
 media:{version:1,label:'Материал из библиотеки',validate:mediaConfig,create:(id:string):StudioMedia=>({id,type:'media',version:1,config:{label:'Материал',contentType:'application/pdf',fileId:'',sha256:''}})},
 graph:{version:1,label:'График',validate:graph,create:(id:string):StudioGraph=>({id,type:'graph',version:1,config:{label:'График y = x²',points:templatePoints(),parameter:{label:'a',min:-2,max:8,step:.25,initial:2}}})},
} as const;
export function createStudioBlock(type:StudioBlockType,id:string):StudioBlock{return studioRegistry[type].create(id);}
export function createStudioDocument(pageId:string,blockId:string,title='Новый урок'):StudioDocument{
 return {schemaVersion:1,title,pages:[{id:pageId,blocks:[studioRegistry.theory.create(blockId)]}]};
}
export function createParameterLesson(pageId:string,blockIds:readonly [string,string,string]):StudioDocument{
 return {schemaVersion:1,title:'Параметр как уровень графика',pages:[{id:pageId,blocks:[
  {id:blockIds[0],type:'theory',version:1,config:{text:'Чтобы узнать число решений уравнения x² = a, найдите точки пересечения параболы y = x² с прямой y = a. Подвигайте ползунок. При a < 0 пересечений нет, при a = 0 одно, при a > 0 два.'}},
  studioRegistry.graph.create(blockIds[1]),
  {id:blockIds[2],type:'numeric-question',version:1,config:{prompt:'Сколько решений уравнения x² = a при a = 0?'},rubric:{correctAnswer:1,tolerance:0}},
 ]}]};
}
function validate(value:unknown,student:boolean):StudioDocumentIssue|undefined{
 const root=shape(value,'$',['schemaVersion','title','pages']);
 if(root)return root;
 const doc=value as Record<string,unknown>;
 if(doc.schemaVersion!==1)return issue('unsupported_version','$.schemaVersion');
 const title=text(doc.title,'$.title',studioLimits.title);
 if(title)return title;
 if(!count(doc.pages,1,studioLimits.pages))return issue('limit','$.pages');
 const ids=new Set<string>();
 let total=0,drawings=0,materials=0;
 for(const [pageIndex,entry] of doc.pages.entries()){
  const path='$.pages['+pageIndex+']';
  const pageIssue=shape(entry,path,['id','blocks']);
  if(pageIssue)return pageIssue;
  const page=entry as Record<string,unknown>;
  const pageId=validId(page.id,path+'.id',ids);
  if(pageId)return pageId;
  if(!count(page.blocks,1,studioLimits.blocksPerPage)||(total+=page.blocks.length)>studioLimits.totalBlocks)return issue('limit',path+'.blocks');
  for(const [index,entry] of page.blocks.entries()){
   const blockPath=path+'.blocks['+index+']';
   if(!object(entry))return issue('shape',blockPath);
   if(typeof entry.type!=='string'||!Object.hasOwn(studioRegistry,entry.type))return issue('unknown_type',blockPath+'.type');
   const type=entry.type as StudioBlockType;
   if(type==='drawing'&&++drawings>studioDrawingLimits.blocks)return issue('limit',blockPath);
   if(type==='media'&&++materials>studioMediaLimits.blocks)return issue('limit',blockPath);
   const hasRubric=(type==='numeric-question'||type==='maze'||type==='error-detective'||type==='safe-quest'||type==='proof-bridge'||type==='paper-factory'||type==='math-sort')&&!student;
   const blockShape=shape(entry,blockPath,hasRubric?['id','type','version','config','rubric']:['id','type','version','config']);
   if(blockShape)return blockShape;
   if(entry.version!==studioRegistry[type].version)return issue('unsupported_version',blockPath+'.version');
   const blockId=validId(entry.id,blockPath+'.id',ids);
   if(blockId)return blockId;
   const badConfig=type==='media'?mediaConfig(entry.config,blockPath+'.config',student):type==='error-detective'&&student?validateDetectivePublicConfig(entry.config,blockPath+'.config'):type==='proof-bridge'&&student?validateBridgePublicConfig(entry.config,blockPath+'.config'):type==='math-sort'&&student?validateSortPublicConfig(entry.config,blockPath+'.config'):studioRegistry[type].validate(entry.config,blockPath+'.config');
   if(badConfig)return badConfig;
   if(hasRubric){
    const rubricPath=blockPath+'.rubric';
    if(type==='math-sort'){const bad=validateSortRubric(entry.config as SortConfig,entry.rubric,rubricPath);if(bad)return bad;continue;}
    if(type==='proof-bridge'){const bad=validateBridgeRubric(entry.config as BridgeConfig,entry.rubric,rubricPath);if(bad)return bad;continue;}
    if(type==='paper-factory'){const bad=validatePaperRubric(entry.rubric,rubricPath);if(bad)return bad;continue;}
    if(type==='safe-quest'){const bad=validateSafeRubric(entry.rubric,entry.config as SafeConfig,rubricPath);if(bad)return bad;continue;}
    if(type==='error-detective'){const bad=validateDetectiveRubric(entry.config as DetectiveConfig,entry.rubric,rubricPath);if(bad)return bad;continue;}
    if(type==='maze'){const bad=validateMazeRubric(entry.config as MazeConfig,entry.rubric,rubricPath);if(bad)return bad;continue;}
    const rubricIssue=shape(entry.rubric,rubricPath,['correctAnswer','tolerance']);
    if(rubricIssue)return rubricIssue;
    const rubric=entry.rubric as Record<string,unknown>;
    if(!range(rubric.correctAnswer,-magnitude,magnitude))return issue('invalid_number',rubricPath+'.correctAnswer');
    if(!range(rubric.tolerance,0,magnitude))return issue('invalid_number',rubricPath+'.tolerance');
   }
  }
 }
 // Bounded normalized JSON. Server independently enforces the raw request limit.
 if(new TextEncoder().encode(JSON.stringify(value)).length>studioLimits.bytes)return issue('limit','$');
}
export function validateStudioDocument(value:unknown):readonly StudioDocumentIssue[]{
 const invalid=validate(value,false);return invalid?[invalid]:[];
}
export function validateStudioPublishedView(value:unknown):readonly StudioDocumentIssue[]{
 const invalid=validate(value,true);return invalid?[invalid]:[];
}
/** Local teacher preview, not trusted submission scoring. Accept decimal comma without units/exponents. */
export function parseStudioNumericAnswer(value:string):number|null{
 const normalized=value.trim().replace(',','.');
 if(normalized.length>64||!/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized))return null;
 const n=Number(normalized);
 return range(n,-magnitude,magnitude)?n:null;
}
function scaleStudioDecimal(value:number):bigint{
 const [mantissa,exponent='0']=Math.abs(value).toString().split('e');
 const [integer,fraction='']=mantissa.split('.');
 // At most 17 significant digits, and the smallest allowed nonzero value is 1e-12.
 const scaled=BigInt(integer+fraction)*10n**BigInt(28+Number(exponent)-fraction.length);
 return value<0?-scaled:scaled;
}
export function matchesStudioPreviewRubric(value:number,rubric:StudioRubric):boolean{
 if(!range(value,-magnitude,magnitude)||!range(rubric.correctAnswer,-magnitude,magnitude)||!range(rubric.tolerance,0,magnitude))return false;
 if(rubric.tolerance===0)return value===rubric.correctAnswer;
 const difference=scaleStudioDecimal(value)-scaleStudioDecimal(rubric.correctAnswer);
 return (difference<0n?-difference:difference)<=scaleStudioDecimal(rubric.tolerance);
}
