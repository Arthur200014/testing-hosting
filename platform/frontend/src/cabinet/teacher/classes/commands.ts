import type {ClassCommands, ClassTarget} from './types.js';

export type AuthorizedClassesTransport = Readonly<{
  // Existing authenticated controller: same requestId, generation guards and retry policy as native class mutations.
  mutation<T>(kind:string, path:string, build:()=>object):Promise<T>;
  api<T>(path:string, request:{method:'POST'|'PATCH';body:object}):Promise<T>;
}>;
const GUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function path(target:ClassTarget) {
  if(!GUID.test(target.id)||!Number.isInteger(target.revision)||target.revision<1)throw new Error('Обновите класс и попробуйте снова.');
  return 'teacher/'+(target.kind==='group'?'groups':'classes')+'/'+encodeURIComponent(target.id);
}
export function createClassCommands(port: AuthorizedClassesTransport):ClassCommands {
  return {
    create({kind,...input}){
      const endpoint=kind==='group'?'groups':'classes';
      return port.mutation(kind==='group'?'group':'class',endpoint,()=>input);
    },
    createStudent(input){return port.mutation('studentForClass','students',()=>input);},
    edit(target,{kind,...input}){
      if(target.archived||target.kind!==kind)throw new Error('Откройте активный класс и попробуйте снова.');
      return port.api(path(target),{method:'PATCH',body:{expectedRevision:target.revision,...input}});
    },
    archive(target,archived){
      if(target.archived===archived)throw new Error('Статус класса уже изменён.');
      return port.api(path(target)+(archived?'/archive':'/restore'),{method:'POST',body:{expectedRevision:target.revision}});
    },
    approve(target,membershipId){
      if(target.archived||target.kind!=='group'||!GUID.test(membershipId))throw new Error('Проверьте участника группы.');
      return port.api(path(target)+'/members/'+encodeURIComponent(membershipId)+'/approve',{
        method:'POST',body:{expectedRevision:target.revision},
      });
    },
    invite({target,programId,membershipId}){
      if(target.archived||target.kind==='individual'&&(programId||membershipId)||
        (programId&&!GUID.test(programId))||(membershipId&&!GUID.test(membershipId)))throw new Error('Проверьте параметры приглашения.');
      return port.api(path(target)+'/invitation',{method:'POST',body:{
        expectedRevision:target.revision,quickLink:true,...(programId?{programId}:{}),...(membershipId?{membershipId}:{})
      }});
    },
    revoke({target,membershipId}){
      if(target.archived||(membershipId&&(target.kind!=='group'||!GUID.test(membershipId))))throw new Error('Проверьте параметры приглашения.');
      return port.api(path(target)+'/invitation/revoke',{method:'POST',body:{
        expectedRevision:target.revision,...(membershipId?{quickLink:true,membershipId}:{})
      }});
    },
  };
}
