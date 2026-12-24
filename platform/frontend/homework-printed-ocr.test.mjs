import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const {outputFiles}=await build({entryPoints:['src/cabinet/teacher/homework/printed-ocr.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {validPrintedImage,printedOcrLimits,parsePrintedOcrResult}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const buffer=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
const chunk=(type,body)=>{const head=Buffer.alloc(8);head.writeUInt32BE(body.length);head.write(type,4);return Buffer.concat([head,body,Buffer.alloc(4)]);};
function png(w,h,other=[]){const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;return Buffer.concat([PNG,chunk('IHDR',ihdr),...other,chunk('IDAT',Buffer.from([1,2])),chunk('IEND',Buffer.alloc(0))]);}
function jpeg(w,h,marker=0xc0,extra=[]){const frame=Buffer.from([255,marker,0,11,8,h>>8,h&255,w>>8,w&255,1,1,0x11,0]);
 return Buffer.concat([Buffer.from([255,216]),frame,...extra,Buffer.from([255,218,0,8,1,1,0,0,63,0,1,255,0,2,255,208,3,255,217])]);}
const check=(bytes,mime)=>validPrintedImage(buffer(bytes),mime);
test('PNG header, four MP, maximum dimension, single frame, exact bounded chunk walk',()=>{
 assert.equal(check(png(2000,2000),'image/png'),true);
 for(const b of [png(2001,2000),png(4097,1),png(0,5),png(100,100,[chunk('ZZZZ',Buffer.alloc(1))]),png(100,100,[chunk('acTL',Buffer.alloc(8))]),png(100,100,[chunk('fcTL',Buffer.alloc(26))]),png(100,100,[chunk('fdAT',Buffer.alloc(8))]),Buffer.concat([png(100,100),Buffer.from([0])]),png(100,100).subarray(0,-1),Buffer.alloc(5242881)])assert.equal(check(b,'image/png'),false);
});
test('JPEG bounded baseline/progressive frame, intrinsic dimensions, entropy and duplicate frame rejection',()=>{
 for(const marker of [0xc0,0xc1,0xc2])assert.equal(check(jpeg(2000,2000,marker),'image/jpeg'),true);
 for(const b of [jpeg(0,100),jpeg(4097,1),jpeg(2001,2000),jpeg(100,100,0xc3),jpeg(100,100,0xc8),jpeg(100,100,0xc0,[jpeg(10,10).subarray(2,15)]),jpeg(100,100).subarray(0,-2),Buffer.concat([jpeg(10,10),Buffer.from([1])])])assert.equal(check(b,'image/jpeg'),false);
 assert.equal(printedOcrLimits.timeoutMs,15000);
 assert.equal(check(png(100,100),'image/jpeg'),false);
});
test('OCR evidence preserves text, bounds and distinguishes unknown from a genuine zero index',()=>{
 assert.deepEqual(parsePrintedOcrResult({text:'  x\u202a+2  ',confidence:91}),{text:'x+2',confidence:91});
 assert.deepEqual(parsePrintedOcrResult({text:'x',confidence:0}),{text:'x',confidence:0});
 assert.deepEqual(parsePrintedOcrResult({text:'x',confidence:100}),{text:'x',confidence:100});
 for(const confidence of [undefined,null,-1,101,NaN,Infinity,'99',{}])assert.deepEqual(parsePrintedOcrResult({text:'x',confidence}),{text:'x',confidence:null});
 assert.deepEqual(parsePrintedOcrResult({text:' \u0000\u202a ',confidence:100}),{text:'',confidence:null});
 for(const value of [null,{}, {text:17}, {text:'x'.repeat(printedOcrLimits.characters+1)}])assert.throws(()=>parsePrintedOcrResult(value));
});
