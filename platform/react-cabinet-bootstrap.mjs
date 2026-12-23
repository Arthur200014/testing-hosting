const roles={
 teacher:{marker:'tas-react-teacher',entry:'mountTeacherCabinet',script:'teacher-react.mjs',style:'teacher-react.css'},
 student:{marker:'tas-react-student',entry:'mountStudentCabinet',script:'student-react.mjs',style:'student-react.css'},
};
const canonical='/board-pilot/cabinet/';
let inProgress=null;
let tookOwnership=false;

function enabled(role,expectedOrigin){
 const config=roles[role];
 if(!config||location.pathname!==canonical+role+'.html'||location.origin!==expectedOrigin)return false;
 const loopback=location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname);
 if(location.protocol!=='https:'&&!loopback)return false;
 const hosted=document.head.querySelectorAll('meta[name="tas-board-hosted"]');
 const flags=document.head.querySelectorAll('meta[name="'+config.marker+'"]');
 // Only the hosted server emits both values after its manifest/feature check.
 // Neither storage, hash, query nor a missing script/CSS enables this branch.
 return hosted.length===1&&hosted[0].content===location.origin&&flags.length===1&&flags[0].content==='1';
}

function showRetry(root){
 root.dataset.tasCabinetBootstrapError='1';
 const title=document.createElement('h1'),notice=document.createElement('p'),retry=document.createElement('button');
 title.textContent='Не удалось открыть кабинет';
 notice.textContent='Попробуйте обновить страницу.';notice.setAttribute('role','alert');
 retry.type='button';retry.textContent='Повторить';retry.addEventListener('click',()=>location.reload());
 root.replaceChildren(title,notice,retry);
 retry.focus();
}

async function start(role,expectedOrigin){
 const config=roles[role];
 const script=new URL('./react/'+config.script,import.meta.url);
 const stylesheet=new URL('./react/'+config.style,import.meta.url);
 if(script.origin!==location.origin||stylesheet.origin!==location.origin)return false;
 const css=document.createElement('link');
 css.rel='stylesheet';css.href=stylesheet.href;css.media='not all';
 let timeout;
 try{
  const loaded=new Promise((resolve,reject)=>{
   css.addEventListener('load',resolve,{once:true});
   css.addEventListener('error',()=>reject(Error('Cabinet CSS unavailable')),{once:true});
  });
  document.head.append(css);
  const [module]=await Promise.race([
   Promise.all([import(script.href),loaded]),
   new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Cabinet assets unavailable')),8000);}),
  ]);
  if(!enabled(role,expectedOrigin)||typeof module[config.entry]!=='function'){
   css.remove();return false;
  }
  const root=document.createElement('div');
  root.id='tas-react-cabinet-root';root.dataset.role=role;
  // Loading the entry module is side-effect-free up to this point. Only now
  // abandon the old DOM. A mount failure must never start a second owner.
  document.body.replaceChildren(root);tookOwnership=true;
  document.documentElement.dataset.tasReactRole=role;css.media='all';
  try{module[config.entry](root);}catch{showRetry(root);}
  return true;
 }catch{
  if(tookOwnership){
   const root=document.getElementById('tas-react-cabinet-root');
   if(root)showRetry(root);
   return true;
  }
  css.remove();
  return false;
 }finally{clearTimeout(timeout);}
}

export function tryMountReactCabinet(role,expectedOrigin){
 if(tookOwnership)return Promise.resolve(true);
 if(!enabled(role,expectedOrigin))return Promise.resolve(false);
 if(!inProgress)inProgress=start(role,expectedOrigin).finally(()=>{inProgress=null;});
 return inProgress;
}
