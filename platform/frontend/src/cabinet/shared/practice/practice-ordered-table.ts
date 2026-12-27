// Shared contract for every ordered cell table, independent of subject or exam.
export type OrderedTableSpec={columns:number;maxRows:number;requiredRows?:number};
export type OrderedTableRows=string[][];
export const orderedTableCellLimit=128,orderedTableTotalLimit=8000;
const bounded=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export function parseOrderedTableSpec(value:unknown):OrderedTableSpec|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const o=value as Record<string,unknown>;
 if(Object.keys(o).some(k=>!['columns','maxRows','requiredRows'].includes(k))||!bounded(o.columns,1,8)||!bounded(o.maxRows,1,50))return null;
 if(o.requiredRows!=null&&!bounded(o.requiredRows,1,o.maxRows))return null;
 return {columns:o.columns,maxRows:o.maxRows,...(o.requiredRows==null?{}:{requiredRows:o.requiredRows as number})};
}
export function blankOrderedTable(spec:OrderedTableSpec):OrderedTableRows{
 return Array.from({length:spec.requiredRows??1},()=>Array<string>(spec.columns).fill(''));
}
// Match System.String.Trim whitespace (BOM is not whitespace there).
const whitespace=/^[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g;
const blank=(cell:string)=>!cell.replace(whitespace,'');
function validCell(cell:unknown):cell is string{
 return typeof cell==='string'&&cell.length<=orderedTableCellLimit&&
  !/[\u0000-\u001f\u007f-\u009f\ufffd]/u.test(cell)&&
  ![...cell].some(c=>c.length===1&&c.charCodeAt(0)>=0xd800&&c.charCodeAt(0)<=0xdfff);
}
export type OrderedTableValidation={rows:OrderedTableRows;issue:null}|{rows:null;issue:'shape'|'cell'|'total'|'incomplete'};
/** Validate raw cells first, never collapse interior/partially empty rows. No client grading. */
export function validateOrderedTable(spec:OrderedTableSpec,value:unknown):OrderedTableValidation{
 if(!Array.isArray(value)||!value.length||value.length>spec.maxRows||Array.from(value).some(r=>!Array.isArray(r)||r.length!==spec.columns))return {rows:null,issue:'shape'};
 const rows=value as unknown[][];
 if(rows.some(r=>Array.from(r).some(c=>!validCell(c))))return {rows:null,issue:'cell'};
 const raw=rows as OrderedTableRows;
 if(raw.reduce((sum,r)=>sum+r.reduce((n,c)=>n+c.length,0),0)>orderedTableTotalLimit)return {rows:null,issue:'total'};
 let length=raw.length;
 while(length>0&&raw[length-1].every(blank))length--;
 if(!length||(spec.requiredRows!==undefined&&length!==spec.requiredRows)||raw.slice(0,length).some(r=>r.some(blank)))return {rows:null,issue:'incomplete'};
 return {rows:raw.slice(0,length).map(r=>[...r]),issue:null};
}
