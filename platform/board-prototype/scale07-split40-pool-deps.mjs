// Offline test-only manifest gate. A matching .deps.json is necessary, not
// sufficient: the manifest is not proof of the loaded assembly bytes or DI.
const names=Object.freeze(['Npgsql','Npgsql.EntityFrameworkCore.PostgreSQL','Microsoft.EntityFrameworkCore','Microsoft.EntityFrameworkCore.Relational','Microsoft.EntityFrameworkCore.Abstractions']);
const version='10.0.0';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function inspectSplit40PoolDependencies(manifest){
  const target=manifest?.runtimeTarget?.name;
  need(target==='.NETCoreApp,Version=v10.0'||target==='.NETCoreApp,Version=v10.0/linux-x64','DEPENDENCY_TARGET');
  const resolved=manifest?.targets?.[target],libraries=manifest?.libraries;
  need(obj(resolved)&&obj(libraries),'DEPENDENCY_MANIFEST');
  for(const name of names){
    const key=name+'/'+version;
    // Refuse ambiguous versions or another package supplying the same assembly.
    const candidates=Object.keys(resolved).filter(k=>k.split('/')[0].toLowerCase()===name.toLowerCase());
    need(candidates.length===1&&candidates[0]===key&&libraries[key]?.type==='package','DEPENDENCY_VERSION');
    const assets=Object.entries(resolved).flatMap(([owner,entry])=>{
      if(!obj(entry))return [];
      return Object.keys(entry.runtime??{}).filter(p=>p.split('/').at(-1).toLowerCase()===name.toLowerCase()+'.dll').map(p=>({owner,p}));
    });
    need(assets.length===1&&assets[0].owner===key,'DEPENDENCY_RUNTIME_ASSET');
    // This bounded check covers ordinary managed runtime assets only. An
    // alternate RID asset for one of these assemblies requires separate review.
    need(!Object.values(resolved).some(entry=>Object.keys(entry?.runtimeTargets??{}).some(p=>p.split('/').at(-1).toLowerCase()===name.toLowerCase()+'.dll')),'DEPENDENCY_ALTERNATE_ASSET');
  }
  return Object.freeze({status:'MATCH_DECLARED_RESOLVED_MANIFEST',version,binaryProvenance:'NOT_PROVEN',poolIdentity:'NOT_PROVEN',runtimeAdmission:'BLOCKED'});
}
