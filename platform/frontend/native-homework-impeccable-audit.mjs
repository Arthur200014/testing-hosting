// Optional, explicitly requested Impeccable live scan of synthetic TAS homework
// screens. The existing real E2E scenario owns the browser, page and fixture.
// Never run against a production page or expose the DevTools port.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';

const exec=promisify(execFile);
const allowedOrigin='http://127.0.0.1:18081';
const canonical=/^\/board-pilot\/cabinet\/(?:teacher|student)\.html$/;
const safeLabel=s=>String(s).replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,100);
export async function auditHomeworkImpeccable(page,{label,artifactDir}) {
 const cli=process.env.TAS_IMPECCABLE;
 if(!cli) {
  console.log('NOT_RUN Impeccable live '+label+': pinned launcher not configured');
  return {status:'not-run'};
 }
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
 assert.equal(process.env.TAS_REAL_API,allowedOrigin);
 assert.ok(isAbsolute(cli)&&basename(cli)==='impeccable','Use only pinned Impeccable launcher from CI setup');
 assert.ok(artifactDir&&label,'Provide audit label and artifact directory');
 const url=new URL(page.url());
 assert.equal(url.origin,allowedOrigin,'Never scan a non-disposable target');
 assert.match(url.pathname,canonical,'Scan only authenticated cabinet screens');
 await page.bringToFront();
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 // The real E2E keeps earlier teacher tabs alive, so a cabinet pathname
 // can match several targets. Resolve the specific Playwright page via CDP;
 // never fall back to a URL substring or another tab if this lookup fails.
 const cdp=await page.context().newCDPSession(page);
 let targetInfo;
 try { ({targetInfo}=await cdp.send('Target.getTargetInfo')); }
 finally { await cdp.detach(); }
 assert.equal(targetInfo?.type,'page','Detector target must be a page');
 assert.equal(targetInfo.url,url.href,'Detector target must be the current cabinet page');
 assert.ok(typeof targetInfo.targetId==='string'&&targetInfo.targetId.length>0,'Missing detector page target ID');
 await mkdir(artifactDir,{recursive:true});
 const stem=join(artifactDir,safeLabel(label)+'-impeccable');
 let stdout='',stderr='',exit=0;
 try {
  ({stdout,stderr}=await exec(cli,['detect','--cdp','9222','--target',targetInfo.targetId,'--json'],{
   timeout:90000,maxBuffer:16*1024*1024,encoding:'utf8'
  }));
 } catch(error) {
  // Exit 2 is the detector's findings result; distinguish from launcher or
  // CDP failures. Findings need contextual inspection, not automatic dismissal.
  stdout=error.stdout??'';stderr=error.stderr??'';
  if(error.code!==2) {
   // Preserve the actual detector error and partial output for CI diagnosis;
   // these are from the disposable synthetic test browser only.
   await writeFile(stem+'-stdout.txt',stdout);
   await writeFile(stem+'-stderr.txt',stderr);
   await writeFile(stem+'-status.json',JSON.stringify({status:'execution-error',exit:error.code??null,signal:error.signal??null,target:url.pathname,label},null,2));
   const diagnostic=stderr.trim().split('\n')[0]?.slice(0,500);
   throw new Error('Impeccable detector did not complete: '+label+' (exit '+String(error.code??'unknown')+')'+(diagnostic?': '+diagnostic:''));
  }
  exit=2;
 }
 await writeFile(stem+'.json',stdout);
 await writeFile(stem+'-stderr.txt',stderr);
 let parsed;
 try{parsed=JSON.parse(stdout);}catch{throw new Error('Impeccable returned no valid JSON: '+label);}
 assert.ok(parsed&&typeof parsed==='object','Detector expected JSON object or array');
 const status=exit===2?'findings':'completed';
 await writeFile(stem+'-status.json',JSON.stringify({status,exit,target:url.pathname,label},null,2));
 console.log('Impeccable live '+status+' '+label+' (detector exit '+exit+'; review JSON in workflow artifacts)');
 return {status,exit};
}
