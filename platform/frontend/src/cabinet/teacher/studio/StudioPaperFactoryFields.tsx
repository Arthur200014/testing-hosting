import type {PaperRubric,StudioPaperFactory} from '../../shared/studio/paper-factory-model';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

type NumberFieldProps={label:string;value:number;onChange:(value:number)=>void};
type FactKey=Exclude<keyof PaperRubric,'source'|'authoredGroupId'|'authoredRevision'>;
const fields:readonly [FactKey,string][]=[['openingA3','Листов A3 на складе'],['openingRubles','Начальная касса, ₽'],['librarySheets','Заказ библиотеки (листы A4)'],['packCapacity','Листов в одном пакете'],['packRubles','Цена пакета, ₽'],['officeSheets','Заказ офиса (листы A4)'],['supplierRublesPerSheet','Закупка одного A4, ₽'],['officeRublesPerSheet','Цена для офиса за A4, ₽']];
export function StudioPaperFactoryFields({block,onChange,NumberField,shared}:{block:StudioPaperFactory;onChange:(block:StudioPaperFactory)=>void;NumberField:(props:NumberFieldProps)=>JSX.Element;shared:StudioAuthorBridge}){
 const invalid=shared.validatePaperRubric(block.rubric,'rubric');
 return <>
  <label>Название фабрики<input required maxLength={140} value={block.config.label} onChange={e=>onChange({...block,config:{...block.config,label:e.target.value}})}/></label>
  <p>Одна авторская тема: два заказа на бумагу, раскрой A3 на два A4, упаковка, закупка недостающих листов, выручка и сверка кассы. Пять связанных операций, в каждой проверяется расчёт. Ответы определяются фактами автоматически.</p>
  {fields.map(([key,label])=><NumberField key={key} label={label} value={block.rubric[key]} onChange={value=>onChange({...block,rubric:{...block.rubric,[key]:value}})}/>)}
  {invalid?<p role="alert">Смена пока невыполнима. Нужно достаточно A3 для библиотеки, запас A3 для второй операции, положительная нехватка для офиса и касса, покрывающая упаковку и закупку до оплаты.</p>:<p role="status">Смена выполнима. Условия и корректирующие расчёты связаны с заданными фактами.</p>}
 </>;
}
