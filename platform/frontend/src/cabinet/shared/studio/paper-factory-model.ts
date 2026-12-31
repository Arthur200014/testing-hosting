/** Native paper factory v1 — one authored stimulus and ledger, no bank claim. */
export type PaperConfig={label:string;theme:'paper';orderCount:5};
export type PaperRubric={source:'authored';authoredGroupId:string;authoredRevision:number;openingA3:number;openingRubles:number;librarySheets:number;packCapacity:number;packRubles:number;officeSheets:number;supplierRublesPerSheet:number;officeRublesPerSheet:number};
export type VisiblePaperFactory={id:string;type:'paper-factory';version:1;config:PaperConfig};
export type StudioPaperFactory=VisiblePaperFactory&{rubric:PaperRubric};
export const paperStages=['cut','pack','source','ship','close'] as const;
export type PaperStage=typeof paperStages[number];
export type PaperCommand={operationId:string;kind:'answer';stage:PaperStage;challenge:string;answer:string};
export type PaperResources={a3:number;a4:number;cashRubles:number;libraryPacks:number;libraryDelivered:number;officeDelivered:number;packagingSpent:number;supplierSpent:number;officeReceipts:number};
export type PaperQuestion={challenge:string;prompt:string;unit:string};
export type PaperOrder={id:PaperStage;label:string;status:'waiting'|'active'|'done'};
export type PaperState={label:string;theme:'paper';sharedPrompt:string;resources:PaperResources;orders:PaperOrder[];stage:PaperStage|null;phase:'primary'|'remedial'|'completed';question:PaperQuestion|null;steps:number;errors:number;completed:boolean;lastResult:'order_completed'|'factory_completed'|'remedial_solved'|'remedial_required'|'remedial_retry'|null};
export type PaperProgress={history:PaperCommand[];state:PaperState};
export type PaperReader=(blockId:string,signal:AbortSignal)=>Promise<PaperProgress>;
export type PaperChecker=(blockId:string,history:PaperCommand[],signal:AbortSignal)=>Promise<PaperState>;
export const paperMaximumMoves=80;
const labels=['Раскрой бумаги','Заказ библиотеки','Заказ снабжения','Заказ офиса','Закрытие кассы'];
const resourceKeys=['a3','a4','cashRubles','libraryPacks','libraryDelivered','officeDelivered','packagingSpent','supplierSpent','officeReceipts'] as const;
const rubricKeys=['source','authoredGroupId','authoredRevision','openingA3','openingRubles','librarySheets','packCapacity','packRubles','officeSheets','supplierRublesPerSheet','officeRublesPerSheet'];
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v)&&!/\s/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\uD800-\uDFFF\u0000-\u001F\u007F-\u009F]|<\s*(?:\/?[A-Za-z][A-Za-z0-9:-]*(?:\s+[^<>]*)?\s*\/?>|[!?])/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const fail=(path:string)=>({code:'invalid_paper_factory',path});
export function validatePaperConfig(v:unknown,path:string){return !shape(v,['label','theme','orderCount'])||!text(v.label,140)||v.theme!=='paper'||v.orderCount!==5?fail(path):undefined;}
export function validatePaperRubric(v:unknown,path:string){
 if(!shape(v,rubricKeys)||v.source!=='authored'||!id(v.authoredGroupId)||!integer(v.authoredRevision,1,10000)||!integer(v.openingA3,1,1000)||!integer(v.openingRubles,1,1e6)||!integer(v.librarySheets,1,1000)||!integer(v.packCapacity,1,100)||!integer(v.packRubles,1,10000)||!integer(v.officeSheets,1,1000)||!integer(v.supplierRublesPerSheet,1,10000)||!integer(v.officeRublesPerSheet,1,10000))return fail(path);
 const cut=Math.ceil(v.librarySheets/2),remainingA3=v.openingA3-cut,offcut=cut*2-v.librarySheets,shortage=v.officeSheets-remainingA3*2-offcut,packCost=Math.ceil(v.librarySheets/v.packCapacity)*v.packRubles;
 if(remainingA3<1||shortage<=0||v.openingRubles<packCost+shortage*v.supplierRublesPerSheet)return fail(path);
}
export function createPaperFactory(id:string):StudioPaperFactory{return {id,type:'paper-factory',version:1,config:{label:'Математическая фабрика: бумага',theme:'paper',orderCount:5},rubric:{source:'authored',authoredGroupId:id,authoredRevision:1,openingA3:18,openingRubles:300,librarySheets:20,packCapacity:5,packRubles:10,officeSheets:20,supplierRublesPerSheet:4,officeRublesPerSheet:6}};}
const stage=(v:unknown):v is PaperStage=>typeof v==='string'&&paperStages.includes(v as PaperStage);
const challenge=(s:PaperStage,phase:string)=>s+':'+phase;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
export function readPaperState(v:unknown,config:PaperConfig):PaperState{
 if(!shape(v,['label','theme','sharedPrompt','resources','orders','stage','phase','question','steps','errors','completed','lastResult'])||v.label!==config.label||v.theme!=='paper'||!text(v.sharedPrompt,2000)||
  !shape(v.resources,resourceKeys)||!resourceKeys.every(k=>integer((v.resources as Record<string,unknown>)[k],0,1e9))||!Array.isArray(v.orders)||v.orders.length!==5||typeof v.completed!=='boolean'||!integer(v.steps,0,paperMaximumMoves)||!integer(v.errors,0,v.steps)||
  !(v.lastResult===null||['order_completed','factory_completed','remedial_solved','remedial_required','remedial_retry'].includes(v.lastResult as string)))throw Error('Несовместимый результат фабрики.');
 const index=v.stage===null?5:stage(v.stage)?paperStages.indexOf(v.stage):-1;
 if(index<0||v.completed!==(index===5)||v.completed!==(v.phase==='completed')||(!v.completed&&v.phase!=='primary'&&v.phase!=='remedial'))throw Error('Несовместимый этап фабрики.');
 for(const [i,o] of v.orders.entries())if(!shape(o,['id','label','status'])||o.id!==paperStages[i]||o.label!==labels[i]||o.status!==(i<index?'done':i===index?'active':'waiting'))throw Error('Несовместимая очередь фабрики.');
 if(v.completed?v.question!==null:(!shape(v.question,['challenge','prompt','unit'])||v.question.challenge!==challenge(v.stage as PaperStage,v.phase as string)||!text(v.question.prompt,1000)||!['листов A3','листов A4','пакетов','руб.'].includes(v.question.unit as string)))throw Error('Несовместимое задание фабрики.');
 return v as PaperState;
}
export function readPaperProgress(v:unknown,config:PaperConfig):PaperProgress{
 if(!shape(v,['commands','state'])||!Array.isArray(v.commands)||v.commands.length>paperMaximumMoves)throw Error('Несовместимый маршрут фабрики.');
 const seen=new Set<string>(),history:PaperCommand[]=[];
 for(const c of v.commands){if(!shape(c,['operationId','kind','stage','challenge','answer'])||!uuid(c.operationId)||seen.has(c.operationId)||c.kind!=='answer'||!stage(c.stage)||!(c.challenge===challenge(c.stage,'primary')||c.challenge===challenge(c.stage,'remedial'))||typeof c.answer!=='string'||!c.answer.length||c.answer.length>64)throw Error('Несовместимый ход.');seen.add(c.operationId);history.push(c as PaperCommand);}
 const state=readPaperState(v.state,config);if(state.steps!==history.length)throw Error('Несовместимая история фабрики.');return {history,state};
}
/** Unsaved author preview only, mirrors deterministic server domain for these facts. */
export function replayPaperPreview(block:StudioPaperFactory,history:PaperCommand[],matches:(answer:string,key:{correctAnswer:number;tolerance:number})=>boolean|null):PaperState|null{
 if(validatePaperConfig(block.config,'config')||validatePaperRubric(block.rubric,'rubric')||history.length>paperMaximumMoves)return null;
 const d=block.rubric,sharedPrompt=`Типография получила два заказа. На складе ${d.openingA3} листов A3, листов A4 нет. Один лист A3 разрезают ровно на два листа A4; обрезков нет. В кассе в начале смены ${d.openingRubles} руб. Библиотеке нужно ${d.librarySheets} листов A4. В один пакет помещается не более ${d.packCapacity} листов; даже неполный пакет стоит ${d.packRubles} руб. Оплата заказа библиотеки уже учтена в начальной кассе. Офису нужно ${d.officeSheets} листов A4 без упаковки. После библиотеки раскроите все оставшиеся A3, а недостающие A4 купите у поставщика по ${d.supplierRublesPerSheet} руб. за лист. Офис платит ${d.officeRublesPerSheet} руб. за каждый доставленный лист. Других расходов, поступлений и запасов нет. Выполняйте библиотеку первой, затем офис; касса меняется только при проверенном ходе.`;
 let resources:PaperResources={a3:d.openingA3,a4:0,cashRubles:d.openingRubles,libraryPacks:0,libraryDelivered:0,officeDelivered:0,packagingSpent:0,supplierSpent:0,officeReceipts:0},i=0,remedial=false,errors=0,lastResult:PaperState['lastResult']=null;
 const seen=new Map<string,PaperCommand>();
 for(const c of history){
  const prior=seen.get(c.operationId);if(prior){if(JSON.stringify(prior)!==JSON.stringify(c))return null;continue;}
  if(i>=5||c.kind!=='answer'||c.stage!==paperStages[i]||c.challenge!==challenge(c.stage,remedial?'remedial':'primary'))return null;
  const target=remedial?[6,2,resources.a3*2,2*d.officeRublesPerSheet,-10][i]!:[Math.ceil(d.librarySheets/2),Math.ceil(d.librarySheets/d.packCapacity),d.officeSheets-resources.a4-resources.a3*2,d.officeSheets*d.officeRublesPerSheet,resources.cashRubles-d.openingRubles][i]!;
  const correct=matches(c.answer,{correctAnswer:target,tolerance:0});if(correct===null)return null;
  if(!correct){errors++;lastResult=remedial?'remedial_retry':'remedial_required';remedial=true;}
  else if(remedial){remedial=false;lastResult='remedial_solved';}
  else{if(i===0)resources={...resources,a3:resources.a3-target,a4:resources.a4+2*target};if(i===1)resources={...resources,a4:resources.a4-d.librarySheets,libraryDelivered:d.librarySheets,libraryPacks:target,cashRubles:resources.cashRubles-target*d.packRubles,packagingSpent:target*d.packRubles};if(i===2)resources={...resources,a3:0,a4:resources.a4+2*resources.a3+target,cashRubles:resources.cashRubles-target*d.supplierRublesPerSheet,supplierSpent:target*d.supplierRublesPerSheet};if(i===3)resources={...resources,a4:resources.a4-d.officeSheets,officeDelivered:d.officeSheets,cashRubles:resources.cashRubles+target,officeReceipts:target};i++;lastResult=i===5?'factory_completed':'order_completed';}
  seen.set(c.operationId,c);
 }
 const phase=i===5?'completed':remedial?'remedial':'primary',current=paperStages[i],primary:[string,string][]=[
  [`Библиотеке нужно ${d.librarySheets} листов A4. Какое минимальное число листов A3 нужно раскроить, чтобы хватило бумаги?`,'листов A3'],
  [`Какое минимальное число пакетов понадобится для ${d.librarySheets} листов библиотеки? Неполный пакет тоже считается.`,'пакетов'],
  [`Теперь для офиса нужно ${d.officeSheets} листов A4. Осталось ${resources.a3} листов A3 и ${resources.a4} листов A4. Раскроите оставшиеся A3. Сколько A4 надо докупить?`,'листов A4'],
  [`Офис получит ${d.officeSheets} листов A4 по ${d.officeRublesPerSheet} руб. за лист. Какова сумма к оплате?`,'руб.'],
  ['На сколько рублей изменилась касса относительно начала смены после всех заказов? Если уменьшилась, введите отрицательное число.','руб.']
 ],correction:[string,string][]=[['Пробный раскрой, без изменения склада: из 3 листов A3 сколько листов A4 получится?','листов A4'],[`Пробная упаковка: если нужно уложить ${d.packCapacity+1} листов, сколько пакетов потребуется?`,'пакетов'],[`Перед снабжением проверьте раскрой: сколько A4 получится из оставшихся ${resources.a3} листов A3? Это пробный расчёт.`,'листов A4'],[`Пробный счёт: если офис получит 2 листа по ${d.officeRublesPerSheet} руб., сколько он заплатит?`,'руб.'],['Пробный баланс: из кассы потратили 30 руб., затем внесли 20 руб. На сколько рублей изменилась касса? Если уменьшилась, введите отрицательное число.','руб.']];
 const task=(remedial?correction:primary)[i];
 return {label:block.config.label,theme:'paper',sharedPrompt,resources,orders:paperStages.map((id,n)=>({id,label:labels[n]!,status:n<i?'done':n===i?'active':'waiting'})),stage:current??null,phase,question:current&&task?{challenge:challenge(current,phase),prompt:task[0],unit:task[1]}:null,steps:seen.size,errors,completed:i===5,lastResult};
}
