import {createHash} from 'node:crypto';
import {lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';

const self=fileURLToPath(import.meta.url), root=dirname(self), platform=resolve(root,'..');
const output=join(root,'react-cabinets-dist');
const manifestName='react-cabinets.manifest.json', noticeName='FONT_NOTICES.txt';
const roleConfig={
  teacher:{source:'src/cabinet/entry-teacher.tsx',symbol:'mountTeacherCabinet',studioSource:'src/cabinet/teacher/studio/StudioRoute.tsx',script:'teacher-react.mjs',stylesheet:'teacher-react.css',studioExports:['TeacherStudioRoute']},
  student:{source:'src/cabinet/entry-student.tsx',symbol:'mountStudentCabinet',studioSource:'src/cabinet/student/studio/entry.ts',script:'student-react.mjs',stylesheet:'student-react.css',studioExports:['StudentStudioRoute','StudentStudioLiveRoute']},
};
const fontRoot=join(root,'src/assets/fonts');
const approvedFonts=[
  'caveat-700','cormorant-garamond-700','ibm-plex-sans-400','ibm-plex-sans-700',
  'jost-400','jost-700','lora-700','manrope-400','manrope-700','montserrat-700',
  'nunito-400','nunito-700','oswald-700','playfair-display-700','raleway-700',
];
// Keep identical to the explicit Docker COPY roots below. No general root
// source allowance. The media module keeps its original import.meta.url so
// its exact pinned SDK and stylesheet stay at their existing cabinet URLs.
const inherited = new Set([
  'board-catalog-ui.mjs','browser-session.mjs','contracts/teacher-read.generated.ts','homework-deadline.mjs',
  'interactive-lesson-broker.mjs','interactive-library.mjs','interactive-session-client.mjs',
  'lesson-board-ui.mjs','lesson-recordings.mjs','lesson-video-call.mjs','material-file.mjs',
  'pupil-feedback.mjs','pupil-history.mjs','student-cabinet-view.mjs','student-card.mjs','tas-collection.mjs',
  'teacher-calendar.mjs','teacher-data.mjs','teacher-finance.mjs','teacher-home.mjs','teacher-homework.mjs',
  'teacher-library.mjs','teacher-mutation.mjs','teacher-report.mjs','teacher-students.mjs',
  'teacher-class-stats.mjs',
]);
const externalModules=new Set(['lesson-board-ui.mjs','lesson-video-call.mjs']);
const legacySiblings=[
  'lesson-board-ui.mjs','lesson-video-call.css','lesson-video-call.mjs',
  'lesson-video-livekit-2-18-6.mjs','lesson-video-livekit-license.mjs',
];
const limits={script:1_000_000,'studio-script':240_000,'practice-script':140_000,css:180_000,font:200_000,notice:100_000};
// Exactly one generated lazy Studio module per role. No arbitrary chunks or
// alternative entry paths; the root entry owns the sole React runtime.
const studioShared=new Set(['src/cabinet/shared/Button.tsx','src/cabinet/shared/BackButton.tsx','src/cabinet/shared/useNativeDialog.ts']);
// Independently pinned, lazy teacher-only PDF parser, worker and license. Never
// bundle them into the cabinet or relax the generic script/extra-chunk limits.
const pdfAssets=[
 ['pdf-preview-6-2-108.mjs','build/pdf.min.mjs','pdf-reader',454669,'e0be3863c23c8af2305b16548febd58e7f8874a460253317d7771cddbc1c0f6d'],
 ['pdf-preview-worker-6-2-108.mjs','build/pdf.worker.min.mjs','pdf-worker',1262398,'0613f41490dd6aaceed7a93fbbd38c85e6d6aa60474b6588c6e7709cfbe18cb3'],
 ['pdf-preview-license-6-2-108.txt','LICENSE','pdf-license',10174,'0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594'],
];
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const ensure=(value,message)=>{if(!value)throw new Error(message);};
const sorted=items=>[...items].sort();
const exactly=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x));
const row=(fileName,bytes)=>({fileName,bytes:bytes.length,sha256:sha256(bytes)});

async function buildRole(role,config) {
  const sources=new Set();
  const externals=new Set();
  const result=await build({
    root,configFile:false,mode:'production',base:'./',publicDir:false,logLevel:'warn',resolve:{preserveSymlinks:true},
    define:{'process.env.NODE_ENV':JSON.stringify('production')},
    build:{write:false,target:'es2022',assetsInlineLimit:0,cssCodeSplit:false,sourcemap:false,minify:'esbuild',
      modulePreload:false,rollupOptions:{input:join(root,config.source),// The lazy route imports shared React/controls from this same entry.
        preserveEntrySignatures:'allow-extension',
        output:{format:'es',entryFileNames:config.script,chunkFileNames:info=>role+(info.facadeModuleId?.endsWith('/practice/PracticeRoute.tsx')?'-practice-':'-studio-')+'[hash].mjs',assetFileNames:info=>
          info.names.some(name=>name.endsWith('.css'))?config.stylesheet:'[name]-[hash][extname]'},
      }},
    plugins:[{name:'tas-cabinet-files',enforce:'pre',resolveId(specifier,importer){
      if(!importer||!specifier.startsWith('.'))return null;
      const name=relative(platform,resolve(dirname(importer.split('?')[0]),specifier));
      if(!externalModules.has(name))return null;
      const id='../'+name;
      externals.add(id);
      return {id,external:true};
    },generateBundle(){
      for(const moduleId of this.getModuleIds()){
        if(moduleId.startsWith('\0'))continue;
        if(externals.has(moduleId))continue;
        const source=relative(platform,moduleId.split('?')[0]);
        if(source.startsWith('frontend/node_modules/'))continue;
        ensure(source.startsWith('frontend/src/')||inherited.has(source),role+' uses an unapproved module: '+source);
        sources.add(source);
      }
    }}],
  });
  const emitted=Array.isArray(result)?result.flatMap(bundle=>bundle.output):result.output;
  ensure(Array.isArray(emitted),'No Rollup output: '+role);
  const js=emitted.find(file=>file.fileName===config.script), css=emitted.find(file=>file.fileName===config.stylesheet);
  const studio=emitted.find(file=>file.type==='chunk'&&file.fileName.startsWith(role+'-studio-'));
  ensure(js?.type==='chunk'&&js.isEntry&&js.exports.includes(config.symbol),'Invalid cabinet mount export: '+role);
  ensure(js.imports.every(name=>externals.has(name)),'Unapproved external import: '+role);
  ensure(studio?.type==='chunk'&&studio.isDynamicEntry&&
    new RegExp('^'+role+'-studio-[A-Za-z0-9_-]{8}\\.mjs$').test(studio.fileName)&&
    js.dynamicImports.length===2&&js.dynamicImports.includes(studio.fileName)&&
    studio.dynamicImports.length===0&&studio.imports.every(name=>name===config.script||externals.has(name))&&
    studio.imports.includes(config.script)&&exactly(new Set(config.studioExports),new Set(studio.exports))&&
    studio.facadeModuleId===join(root,config.studioSource)&&
    Object.keys(studio.modules).every(moduleId=>{
      const source=relative(root,moduleId.split('?')[0]);
      return source.startsWith('src/cabinet/shared/studio/')||source.startsWith('src/cabinet/'+role+'/studio/')||studioShared.has(source);
    }),
    'Unexpected Studio module graph: '+role);
  const practice=emitted.find(file=>file.type==='chunk'&&file.fileName.startsWith(role+'-practice-'));
  ensure(practice?.type==='chunk'&&practice.isDynamicEntry&&
    new RegExp('^'+role+'-practice-[A-Za-z0-9_-]{8}\\.mjs$').test(practice.fileName)&&
    js.dynamicImports.includes(practice.fileName)&&practice.dynamicImports.length===0&&
    practice.imports.every(name=>name===config.script||externals.has(name))&&
    practice.imports.includes(config.script)&&exactly(new Set(['PracticeRoute']),new Set(practice.exports))&&
    practice.facadeModuleId===join(root,'src/cabinet/shared/practice/PracticeRoute.tsx')&&
    Object.keys(practice.modules).every(moduleId=>{const source=relative(root,moduleId.split('?')[0]);return source.startsWith('src/cabinet/shared/practice/')||source==='src/cabinet/shared/RouteTabs.tsx';}),
    'Unexpected Practice module graph: '+role);
  ensure(css?.type==='asset','Missing cabinet CSS: '+role);
  const names=new Set(), fonts=new Set(), files=[];
  for(const emittedFile of emitted){
    const {fileName}=emittedFile;
    ensure(basename(fileName)===fileName&&!names.has(fileName),'Unapproved emitted path: '+role);
    names.add(fileName);
    const bytes=Buffer.from(emittedFile.type==='chunk'?emittedFile.code:emittedFile.source);
    let kind;
    if(fileName===config.stylesheet)kind='css';
    else if(fileName===config.script)kind='script';
    else if(fileName===practice.fileName){ensure(emittedFile.type==='chunk','Invalid Practice module');kind='practice-script';}
    else if(fileName===studio.fileName){ensure(emittedFile.type==='chunk','Invalid Studio module');kind='studio-script';}
    else{
      const stem=approvedFonts.find(value=>fileName.startsWith(value+'-')&&/^[A-Za-z0-9_-]{8}\.woff2$/.test(fileName.slice(value.length+1)));
      ensure(emittedFile.type==='asset'&&stem&&!fonts.has(stem)&&bytes.subarray(0,4).toString('ascii')==='wOF2','Unexpected font or extra chunk: '+role);
      ensure(bytes.equals(await readFile(join(fontRoot,stem+'.woff2'))),'Font differs from vetted bytes: '+stem);
      fonts.add(stem);kind='font';
    }
    ensure(bytes.length>0&&bytes.length<=limits[kind],'Asset exceeds bound: '+fileName);
    files.push({fileName,kind,content:bytes});
  }
  ensure(exactly(fonts,new Set(approvedFonts)),'Incomplete B14 font closure: '+role);
  const sourceCss=Buffer.from(css.source).toString('utf8');
  const cssFiles=[...sourceCss.matchAll(/url\(\s*['"]?([^\s'")]+)['"]?\s*\)/g)].map(match=>match[1].replace(/^\.\//,''));
  ensure(!/@import\s/i.test(sourceCss)&&exactly(new Set(cssFiles),new Set(files.filter(f=>f.kind==='font').map(f=>f.fileName))),
    'CSS contains unapproved or missing asset URLs: '+role);
  return {files,sources:sorted(sources),descriptor:{script:config.script,stylesheet:config.stylesheet,imports:sorted(new Set(js.imports)),studio:studio.fileName,practice:practice.fileName}};
}

export async function buildReactCabinets(){
  const teacher=await buildRole('teacher',roleConfig.teacher);
  const student=await buildRole('student',roleConfig.student);
  const byName=new Map();
  for(const file of [...teacher.files,...student.files]){
    const previous=byName.get(file.fileName);
    ensure(!previous||previous.kind==='font'&&file.kind==='font'&&previous.content.equals(file.content),'File name collision: '+file.fileName);
    byName.set(file.fileName,file);
  }
  ensure([...byName.values()].filter(f=>f.kind==='font').length===approvedFonts.length,'Shared font emission differs across roles');
  const notice=await readFile(join(fontRoot,noticeName));
  ensure(notice.length>0&&notice.length<=limits.notice&&notice.toString('utf8').includes('SIL OPEN FONT LICENSE'),'Font notice missing');
  byName.set(noticeName,{fileName:noticeName,kind:'notice',content:notice});
  const pdfRoot=join(root,'node_modules/pdfjs-dist');
  const packageInfo=JSON.parse(await readFile(join(pdfRoot,'package.json'),'utf8'));
  ensure(packageInfo.name==='pdfjs-dist'&&packageInfo.version==='6.2.108'&&packageInfo.license==='Apache-2.0','Unexpected PDF renderer version/license');
  for(const [fileName,source,kind,length,digest] of pdfAssets){
    const content=await readFile(join(pdfRoot,source));
    ensure(content.length===length&&sha256(content)===digest,'Unapproved PDF bytes: '+fileName);
    ensure(!byName.has(fileName),'PDF asset collision: '+fileName);
    byName.set(fileName,{fileName,kind,content});
  }
  const files=sorted(byName.keys()).map(key=>byName.get(key));
  const dependencies=[];
  for(const name of legacySiblings){
    const original=await readFile(join(platform,name));
    ensure(original.length>0&&original.length<2_000_000,'Invalid unchanged native sibling: '+name);
    dependencies.push(row(name,original));
  }
  const manifest={schema:4,roles:{teacher:teacher.descriptor,student:student.descriptor},
    files:files.map(({fileName,kind,content})=>({...row(fileName,content),kind})),dependencies};
  return {files,manifest,sources:{teacher:teacher.sources,student:student.sources}};
}

export async function writeReactCabinets(out=output) {
  const bundle=await buildReactCabinets();
  await mkdir(out); // Fail closed on pre-existing/stale directory.
  for(const {fileName,content} of bundle.files) await writeFile(join(out,fileName),content,{flag:'wx',mode:0o444});
  await writeFile(join(out,manifestName),JSON.stringify(bundle.manifest,null,2)+'\n',{flag:'wx',mode:0o444});
  const actual=new Set(await readdir(out));
  ensure(exactly(actual,new Set([...bundle.files.map(f=>f.fileName),manifestName])),'Unexpected packed output');
  for(const file of bundle.manifest.files){
    const path=join(out,file.fileName), stat=await lstat(path);
    ensure(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===file.bytes,'Invalid packed file: '+file.fileName);
    ensure(sha256(await readFile(path))===file.sha256,'Packed digest differs: '+file.fileName);
  }
  return bundle;
}
if(process.argv[1]&&resolve(process.argv[1])===self){
  const built=await writeReactCabinets();
  console.log(`TAS_REACT_ASSETS_BUILT: ${built.manifest.files.length} exact assets, ${built.manifest.dependencies.length} unchanged native dependencies; no activation.`);
}
