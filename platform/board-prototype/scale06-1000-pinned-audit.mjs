// Exactly pinned alternatives inactive in the disposable single-API SCALE-06/1000 fixture.
export const SCALE1000_API_TREE='e4f4763159868f2c943efbb52cac9957dc092794';
const paths=new Map([
 ['platform/src/Platform.Api/Boards/StaticBoardRoomRouting.cs',['newNpgsqlConnection(split40Connection??','newNpgsqlConnection(plannedConnection!)','newNpgsqlConnection(Split40?split40Connection??']],
 ['platform/src/Platform.Api/Boards/PlannedRoomOwnershipFixture.cs',['newNpgsqlConnection(settings.ConnectionString)']],
]);
const routing=/(?:^|:|^aspnetcore_|^dotnet_)boardsignalr:(?:staticroomrouting|split40roomrouting|split100roomrouting|plannedroomhandoff)(?:$|:)/;
const names=['api','migrate','teacher-bootstrap'];
export function verifyDormantScale1000Routing(config,env={}){
 const banned=k=>routing.test(k.toLowerCase().replaceAll('__',':'))||k.toUpperCase()==='SCALE07_NATIVE_HANDOFF_FIXTURE';
 const need=ok=>{if(!ok)throw Error('SCALE1000_ROUTING_MUST_REMAIN_DISABLED');};
 need(!Object.keys(env).some(banned));
 for(const name of names){
  const s=config?.services?.[name];
  need(s?.environment&&typeof s.environment==='object'&&!Array.isArray(s.environment));
  need(!Object.keys(s.environment).some(banned));
  need(!JSON.stringify([s.command,s.entrypoint]).toLowerCase().includes('--scale07-handoff-fixture'));
 }
}
export function createScale1000ConstructorAudit(){
 const outstanding=new Map([...paths].map(([file,keys])=>[file,new Set(keys)]));
 return {accept(path,constructor){
   const keys=outstanding.get(path);
   if(keys)for(const s of keys){if(constructor.startsWith(s)){keys.delete(s);return true;}}
   return false;
  },complete(){return [...outstanding.values()].every(s=>s.size===0);}};
}
