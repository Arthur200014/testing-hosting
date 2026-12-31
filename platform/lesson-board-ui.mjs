const boardIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function studentBoardLink(pageUrl, boardId) {
  if (!boardIdPattern.test(boardId)) return null;
  const url = new URL('./student.html', pageUrl);
  url.hash = 'board=' + boardId.toLowerCase();
  return url.href;
}

export function boardIdFromLink(hash) {
  const id = /^#board=(.+)$/.exec(hash)?.[1];
  return id && boardIdPattern.test(id) ? id.toLowerCase() : null;
}

const videoCabinet = role => location.protocol === 'https:' &&
  location.pathname === '/video-pilot/cabinet/' + role + '.html' &&
  document.querySelector('meta[name="tas-video-call-preview"]')?.content === '1';

export function hostedBoardPrefix() {
  const contractTest=location.origin==='http://127.0.0.1:18081' && document.querySelector('meta[name="tas-board-transport"]')?.content==='signalr-test';
  return (location.protocol === 'https:' || contractTest) && (location.pathname.startsWith('/board-pilot/') || videoCabinet('teacher') || videoCabinet('student')) &&
    document.querySelector('meta[name="tas-board-hosted"]')?.content === location.origin ? '/board-pilot' : '';
}

export function boardApiPath(path) {
  const prefix = /^(teacher|student)\/board-prototype\//.test(path) ? hostedBoardPrefix() : '';
  return prefix + '/api/v1/' + path;
}

// Display metadata is derived only from already loaded cabinet records. It is not a permit or a role claim.
export function boardDisplayContext(value,role){
  const clean=(x,limit)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,limit):'';
  const title=clean(value?.title,250);
  const roster=role==='teacher'&&Array.isArray(value?.roster)?value.roster.map(x=>clean(x,200)).filter(Boolean):[];
  return {title,roster:roster.slice(0,100),rosterLimited:role==='teacher'&&(roster.length>100||value?.rosterLimited===true)};
}

// Hosted pages are marked by the private pilot relay. Ordinary cabinets stay disabled.
export function createLessonBoard(apiBase, accessToken, role = 'teacher', getDisplayContext = () => null,
  mountWorkspaceContent = null, mountPresentation = null, mountInteractiveWorkspace = null) {
  const pilot = hostedBoardPrefix();
  const staging = location.protocol === 'https:' && location.hostname === '127.0.0.1' &&
    ['/cabinet/teacher.html', '/cabinet/student.html'].includes(location.pathname);
  const relay = staging || pilot ? location.origin : window.__TAS_ISOLATED_BOARD_RELAY;
  const editorPath = staging || pilot ? pilot + '/board/' : '/';
  const enabled = pilot ? apiBase === location.origin && location.pathname === pilot + '/cabinet/' + role + '.html' :
    location.hostname === '127.0.0.1' && [relay, apiBase].every(value => {
    try {
      const url = new URL(value);
      return url.protocol === (staging ? 'https:' : 'http:') && url.hostname === '127.0.0.1' && url.origin === value;
    } catch { return false; }
  });
  // A combined cabinet can open only the lesson board. Do not mount the
  // ordinary cabinet's class, independent board, or interactive navigation.
  // Only the separately server-admitted production composition marker widens the
  // existing video-pilot path; ordinary hosted board/class entry stays untouched.
  const productionComposition = location.origin === 'https://arthur200014-testing-hosting-8c4e.twc1.net' &&
    location.pathname === '/board-pilot/cabinet/' + role + '.html' &&
    ['tas-video-call-preview','tas-video-production-access','tas-studio-call-composition'].every(name =>
      document.head.querySelector(`meta[name="${name}"][content="1"]`)) && typeof mountInteractiveWorkspace === 'function';
  const callEnabled = !!pilot && (videoCabinet(role) || productionComposition) && apiBase === location.origin;
  let dialog, releaseCompanion, releaseContent, releasePresentation;

  function close() {
    if (!dialog) return;
    const closing = dialog;
    dialog = undefined;
    try {
      if (releasePresentation) releasePresentation();
      else { releaseCompanion?.(); releaseContent?.(); }
    } finally {
      releasePresentation = releaseCompanion = releaseContent = undefined;
      if (closing.open) closing.close();
      closing.remove();
    }
  }

  function open(lessonId, backLabel = 'Назад к занятию', independent = false, classTarget = null, sourceSelector = null, displayOverride = null, mountCompanion = null, onClosed = null, personalPreview = false, initialView = "board") {
    if (!(mountCompanion ? callEnabled : enabled) || dialog || !accessToken() || !lessonId) return false;
    const display=boardDisplayContext(displayOverride??getDisplayContext({id:lessonId,classKind:classTarget,independent}),role);
    const opener = document.activeElement;
    const openerSelector = sourceSelector ?? (classTarget ? `[data-open-class-board="${role === 'student' ? classTarget + '/' : ''}${CSS.escape(lessonId)}"]` : `[data-open-${independent ? 'independent' : 'lesson'}-board="${CSS.escape(lessonId)}"]`);
    dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', mountCompanion ? 'Пространство занятия' : classTarget ? 'Доска класса' : 'Доска');
    dialog.style.cssText = 'box-sizing:border-box;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:white;';
    const contextKind=independent?'Личная доска':classTarget==='group'?'Групповой класс':classTarget==='individual'?'Индивидуальный класс':'Занятие';
    const frame = document.createElement('iframe');
    frame.title = 'Рабочая область доски';
    frame.allowFullscreen = true;
    frame.style.cssText = 'display:block;width:100%;height:calc(100% - 52px);border:0;';
    const canCompose=!independent&&!classTarget&&typeof mountInteractiveWorkspace==='function'&&typeof mountPresentation==='function';
    const nativeStudio=role==='teacher'&&canCompose;
    frame.src = editorPath;
    frame.addEventListener('load', () => {
      const editor = frame.contentDocument;
      if (editor?.URL !== new URL(editorPath, location.origin).href) return;
      editor.addEventListener('keydown', exitByShortcut, true);
      frame.contentWindow.postMessage({
        type:'tas:open-lesson-board', relay, display, ...(canCompose?{nativeStudio,lessonFullscreen:true}:{}),
        session:{ apiBase, accessToken:accessToken(), role, ...(classTarget ? {classId:lessonId,classKind:classTarget} : independent ? {boardId:lessonId} : {lessonId}), ...(personalPreview ? {personalPreview:true} : {}) }
      }, location.origin);
    });

    let pendingExit, flushingPreview = false, closePicker = () => false;
    let interactiveExitGuard = () => true;
    const registerInteractiveExitGuard = guard => {
      interactiveExitGuard = guard;
      return () => { if (interactiveExitGuard === guard) interactiveExitGuard = () => true; };
    };
    const finishClose = (maySaveLater = false) => {
      close();
      if (classTarget) history.replaceState(history.state, '', location.pathname + location.search);
      const focusTargets = [opener?.matches(openerSelector) ? opener : null,
        ...document.querySelectorAll(openerSelector), opener,
        document.getElementById(role === 'student' ? 'dashboard' : 'teacherMain'),
        document.querySelector('[data-tas-react-shell] main')];
      focusTargets.find(node => node instanceof HTMLElement && node !== document.body &&
        !node.matches(':disabled') && node.getClientRects().length)?.focus();
      if (typeof onClosed === 'function') onClosed(maySaveLater);
      return true;
    };
    const requestClose = () => {
      if (pendingExit?.open || flushingPreview) return false;
      if (!interactiveExitGuard()) return false;
      const status = frame.contentDocument?.getElementById('status')?.textContent;
      const pendingCheck=frame.contentWindow?.__TAS_BOARD_HAS_PENDING;
      const pending=typeof pendingCheck==='function'?pendingCheck():status&&!['Сохранено','Загрузка доски','Нет доступа к занятию'].includes(status);
      if (!pending) {
        const flush = personalPreview && frame.contentWindow?.__TAS_BOARD_FLUSH_THUMBNAIL;
        if (typeof flush !== 'function') return finishClose();
        flushingPreview = true;
        const owner = dialog;
        let timer;
        const deadline = new Promise(resolve => {timer = setTimeout(() => resolve(false), 900);});
        const preview = Promise.resolve().then(() => flush()).then(ok => ok === true, () => false);
        void Promise.race([preview,deadline]).then(completed => {
          clearTimeout(timer);
          if (dialog === owner) finishClose(!completed);
        });
        return false;
      }
      // A synced board closes immediately. Protect only actual unacknowledged edits.
      const pane = document.createElement('dialog');
      pendingExit = pane;
      pane.className = 'tas-write-dialog';
      pane.dataset.boardPendingExit = '';
      pane.setAttribute('role','alertdialog');
      pane.setAttribute('aria-labelledby','tasBoardPendingTitle');
      pane.setAttribute('aria-describedby','tasBoardPendingText');
      const heading = document.createElement('h2');
      heading.id = 'tasBoardPendingTitle'; heading.textContent = 'Правки ещё не сохранены';
      const text = document.createElement('p');
      text.id = 'tasBoardPendingText'; text.textContent = 'Дождитесь сохранения или выйдите без последних правок.';
      const buttons = document.createElement('form');
      buttons.method = 'dialog';
      const stay = document.createElement('button'), exit = document.createElement('button');
      stay.className = 'secondary'; stay.type = 'submit'; stay.value = 'stay'; stay.autofocus = true; stay.textContent = 'Остаться на доске';
      exit.className = 'primary'; exit.type = 'submit'; exit.value = 'leave'; exit.textContent = 'Выйти без сохранения';
      buttons.append(stay,exit); pane.append(heading,text,buttons);
      pane.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
      pane.addEventListener('cancel',event=>event.stopPropagation());
      const owner = dialog;
      pane.addEventListener('close', () => {
        pendingExit = undefined;
        pane.remove();
        if (pane.returnValue === 'leave' && dialog === owner) finishClose();
      }, {once:true});
      dialog.append(pane);pane.showModal();
      return false;
    };
    function exitByShortcut(event) {
      if (pendingExit?.open || event.key !== 'ArrowUp' || !event.shiftKey || !event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) requestClose();
    }
    dialog.addEventListener('keydown', exitByShortcut, true);
    dialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented&&closePicker()){event.preventDefault();event.stopPropagation();}});
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if(!closePicker())requestClose();
    });
    if (typeof mountPresentation === 'function') {
      try {
        dialog.style.cssText = '';
        const presentation = mountPresentation({dialog,frame,backLabel,contextTitle:display.title,contextKind,requestClose,initialView,
          ...(mountCompanion ? {mountCompanion} : {}),
          ...(mountCompanion && typeof mountWorkspaceContent === 'function'
            ? {mountWorkspace: host => mountWorkspaceContent(lessonId,host,requestClose)} : {}),
          ...(!independent && !classTarget && typeof mountInteractiveWorkspace === 'function'
            ? {mountInteractiveWorkspace: (host,showView) => mountInteractiveWorkspace(lessonId,host,registerInteractiveExitGuard,showView,!!mountCompanion)} : {})});
        if (!presentation || typeof presentation.activate !== 'function' || typeof presentation.dispose !== 'function')
          throw new Error('Invalid board presentation');
        const owner=dialog, doc=owner.ownerDocument, fullRoot=doc.documentElement;
        let ownsFull=false, requestingFull=false, released=false, wasPicking=false;
        closePicker=()=>presentation.closeInteractivePicker?.()===true;
        const focusBoardPuzzle=()=>{
          const picking=!!owner.querySelector('[data-workspace-view="interactive-picker"]');
          if(wasPicking&&!picking&&owner.querySelector('[data-workspace-view="board"]')){
            const editor=frame.contentDocument;
            const puzzle=editor?.URL===new URL(editorPath,location.origin).href&&[...editor.querySelectorAll('button[aria-label="Интерактивы"]')].find(button=>button.getClientRects().length&&!button.disabled);
            if(puzzle){frame.contentWindow.focus();puzzle.focus();}
          }
          wasPicking=picking;
        };
        const fullChange=()=>{if(doc.fullscreenElement!==fullRoot)ownsFull=false;};
        const exitOwned=async()=>{if(ownsFull&&doc.fullscreenElement===fullRoot){ownsFull=false;try{await doc.exitFullscreen();}catch{}}};
        const toggleFullscreen=async()=>{
          if(requestingFull||released)return;
          if(doc.fullscreenElement){await exitOwned();return;}
          if(!doc.fullscreenEnabled||typeof fullRoot.requestFullscreen!=='function')return;
          requestingFull=true;
          try{await fullRoot.requestFullscreen();ownsFull=doc.fullscreenElement===fullRoot;if(released)await exitOwned();}
          catch{}finally{requestingFull=false;}
        };
        doc.addEventListener('tas:lesson-backdrop-change',focusBoardPuzzle);
        doc.addEventListener('fullscreenchange',fullChange);
        const onBoardIntent=event=>{
          if(!canCompose||dialog!==owner||!owner.open||pendingExit?.open||!accessToken()||event.origin!==location.origin||event.source!==frame.contentWindow||frame.contentDocument?.URL!==new URL(editorPath,location.origin).href||Object.keys(event.data??{}).length!==1)return;
          if(nativeStudio&&event.data?.type==='tas:open-native-studio')presentation.openInteractivePicker?.();
          else if(event.data?.type==='tas:toggle-lesson-fullscreen')void toggleFullscreen();
        };
        window.addEventListener('message',onBoardIntent);
        releasePresentation = () => {released=true;closePicker=()=>false;doc.removeEventListener('fullscreenchange',fullChange);doc.removeEventListener('tas:lesson-backdrop-change',focusBoardPuzzle);window.removeEventListener('message',onBoardIntent);void exitOwned();presentation.dispose();};
        document.body.append(dialog);
        dialog.showModal();
        presentation.activate();
        return true;
      } catch {
        close();
        return false;
      }
    }
    const toolbar = document.createElement('header');
    toolbar.className='tas-board-header';
    toolbar.style.cssText = 'box-sizing:border-box;display:flex;align-items:center;gap:12px;height:52px;padding:0 12px;overflow:hidden;background:#f1edfc;color:#292b36;border-bottom:1px solid #e4dff1;font:14px system-ui;';
    const back = document.createElement('button');
    back.className = 'secondary';
    back.type = 'button';
    back.setAttribute('aria-label',backLabel);back.title=backLabel;
    const backFull=document.createElement('span');backFull.className='tas-board-back-full';backFull.textContent=backLabel;
    const backShort=document.createElement('span');backShort.className='tas-board-back-short';backShort.textContent='Назад';backShort.setAttribute('aria-hidden','true');back.append(backFull,backShort);
    back.style.cssText='max-width:55%;min-width:0;flex-shrink:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#fff;color:#51368a;border:1px solid #ded6f1;border-radius:8px;padding:8px 12px;font:600 13px system-ui;cursor:pointer;';
    const tab=document.createElement('span');tab.className='tas-board-header-tab';tab.textContent='Доска';tab.style.cssText='flex:none;font-weight:650;white-space:nowrap;background:#fff;padding:8px 14px;border:1px solid #e4dff1;border-radius:8px;';
    const context=document.createElement('span');context.textContent=display.title||contextKind;context.title=display.title?contextKind+' · '+display.title:contextKind;context.dataset.testid='board-context-title';context.className='tas-board-header-context';context.style.cssText='flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#656174;font-size:12px;';
    back.dataset.boardBack='';
    back.setAttribute('aria-keyshortcuts', 'Alt+Shift+ArrowUp');
    const shortcut = document.createElement('kbd');
    shortcut.className='tas-board-header-shortcut';shortcut.textContent = 'Alt+Shift+↑';
    shortcut.setAttribute('aria-hidden', 'true');
    const collapse=document.createElement('button');collapse.type='button';collapse.setAttribute('aria-label','Свернуть верхнюю полосу');collapse.setAttribute('aria-expanded','true');collapse.title='Свернуть верхнюю полосу';collapse.style.cssText='flex:none;width:36px;height:36px;display:grid;place-items:center;background:white;border:1px solid #ded6f1;border-radius:8px;color:#51368a;cursor:pointer';
    const chevron=document.createElementNS('http://www.w3.org/2000/svg','svg');chevron.setAttribute('viewBox','0 0 24 24');chevron.setAttribute('width','18');chevron.setAttribute('height','18');chevron.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','m6 15 6-6 6 6');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.65');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');path.setAttribute('fill','none');chevron.append(path);collapse.append(chevron);
    back.addEventListener('click', requestClose);
    shortcut.style.cssText='margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:11px;white-space:nowrap;color:#716b80;';
    collapse.addEventListener('click',()=>{
      const expanded=collapse.getAttribute('aria-expanded')==='true';
      collapse.setAttribute('aria-expanded',String(!expanded));const label=expanded?'Развернуть верхнюю полосу':'Свернуть верхнюю полосу';collapse.setAttribute('aria-label',label);collapse.title=label;
      context.hidden=expanded;tab.hidden=expanded;shortcut.hidden=expanded;toolbar.style.height=expanded?'40px':'52px';if(!mountCompanion)frame.style.height=expanded?'calc(100% - 40px)':'calc(100% - 52px)';path.setAttribute('d',expanded?'m6 9 6 6 6-6':'m6 15 6-6 6 6');
    });
    toolbar.append(back, tab, context, shortcut, collapse);
    const responsive=document.createElement('style');responsive.textContent='.tas-board-header .tas-board-back-short{display:none}@media(max-width:600px){.tas-board-header{gap:8px!important}.tas-board-header .tas-board-back-full,.tas-board-header .tas-board-header-shortcut{display:none}.tas-board-header .tas-board-back-short{display:inline}.tas-board-header [data-board-back]{max-width:none!important;flex:none!important;padding-inline:10px!important}.tas-board-header .tas-board-header-context{min-width:0!important;font-size:12px!important}.tas-board-header .tas-board-header-tab{padding-inline:9px!important}}@media(max-width:360px){.tas-board-header .tas-board-header-tab{display:none}}';
    let companionSlot, companionFooter;
    if (mountCompanion) {
      const area = document.createElement('div');
      area.className = 'tas-board-work-area';
      companionSlot = document.createElement('div');
      companionSlot.className = 'tas-board-companion';
      companionSlot.id = 'tas-lesson-workspace-call';
      companionSlot.hidden = true;
      companionFooter = document.createElement('footer');
      companionFooter.className = 'tas-board-workspace-footer';
      companionFooter.setAttribute('aria-label','Управление звонком');
      companionFooter.hidden = true;
      frame.id = 'tas-lesson-workspace-board';
      frame.style.height = '100%';
      dialog.classList.add('tas-board-with-companion');

      const views = document.createElement('div');
      views.className = 'tas-board-workspace-views';
      views.setAttribute('role','group');
      views.setAttribute('aria-label','Вид занятия');
      const roomView = document.createElement('button');
      const boardView = document.createElement('button');
      roomView.type = boardView.type = 'button';
      // Use the cabinet's secondary-button lane, not the pupil's default solid button.
      roomView.className = boardView.className = 'secondary';
      roomView.textContent = 'Комната';
      boardView.textContent = 'Доска';
      roomView.setAttribute('aria-controls',companionSlot.id);
      boardView.setAttribute('aria-controls',frame.id);
      const content = document.createElement('div');
      content.className = 'tas-board-workspace-content';
      content.id = 'tas-lesson-workspace-content';
      content.hidden = true;
      const mounted = typeof mountWorkspaceContent==='function'
        ? mountWorkspaceContent(lessonId,content,requestClose) : null;
      const viewButtons = new Map([['room',roomView],['board',boardView]]);
      if(mounted){
        releaseContent=()=>mounted.dispose();
        for(const [kind,label] of [['materials','Материалы'],['tasks','Задания']]){
          const button=document.createElement('button');button.type='button';button.className='secondary';
          button.textContent=label;button.setAttribute('aria-controls',content.id);viewButtons.set(kind,button);
        }
      }
      function setView(view) {
        if(area.dataset.workspaceView===view)return;
        area.dataset.workspaceView=view;
        // Hide panes only. The existing background audio, control dock and
        // board iframe retain their identities, subscriptions and edits.
        frame.hidden=view!=='board';
        content.hidden=view!=='materials'&&view!=='tasks';
        for(const [name,button] of viewButtons)button.setAttribute('aria-pressed',String(name===view));
        mounted?.select(view);
      }
      for(const [kind,button] of viewButtons){
        button.addEventListener('click',()=>setView(kind));views.append(button);
      }
      setView('board');
      toolbar.replaceChildren(back,views,context);
      responsive.textContent += `
        .tas-board-with-companion[open]{display:flex;flex-direction:column;overflow:hidden}
        .tas-board-with-companion .tas-board-header{flex:none;height:60px!important;background:var(--tas-surface,#fff)!important}
        .tas-board-with-companion .tas-board-header [data-board-back]{min-height:44px}
        .tas-board-workspace-views{flex:none;display:flex;align-items:center;gap:2px;padding:2px;background:var(--tas-surface-soft,#f8f7fc);border:1px solid var(--tas-line,#e4dff1);border-radius:999px}
        .tas-board-with-companion .tas-board-workspace-views button.secondary{appearance:none;min-height:44px;border:1px solid transparent;border-radius:999px;padding:0 12px;color:#494255;background:transparent;font:600 13px system-ui;cursor:pointer}
        .tas-board-with-companion .tas-board-workspace-views button.secondary[aria-pressed=false]:hover{background:var(--tas-surface,#fff)}
        .tas-board-with-companion .tas-board-workspace-views button.secondary[aria-pressed=true]{color:#51368a;background:var(--tas-surface,#fff);border-color:#cdbde9}
        .tas-board-with-companion .tas-board-workspace-views button.secondary:focus-visible{outline:2px solid var(--tas-accent,#7957d5);outline-offset:1px}
        .tas-board-work-area{position:relative;flex:1;min-height:0;min-width:0;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr)}
        .tas-board-work-area iframe,.tas-board-companion{grid-area:1/1;min-width:0;min-height:0}
        .tas-board-work-area iframe[hidden],.tas-board-companion[hidden],.tas-board-workspace-footer[hidden]{display:none!important}
        /* Keep the same media nodes and room while the board takes the whole canvas. */
        .tas-board-work-area:not([data-workspace-view=room]) .tas-board-companion{display:none!important}
        .tas-board-workspace-content{grid-area:1/1;min-width:0;min-height:0;overflow:auto;background:var(--tas-surface-soft,#f8f7fc);color:var(--tas-ink,#222);padding:clamp(16px,4vw,36px)}
        .tas-board-workspace-content[hidden],.tas-board-workspace-content [hidden]{display:none!important}
        .tas-board-workspace-content>section{width:min(100%,760px);margin:0 auto}
        .tas-board-workspace-content h2{margin:0 0 16px}
        .tas-workspace-content-row{display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px 14px;padding:14px 0;border-bottom:1px solid var(--tas-line,#dcd8e6);overflow-wrap:anywhere}
        .tas-workspace-content-row strong{flex:1 1 50%;min-width:0}
        .tas-workspace-content-row>details,.tas-workspace-content-row>p{flex-basis:100%;margin:0}
        .tas-workspace-content-row p:empty{display:none}
        .tas-workspace-content-row form{display:grid;gap:6px;margin-top:8px}
        .tas-workspace-content-row summary{cursor:pointer;min-height:44px;display:list-item;padding-block:10px}
        .tas-workspace-content-row textarea{display:block;min-height:100px;width:100%;box-sizing:border-box}
        .tas-workspace-task-prompt{white-space:pre-wrap;overflow-wrap:anywhere}
        .tas-board-workspace-views button.secondary{white-space:nowrap;flex:none}
        @media(max-width:600px){
          .tas-board-with-companion .tas-board-workspace-views{flex:1 1 0;min-width:0;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(max-content,1fr);box-sizing:border-box}
          .tas-board-with-companion .tas-board-workspace-views button.secondary{min-width:44px;padding-inline:2px;font-size:12px}
          .tas-board-with-companion .tas-board-header-context{display:none}
        }
        @media(max-width:375px){
          .tas-board-with-companion .tas-board-header{display:grid!important;grid-template-columns:auto minmax(0,1fr);height:auto!important;gap:4px!important;padding:4px 8px!important;overflow:visible!important}
          .tas-board-with-companion .tas-board-header [data-board-back]{grid-area:1/1;justify-self:start}
          .tas-board-with-companion .tas-board-header-context{display:block;grid-area:1/2}
          .tas-board-with-companion .tas-board-workspace-views{grid-row:2;grid-column:1/-1;width:100%}
        }
        .tas-board-work-area[data-workspace-view=room]{background:#252337}
        .tas-board-companion:not([hidden]){overflow:auto}
        .tas-board-workspace-footer{flex:none;min-width:0;background:var(--tas-surface,#fff);border-top:1px solid var(--tas-line,#e4dff1)}`;
      area.append(frame, companionSlot);
      if(mounted)area.append(content);
      dialog.append(responsive, toolbar, area, companionFooter);
    } else {
      dialog.append(responsive, toolbar, frame);
    }
    document.body.append(dialog);
    dialog.showModal();
    if (companionSlot) releaseCompanion = mountCompanion(companionSlot,companionFooter);
    back.focus();
    return true;
  }

  function updateToken() {
    dialog?.querySelector('iframe')?.contentWindow?.postMessage({type:'tas:refresh-board-session', accessToken:accessToken()}, location.origin);
  }
  function openClass(id, kind, backLabel = 'Назад к классу', sourceSelector = null) {
    if (!boardIdPattern.test(id) || !['individual','group'].includes(kind)) return false;
    const opened = open(id, backLabel, false, kind, sourceSelector);
    if (opened) history.replaceState(history.state, '', '#class-board=' + kind + '/' + id);
    return opened;
  }
  function openPersonal(id, title, sourceSelector, onClosed = null) {
    if (role !== 'teacher' || !boardIdPattern.test(id)) return false;
    return open(id, 'Назад к доскам', true, null, sourceSelector, {title}, null, onClosed, true);
  }
  function restoreClass() {
    const match = /^#class-board=(individual|group)\/([0-9a-f-]{36})$/i.exec(location.hash);
    if (match) openClass(match[2], match[1]);
  }
  function openCallBoard(lessonId, mountCompanion) {
    if (!boardIdPattern.test(lessonId) || typeof mountCompanion !== 'function') return false;
    return open(lessonId, 'Назад к занятию', false, null, null, null, mountCompanion);
  }
  function closeCallWorkspace() {
    if(dialog?.classList.contains('tas-board-with-companion'))close();
  }
  return { enabled, callEnabled, open, openCallBoard, closeCallWorkspace, openClass, openPersonal, restoreClass, close, updateToken };
}

// Pure board chrome rendered by the caller's single React runtime. Keeping the
// existing admitted board dependency as the home of board-specific markup does
// not move hook state, ref lifecycle, permissions, or transport ownership.
const lessonViewLabels={room:'Комната',board:'Доска',materials:'Материалы',tasks:'Задания',interactives:'Интерактивы'};
const lessonViewControls={room:'tas-lesson-workspace-call',board:'tas-lesson-workspace-board',materials:'tas-lesson-workspace-content',tasks:'tas-lesson-workspace-content',interactives:'tas-lesson-workspace-interactives'};
export function renderLessonShell(h,Fragment,{input,combined,view,collapsed,tabs,slots,choose,toggleCollapsed}){
  const bind=key=>node=>{slots.current[key]=node;};
  const collapseLabel=collapsed?'Развернуть верхнюю полосу':'Свернуть верхнюю полосу';
  return h('div',{className:'tas-react-lesson-shell','data-lesson-combined':combined,'data-header-collapsed':!combined&&collapsed},
    h('header',{className:'tas-board-header tas-react-lesson-header'},
      h('button',{ref:bind('back'),className:'secondary tas-react-lesson-back',type:'button','data-board-back':true,'aria-label':input.backLabel,title:input.backLabel,'aria-keyshortcuts':'Alt+Shift+ArrowUp',onClick:()=>input.requestClose()},
        h('span',{className:'tas-board-back-full'},input.backLabel),h('span',{className:'tas-board-back-short','aria-hidden':'true'},'Назад')),
      combined?h('div',{className:'tas-board-workspace-views',role:'group','aria-label':'Вид занятия'},
        tabs.map(tab=>h('button',{type:'button',className:'secondary',key:tab,'aria-controls':lessonViewControls[tab],'aria-pressed':tab===view||tab==='interactives'&&view==='interactive-picker',onClick:()=>choose(tab)},lessonViewLabels[tab]))):
        h('span',{className:'tas-board-header-tab',hidden:collapsed},'Доска'),
      h('span',{'data-testid':'board-context-title',className:'tas-board-header-context',title:input.contextTitle?input.contextKind+' · '+input.contextTitle:input.contextKind,hidden:!combined&&collapsed},input.contextTitle||input.contextKind),
      !combined&&h(Fragment,null,
        h('kbd',{className:'tas-board-header-shortcut','aria-hidden':'true',hidden:collapsed},'Alt+Shift+↑'),
        h('button',{className:'secondary tas-react-lesson-collapse',type:'button','aria-label':collapseLabel,title:collapseLabel,'aria-expanded':!collapsed,onClick:toggleCollapsed},
          h('svg',{viewBox:'0 0 24 24',width:'18',height:'18',fill:'none',stroke:'currentColor',strokeLinecap:'round',strokeLinejoin:'round',strokeWidth:'1.7','aria-hidden':'true'},
            h('path',{d:collapsed?'m6 9 6 6 6-6':'m6 15 6-6 6 6'}))))),
    h('div',{className:'tas-board-work-area tas-react-lesson-area','data-workspace-view':view},
      h('div',{className:'tas-react-lesson-frame-host',ref:bind('frame'),hidden:view!=='board'&&view!=='interactive-picker'}),
      input.mountCompanion&&h(Fragment,null,
        h('div',{id:'tas-lesson-workspace-call',className:'tas-board-companion',ref:bind('companion')}),
        h('div',{id:'tas-lesson-workspace-content',className:'tas-board-workspace-content',hidden:view!=='materials'&&view!=='tasks',ref:bind('content')})),
      view==='interactive-picker'&&h('button',{type:'button',className:'secondary tas-picker-close',autoFocus:true,onClick:()=>choose('board')},'Закрыть'),
      input.mountInteractiveWorkspace&&h('div',{id:'tas-lesson-workspace-interactives',className:'tas-board-workspace-content tas-lesson-composition-content',hidden:view!=='interactives'&&view!=='interactive-picker',ref:bind('interactives')})),
    input.mountCompanion&&h('footer',{className:'tas-board-workspace-footer','aria-label':'Управление звонком',ref:bind('footer')}));
}

/** Stateless teacher-only preview controls; no transport, storage or lesson mutations. */
export function studioPreviewNavigation(h,pages,pageId,go,sceneName){
  const i=Math.max(0,pages.findIndex(page=>page.id===pageId));
  const step=(delta)=>{const page=pages[i+delta];if(page)go(page.id);};
  const button=(name,delta,disabled)=>h('button',{type:'button','data-tas-button':delta>0?'primary':'secondary',disabled,onClick:()=>step(delta),children:name});
  return h('footer',{'data-studio-preview-nav':'',children:[
    button('← Назад',-1,i===0),
    h('div',{children:[h('select',{'aria-label':'Этапы урока',value:pages[i]?.id,onChange:e=>go(e.target.value),children:pages.map((page,index)=>h('option',{value:page.id,children:`${index+1}/${pages.length} · ${sceneName(page)}`},page.id))}),h('progress',{'aria-label':'Позиция в уроке',value:i+1,max:pages.length})]}),
    button('Далее →',1,i===pages.length-1)]});
}
