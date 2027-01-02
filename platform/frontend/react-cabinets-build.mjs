import {createHash} from 'node:crypto';
import {lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {minify,parse} from '@swc/core';

const self=fileURLToPath(import.meta.url), root=dirname(self), platform=resolve(root,'..');
const output=join(root,'react-cabinets-dist');
const manifestName='react-cabinets.manifest.json', noticeName='FONT_NOTICES.txt';
const roleConfig={
  teacher:{source:'src/cabinet/entry-teacher.tsx',symbol:'mountTeacherCabinet',studioSource:'src/cabinet/teacher/studio/StudioRoute.tsx',script:'teacher-react.mjs',stylesheet:'teacher-react.css',studioExports:['TeacherStudioRoute','LessonStudioPane'],homeworkSource:'src/cabinet/teacher/homework/homework-route.tsx',homeworkExports:['TeacherHomeworkRoute']},
  student:{source:'src/cabinet/entry-student.tsx',symbol:'mountStudentCabinet',studioSource:'src/cabinet/student/studio/entry.ts',script:'student-react.mjs',stylesheet:'student-react.css',studioExports:['StudentStudioRoute','StudentStudioLiveRoute','LessonStudioPane'],homeworkSource:'src/cabinet/student/native-homework.tsx',homeworkExports:['NativeHomeworkWorkspace','NativeHomeworkCard']},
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
const externalModules=new Set(['lesson-board-ui.mjs','lesson-video-call.mjs','browser-session.mjs']);
const legacySiblings=[
  'lesson-board-ui.mjs','lesson-video-call.css','lesson-video-call.mjs',
  'lesson-video-livekit-2-18-6.mjs','lesson-video-livekit-license.mjs','browser-session.mjs',
];
const limits={script:1_000_000,'studio-script':240_000,'studio-author-script':100_000,'studio-player-script':120_000,'studio-css':25_000,'practice-script':170_000,'practice-trainer-script':120_000,'practice-owner-script':30_000,'homework-script':240_000,'homework-css':55_000,css:180_000,font:200_000,notice:100_000};
// Exactly one Studio parent and one native player child per role, plus the
// teacher-only author child. No arbitrary chunks; the cabinet owns one React runtime.
const studioAuthorSource='src/cabinet/teacher/studio/StudioAuthorExtras.tsx';
const studioAuthorExports=['StudioPlanDialog','StudioPresetLibrary','StudioProvenance','StudioGenerationDialog','StudioHistoryDetail'];
const studioPlayerSharedSource='src/cabinet/shared/studio/StudioNativeGamePlayers.ts';
const studioPlayerSources={teacher:'src/cabinet/teacher/studio/StudioTeacherNativePlayers.ts',student:studioPlayerSharedSource};
const studioPlayerExports=['StudioMazeBlock','StudioErrorDetectiveBlock','StudioSafeQuestBlock','StudioProofBridgeBlock','StudioPaperFactoryBlock','StudioMathSortBlock'];
const playerSharedModules=new Set([studioPlayerSharedSource,...['StudioMazeBlock.tsx','StudioErrorDetectiveBlock.tsx','StudioSafeQuestBlock.tsx','StudioProofBridgeBlock.tsx','StudioPaperFactoryBlock.tsx','StudioMathSortBlock.tsx'].map(name=>'src/cabinet/shared/studio/'+name)]);
const playerTeacherModules=new Set([studioPlayerSources.teacher,...['StudioBlocks.tsx','StudioSafeQuestFields.tsx','StudioDetectiveFields.tsx','StudioMediaFields.tsx','StudioPracticeFields.tsx','StudioGeometryFields.tsx','StudioMazeFields.tsx','StudioProofBridgeFields.tsx','StudioPaperFactoryFields.tsx','StudioMathSortFields.tsx'].map(name=>'src/cabinet/teacher/studio/'+name)]);
const practiceOwnerSource='src/cabinet/shared/practice/PracticeOwnerMaintenance.tsx';
const practiceOwnerModules=new Set([practiceOwnerSource,...['PracticeOfficialFipiMembershipPanel.tsx','PracticeReviewedClassificationPanel.tsx','PracticeReviewedSolutionsPanel.tsx','PracticeDuplicateSuppressionPanel.tsx','PracticeBankPurgePanel.tsx'].map(name=>'src/cabinet/shared/practice/'+name)]);
const practiceTrainerSource='src/cabinet/shared/practice/PracticeTrainers.tsx';
const practiceTrainerModules=new Set([practiceTrainerSource,...['trainer-engine.ts','mental-engine.ts','topic-engine.ts','algebra-engine.ts','geometry-engine.ts','solid-engine.ts','TrainerCircle.tsx','TrainerIntervals.tsx','TrainerRationalize.tsx','TrainerSolid.tsx','log-absolute-engine.ts','probability-moments-engine.ts'].map(name=>'src/cabinet/shared/practice/'+name)]);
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

// Rollup identities are lexical paths, not realpaths. With preserveSymlinks an
// accidental nested node_modules link may load the same React package twice;
// ReactDOM then installs a dispatcher in a different runtime than app hooks.
// Reject that graph before rendering/minification even when both files have
// identical bytes. Keep the existing resolver and asset limits unchanged.
export function assertSingleReactRuntime(moduleIds,role){
  const roots={react:new Set(),'react-dom':new Set()};
  for(const id of moduleIds){
    if(id.startsWith('\0'))continue;
    const match=id.split('?')[0].match(/^(.*[\\/]node_modules[\\/](react|react-dom))[\\/]/);
    if(match)roots[match[2]].add(match[1]);
  }
  for(const [name,paths] of Object.entries(roots))
    ensure(paths.size===1,'Expected one '+name+' package identity in '+role+' cabinet graph; found '+paths.size);
}



// Pool repeated, already-minified string *expressions* in a single ES module.
// This is an optional size optimization, not property mangling. Only read-only
// lexical constants are added. Byte spans preserve all import/export spelling,
// object keys, directives, legal comments, and the original source everywhere
// else. Never alter dynamic-import arguments, direct eval, or arbitrary syntax.
export async function poolRepeatedLiterals(code,minimumBytes=16){
  const ast=await parse(code,{syntax:'ecmascript',target:'es2022'});
  const bytes=Buffer.from(code);const groups=new Map(),identifiers=new Set();let directEval=false;
  const add=node=>{
    if(node?.type!=='StringLiteral')return;
    const from=node.span.start-1,to=node.span.end-1;
    const raw=bytes.subarray(from,to);
    if(raw.length<minimumBytes||raw[0]!==34&&raw[0]!==39||raw[0]!==raw.at(-1))return;
    const list=groups.get(node.value)||[];list.push({from,to,raw});groups.set(node.value,list);
  };
  function visit(node){
    if(!node||typeof node!=='object')return;
    if(Array.isArray(node)){for(const child of node)visit(child);return;}
    switch(node.type){
      case 'Identifier':identifiers.add(node.value);if(node.value==='eval')directEval=true;break;
      case 'CallExpression':
        if(node.callee.type!=='Import'&&!(node.callee.type==='Identifier'&&['eval','require'].includes(node.callee.value)))for(const arg of node.arguments)add(arg.expression);
        break;
      case 'KeyValueProperty':add(node.value);break;
      case 'ArrayExpression':for(const item of node.elements)add(item?.expression);break;
    }
    for(const child of Object.values(node))visit(child);
  }
  visit(ast);if(directEval)return code;
  let first=0;while(ast.body[first]?.type==='ExpressionStatement'&&ast.body[first].expression.type==='StringLiteral')first++;
  const insert=ast.body[first]?.span.start-1;if(!Number.isInteger(insert)||insert<0)return code;
  let counter=0;const declaration=[],edits=[];
  for(const list of groups.values()){
    // Profitable pairs may also share one read-only lexical literal.
    if(list.length<2)continue;
    let alias;do{alias='$T'+(counter++).toString(36);}while(identifiers.has(alias)||code.includes(alias));
    const raw=list.reduce((best,row)=>row.raw.length<best.length?row.raw:best,list[0].raw);
    const entry=Buffer.concat([Buffer.from(alias+'='),raw]);
    if(list.reduce((sum,row)=>sum+row.raw.length-alias.length-2,0)<=entry.length+1+8)continue;
    declaration.push(entry.toString('utf8'));
    for(const row of list)edits.push({...row,alias:' '+alias+' '});
  }
  if(!declaration.length)return code;
  edits.push({from:insert,to:insert,alias:'const '+declaration.join(',')+';'});
  edits.sort((a,b)=>a.from-b.from||a.to-b.to);
  const parts=[];let cursor=0;
  for(const {from,to,alias} of edits){if(from<cursor)throw new Error('Overlapping literal spans');parts.push(bytes.subarray(cursor,from),Buffer.from(alias));cursor=to;}
  parts.push(bytes.subarray(cursor));const pooled=Buffer.concat(parts).toString('utf8');
  // Fail closed on a malformed edit; any future AST change must not ship it.
  await parse(pooled,{syntax:'ecmascript',target:'es2022'});
  return Buffer.byteLength(pooled)<bytes.length?pooled:code;
}

async function buildRole(role,config,homeworkEnabled) {
  const sources=new Set();
  const externals=new Set();
  const result=await build({
    root,configFile:false,mode:'production',base:'./',publicDir:false,logLevel:'warn',resolve:{preserveSymlinks:true},
    define:{'process.env.NODE_ENV':JSON.stringify('production'),__TAS_TEACHER_BUILD__:JSON.stringify(role==='teacher')},
    build:{write:false,target:'es2022',assetsInlineLimit:0,cssCodeSplit:homeworkEnabled,sourcemap:false,minify:'esbuild',
      modulePreload:false,rollupOptions:{input:join(root,config.source),// The lazy route imports shared React/controls from this same entry.
        preserveEntrySignatures:'allow-extension',
        output:{format:'es',entryFileNames:config.script,chunkFileNames:info=>role+(info.facadeModuleId===join(root,studioAuthorSource)?'-studio-author-':info.facadeModuleId===join(root,studioPlayerSources[role])?'-studio-player-':info.facadeModuleId===join(root,config.homeworkSource)?'-homework-':info.facadeModuleId===join(root,practiceTrainerSource)?'-practice-trainer-':info.facadeModuleId===join(root,practiceOwnerSource)?'-practice-owner-':info.facadeModuleId?.endsWith('/practice/PracticeRoute.tsx')?'-practice-':'-studio-')+'[hash].mjs',
          assetFileNames:info=>{
            const cssName=info.names.find(name=>name.endsWith('.css'));
            if(!cssName)return '[name]-[hash][extname]';
            if(homeworkEnabled&&role==='teacher'&&cssName===basename(config.studioSource,'.tsx')+'.css')return role+'-studio-[hash].css';
            if(homeworkEnabled&&cssName===basename(config.homeworkSource,'.tsx')+'.css')return role+'-homework-[hash].css';
            return config.stylesheet;
          }},
      }},
    plugins:[{name:'tas-compress-js',enforce:'post',renderChunk:{order:'post',async handler(code,chunk){
      // A pinned secondary minification pass keeps the existing asset admission
      // bounds intact; preserve module exports and required legal notices.
      const result=await minify(code,{module:true,ecma:2022,compress:{passes:3},mangle:true,format:{asciiOnly:false,comments:'some'}});
      // Reuse the same syntax-checked, read-only literal pooling for Studio's
      // admitted lazy roles. Keep all byte limits and module graph checks.
      const studioChunk=chunk.facadeModuleId?.includes('/studio/')||chunk.facadeModuleId?.endsWith('PracticeOwnerMaintenance.tsx')||chunk.facadeModuleId?.endsWith('PracticeRoute.tsx');
      return {code:chunk.isEntry||studioChunk?await poolRepeatedLiterals(result.code,8):result.code,map:null};
    }}},{name:'tas-cabinet-files',enforce:'pre',resolveId(specifier,importer){
      if(!importer||!specifier.startsWith('.'))return null;
      const name=relative(platform,resolve(dirname(importer.split('?')[0]),specifier));
      if(!externalModules.has(name))return null;
      const id='../'+name;
      externals.add(id);
      return {id,external:true};
    },transform(code,id){
      // These small shared Practice helpers are reused by the homework route.
      // Anchor them in the teacher entry (one React runtime and no uncontrolled
      // shared Rollup chunk). The exact named exports are schema5-only.
      if(homeworkEnabled&&role==='teacher'&&id===join(root,config.source))return {code:code+"\nexport {createPracticeApi,practiceVariantErrorMessage} from './shared/practice/practice-api';\nexport {PracticeMath,renderPracticeMathText} from './shared/practice/math';\nexport {practiceTextBoundary} from './shared/practice/practice-text';\nexport {BankChoices,useBankTopics} from './shared/practice/BankChoices';\nexport {groupPracticeNumbers,practiceTaxonomyOptions} from './shared/practice/practice-presets';\nexport {extractPdfText} from './teacher/homework/pdf-text';\nexport {PdfPreview} from './teacher/library/pdf-preview';\n",map:null};
      return null;
    },buildEnd(error){
      if(!error)assertSingleReactRuntime(this.getModuleIds(),role);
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
  const studio=emitted.find(file=>file.type==='chunk'&&new RegExp('^'+role+'-studio-[A-Za-z0-9_-]{8}\\.mjs$').test(file.fileName));
  const author=role==='teacher'?emitted.find(file=>file.type==='chunk'&&file.facadeModuleId===join(root,studioAuthorSource)):null;
  const player=emitted.find(file=>file.type==='chunk'&&file.facadeModuleId===join(root,studioPlayerSources[role]));
  ensure(js?.type==='chunk'&&js.isEntry&&js.exports.includes(config.symbol),'Invalid cabinet mount export: '+role);
  ensure(js.imports.every(name=>externals.has(name)),'Unapproved external import: '+role);
  ensure(studio?.type==='chunk'&&studio.isDynamicEntry&&
    new RegExp('^'+role+'-studio-[A-Za-z0-9_-]{8}\\.mjs$').test(studio.fileName)&&
    js.dynamicImports.length===(homeworkEnabled?3:2)&&js.dynamicImports.includes(studio.fileName)&&
    studio.dynamicImports.length===(role==='teacher'?2:1)&&(!author||studio.dynamicImports.includes(author.fileName))&&player&&studio.dynamicImports.includes(player.fileName)&&studio.imports.every(name=>name===config.script||externals.has(name))&&
    studio.imports.includes(config.script)&&exactly(new Set(config.studioExports),new Set(studio.exports))&&
    studio.facadeModuleId===join(root,config.studioSource)&&
    Object.keys(studio.modules).every(moduleId=>{
      const source=relative(root,moduleId.split('?')[0]);
      return source.startsWith('src/cabinet/shared/studio/')||source.startsWith('src/cabinet/'+role+'/studio/')||studioShared.has(source);
    }),
    'Unexpected Studio module graph: '+role+'; emitted: '+emitted.map(f=>f.fileName).join(',')+'; exports: '+studio?.exports?.join(',')+'; imports: '+studio?.imports?.join(',')+'; dynamic: '+studio?.dynamicImports?.join(',')+'; facade: '+studio?.facadeModuleId+'; graph: '+emitted.filter(f=>f.type==='chunk').map(f=>[f.fileName,f.facadeModuleId,f.exports.join(' '),f.dynamicImports.join(' ')].join(':')).join('|'));
  if(role==='teacher')ensure(author?.type==='chunk'&&author.isDynamicEntry&&/^teacher-studio-author-[A-Za-z0-9_-]{8}\.mjs$/.test(author.fileName)&&author.dynamicImports.length===0&&author.imports.every(name=>name===config.script||externals.has(name))&&author.imports.includes(config.script)&&exactly(new Set(studioAuthorExports),new Set(author.exports))&&Object.keys(author.modules).every(moduleId=>relative(root,moduleId.split('?')[0]).startsWith('src/cabinet/teacher/studio/')),'Unexpected Studio author graph: '+author?.imports?.join(',')+'; exports: '+author?.exports?.join(',')+'; modules: '+Object.keys(author?.modules??{}).map(m=>relative(root,m)).join(','));
  ensure(player?.type==='chunk'&&player.isDynamicEntry&&new RegExp('^'+role+'-studio-player-[A-Za-z0-9_-]{8}\\.mjs$').test(player.fileName)&&player.dynamicImports.length===0&&
    player.imports.every(name=>name===config.script||['../lesson-board-ui.mjs','../lesson-video-call.mjs','../browser-session.mjs'].includes(name)&&(player.importedBindings[name]??[]).length===0)&&player.imports.includes(config.script)&&
    exactly(new Set([...studioPlayerExports,...(role==='teacher'?['StudioBlockFields']:[])]),new Set(player.exports))&&
    Object.keys(player.modules).every(moduleId=>{
      const source=relative(root,moduleId.split('?')[0]);return playerSharedModules.has(source)||role==='teacher'&&playerTeacherModules.has(source);
    })&&!player.viteMetadata?.importedCss?.size,
    'Unexpected Studio native player graph: '+role+'; imports: '+player?.imports?.join(',')+'; exports: '+player?.exports?.join(',')+'; modules: '+Object.keys(player?.modules??{}).map(m=>relative(root,m)).join(','));
  const practiceTrainer=emitted.find(file=>file.type==='chunk'&&file.facadeModuleId===join(root,practiceTrainerSource));
  const practiceOwner=emitted.find(file=>file.type==='chunk'&&file.facadeModuleId===join(root,practiceOwnerSource));
  const practice=emitted.find(file=>file.type==='chunk'&&file.facadeModuleId===join(root,'src/cabinet/shared/practice/PracticeRoute.tsx'));
  ensure(practice?.type==='chunk'&&practice.isDynamicEntry&&
    new RegExp('^'+role+'-practice-[A-Za-z0-9_-]{8}\\.mjs$').test(practice.fileName)&&
    js.dynamicImports.includes(practice.fileName)&&practiceTrainer&&exactly(new Set(practice.dynamicImports),new Set([practiceTrainer.fileName,...(role==='teacher'&&practiceOwner?[practiceOwner.fileName]:[])]))&&
    practice.imports.every(name=>name===config.script||externals.has(name))&&
    practice.imports.includes(config.script)&&exactly(new Set(['PracticeRoute']),new Set(practice.exports))&&
    practice.facadeModuleId===join(root,'src/cabinet/shared/practice/PracticeRoute.tsx')&&
    Object.keys(practice.modules).every(moduleId=>{const source=relative(root,moduleId.split('?')[0]);return source.startsWith('src/cabinet/shared/practice/')||source==='src/cabinet/shared/RouteTabs.tsx';}),
    'Unexpected Practice module graph: '+role+'; emitted: '+emitted.map(f=>f.fileName).join(','));
  ensure(practiceTrainer?.type==='chunk'&&practiceTrainer.isDynamicEntry&&new RegExp('^'+role+'-practice-trainer-[A-Za-z0-9_-]{8}\\.mjs$').test(practiceTrainer.fileName)&&practiceTrainer.dynamicImports.length===0&&exactly(new Set(practiceTrainer.exports),new Set(['PracticeTrainers']))&&practiceTrainer.imports.includes(config.script)&&practiceTrainer.imports.every(name=>name===config.script||['../lesson-board-ui.mjs','../lesson-video-call.mjs','../browser-session.mjs'].includes(name)&&(practiceTrainer.importedBindings[name]??[]).length===0)&&Object.keys(practiceTrainer.modules).every(moduleId=>practiceTrainerModules.has(relative(root,moduleId.split('?')[0])))&&!practiceTrainer.viteMetadata?.importedCss?.size,'Unexpected Practice trainer graph: '+role+'; imports: '+practiceTrainer?.imports?.join(',')+'; modules: '+Object.keys(practiceTrainer?.modules??{}).map(m=>relative(root,m)).join(','));
  if(role==='teacher')ensure(practiceOwner?.type==='chunk'&&practiceOwner.isDynamicEntry&&/^teacher-practice-owner-[A-Za-z0-9_-]{8}\.mjs$/.test(practiceOwner.fileName)&&practiceOwner.dynamicImports.length===0&&exactly(new Set(practiceOwner.exports),new Set(['default']))&&practiceOwner.imports.includes(config.script)&&practiceOwner.imports.every(name=>name===config.script||['../lesson-board-ui.mjs','../lesson-video-call.mjs','../browser-session.mjs'].includes(name)&&(practiceOwner.importedBindings[name]??[]).length===0)&&Object.keys(practiceOwner.modules).every(moduleId=>practiceOwnerModules.has(relative(root,moduleId.split('?')[0])))&&!practiceOwner.viteMetadata?.importedCss?.size,'Unexpected teacher Practice owner graph: '+practiceOwner?.imports?.join(',')+'; modules: '+Object.keys(practiceOwner?.modules??{}).map(m=>relative(root,m)).join(','));
  else ensure(!practiceOwner,'Student Practice owner module admitted');
  const studioCss=homeworkEnabled&&role==='teacher'?emitted.find(file=>file.type==='asset'&&/^teacher-studio-[A-Za-z0-9_-]{8}\.css$/.test(file.fileName)):null;
  if(homeworkEnabled&&role==='teacher'){
    ensure(studioCss?.type==='asset'&&exactly(studio.viteMetadata?.importedCss??new Set(),new Set([studioCss.fileName]))&&
      ![js,practice].some(chunk=>chunk.viteMetadata?.importedCss?.has(studioCss.fileName)),
      'Unexpected Studio CSS ownership: '+role+'; emitted: '+emitted.map(f=>f.fileName).join(','));
  }
  const homework=homeworkEnabled?emitted.find(file=>file.type==='chunk'&&file.facadeModuleId===join(root,config.homeworkSource)):null;
  const homeworkCss=homeworkEnabled?emitted.find(file=>file.type==='asset'&&new RegExp('^'+role+'-homework-[A-Za-z0-9_-]{8}\\.css$').test(file.fileName)):null;
  if(homeworkEnabled){
    ensure(homework?.type==='chunk'&&homework.isDynamicEntry&&
      new RegExp('^'+role+'-homework-[A-Za-z0-9_-]{8}\\.mjs$').test(homework.fileName)&&
      js.dynamicImports.includes(homework.fileName)&&homework.dynamicImports.length===0&&
      homework.imports.every(name=>name===config.script||externals.has(name))&&homework.imports.includes(config.script)&&
      exactly(new Set(config.homeworkExports),new Set(homework.exports))&&
      Object.keys(homework.modules).every(moduleId=>{
        const source=relative(root,moduleId.split('?')[0]);
        // Only the role-specific homework UI and narrowly named reusable homework primitives.
        return source.startsWith('src/cabinet/'+role+'/homework/')||
          (role==='student'&&['src/cabinet/student/native-homework.tsx','src/cabinet/student/native-homework.css'].includes(source))||
          source.startsWith('src/cabinet/shared/homework/');
      }), 'Unexpected Homework module graph: '+role+'; modules: '+Object.keys(homework?.modules??{}).map(m=>relative(root,m)).join(',')+'; imports: '+homework?.imports?.join(',')+'; emitted: '+emitted.map(f=>f.fileName).join(','));
    ensure(homeworkCss?.type==='asset'&&homework.viteMetadata?.importedCss?.has(homeworkCss.fileName)&&
      exactly(homework.viteMetadata.importedCss,new Set([homeworkCss.fileName]))&&
      ![js,studio,practice].some(chunk=>chunk.viteMetadata?.importedCss?.has(homeworkCss.fileName)),
      'Unexpected Homework CSS ownership: '+role+'; emitted: '+emitted.map(f=>f.fileName).join(',')+'; css: '+[...(homework?.viteMetadata?.importedCss??[])].join(','));
  }
  if(studioCss)ensure(!homework?.viteMetadata?.importedCss?.has(studioCss.fileName)&&!author?.viteMetadata?.importedCss?.size,'Unexpected Homework import of Studio CSS');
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
    else if(fileName===practiceTrainer.fileName){ensure(emittedFile.type==='chunk','Invalid Practice trainer module');kind='practice-trainer-script';}
    else if(fileName===practiceOwner?.fileName){ensure(emittedFile.type==='chunk'&&role==='teacher','Invalid Practice owner module');kind='practice-owner-script';}
    else if(fileName===homework?.fileName){ensure(emittedFile.type==='chunk','Invalid Homework module');kind='homework-script';}
    else if(fileName===homeworkCss?.fileName){ensure(emittedFile.type==='asset','Invalid Homework stylesheet');kind='homework-css';}
    else if(fileName===studioCss?.fileName){ensure(emittedFile.type==='asset','Invalid Studio stylesheet');kind='studio-css';}
    else if(fileName===author?.fileName){ensure(emittedFile.type==='chunk','Invalid Studio author module');kind='studio-author-script';}
    else if(fileName===player.fileName){ensure(emittedFile.type==='chunk','Invalid native player module');kind='studio-player-script';}
    else if(fileName===studio.fileName){ensure(emittedFile.type==='chunk','Invalid Studio module');kind='studio-script';}
    else{
      const stem=approvedFonts.find(value=>fileName.startsWith(value+'-')&&/^[A-Za-z0-9_-]{8}\.woff2$/.test(fileName.slice(value.length+1)));
      ensure(emittedFile.type==='asset'&&stem&&!fonts.has(stem)&&bytes.subarray(0,4).toString('ascii')==='wOF2','Unexpected font or extra chunk: '+role);
      ensure(bytes.equals(await readFile(join(fontRoot,stem+'.woff2'))),'Font differs from vetted bytes: '+stem);
      fonts.add(stem);kind='font';
    }
    ensure(bytes.length>0&&bytes.length<=(kind==='homework-css'&&role==='teacher'?75_000:limits[kind]),'Asset exceeds bound: '+fileName+' ('+bytes.length+' / '+(kind==='homework-css'&&role==='teacher'?75_000:limits[kind])+')');
    files.push({fileName,kind,content:bytes});
  }
  ensure(exactly(fonts,new Set(approvedFonts)),'Incomplete B14 font closure: '+role);
  const sourceCss=Buffer.from(css.source).toString('utf8');
  const cssFiles=[...sourceCss.matchAll(/url\(\s*['"]?([^\s'")]+)['"]?\s*\)/g)].map(match=>match[1].replace(/^\.\//,''));
  ensure(!/@import\s/i.test(sourceCss)&&exactly(new Set(cssFiles),new Set(files.filter(f=>f.kind==='font').map(f=>f.fileName))),
    'CSS contains unapproved or missing asset URLs: '+role);
  for(const lazy of [homeworkCss,studioCss].filter(Boolean)){
    const lazyCss=Buffer.from(lazy.source).toString('utf8');
    ensure(!/@import\s|url\(/i.test(lazyCss),'Deferred CSS cannot introduce asset URLs: '+role);
  }
  return {files,sources:sorted(sources),descriptor:{script:config.script,stylesheet:config.stylesheet,imports:sorted(new Set(js.imports)),studio:studio.fileName,practice:practice.fileName,practiceTrainer:practiceTrainer.fileName,...(practiceOwner?{practiceOwner:practiceOwner.fileName}:{}),
    ...(studioCss?{studioStylesheet:studioCss.fileName}:{}),
    ...(author?{studioAuthor:author.fileName}:{}),studioPlayer:player.fileName,
    ...(homeworkEnabled?{homework:homework.fileName,homeworkStylesheet:homeworkCss.fileName}:{})}};
}

export async function buildReactCabinets(){
  // The current source tree requires the complete native Homework and teacher
  // Studio author graph. Older packed manifests remain readable by admission;
  // an incomplete current source checkout fails closed rather than mislabeling schema 10.
  const homeworkEnabled=await lstat(join(root,roleConfig.student.homeworkSource)).then(stat=>{
    ensure(stat.isFile()&&!stat.isSymbolicLink(),'Invalid homework source');return true;
  },error=>{if(error.code==='ENOENT')return false;throw error;});
  ensure(homeworkEnabled,'Studio author child requires complete native homework graph');
  const teacher=await buildRole('teacher',roleConfig.teacher,homeworkEnabled);
  const student=await buildRole('student',roleConfig.student,homeworkEnabled);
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
  const manifest={schema:11,roles:{teacher:teacher.descriptor,student:student.descriptor},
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
  console.log(`TAS_REACT_ASSETS_BUILT: ${built.manifest.files.length} exact assets, ${built.manifest.dependencies.length} verified native dependencies; no activation.`);
}
