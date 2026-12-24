'use strict';
// One dedicated owner worker per explicit teacher action. No tokens, remote
// URL, persistent cache, pupil identity, grading endpoint or network fallback.
const maxBytes=5*1024*1024,maxPixels=4_000_000,maxDimension=4096;
let used=false;
const sizeOk=(w,h)=>w>0&&h>0&&w<=maxDimension&&h<=maxDimension&&w*h<=maxPixels;
function imageAllowed(bytes,mime){
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<16||bytes.byteLength>maxBytes)return false;
  const b=new Uint8Array(bytes),v=new DataView(bytes);
  if(mime==='image/png'){
    if(b.length<45||![137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return false;
    let i=8,header=false,data=false;
    while(i<=b.length-12){
      const n=v.getUint32(i),type=v.getUint32(i+4),end=i+12+n;
      if(end>b.length)return false;
      if(!header){
        if(type!==0x49484452||n!==13||!sizeOk(v.getUint32(i+8),v.getUint32(i+12)))return false;
        const depth=b[i+16],color=b[i+17];
        if(!({0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]}[color]||[]).includes(depth)||b[i+18]!==0||b[i+19]!==0||b[i+20]>1)return false;
        header=true;
      }else if(type===0x49484452||type===0x6163544c||type===0x6663544c||type===0x66644154)return false;
      else if(type===0x49444154){data=true;}
      else if(type===0x49454e44)return data&&n===0&&end===b.length;
      else if(type!==0x504c5445&&(b[i+4]&32)===0)return false;
      i=end;
    }
    return false;
  }
  if(mime!=='image/jpeg'||b[0]!==255||b[1]!==216)return false;
  let i=2,frame=false,scan=false,entropy=false;
  while(i<b.length){
    if(entropy){
      while(i<b.length&&b[i]!==255)i++;
      if(i>=b.length)return false;
    }else if(b[i]!==255)return false;
    i++;while(i<b.length&&b[i]===255)i++;
    if(i>=b.length)return false;
    const marker=b[i++];
    if(entropy&&(marker===0||marker>=208&&marker<=215))continue;
    entropy=false;
    if(marker===217)return frame&&scan&&i===b.length;
    if(marker===0||marker===216||marker===1||marker>=208&&marker<=215||i+2>b.length)return false;
    const n=v.getUint16(i);if(n<2||i+n>b.length)return false;
    if(marker>=192&&marker<=207&&![196,200,204].includes(marker)){
      if(frame||![192,193,194].includes(marker)||n<11||b[i+2]!==8||![1,3,4].includes(b[i+7])||n!==8+3*b[i+7]||!sizeOk(v.getUint16(i+5),v.getUint16(i+3)))return false;
      frame=true;
    }
    if([200,220,222,223].includes(marker))return false; // JPEG extension/DNL/hierarchical
    if(marker===218){if(!frame||n<6)return false;scan=true;entropy=true;}
    i+=n;
  }
  return false;
}
self.onmessage=async(e)=>{
  if(used)return;used=true;
  const {id,bytes,mime,language}=e.data||{};
  if(!Number.isSafeInteger(id)||!['eng','rus+eng'].includes(language)||!imageAllowed(bytes,mime)){
    self.postMessage({id,phase:'error'});self.close();return;
  }
  let worker=null;const start=performance.now();
  try{
    const base=new URL('./',self.location.href);
    importScripts(new URL('tesseract.min.js',base).href);
    worker=await self.Tesseract.createWorker(language.split('+'),self.Tesseract.OEM.LSTM_ONLY,{
      workerPath:new URL('worker.min.js',base).href,corePath:new URL('core/',base).href,langPath:new URL('lang/',base).href,
      workerBlobURL:false,cacheMethod:'none',gzip:true,legacyCore:false,legacyLang:false,errorHandler:()=>{}
    });
    await worker.setParameters({tessedit_pageseg_mode:self.Tesseract.PSM.SINGLE_BLOCK,user_defined_dpi:'300'});
    const ready=performance.now();self.postMessage({id,phase:'recognizing'});
    const output=await worker.recognize(new Uint8Array(bytes),{},{text:true});
    const recognitionMs=performance.now()-ready,text=output?.data?.text;
    if(typeof text!=='string'||text.length>20000)throw Error('Bounded OCR output rejected');
    // Tesseract MeanTextConf is an optional engine index, not a probability or grade.
    const mean=output?.data?.confidence,confidence=text.trim()&&typeof mean==='number'&&Number.isFinite(mean)&&mean>=0&&mean<=100?mean:null;
    await worker.terminate();worker=null;
    self.postMessage({id,phase:'result',text,confidence,initMs:ready-start,recognitionMs});
  }catch{self.postMessage({id,phase:'error'});}
  finally{if(worker)try{await worker.terminate()}catch{}self.close();}
};
