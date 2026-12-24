import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,writeFile,lstat,readdir} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';

// Standalone opt-in asset pack. No runtime npm package, install hooks, CDN,
// arbitrary build asset names or widened core cabinet admission. The two
// official tarballs are integrity verified before extracting fixed members.
const source=dirname(fileURLToPath(import.meta.url)),output=join(source,'..','ocr-assets-dist');
const version='7.0.0-fast4.1.0-r2';
const packages=[
 {name:'tesseract.js',file:'tesseract.js-7.0.0.tgz',bytes:616435,integrity:'exPBkd+z+wM1BuMkx/Bjv43OeLBxhL5kKWsz/9JY+DXcXdiBjiAch0V49QR3oAJqCaL5qURE0vx9Eo+G5YE7mA=='},
 {name:'tesseract.js-core',file:'tesseract.js-core-7.0.0.tgz',bytes:16935308,integrity:'WnNH518NzmbSq9zgTPeoF8c+xmilS8rFIl1YKbk/ptuuc7p6cLNELNuPAzcmsYw450ca6bLa8j3t0VAtq435Vw=='},
];
const entries=[
 ['runner.js',null,'runner.js',4244,'59497329d39859127cec2d04be35d333a03403dc670c08cf55d90a9c61dceb71'],
 ['tesseract.min.js',0,'dist/tesseract.min.js',62961,'000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e'],
 ['worker.min.js',0,'dist/worker.min.js',111307,'576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d'],
 ['tesseract.min.js.LICENSE.txt',0,'dist/tesseract.min.js.LICENSE.txt',149,'cdf963ced7d25a0f98901a547647b4d6e2dbe0197fd78c87a059a87b0e542fe2'],
 ['worker.min.js.LICENSE.txt',0,'dist/worker.min.js.LICENSE.txt',466,'45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac'],
 ['core/tesseract-core-lstm.wasm.js',1,'tesseract-core-lstm.wasm.js',3896484,'eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680'],
 ['core/tesseract-core-relaxedsimd-lstm.wasm.js',1,'tesseract-core-relaxedsimd-lstm.wasm.js',3905767,'861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3'],
 ['core/tesseract-core-simd-lstm.wasm.js',1,'tesseract-core-simd-lstm.wasm.js',3899472,'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38'],
 ['lang/eng.traineddata.gz',null,'models/eng.traineddata.gz',1967599,'f1c22599ed6fd3eb821d87fdb43e09f98b61179a4abe38c43cfca2cdcb9f5ec2'],
 ['lang/rus.traineddata.gz',null,'models/rus.traineddata.gz',1599713,'5693b2a0efe21b66d3d8e74c53fcfb1f836e0a0169373633facc617479164df5'],
 ['licenses/tesseract.js-LICENSE.md',0,'LICENSE.md',11357,'b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1'],
 ['licenses/tesseract.js-core-LICENSE',1,'LICENSE',11358,'c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08'],
 ['licenses/tessdata-fast-LICENSE',null,'models/LICENSE',11358,'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'],
];
const rawModels={
 'lang/eng.traineddata.gz':[4113088,'7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'],
 'lang/rus.traineddata.gz':[3861738,'e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225'],
};
const hash=(bytes,algorithm='sha256',format='hex')=>createHash(algorithm).update(bytes).digest(format);
function assert(value,message){if(!value)throw Error(message);}
async function boundedFile(path,size){const info=await lstat(path);assert(info.isFile()&&!info.isSymbolicLink()&&info.size===size,'Unexpected OCR asset source size');return readFile(path);}
function extract(archive,member,limit){return execFileSync('tar',['-xOzf',archive,'package/'+member],{maxBuffer:limit,timeout:30_000,stdio:['ignore','pipe','pipe']});}
// --archives is a local, offline verification input, not a deployment switch.
// Docker runs without arguments and obtains exact official npm tarballs.
const args=process.argv.slice(2);if(args.length&&!(args.length===2&&args[0]==='--archives'))throw Error('Usage: build.mjs [--archives path]');
const cache=await mkdtemp(join(tmpdir(),'tas-printed-ocr-'));
let created=false;
try{
 const archiveRoot=args.length?resolve(args[1]):cache;
 for(const pkg of packages){
  if(!args.length)execFileSync('npm',['pack',pkg.name+'@7.0.0','--ignore-scripts','--no-audit','--no-fund','--registry=https://registry.npmjs.org','--pack-destination',cache,'--cache',join(cache,'npm-cache')],{cwd:cache,timeout:120_000,maxBuffer:16000,stdio:['ignore','pipe','pipe']});
  const archive=join(archiveRoot,pkg.file),bytes=await boundedFile(archive,pkg.bytes);
  assert(hash(bytes,'sha512','base64')===pkg.integrity,'Unapproved OCR npm integrity: '+pkg.name);
  const meta=JSON.parse(extract(archive,'package.json',16000).toString('utf8'));
  assert(meta.name===pkg.name&&meta.version==='7.0.0'&&meta.license==='Apache-2.0','Unexpected OCR npm metadata');
 }
 await mkdir(output);created=true;
 for(const child of ['core','lang','licenses'])await mkdir(join(output,child));
 const files=[];
 for(const [fileName,index,member,size,digest] of entries){
  const bytes=index===null?await boundedFile(join(source,member),size):extract(join(archiveRoot,packages[index].file),member,size+1);
  assert(bytes.length===size&&hash(bytes)===digest,'Unapproved OCR asset bytes: '+fileName);
  const model=rawModels[fileName];if(model){const raw=gunzipSync(bytes,{maxOutputLength:model[0]});assert(raw.length===model[0]&&hash(raw)===model[1],'Unapproved raw OCR model: '+fileName);}
  await writeFile(join(output,fileName),bytes,{flag:'wx',mode:0o444});files.push({fileName,bytes:size,sha256:digest});
 }
 files.sort((a,b)=>a.fileName<b.fileName?-1:a.fileName>b.fileName?1:0);
 const total=files.reduce((sum,row)=>sum+row.bytes,0);assert(total<=16_000_000,'OCR pack exceeds bound');
 await writeFile(join(output,'manifest.json'),JSON.stringify({schema:1,version,files},null,2)+'\n',{flag:'wx',mode:0o444});
 const actual=(await readdir(output,{recursive:true,withFileTypes:true})).filter(info=>info.isFile()).length;assert(actual===files.length+1,'Unexpected OCR pack content');
 console.log('TAS_PRINTED_OCR_ASSETS_BUILT: '+files.length+' exact assets; '+total+' bytes; no default runtime load.');
}catch(error){if(created)await rm(output,{recursive:true,force:true});throw error;}
finally{await rm(cache,{recursive:true,force:true});}
