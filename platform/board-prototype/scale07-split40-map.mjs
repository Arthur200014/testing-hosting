// Pure projection for the isolated Split40 section. Never starts a host.
import {createHash} from 'node:crypto';
import {bindRoster,splitShape} from './scale07-split40-contract.mjs';
export const SECTION='BoardSignalR:Split40RoomRouting';
export function buildSplit40Map(rows,localOwner,size=40){
  const section=splitShape(size).section;
  if(localOwner!=='a'&&localOwner!=='b')throw Error('LOCAL_OWNER');
  const roster=bindRoster(rows,size);
  const assignments=roster.rooms.map(({workspace,board,owner})=>({workspace,board,owner}));
  const canonical=[...assignments].sort((a,b)=>a.workspace<b.workspace?-1:a.workspace>b.workspace?1:a.board<b.board?-1:a.board>b.board?1:0);
  const revision=createHash('sha256').update('tas-static-room-routing:v1\n'+canonical.map(r=>r.workspace+'|'+r.board+'|'+r.owner).join('\n')).digest('hex');
  const settings={[section+':LocalOwner']:localOwner};
  for(const [i,r] of assignments.entries())for(const [k,v] of [['Workspace',r.workspace],['Board',r.board],['Owner',r.owner]])settings[section+':Rooms:'+i+':'+k]=v;
  return Object.freeze({status:'MAP_PREPARED',runtimeAdmission:'BLOCKED',revision,settings:Object.freeze(settings),assignments:Object.freeze(assignments.map(Object.freeze))});
}
