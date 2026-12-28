/** A read-only hint. All target IDs are resolved again against authorized live lists. */
export type StudioContext=Readonly<{
 classId?:string;classKind?:'individual'|'group';membershipId?:string;participantIds?:readonly string[];
 lessonId?:string;label?:string;
}>;
type Target={id:string;kind:'individual'|'group';members:readonly {id:string}[]};
export function resolveStudioTarget<T extends Target>(targets:readonly T[],context?:StudioContext|null):T|null{
 if(!context)return null;
 if(context.classId||context.classKind)return targets.find(t=>t.id===context.classId&&t.kind===context.classKind)??null;
 if(!context.membershipId||context.lessonId)return null;
 const matches=targets.filter(t=>t.members.some(m=>m.id===context.membershipId));
 return matches.length===1?matches[0]!:null;
}
export function resolveStudioParticipants(target:Target,context:StudioContext|undefined|null,limit:number):string[]{
 const ids=context?.membershipId?[context.membershipId]:context?.participantIds??(target.kind==='individual'&&target.members.length===1?[target.members[0]!.id]:[]);
 const unique=[...new Set(ids)];
 return unique.length<=limit&&unique.every(id=>target.members.some(m=>m.id===id))?unique:[];
}
