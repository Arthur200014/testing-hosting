import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {renderFinance,newFinanceState}=await import('/platform/teacher-finance.mjs');
  const {mountFinanceHistory,mountFinanceHeat,mountFinanceChartPanel,mountFinanceDialogChart}=await import('/platform/sa06-agenda-bundle.mjs');
  const d={students:[],lessons:[{lessonAt:'2026-12-03T08:00:00Z'}],invoices:[{id:'a',studentName:'<img src=x onerror=alert(1)>',description:'Счёт',amount:100,paid:90}],'invoicePayments:a':Array.from({length:9},()=>({amount:10,receivedOn:'2026-12-03'}))},state=newFinanceState('2026-12-04');
  const root=document.createElement('section'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  function render(data,s,opts){const m={};old.innerHTML=renderFinance(data,s,{...opts,capture:(k,v)=>m[k]=v});return m;}
  let m=render(d,state,{});let stop=mountFinanceHeat(root,m.heat);const heat=sig(root)===sig(old.querySelector('.fin-heat'));stop();stop=mountFinanceChartPanel(root,{year:state.chartYear,chart:m.chart});const chart=sig(root)===sig(old.querySelector('.fin-earnings'));stop();
  m=render(d,{...state,tab:'transactions'},{pages:{finance:2}});stop=mountFinanceHistory(root,m.history);const history=sig(root)===sig(old.querySelector('.fin-history')),count=root.querySelectorAll('article').length,unsafe=root.querySelectorAll('img,script').length;stop();
  m=render({...d,'invoicePayments:a':[]},{...state,tab:'wallets',error:'<b>Дата</b>'},{error:true});stop=mountFinanceHistory(root,m.history);const partial=sig(root)===sig(old.querySelector('.fin-history'))&&root.querySelector('[data-finance-retry]')!==null&&root.querySelectorAll('b').length===0;stop();
  m=render(d,{...state,dialog:'graphs'},{});stop=mountFinanceDialogChart(root,m.dialogChart);const dialog=sig(root)===sig(old.querySelector('.fin-dialog-body'));stop();
  return {heat,chart,history,count,unsafe,partial,dialog,cleared:!root.childElementCount};
 });
 assert.deepEqual(result,{heat:true,chart:true,history:true,count:1,unsafe:0,partial:true,dialog:true,cleared:true});console.log('PASS finance history, heatmap and charts DOM parity, partial data, pagination and safe text');
}finally{await browser.close();}
