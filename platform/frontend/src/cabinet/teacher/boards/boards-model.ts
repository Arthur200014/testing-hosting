// @ts-expect-error Existing plain JS pagination model.
import {collectionPage} from '../../../../../tas-collection.mjs';

export type ClassKind='individual'|'group';
export type BoardEntry=Readonly<{id:string;title:string;updatedAt:string;hasPreview:boolean}>;
type BoardPage={items:BoardEntry[];total:number;pages:number;page:number;start:number;size:number;key:'boards'};
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const validBoardId=(id:unknown):id is string=>typeof id==='string'&&guid.test(id)&&id!=='00000000-0000-0000-0000-000000000000';
export const personalBoardPath='board-prototype/boards';
export const maxBoardTitle=120;
export const cleanBoardTitle=(value:string)=>value.trim().replace(/[\u0000-\u001f\u007f]/g,'').trim();

export function personalBoardEntry(value:unknown):BoardEntry|null{
 if(!value||typeof value!=='object')return null;
 const row=value as Record<string,unknown>;
 if(!validBoardId(row.id)||typeof row.title!=='string'||!row.title.trim()||row.title.length>maxBoardTitle||
    typeof row.updatedAt!=='string'||!Number.isFinite(Date.parse(row.updatedAt))||
    row.individualClassId!=null||row.groupClassId!=null||row.lessonId!=null)return null;
 return {id:row.id.toLowerCase(),title:row.title,updatedAt:row.updatedAt,hasPreview:row.hasPreview===true};
}
export function getBoardEntries(data:unknown,created:BoardEntry|null=null):BoardEntry[]{
 const rows=new Map<string,BoardEntry>();
 if(Array.isArray(data))for(const value of data){const row=personalBoardEntry(value);if(row&&!rows.has(row.id))rows.set(row.id,row);}
 if(created&&!rows.has(created.id))rows.set(created.id,created);
 return [...rows.values()].sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)||a.id.localeCompare(b.id));
}
export function boardPage(entries:readonly BoardEntry[],query:string,number:number):BoardPage{
 const term=query.trim().toLocaleLowerCase('ru-RU');
 return collectionPage(term?entries.filter(row=>row.title.toLocaleLowerCase('ru-RU').includes(term)):entries,{boards:number},'boards',6);
}
