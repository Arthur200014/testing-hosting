/** Compact surface keys address the immutable rendered document, not arbitrary
 * HTML IDs or any private game key. Scene ordinals are public bounds only. */
type SurfaceDocument={pages:readonly {blocks:readonly {type:string;config:unknown}[]}[]};
const pattern=/^p(0|[1-9][0-9]{0,2})\.b(0|[1-9][0-9]{0,2})(?:\.s(0|[1-9][0-9]{0,2}))?$/;
export const studioAnnotationPrefix='studio:annotation:';
export function annotationSurface(pageIndex:number,blockIndex:number,sceneIndex?:number){
 return 'p'+pageIndex+'.b'+blockIndex+(sceneIndex===undefined?'':'.s'+sceneIndex);
}
export function annotationSurfaceParts(document:SurfaceDocument,key:string){
 const match=pattern.exec(key);if(!match)return null;
 const pageIndex=Number(match[1]),blockIndex=Number(match[2]),sceneIndex=match[3]===undefined?undefined:Number(match[3]);
 const item=document.pages[pageIndex]?.blocks[blockIndex];if(!item)return null;
 if(sceneIndex===undefined)return item.type==='maze'||item.type==='error-detective'||item.type==='safe-quest'||item.type==='proof-bridge'||item.type==='paper-factory'||item.type==='math-sort'?null:{pageIndex,blockIndex,sceneIndex};
 const config=item.config as {nodes?:unknown[];caseCount?:number;cases?:unknown[];pockets?:unknown[];orderCount?:number};
 const size=(item.type==='proof-bridge'||item.type==='math-sort')?1:item.type==='maze'&&Array.isArray(config?.nodes)?config.nodes.length:
  item.type==='error-detective'?(Array.isArray(config?.cases)?config.cases.length:config?.caseCount??0):item.type==='safe-quest'&&Array.isArray(config?.pockets)?3*config.pockets.length+1:item.type==='paper-factory'&&config?.orderCount===5?11:0;
 if(!Number.isSafeInteger(size)||sceneIndex<0||sceneIndex>=size)return null;
 return {pageIndex,blockIndex,sceneIndex};
}
export function annotationRoleCanWrite(document:SurfaceDocument,key:string,role:'teacher'|'student',stream:'shared'|'personal',mode:'teacher-led'|'shared'){
 const parsed=annotationSurfaceParts(document,key);if(!parsed)return false;
 return role==='teacher'?stream==='shared':
  stream==='personal'||stream==='shared'&&mode==='shared'&&parsed.sceneIndex===undefined;
}
