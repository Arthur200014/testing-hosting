// Approved SDK acquisition for a fresh private root; no action on import.
import {mkdir,readdir,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const sdk='10.0.405',runtime='10.0.16';
const archiveUrl='https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-linux-x64.tar.gz';
const archiveSha512='04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5';
const need=(v,code)=>{if(!v)throw Error(code);};
export async function verifySdkArchive(file){
  const hash=createHash('sha512');for await(const chunk of createReadStream(file))hash.update(chunk);
  need(hash.digest('hex')===archiveSha512,'SDK_ARCHIVE_SHA512');
}
export async function installVerifiedPrivateSdk({root,command}){
  const sdkRoot=join(root,'sdk'),home=join(root,'home'),tar=join(root,'sdk.tgz');
  await mkdir(sdkRoot,{mode:0o700});await mkdir(home,{mode:0o700});
  const env={PATH:'/usr/bin:/bin',HOME:home,LANG:'C',TZ:'UTC'};
  // No redirect, mirrors, fallback or host SDK. Authenticate archive against the official release SHA before extraction.
  const status=await command('/usr/bin/curl',['--fail','--silent','--show-error','--proto','=https','--tlsv1.2','--max-time','180','--output',tar,'--write-out','%{http_code}',archiveUrl],env,'SDK_FETCH',185000);
  need(status.trim()==='200','SDK_HTTP');await verifySdkArchive(tar);
  await command('/usr/bin/tar',['--extract','--gzip','--no-same-owner','--file',tar,'--directory',sdkRoot],env,'SDK_EXTRACT',120000);
  const muxer=join(sdkRoot,'dotnet');need(await realpath(muxer)===muxer,'SDK_MUXER');return muxer;
}
export async function inspectVerifiedPrivateSdk({sdkRoot,home,command,report=line=>console.log(line)}){
  const muxer=join(sdkRoot,'dotnet'),needOnly=async(p,v)=>{const a=await readdir(p);need(a.length===1&&a[0]===v,'SDK_EXTRA_VERSION');};
  need(await realpath(sdkRoot)===sdkRoot&&await realpath(muxer)===muxer,'SDK_MUXER');
  const env={PATH:sdkRoot+':/usr/bin:/bin',HOME:home,LANG:'C.UTF-8',TZ:'UTC',DOTNET_ROOT:sdkRoot,DOTNET_ROOT_X64:sdkRoot,
    DOTNET_HOST_PATH:muxer,DOTNET_MULTILEVEL_LOOKUP:'0',DOTNET_CLI_HOME:home,DOTNET_NOLOGO:'1',DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true'};
  const actual=(await command(muxer,['--version'],env,'SDK_VERSION_COMMAND',30000)).trim();
  report('SPLIT40_SDK '+JSON.stringify({expected:sdk,actual:/^[0-9]+\.[0-9]+\.[0-9]+$/.test(actual)?actual:'UNPARSEABLE'}));need(actual===sdk,'SDK_VERSION');
  await needOnly(join(sdkRoot,'host','fxr'),runtime);await needOnly(join(sdkRoot,'sdk'),sdk);
  const sdks=(await command(muxer,['--list-sdks'],env,'SDK_LIST',30000)).trim().split('\n');
  need(sdks.length===1&&sdks[0]===sdk+' ['+join(sdkRoot,'sdk')+']','SDK_ORIGIN');
  const expected=['Microsoft.AspNetCore.App','Microsoft.NETCore.App'];
  for(const name of expected)await needOnly(join(sdkRoot,'shared',name),runtime);
  const listed=(await command(muxer,['--list-runtimes'],env,'RUNTIME_LIST',30000)).trim().split('\n').sort();
  need(listed.length===2&&expected.every((n,i)=>listed[i]===n+' '+runtime+' ['+join(sdkRoot,'shared',n)+']'),'RUNTIME_ORIGIN');
  return {env,muxer};
}
