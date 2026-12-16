// Original reference spreads from the 2026 OGE mathematics demo
// (PDF pages 2–3, printed pages 3–6). See oge-reference-pages/SOURCE.md.
const spreads=[
  {file:'algebra.svg',label:'Алгебра · с. 3–4',alt:'Справочные материалы ФИПИ, страницы 3 и 4: алгебра и таблица квадратов.'},
  {file:'geometry.svg',label:'Геометрия · с. 5–6',alt:'Справочные материалы ФИПИ, страницы 5 и 6: геометрия, площади и тригонометрия.'}
];
const scales=[100,125,150,200,250,300,400];
const sourceUrl='https://doc.fipi.ru/oge/demoversii-specifikacii-kodifikatory/2026/ma_9_2026.zip';
function node(tag,text,className){
  const element=document.createElement(tag);
  if(text!=null)element.textContent=text;
  if(className)element.className=className;
  return element;
}
function control(action,text,label,click){
  const button=node('button',text);
  button.type='button';
  button.dataset.reference=action;
  button.setAttribute('aria-label',label);
  button.title=label;
  button.onclick=click;
  return button;
}

/** Read-only viewer; the caller owns the dialog, focus return and lesson connection. */
export function createGeometryReference({host,onClose,onSync}){
  let page=1,zoom=100,disposed=false;
  const getSync=()=>({page,zoom});
  const emit=()=>{if(!disposed)onSync?.(getSync());};

  const content=node('section',null,'or-ref'),header=node('header',null,'or-ref-head');
  const label=node('h2','Материалы ОГЭ');
  const close=control('close','×','Закрыть материалы',onClose);
  header.append(label,close);
  const toolbar=node('div',null,'or-ref-toolbar');
  toolbar.setAttribute('role','group');
  toolbar.setAttribute('aria-label','Разворот и масштаб');
  const pages=node('select');
  pages.dataset.reference='page';
  pages.setAttribute('aria-label','Разворот справочных материалов');
  for(const [i,spread] of spreads.entries()){
    const option=node('option',spread.label);
    option.value=String(i+1);
    pages.append(option);
  }
  pages.onchange=()=>show(Number(pages.value),zoom,true);
  const out=control('zoom-out','−','Уменьшить',()=>resize(-1));
  const reset=control('zoom-reset','100%','Сбросить масштаб',()=>show(page,100,true));
  const plus=control('zoom-in','+','Приблизить',()=>resize(1));
  toolbar.append(pages,out,reset,plus);

  const viewport=node('div',null,'or-ref-viewport');
  viewport.tabIndex=0;
  viewport.setAttribute('role','region');
  viewport.setAttribute('aria-label','Справочный лист. При увеличении перемещайтесь стрелками или прокруткой.');
  const picture=node('img',null,'or-ref-page');
  picture.width=842;picture.height=595;
  picture.draggable=false;
  const status=node('p','Загружаем оригинал…','or-ref-status');
  status.setAttribute('role','status');
  picture.onload=()=>{
    if(disposed)return;
    status.hidden=true;
    picture.hidden=false;
  };
  picture.onerror=()=>{
    if(disposed)return;
    status.textContent='Не удалось показать лист. Исходный документ доступен по ссылке ниже.';
    picture.hidden=true;
    status.hidden=false;
  };
  viewport.append(picture,status);

  const source=node('footer',null,'or-ref-source');
  const original=node('a','Оригинал ФИПИ (ZIP)');
  original.href=sourceUrl;original.target='_blank';original.rel='noopener noreferrer';
  source.append('© Рособрнадзор · ОГЭ 2026 · ',original);
  content.append(header,toolbar,viewport,source);

  function show(nextPage,nextZoom,local=false,initial=false){
    if(disposed||!Number.isInteger(nextPage)||nextPage<1||nextPage>spreads.length||!scales.includes(nextZoom))return false;
    const changePage=initial||nextPage!==page,changed=changePage||nextZoom!==zoom;
    if(!changed)return true;
    const cx=(viewport.scrollLeft+viewport.clientWidth/2)/Math.max(1,picture.clientWidth);
    const cy=(viewport.scrollTop+viewport.clientHeight/2)/Math.max(1,picture.clientHeight);
    page=nextPage;zoom=nextZoom;
    content.dataset.referencePage=String(page);
    content.dataset.referenceZoom=String(zoom);
    pages.value=String(page);
    reset.textContent=zoom+'%';
    reset.setAttribute('aria-label','Сбросить масштаб, сейчас '+zoom+'%');
    out.disabled=zoom===scales[0];
    plus.disabled=zoom===scales.at(-1);
    picture.style.inlineSize=zoom+'%';
    if(changePage){
      const spread=spreads[page-1];
      picture.alt=spread.alt;
      picture.hidden=false;
      status.textContent='Загружаем оригинал…';
      status.hidden=false;
      picture.src=new URL('./oge-reference-pages/'+spread.file,import.meta.url).href;
      viewport.scrollLeft=viewport.scrollTop=0;
    }else{
      // Keep the part being read under the centre of the viewport.
      viewport.scrollLeft=cx*picture.clientWidth-viewport.clientWidth/2;
      viewport.scrollTop=cy*picture.clientHeight-viewport.clientHeight/2;
    }
    if(local)emit();
    return true;
  }
  function resize(delta){
    const target=scales[scales.indexOf(zoom)+delta];
    if(target)show(page,target,true);
  }
  content.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.target===pages)return;
    if(e.key==='+'||e.key==='='||e.key==='-'||e.key==='−'||e.key==='0'){
      e.preventDefault();
      if(e.key==='0')show(page,100,true);
      else resize(e.key==='+'||e.key==='='?1:-1);
    }
  });
  host.replaceChildren(content);
  show(1,100,false,true);
  pages.focus({preventScroll:true});
  return {getSync,applySync(snapshot){
    if(!snapshot||typeof snapshot!=='object')return false;
    // A cached worksheet or older participant may still publish a tab.
    if(snapshot.page==null&&['geometry','algebra','trig','squares'].includes(snapshot.tab)){
      return show(['geometry','trig'].includes(snapshot.tab)?2:1,100);
    }
    return show(snapshot.page,snapshot.zoom);
  },destroy(){
    disposed=true;
    content.remove();
  }};
}
