import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readStudioMediaResponse} from './src/cabinet/shared/studio/media-binary.ts';
const signal=new AbortController().signal;
const pdf=Buffer.from('%PDF-1.4\n%%EOF\n');
const response=(body,type,headers={})=>new Response(body,{headers:{'content-type':type,...headers}});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test('binary media verifies bounded content, exact type and author digest',async()=>{
 const found=await readStudioMediaResponse(response(pdf,'application/pdf'),'application/pdf',signal,hash(pdf));
 assert.deepEqual(Buffer.from(await found.arrayBuffer()),pdf);
 await assert.rejects(readStudioMediaResponse(response(pdf,'application/pdf'),'application/pdf',signal,'0'.repeat(64)));
 await assert.rejects(readStudioMediaResponse(response(pdf,'text/html'),'application/pdf',signal));
 await assert.rejects(readStudioMediaResponse(response(Buffer.from('<html>'),'application/pdf'),'application/pdf',signal));
 await assert.rejects(readStudioMediaResponse(response(pdf,'application/pdf',{'content-length':'5242881'}),'application/pdf',signal));
 await assert.rejects(readStudioMediaResponse(response(pdf,'application/pdf',{'content-length':'6'}),'application/pdf',signal));
 const stream=new ReadableStream({start(controller){for(let i=0;i<6;i++)controller.enqueue(new Uint8Array(1024*1024));controller.close();}});
 await assert.rejects(readStudioMediaResponse(response(stream,'application/pdf'),'application/pdf',signal));
 const aborted=new AbortController();aborted.abort();
 await assert.rejects(readStudioMediaResponse(response(pdf,'application/pdf'),'application/pdf',aborted.signal));
});
test('image preview rejects disguised and oversized decoded images',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=','base64');
 assert.equal((await readStudioMediaResponse(response(png,'image/png'),'image/png',signal)).size,png.length);
 const huge=Buffer.from(png);huge.writeUInt32BE(65535,16);huge.writeUInt32BE(65535,20);
 await assert.rejects(readStudioMediaResponse(response(huge,'image/png'),'image/png',signal));
 await assert.rejects(readStudioMediaResponse(response(png,'image/jpeg'),'image/jpeg',signal));
});
