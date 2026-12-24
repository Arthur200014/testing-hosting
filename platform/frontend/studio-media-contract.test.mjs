import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`export * from './src/cabinet/shared/studio/document';`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioBlock,validateStudioDocument,validateStudioPublishedView}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const ref={fileId:'aabbccdd-1111-2222-3333-444455556666',sha256:'abcdef0123456789'.repeat(4),contentType:'application/pdf',label:'Приложение'};
const lesson=()=>({schemaVersion:1,title:'Studio',pages:[{id:'p',blocks:[createStudioBlock('media','b')]}]});
const config=d=>d.pages[0].blocks[0].config;
test('unselected new media cannot save; authorized reference shape valid; distinct public view excludes private UUID/hash',()=>{
 const d=lesson();assert.equal(validateStudioDocument(d)[0]?.code,'invalid_file_reference');
 Object.assign(config(d),ref);assert.deepEqual(validateStudioDocument(d),[]);
 assert.equal(validateStudioPublishedView(d)[0]?.code,'unexpected_field');
 delete config(d).fileId;delete config(d).sha256;
 assert.deepEqual(validateStudioPublishedView(d),[]);assert.equal(validateStudioDocument(d)[0]?.code,'missing_field');
});
test('media references reject raw URLs/storage keys, wrong MIME, malformed ID/hash; cap eight',()=>{
 for(const [code,extra] of [
  ['unexpected_field',{url:'https://bad.example/a.pdf'}],['unexpected_field',{storageKey:'bucket/private'}],
  ['invalid_media_type',{contentType:'text/html'}],['invalid_media_type',{contentType:'image/svg+xml'}],
  ['invalid_file_reference',{fileId:ref.fileId.toUpperCase()}],['invalid_file_reference',{fileId:'00000000-0000-0000-0000-000000000000'}],
  ['invalid_digest',{sha256:ref.sha256.toUpperCase()}],['invalid_digest',{sha256:'x'.repeat(64)}],
  ['unsafe_text',{label:'<img src=x>'}],
 ]){
  const d=lesson();Object.assign(config(d),ref,extra);assert.equal(validateStudioDocument(d)[0]?.code,code);
 }
 const d=lesson();d.pages[0].blocks=Array.from({length:9},(_,i)=>({...createStudioBlock('media','m'+i),config:ref}));
 assert.equal(validateStudioDocument(d)[0]?.code,'limit');
});
