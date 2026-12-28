// Targeted v2 native homework visual contract. Import from a synthetic browser
// scenario after navigation; this module never opens an external URL or logs pupils.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chooseSelect } from './select-browser-helpers.mjs';

export const HOMEWORK_THEME_IDS=Object.freeze(['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']);
export const HOMEWORK_VIEWPORTS=Object.freeze([{width:320,height:700},{width:375,height:812},{width:390,height:844},{width:768,height:1024},{width:1440,height:900},{width:2048,height:1152}]);
const safeName=s=>String(s).replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,100);
const asLocator=(page,root)=>typeof root==='string'?page.locator(root):root;

async function settle(page) {
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
}
async function collect(root) {
 return await root.evaluate(el=>{
  const uq=(list)=>[...new Set(list)];
  const visible=(n)=>{const s=getComputedStyle(n),r=n.getBoundingClientRect();return s.visibility==='visible'&&s.display!=='none'&&Number(s.opacity)>0&&r.width>0&&r.height>0&&n.getClientRects().length>0&&!n.closest('[inert],[hidden],[aria-hidden=true]');};
  const description=n=>(n.getAttribute('aria-label')||n.textContent||n.getAttribute('name')||n.tagName).trim().replace(/\s+/g,' ').slice(0,90);
  const controlSelector='button,input:not([type=hidden]),select,textarea,a[href],[role=button],[role=tab],[role=checkbox],[role=radio]';
  const controls=[...el.querySelectorAll(controlSelector)].filter(visible);
  const explicitName=n=>!!(n.getAttribute('aria-label')?.trim()||n.getAttribute('aria-labelledby')?.split(/\s+/).some(id=>document.getElementById(id)?.textContent?.trim())||n.labels?.length||n.getAttribute('title')?.trim()||(/^(BUTTON|A)$/.test(n.tagName)||n.matches('[role=button],[role=tab]'))&&n.textContent?.trim()||n.matches('input[type=button],input[type=submit],input[type=reset]')&&n.value);
  const issues=[],advisories=[];
  // Native checkbox/radio can be visually small but its clickable label is a real target.
  for(const n of controls) {
   if(n.matches(':disabled,[aria-disabled=true]'))continue;
   if(!explicitName(n))issues.push('missing accessible label: '+description(n));
   const target=n.matches('input[type=checkbox],input[type=radio]')&&n.labels?.[0]&&visible(n.labels[0])?n.labels[0]:n;
   const box=target.getBoundingClientRect();
   if(n.tagName==='A'&&!n.matches('[role=button]')&&getComputedStyle(n).display==='inline')continue;
   if(box.width<24||box.height<24)issues.push('target below 24px: '+description(n)+' '+Math.round(box.width)+'x'+Math.round(box.height));
   else if(box.width<44||box.height<44)advisories.push('target below 44px: '+description(n)+' '+Math.round(box.width)+'x'+Math.round(box.height));
  }
  const viewport=document.documentElement.clientWidth;
  if(document.documentElement.scrollWidth>viewport+1)issues.push('document horizontal overflow '+document.documentElement.scrollWidth+' > '+viewport);
  const rect=el.getBoundingClientRect();
  if(rect.left< -2||rect.right>viewport+2)issues.push('root outside viewport '+Math.round(rect.left)+'..'+Math.round(rect.right)+' / '+viewport);
  // A local, explicit scrollport may contain a wide mathematical table; a page-wide horizontal scroll is forbidden.
  function localScrollAncestor(n) {for(let p=n.parentElement;p&&p!==el.parentElement;p=p.parentElement){let s=getComputedStyle(p);if(['auto','scroll'].includes(s.overflowX)&&p.scrollWidth>p.clientWidth+1)return p;}return null;}
  for(const n of [...el.querySelectorAll('button,input,textarea,select,svg,img,table,canvas,[role=tab]')].filter(visible)) {
   const b=n.getBoundingClientRect();
   if((b.left< -2||b.right>viewport+2)&&!localScrollAncestor(n))issues.push('clipped content: '+description(n));
  }
  const millis=s=>s.split(',').map(x=>x.trim()).map(x=>parseFloat(x)*(x.endsWith('ms')?1:1000)).filter(Number.isFinite);
  for(const n of [el,...controls]) {
   if(!visible(n))continue;
   const s=getComputedStyle(n);
   if(s.transitionProperty.split(',').map(x=>x.trim()).includes('all')&&Math.max(0,...millis(s.transitionDuration))>1)issues.push('transition: all: '+description(n));
   if(matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if(s.animationName!=='none'&&Math.max(0,...millis(s.animationDuration))>100)issues.push('reduced-motion animation >100ms: '+description(n));
    if(Math.max(0,...millis(s.transitionDuration))>100)issues.push('reduced-motion transition >100ms: '+description(n));
   }
  }
  // Focus visibility: inspect style difference using a real focusable element. Do not activate controls.
  const prior=document.activeElement,focusCandidate=controls.find(n=>n.tabIndex>=0&&!n.matches(':disabled,[aria-disabled=true]')&&n.getBoundingClientRect().top>=0&&n.getBoundingClientRect().bottom<=innerHeight);
  let focus=null;
  if(focusCandidate) {
   const capture=()=>{const s=getComputedStyle(focusCandidate);return [s.outlineStyle,s.outlineWidth,s.outlineColor,s.boxShadow,s.borderColor,s.backgroundColor].join('|');};
   const before=capture();focusCandidate.focus({preventScroll:true});const after=capture();
   focus={label:description(focusCandidate),active:document.activeElement===focusCandidate,styleChanged:before!==after,focusVisible:focusCandidate.matches(':focus-visible')};
   if(!focus.active)issues.push('control cannot receive focus: '+focus.label);
   // Programmatic focus may match :focus-visible only after keyboard navigation; actual keyboard test below.
   if(prior instanceof HTMLElement)prior.focus({preventScroll:true});
  }
  return {viewport,root:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},controls:controls.length,issues:uq(issues),advisories:uq(advisories),focus};
 });
}
async function verifyKeyboard(page,root) {
 const prior=await page.evaluate(()=>document.activeElement?.outerHTML?.slice(0,200)||'');
 await page.keyboard.press('Tab');
 const evidence=await root.evaluate(el=>{
  const n=document.activeElement;if(!(n instanceof HTMLElement))return {inside:false,visible:false,name:'none'};
  const s=getComputedStyle(n);
  return {inside:el.contains(n),visible:n.matches(':focus-visible'),name:(n.getAttribute('aria-label')||n.textContent||n.tagName).trim().slice(0,100),outline:s.outlineStyle,outlineWidth:s.outlineWidth,shadow:s.boxShadow};
 });
 await page.keyboard.press('Shift+Tab');
 // A root may not include the first global tab stop; only gate a focus that entered this screen.
 if(evidence.inside&&evidence.visible)assert.ok(evidence.outline!=='none'&&parseFloat(evidence.outlineWidth)>0||evidence.shadow!=='none','Unmarked keyboard focus '+evidence.name);
 return {prior,evidence};
}
async function evidenceFile(artifactDir,label,results) {
 if(!artifactDir)return;
 await mkdir(artifactDir,{recursive:true});
 await writeFile(join(artifactDir,safeName(label)+'.json'),JSON.stringify(results,null,2));
}
export async function auditHomeworkScreen(page,{label,artifactDir,root}) {
 assert.ok(label&&root,'Provide screen label and a scoped root');
 const original=page.viewportSize(),results=[],problems=[];
 const media=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
 try {
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const viewport of HOMEWORK_VIEWPORTS) {
   await page.setViewportSize(viewport);const loc=asLocator(page,root);
   await loc.waitFor({state:'visible'});await settle(page);
   assert.equal(await loc.count(),1,label+' must identify exactly one visible screen');
   const result=await collect(loc);
   results.push({...viewport,...result});
   if(result.controls===0)problems.push(viewport.width+': no visible controls');
   for(const issue of result.issues)problems.push(viewport.width+': '+issue);
   if(artifactDir){await mkdir(artifactDir,{recursive:true});await page.screenshot({path:join(artifactDir,safeName(label)+'-'+viewport.width+'.png'),animations:'disabled'});}
  }
  await verifyKeyboard(page,asLocator(page,root));
 } finally {
  if(original)await page.setViewportSize(original);
  await page.emulateMedia({reducedMotion:media?'reduce':'no-preference'});
  await evidenceFile(artifactDir,label,results);
 }
 assert.deepEqual(problems,[],label+' responsive/accessibility/motion findings:\n'+problems.join('\n'));
 console.log('PASS homework-design '+label+': 320/375/390/768/1440/2048, scoped controls, keyboard and reduced motion; 44px recommendations in JSON');
 return results;
}
const rgb=v=>{
 const m=String(v).match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*(1(?:\.0+)?))?\)$/);
 if(m)return m.slice(1,4).map(Number);
 const c=String(v).match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ 1)?\)$/);
 if(c)return c.slice(1,4).map(x=>Number(x)*255);
 const h=String(v).match(/^#([a-f0-9]{6})$/i);
 if(h)return h[1].match(/../g).map(x=>parseInt(x,16));
 throw new Error('Unsupported or translucent theme color '+v);
};
const luma=v=>rgb(v).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>{const [x,y]=[luma(a),luma(b)].sort((x,y)=>x-y);return (y+.05)/(x+.05);};
async function palette(frame) {
 const roles=['ink','muted','accent','canvas','surface','surface-soft','dialog','selected','selected-ink','primary','primary-ink','focus','ok','ok-bg','wait','wait-bg','late','late-bg','review','review-bg'];
 return frame.evaluate((f,keys)=>{const p=document.createElement('span');f.append(p);const out={};for(const k of keys){p.style.color='var(--tas-'+k+')';out[k]=getComputedStyle(p).color;}p.remove();return out;},roles);
}
async function switchTheme(page,id) {
 const frame=page.locator('[data-tas-appearance]');
 if(await frame.getAttribute('data-theme-id')===id)return;
 await page.getByRole('button',{name:'Оформление',exact:true}).click();
 const d=page.getByRole('dialog',{name:'Оформление'});await d.waitFor();
 await chooseSelect(d.getByRole('combobox',{name:'Цветовая тема'}),id);
 assert.equal(await frame.getAttribute('data-theme-id'),id);
 await d.getByRole('button',{name:'Готово'}).click();await d.waitFor({state:'hidden'});
 await settle(page);
}
export async function auditHomeworkThemes(page,{label,artifactDir,root,open,close}) {
 // For a modal, caller provides open()/close() callbacks. For queue/list omit them.
 assert.equal(Boolean(open),Boolean(close),'Provide paired open/close callbacks');
 const original=page.viewportSize(),frame=page.locator('[data-tas-appearance]');
 const originalId=await frame.getAttribute('data-theme-id');
 assert.ok(HOMEWORK_THEME_IDS.includes(originalId),'Existing TAS theme missing');
 const results=[],problems=[];let opened=false;
 try {
  await page.setViewportSize({width:1440,height:900});
  for(const id of HOMEWORK_THEME_IDS) {
   await switchTheme(page,id);
   const colors=await palette(frame);
   const pairs=[['ink','canvas'],['ink','surface'],['muted','surface'],['accent','surface'],['ink','dialog'],['primary-ink','primary'],['selected-ink','selected'],...['ok','wait','late','review'].map(x=>[x,x+'-bg']),['focus','surface',3],['focus','dialog',3]];
   const measured=pairs.map(([fg,bg,min=4.5])=>({fg,bg,min,ratio:ratio(colors[fg],colors[bg])}));
   for(const c of measured)if(c.ratio<c.min)problems.push(id+': '+c.fg+'/'+c.bg+' '+c.ratio.toFixed(2)+' < '+c.min);
   if(open){await open();opened=true;}
   const loc=asLocator(page,root);await loc.waitFor({state:'visible'});await settle(page);
   const finding=await collect(loc);
   for(const issue of finding.issues)problems.push(id+': '+issue);
   if(artifactDir){await mkdir(artifactDir,{recursive:true});await page.screenshot({path:join(artifactDir,safeName(label)+'-theme-'+id+'.png'),animations:'disabled'});}
   results.push({id,colors,measured,finding});
   if(close){await close();opened=false;}
  }
 } finally {
  if(opened&&close)await close();
  await switchTheme(page,originalId);
  if(original)await page.setViewportSize(original);
  await evidenceFile(artifactDir,label+'-themes',results);
 }
 assert.deepEqual(problems,[],label+' theme findings:\n'+problems.join('\n'));
 console.log('PASS homework-design '+label+': 12 themes, text/status/focus token contrasts and screen integrity');
 return results;
}
