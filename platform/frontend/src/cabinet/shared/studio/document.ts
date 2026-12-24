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
export type StudioNumericPrompt=StudioBlockBase<'numeric-question',{prompt:string}>;
export type StudioRubric={correctAnswer:number;tolerance:number};
export type StudioQuestion=StudioNumericPrompt&{rubric:StudioRubric};
export type StudioBlock=StudioTheory|StudioGraph|StudioGeometry|StudioQuestion;
export type StudioVisibleBlock=StudioTheory|StudioGraph|StudioGeometry|StudioNumericPrompt;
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
function templatePoints():StudioPoint[]{
 return Array.from({length:49},(_,index)=>{const x=(index-24)/8;return {x,y:x*x};});
}
/** Single authoring registry shared by editor type picker and renderer's exhaustive block switch. */
export const studioRegistry={
 theory:{version:1,label:'Теория',validate:theory,create:(id:string):StudioTheory=>({id,type:'theory',version:1,config:{text:'Запишите объяснение понятия или разбор примера.'}})},
 'numeric-question':{version:1,label:'Вопрос с числом',validate:question,create:(id:string):StudioQuestion=>({id,type:'numeric-question',version:1,config:{prompt:'Введите числовой ответ.'},rubric:{correctAnswer:0,tolerance:0}})},
 geometry:{version:1,label:'Геометрический чертёж',validate:geometry,create:(id:string):StudioGeometry=>({id,type:'geometry',version:1,config:{
  label:'Треугольник ABC, вписанный в окружность',
  points:[{id:'p-a',label:'A',x:-3,y:0},{id:'p-b',label:'B',x:3,y:0},{id:'p-c',label:'C',x:0,y:3},{id:'p-o',label:'O',x:0,y:0}],
  lines:[{from:'p-a',to:'p-b'},{from:'p-b',to:'p-c'},{from:'p-c',to:'p-a'}],
  circles:[{center:'p-o',radius:3}]
 }})},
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
 let total=0;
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
   const hasRubric=type==='numeric-question'&&!student;
   const blockShape=shape(entry,blockPath,hasRubric?['id','type','version','config','rubric']:['id','type','version','config']);
   if(blockShape)return blockShape;
   if(entry.version!==studioRegistry[type].version)return issue('unsupported_version',blockPath+'.version');
   const blockId=validId(entry.id,blockPath+'.id',ids);
   if(blockId)return blockId;
   const badConfig=studioRegistry[type].validate(entry.config,blockPath+'.config');
   if(badConfig)return badConfig;
   if(hasRubric){
    const rubricPath=blockPath+'.rubric';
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
