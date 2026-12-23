/* The native catalog and React use the same persistent active-class projection. */
// @ts-expect-error Existing plain JS cabinet model.
import {classBoardEntries} from '../../../../../board-catalog-ui.mjs';
// @ts-expect-error Existing plain JS pagination model.
import {collectionPage} from '../../../../../tas-collection.mjs';

export type ClassKind='individual'|'group';
export type TeacherBoardCatalogData=Readonly<{
  classes:ReadonlyArray<{id:string;title:string;studentName?:string|null;isArchived:boolean}>;
  groups:ReadonlyArray<{id:string;title:string;members?:readonly unknown[]|null;isArchived:boolean}>;
}>;
export type BoardEntry=Readonly<{
  classId:string;kind:ClassKind;title:string;studentName?:string|null;count?:number;
}>;
type BoardPage={items:BoardEntry[];total:number;pages:number;page:number;start:number;size:number;key:'boards'};
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const boardKey=(r:Pick<BoardEntry,'kind'|'classId'>)=>r.kind+'/'+r.classId;
export function getBoardEntries(data:TeacherBoardCatalogData|null):BoardEntry[]{
  if(!data)return [];
  const persistent=(row:{id:string;title:string})=>guid.test(row.id)&&typeof row.title==='string';
  return classBoardEntries({classes:data.classes.filter(persistent),groups:data.groups.filter(persistent)});
}
export function boardPage(entries:readonly BoardEntry[],query:string,selection:string,number:number):BoardPage{
  const term=query.trim().toLocaleLowerCase('ru-RU');
  const matches=entries.filter(row=>(!selection||boardKey(row)===selection)&&
    (!term||row.title.toLocaleLowerCase('ru-RU').includes(term)));
  return collectionPage(matches,{boards:number},'boards',6);
}
