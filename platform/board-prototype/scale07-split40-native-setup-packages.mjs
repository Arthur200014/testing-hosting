// Offline check of signed package archive, independent NuGet logical identity and runtime DLL bytes.
// Reference at 115fd6e9: five real 10.0.0 NuGet.org restores. No I/O on import.
import {readFile,realpath} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {inspectSplit40PoolDependencies} from './scale07-split40-pool-deps.mjs';
const exec=promisify(execFile),need=(ok,key)=>{if(!ok)throw Error(key);};
const digest=(bytes,algo='sha256',enc='hex')=>createHash(algo).update(bytes).digest(enc);
const read=p=>readFile(p,'utf8');
const pins=Object.freeze({
  "Npgsql": [
    "Mk5ZQPZAtu4soHyUHwpDlVgYGg78EJuwG0a4KoVP2qS6U3Kba7R0EVIJ4+0O8jHoMXpOqZgIjur8bLiz1iucdQ==",
    "xZAYhPOU2rUIFpV48xsqhCx9vXs6Y+0jX2LCoSEfDFYMw9jtAOUk3iQsCnDLrFIv9NT3JGMihn7nnuZsPKqJmA=="
  ],
  "Npgsql.EntityFrameworkCore.PostgreSQL": [
    "WeE6TjmlsfDreXVFLGGWQE5j0bVaZ372sh9/F/AaK1qejcHD7jCz3K9NcrZRJHwCxIm1Hz0zVL0GTnXFCf44OA==",
    "E2+uSWxSB8LdsUVwPaqRWOcGOP92biry2JEwc0KJMdLJF+aZdczeIdEXVwEyv4nSVMQJH0o8tLhyAMiR6VF0lw=="
  ],
  "Microsoft.EntityFrameworkCore": [
    "xrP1Pjc/6Z5pQ75pyjUc0D1mz1BnkzQ4lscUODF/J8bj3BXTr6hd7CBJZtKcigQJc54nC1AO/1traUGk7Zqlyg==",
    "hHa2amRjMyBLUH/KTML6FgIAhZ0VFYkhCKwWEax0rO6iNeM1P5MflyeQLE5dniSIOZHc3Oqyv5UIyTFO4e1Auw=="
  ],
  "Microsoft.EntityFrameworkCore.Relational": [
    "3GiOKC1RPbRgLeurkZuJud9FN9kEFuUftfgnYClymhr+LyvW13vCwFJwXcYg1a3MYfnbtuEfQAQsZHixg6CKWg==",
    "A3MX1ee7RDxWCUdx/KqP+74fbksz0UIhkVZh56YHvbPkEKsffCXgHU3LGkRDwqR/MrBNWLCWC/IVX79tzM30ZA=="
  ],
  "Microsoft.EntityFrameworkCore.Abstractions": [
    "DyWPmae5ikbd2N0hTpSMK1cziKOsASmxnkfulXHiytJK1M7qoD17qXIO8ZA2w7vUmsdUagBN4zaik+IYtfpawQ==",
    "C+TT9k7f1GQ8agOfV512K9iwrzi76RXVSDiLx+iWC9pz3QhEpSF1Dyk+FpVvd8ULQ+rqymfM8KQ7g48ttQVyMg=="
  ]
});
// Never compare raw signed ZIP SHA512 with NuGet contentHash: they hash different identities.
export async function verifyNativeSetupPackageBytes({manifest,assets,pkgs,out}){
  inspectSplit40PoolDependencies(manifest);const result={};
  for(const [name,[rawPin,contentPin]] of Object.entries(pins)){
    const lower=name.toLowerCase(),key=name+'/10.0.0',dll=name+'.dll',folder=join(pkgs,lower,'10.0.0');
    const pkg=join(folder,lower+'.10.0.0.nupkg'),md=JSON.parse(await read(join(folder,'.nupkg.metadata')));
    const asset=Object.keys(manifest.targets[manifest.runtimeTarget.name][key].runtime).filter(x=>basename(x)===dll);
    need(asset.length===1&&/^lib\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9.]+\.dll$/.test(asset[0])&&asset[0].split('/')[2]===dll,'BUILD_PACKAGE_ASSET');
    for(const f of [pkg,join(folder,asset[0]),join(out,dll)])need(await realpath(f)===f,'BUILD_PATH_UNPROVEN');
    const raw=digest(await readFile(pkg),'sha512','base64');
    need(raw===rawPin&&raw===(await read(pkg+'.sha512')).trim(),'BUILD_ARCHIVE_HASH');
    const lib=assets?.libraries?.[key];need(lib?.type==='package'&&lib.path===lower+'/10.0.0'&&lib.files?.includes(asset[0])&&
      md.source==='https://api.nuget.org/v3/index.json'&&md.contentHash===contentPin&&lib.sha512===contentPin&&
      manifest.libraries[key].sha512==='sha512-'+contentPin,'BUILD_NUGET_IDENTITY');
    const file=await exec('/usr/bin/unzip',['-p',pkg,asset[0]],{env:{PATH:'/usr/bin:/bin',LANG:'C'},cwd:folder,encoding:'buffer',maxBuffer:24*1024*1024,timeout:10000});
    result[dll]=digest(file.stdout);need(result[dll]===digest(await readFile(join(folder,asset[0])))&&result[dll]===digest(await readFile(join(out,dll))),'BUILD_RUNTIME_BYTES');
  }
  return result;
}
