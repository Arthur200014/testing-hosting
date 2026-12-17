"""Theme-first study of the original MathStart practical sets (OGE 1–5)."""
import re

THEMES = (
 ('routes','Маршруты','1 2','Читай номера на карте, сравнивай маршруты и проверяй единицы.','Маршрут разбей на отрезки. Отдельно выпиши длины и скорости на участках, а потом сложи времена, а не скорости.',r't=\frac{s}{v}','Чтобы сравнить расходы, сначала вычисли расстояния, затем отдельно сравни расход на каждый маршрут.','steps'),
 ('tyres','Шины','3','Читай маркировку, сравнивай диаметры и проверяй допустимую замену.','В маркировке b/p R d ширина шины b дана в миллиметрах, p — высота боковины в процентах от ширины, d — диаметр диска в дюймах. Боковины две. Порядок: прочитай маркировку, найди высоту одной боковины, переведи диаметр диска из дюймов, сложи диск и две боковины, сравни колёса.',r'D=25{,}4d+2b\cdot\frac{p}{100}','Сравнивая два колеса, вычисли оба диаметра в миллиметрах. Для процента дели изменение на исходное значение.','tyre'),
 ('plots','Участки','4','Сопоставляй объекты на плане, считай размеры, площадь и стоимость.','Сначала найди размер клетки по условию. Линейные размеры умножай на масштаб, а площадь клеток — на площадь одной клетки.',r'S=a\cdot b','При сложной форме разбей участок на непересекающиеся прямоугольники или вычти недостающую часть.','steps'),
 ('paper','Бумага','5','Различай площадь, массу, масштаб шрифта и отношение сторон.','При переходе к следующему формату серии A площадь листа уменьшается вдвое. У идеального листа длинная сторона в √2 раза больше короткой; реальные размеры округлены. Для шрифта используй отношение сторон, а не площадей, и округление из условия.',r'S=A\cdot B,\quad m=n\cdot S\cdot\rho','Для массы пачки приведи размеры листа к метрам. Для масштабирования шрифта применяй линейное отношение размеров, а не отношение площадей.','bars'),
 ('stoves','Печки','6','Считай объём парной, проверяй подходящую модель и итоговую стоимость.','Требуемый объём сравнивай с обоими концами диапазона каждой модели. Не смешивай цену печи с ценой установки и дополнительных деталей.',r'V=a\cdot b\cdot h','Дополнительные условия по материалу или оборудованию проверяй до сравнения цен.','steps'),
 ('apartments','Квартиры','7','Читай план, находи площади и сравнивай расходы на ремонт.','Помещения определяй по расположению дверей и взаимному соседству. Для площадей учитывай масштаб; для закупки отличай материал от целых упаковок.',r'S=a\cdot b','Округляй число упаковок вверх, если часть упаковки купить нельзя. Различай цену единицы и общую смету.','steps'),
 ('tariffs','Тарифы','8','Читай график по месяцам и считай плату с учётом сверхлимита.','Ось X показывает время, ось Y — расход в указанных единицах. Базовую плату добавляй один раз, а превышение считай отдельно по каждому виду услуг.',r'\text{плата}=\text{база}+\text{сверхлимит}','Проверь, как округляется превышение по условию. Для соответствий выбирай месяц полностью, включая 10, 11 или 12.','axes'),
)

FORMULAS = [
 ['Маршруты','Соедини величину и способ расчёта.', ['Время на участке','$s/v$'],['Расстояние за известное время','$vt$'],['Время всего пути','Сумма времён по участкам']],
 ['Шины','Соедини обозначение с правилом.', ['Диаметр диска в миллиметрах','$25{,}4d$'],['Высота одной боковины','$bp/100$'],['Диаметр колеса','$25{,}4d+2bp/100$']],
 ['Участки','Соедини величину и единицу или правило.', ['Длина ограды','Периметр'],['Место на плане внутри контура','Площадь'],['Площадь одной квадратной клетки со стороной a','$a^2$']],
 ['Бумага','Соедини вопрос с приёмом.', ['Площадь листа','Произведение длины и ширины'],['Масса пачки','Граммы на м² × площадь листа × число листов'],['Масштаб шрифта','Линейное отношение размеров']],
 ['Печки','Соедини действие с величиной.', ['Перемножить длину, ширину и высоту','Объём парной'],['Сравнить с нижней и верхней границей','Подходящий диапазон'],['Сложить цену и установку','Итоговая стоимость']],
 ['Квартиры','Соедини действие с правилом.', ['Найти площадь прямоугольной комнаты','$ab$'],['Посчитать целые упаковки с запасом','Округлить необходимое количество вверх'],['Распознать помещение по плану','Сопоставить двери и соседние комнаты']],
 ['Тарифы','Соедини элемент графика или расчёта и смысл.', ['Горизонтальная ось','Месяц'],['Вертикальная ось','Расход услуги'],['Плата при превышении лимита','База + доплата за превышение']],
]

def assemble(models):
    """Preserve every card and key, validate the cross-number set relation."""
    records, contexts, taskids = {}, {}, set()
    for exam, model in enumerate(models, 1):
        for key, context in model['contexts'].items():
            if key in contexts and context != contexts[key]:
                raise ValueError(f'Inconsistent practical context {key}')
            contexts[key] = context
        for task in model['tasks']:
            key = task['contextId']
            if task['id'] in taskids or task['setId'] != contexts[key]['setId']:
                raise ValueError(f'Inconsistent practical task {task["id"]}')
            taskids.add(task['id'])
            row = records.setdefault(key, {})
            if exam in row:
                raise ValueError(f'Duplicate position {exam} in {key}')
            row[exam] = task
    out, theme_data, theory = [], [], []
    def context_order(key):
        if not re.fullmatch(r'\d+(?:\.\d+)?', key):
            raise ValueError(f'Unexpected practical context {key}')
        parts = tuple(map(int, key.split('.')))
        return (*parts, -1)[:2]
    for slug, title, families, note, rule, formula, example, scene in THEMES:
        ids = sorted((key for key in records if key.split('.')[0] in families.split()), key=context_order)
        theme = {'slug':slug,'title':title,'note':note,'contexts':[]}
        for key in ids:
            row = records[key]
            if set(row) != {1,2,3,4,5} or len({t['setId'] for t in row.values()}) != 1:
                raise ValueError(f'Incomplete practical set {key}')
            warning = any(task.get('ungraded') for task in row.values())
            theme['contexts'].append({'id':key,'setId':row[1]['setId'],'sourceIssue':warning})
            for exam, task in sorted(row.items()):
                out.append({**task,'examPosition':exam,'themeSlug':slug,'discussionSet':warning})
        if not ids:
            raise ValueError(f'Missing theme {slug}')
        theme_data.append(theme)
        theory.append(['',title,rule,('$'+formula+'$') if not formula.startswith(r'\text') else 'Плата = базовый тариф + доплата за превышение лимита.',example,scene])
    if len(out) != len(taskids) or not out:
        raise ValueError('Some practical tasks do not belong to a theme')
    return {
        **models[0],
        'title':'Практикум ОГЭ №1–5 по темам',
        'appId':'oge-practical-themes-guide-v1',
        'tasks':out,'contexts':contexts,
        'thematic':{'themes':theme_data},
        'learning':{'world':15,'theory':theory,'formulas':FORMULAS},
    }

THEME_CSS = """

body.oge-guide[data-foundation][data-focus="work"] .oge-sheet:has(#ogeMaterialPane){
 display:flex;min-block-size:0;gap:clamp(3px,.7vh,9px);
}
#ogeMaterialPane {position:relative;flex:1;min-width:0;min-height:0;overflow:hidden;border:1px solid #d5dacd;border-radius:.5rem;background:var(--paper)}
#ogeMaterialViewport {position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;touch-action:pan-x pan-y}
#ogeMaterialViewport:focus-visible {outline:3px solid #975122;outline-offset:-3px}
#ogeMaterialDocument {padding:.6rem clamp(.55rem,1.3vw,1.05rem) 1rem;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:.45rem}
#ogeMaterialDocument h3 {margin:.3rem 0 0;color:var(--horizon);font:800 clamp(1rem,1.9vw,1.24rem)/1.2 system-ui,sans-serif}
#ogeMaterialDocument #ogeInlineContextHeading {margin-top:.7rem;padding-top:.7rem;border-top:1px solid #d5dacd}
#ogeInlineContext,#ogeMaterialDocument #ogeStatement{max-width:none;overflow-wrap:anywhere}
#ogeMaterialDocument #ogeStatement{max-height:none;overflow:visible}
#ogeInlineContext .of-text {font:500 clamp(.93rem,1.25vw,1.18rem)/1.45 system-ui,sans-serif;white-space:pre-line}
#ogeInlineContext > :is(img,svg),#ogeMaterialDocument .of-task-original img {
 display:block;width:100%;height:auto;max-height:none;object-fit:contain;margin:.3rem auto .5rem;
}
#ogeMaterialDocument .of-task-original {margin:.5rem 0}
#ogeMaterialDocument :is(.of-source-issue,.of-task-original) {font-size:.875rem}
#ogeMaterialDocument > .oge-board {min-height:clamp(160px,35vh,360px)}
#ogeMaterialDocument > .oge-board:has(#ogeFigure[aria-hidden=true]){display:none}
#ogeMaterialInk {position:absolute;inset:0;display:block;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:2}
.oge-material-links{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.oge-material-links button{min-block-size:44px;min-inline-size:44px;font-size:clamp(12px,3vw,14px);padding-inline:.4rem}
@media (max-width:420px) {
 .oge-material-links {display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) repeat(2,44px)}
 .oge-material-links button {white-space:normal;line-height:1.12}
 #ogeMaterialDocument #ogeStatement .of-matching:not(.of-selects) .of-match-row {grid-template-columns:1fr}
 #ogeMaterialDocument #ogeStatement .of-matching:not(.of-selects) button {display:none}
 #ogeMaterialDocument #ogeStatement .of-matching:not(.of-selects) select {display:block;min-block-size:44px}
}
@media (max-height:430px) and (orientation:landscape) {
 #ogeMaterialDocument {padding:.25rem .55rem .65rem}
}

.oge-guide #ogeAnswer[data-choice-only] :is(#ogeInput,#ogeCheck){display:none!important}
.oge-guide #ogeAnswer[data-choice-only] #ogeResult{grid-column:1/-1}
#ogeStatement button[data-oge-choice-result=good]{border-color:#1d6b43;box-shadow:inset 0 0 0 2px #1d6b43}
#ogeStatement button[data-oge-choice-result=bad]{border-color:#9c2339;box-shadow:inset 0 0 0 2px #9c2339}
.oge-practical-entry {display:inline-flex;align-items:center;min-height:44px;padding:.3rem .6rem;color:#153a34;background:#d9eedf;border:1px solid #34705e;border-radius:.45rem;font-weight:750;text-decoration:none}
.oge-practical-entry:focus-visible,.oge-theme-tools :focus-visible,.oge-theme-library :focus-visible{outline:3px solid #975122;outline-offset:2px}
.oge-theme-tools{display:flex;align-items:center;flex-wrap:wrap;gap:.45rem;margin:0;padding:.24rem .42rem;border-radius:.42rem;background:var(--paper);color:var(--ink);font:700 .95rem/1.3 system-ui,sans-serif}
.oge-theme-tools :is(button,a){display:inline-flex;align-items:center;min-height:44px;padding:.35rem .65rem}
.oge-theme-tools a{color:#174c3e;text-decoration:underline}
.oge-theme-tools .oge-theme-stat{flex:1 1 11rem}
.oge-theme-discussion,.oge-theme-boundary{display:block;color:#763519;font-weight:700}
.oge-theme-library{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.6rem;list-style:none;padding:0}
.oge-theme-library button{display:block;width:100%;height:100%;text-align:left;padding:.68rem;min-height:44px}
.oge-theme-library small{display:block;margin-top:.25rem;font-weight:400}
@media (max-width:680px){
  body.oge-guide[data-foundation] .oge-header:has(.oge-theme-tools){flex-wrap:wrap}
  .oge-theme-tools{order:10;min-width:0;flex:1 0 100%;gap:.25rem .4rem}
  .oge-theme-tools .oge-theme-stat{order:-1;flex:1 0 100%;overflow-wrap:anywhere}
  body.oge-guide[data-foundation] .oge-theory .th-head {
    display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(44px,auto);gap:6px;
  }
  body.oge-guide[data-foundation] .oge-theory .th-head strong{
    grid-column:1/-1;margin:0;min-width:0;white-space:normal;overflow-wrap:anywhere;
  }
  body.oge-guide[data-foundation] .oge-theory .th-head button{
    min-inline-size:44px;min-block-size:44px;padding-inline:.35em;
    font-size:clamp(.78rem,3.8vw,.9rem);white-space:normal;line-height:1.15;
  }
  body.oge-guide[data-foundation] .oge-theory .th-head [data-theory=close]{font-size:1.45rem}
}
"""


def theme_transform(name, source, patch):
    if name == 'oge-foundation-display.js':
        return patch(source,
            ('    host.append(prompt);add(host,task);',
             """    host.append(prompt);add(host,task);
    // The full statement is already visible in a single document scroll pane.
    if(config.thematic){host.dataset.ofSize='normal';return;}"""),
            ('  function fit(){\n', '  function fit(){\n    if(config.thematic)return;\n'))
    if name == 'oge-foundation-practice.js':
        return patch(source, ('if(context&&config.exam<=5&&', 'if(!config.thematic&&context&&config.exam<=5&&'),
                     ('  return {addInline,addWorksheet,addPdf};', INLINE_CONTEXT_METHOD))
    if name == 'oge-theory.js':
        return patch(source,
            ('pages: authored,renderMath', 'pages: authored,initialPage=0,label,renderMath'),
            ("'Теория №'+exam", "label||'Теория №'+exam"),
            ('?onPractice():show(index+1,true)', '?onPractice(index):show(index+1,true)'),
            ('skip.onclick=()=>onPractice();', 'skip.onclick=()=>onPractice(index);'),
            ('  show(0);', '  show(initialPage);'),
            ("    case 'lens':return", """    case 'tyre':return ['Диаметр колеса: диаметр диска и две одинаковые боковины.',
      ring(160,84,66,'th-fill'),ring(160,84,41,'th-fill'),line('M94 84H226'),
      dotted('M94 91V145M119 91V145M201 91V145M226 91V145'),
      step('M94 147H226M94 142v10m25-10v10m82-10v10m25-10v10'),
      label(105,170,'h'),label(160,170,'25,4d'),label(215,170,'h'),label(160,196,'D = h + диск + h')];
    case 'lens':return"""))
    if name != 'oge-geometry-guide.js':
        return source
    source=patch(source,
        (" const setParam=new URLSearchParams(location.search).get('set');", """ const search=new URLSearchParams(location.search);
 const requestedTheme=config.thematic.themes.find(group=>group.slug===search.get('theme'));
 const setParam=search.get('set');
 const exactPosition=Number(search.get('task'));
 const studySet=(id)=>all.find(t=>t.contextId===id&&t.examPosition===1);
 const firstThemeCard=(group)=>studySet((group.contexts.find(x=>!x.sourceIssue)??group.contexts[0]).id);"""),
        (" let current=(linkedSet&&all.find(t=>t.contextId===linkedSet))||byId.get(read(prefix+':page',''))||all[0],localCurrent=current;",
         """ let current=(linkedSet&&(all.find(t=>t.contextId===linkedSet&&t.examPosition===exactPosition)||studySet(linkedSet)))||
    (requestedTheme&&firstThemeCard(requestedTheme))||byId.get(read(prefix+':page',''))||all[0],localCurrent=current;"""),
        (" const input=$('#ogeInput'), dialog=$('#ogeDialog'), dlgBody=$('#ogeDialogBody'), result=$('#ogeResult');",
         """ const input=$('#ogeInput'), dialog=$('#ogeDialog'), dlgBody=$('#ogeDialogBody'), result=$('#ogeResult');
 const activeTheme=()=>config.thematic.themes.find(g=>g.slug===current.themeSlug);
 const position=task=>activeTheme().contexts.findIndex(c=>c.id===task.contextId);
 const themesButton=create('button','Темы №1–5'),homeworkLink=create('a','Домашка этой темы');
 const themeStat=create('span'), routeTools=create('nav');
 themeStat.className='oge-theme-stat';routeTools.className='oge-theme-tools';
 routeTools.setAttribute('aria-label','Практикум по темам');themeStat.setAttribute('aria-live','polite');
 themesButton.type='button';themesButton.setAttribute('aria-haspopup','dialog');
 routeTools.append(themesButton,themeStat,homeworkLink);$('.oge-progress').after(routeTools);
 function openThemes(){
  openDialog('Темы практикума №1–5',body=>{
   body.append(create('p','Выбери тему. В каждом комплекте пять заданий к одному условию. Номера идут подряд.'));
   const list=create('ul');list.className='oge-theme-library';
   for(const g of config.thematic.themes){
    const row=create('li'),b=create('button',g.title+' · '+g.contexts.length+' компл.');
    b.type='button';b.disabled=joined()&&(!net||!canDriveWork());
    b.append(create('small',g.note));b.onclick=async()=>{if(await choose(firstThemeCard(g))){closeDialog();if(!joined())void openTheory();}};
    row.append(b);list.append(row);
   }
   body.append(list);
  });
 }
 themesButton.onclick=openThemes;
 function updateTheme(task){
  const g=activeTheme(),nr=position(task)+1;
  themeStat.textContent=g.title+' · комплект '+nr+' из '+g.contexts.length+' · №'+task.examPosition+' из 5';
  if(task.discussionSet){const mark=create('small','В комплекте есть спорное задание без оценки.');mark.className='oge-theme-discussion';themeStat.append(mark);}
  const next=all[all.indexOf(task)+1];
  if(next&&next.themeSlug!==task.themeSlug){const boundary=create('small','Следующая тема: '+config.thematic.themes.find(group=>group.slug===next.themeSlug).title);boundary.className='oge-theme-boundary';themeStat.append(boundary);}
  homeworkLink.href='https://arthur200014.github.io/testing-hosting/OGA/homework-1-5.html?theme='+g.slug;
  $('#ogeIndex').setAttribute('aria-label','Комплект и номер задания');
 }"""),
        ("  const done=new Set([...solved].filter(graded).map(id=>byId.get(id)?.prototypeId).filter(Boolean));\n  const total=new Set(gradable.map(t=>t.prototypeId)).size;",
         """  const cards=all.filter(t=>t.contextId===current.contextId);
  const done=new Set(cards.filter(t=>visitedCards.has(t.id)||solved.has(t.id)).map(t=>t.id)),total=cards.length;"""),
        ("  $('#ogeProgressText').textContent=done.size+' / '+total+' освоено';",
         """  bar.setAttribute('aria-label','Пройденные задания текущего комплекта');
  bar.title='Задание отмечается после решения или при переходе к другому; переход не меняет оценку.';
  $('#ogeProgressText').textContent=done.size+' / '+total+' пройдено';"""),
        (" function setTask(task,force=false){\n  if(!task)return;",
         """ let visitedCards=new Set(),visitScope='';
 function rememberVisited(task,force){
  const key=!joined()?prefix+':visited':profileKey?profileKey+':visited':
   role==='teacher'?prefix+':work:'+epoch+':teacher:visited':'';
  const identity=JSON.stringify([key,role,epoch,member]);
  if(visitScope!==identity){
   visitScope=identity;visitedCards=key?validSet(read(key,[])):new Set();
   return;
  }
  // An accepted switch leaves the actual previous card, not all intervening
  // positions. Loader/room reinitialization and duplicate snapshots add none.
  if(force||!rendered||rendered===task.id||!byId.has(rendered))return;
  if(key)for(const id of validSet(read(key,[])))visitedCards.add(id);
  if(!visitedCards.has(rendered)){
   visitedCards.add(rendered);
   if(key)save(key,[...visitedCards]);
  }
 }
 function setTask(task,force=false){
  if(!task)return;
  rememberVisited(task,force);"""),
        ("  $('#ogeSlideCount').textContent=(pages.indexOf(current.prototypeId)+1)+' / '+pages.length;",
         "  $('#ogeSlideCount').textContent='№'+current.examPosition+' / 5';"),
        ("  const blocked=joined()&&(!net||!canDriveWork()),ix=pages.indexOf(current.prototypeId);\n  $('#ogeIndex').disabled=blocked;\n  $('#ogePrev').disabled=blocked||ix<=0;\n  $('#ogeNext').disabled=blocked||ix>=pages.length-1;\n  $('#ogeVariant').disabled=blocked||(groups.get(current.prototypeId)?.length||0)<2;",
         """  const blocked=joined()&&(!net||!canDriveWork()),ix=all.indexOf(current), next=all[ix+1];
  $('#ogeIndex').disabled=blocked;
  $('#ogePrev').disabled=blocked||ix<=0;
  $('#ogeNext').disabled=blocked||!next;
  $('#ogeNext').ariaLabel=next?.themeSlug!==current.themeSlug&&next?'Следующая тема: '+config.thematic.themes.find(g=>g.slug===next.themeSlug).title:
    current.examPosition===5?'Перейти к началу следующего комплекта':'К следующему номеру';
  $('#ogeVariant').disabled=blocked||activeTheme().contexts.length<2;"""),
        ("  $('#ogeIndex').value=task.prototypeId;", "  $('#ogeIndex').value=task.id;\n  updateTheme(task);"),
        ("  $('#ogeChapter').textContent=task.prototypeLabel;\n  $('#ogeFigureTitle').textContent='Задача '+task.sourceId;",
         """  $('#ogeChapter').textContent=activeTheme().title;
  $('#ogeFigureTitle').textContent='№'+task.examPosition+' · '+task.sourceId;"""),
        (" function step(delta){const ix=pages.indexOf(current.prototypeId)+delta;if(pages[ix])void choose(groups.get(pages[ix])[0]);}",
         """ async function step(delta){
  const task=all[all.indexOf(current)+delta];
  if(!task)return;
  const crosses=delta>0&&task.themeSlug!==current.themeSlug;
  if(await choose(task)&&crosses&&!joined())void openTheory();
 }"""),
        ("  const cards=groups.get(current.prototypeId),i=cards.findIndex(x=>x.id===current.id);\n  if(cards.length>1)void choose(cards[(i+1)%cards.length]);",
         """  const {contexts}=activeTheme(), i=position(current);
  const next=contexts[(i+1)%contexts.length];
  if(next)void choose(studySet(next.id));"""),
        (" const select=$('#ogeIndex');\n for(const id of pages){\n  const t=groups.get(id)[0],o=create('option',t.sourceId+' · '+t.prototypeLabel);o.value=id;select.append(o);\n }\n select.onchange=()=>void choose(groups.get(select.value)?.[0]);",
         """ const select=$('#ogeIndex');
 for(const g of config.thematic.themes){
  const options=create('optgroup');options.label=g.title;
  for(const [index,entry] of g.contexts.entries()){
   for(const t of all.filter(t=>t.contextId===entry.id)){
    const o=create('option','Комплект '+(index+1)+' · №'+t.examPosition+(entry.sourceIssue?' · разбор':''));o.value=t.id;options.append(o);
   }
  }
  select.append(options);
 }
 select.onchange=()=>void choose(byId.get(select.value));
 const nextSetButton=$('#ogeVariant');nextSetButton.textContent='Другой комплект';nextSetButton.title='Начать следующий комплект этой темы с №1';"""),
        (" personalTest=createFoundationPersonalTest({", " personalTest=undefined;\n if(!config.thematic)personalTest=createFoundationPersonalTest({"),
        ("   exam:config.exam,host:activityHost,current,renderMath:rich,onSync,onCorrect:signalCelebration,onClose:closeActivity,cue:cueSheet,\n   tasks:gradable,contexts:config.contexts,renderQuestion:renderFuelQuestion,renderDiagram:diagram,",
         """   exam:current.examPosition,host:activityHost,current,renderMath:rich,onSync,onCorrect:signalCelebration,onClose:closeActivity,cue:cueSheet,
   tasks:gradable.filter(t=>t.themeSlug===current.themeSlug),contexts:config.contexts,renderQuestion:renderFuelQuestion,renderDiagram:diagram,"""),
        ("  if(remote&&remote.state?.v!==2)return;\n  startActivity('mission'",
         """  if(remote&&remote.state?.v!==2)return;
  if(!orderMathGames(current.examPosition,gradable.filter(t=>t.themeSlug===current.themeSlug),current).length){
   notify('Для этой темы нет отдельной игры. Можно решить комплект или открыть формулы.');return;
  }
  startActivity('mission'"""),
        ("import {createMathGames} from './oge-math-games.js';","import {createMathGames,orderMathGames} from './oge-math-games.js';"),
        ("host:activityHost,exam:config.exam,groups,pages:learning.theory,renderMath:rich",
         """host:activityHost,exam:config.exam,groups,pages:learning.theory,
    initialPage:config.thematic.themes.indexOf(activeTheme()),label:'Теория практикума №1–5',renderMath:rich"""),
        ("onPractice:()=>{save(theorySeenKey,true);closeActivity();}",
         """onPractice:index=>{save(theorySeenKey,true);closeActivity();
     const theme=config.thematic.themes[index];
     if(theme&&theme!==activeTheme())void choose(firstThemeCard(theme));
    }"""),
        (" if(!new URLSearchParams(location.search).has('quest')&&!read(theorySeenKey,false))void openTheory(true);",
         """ if(!linkedSet&&!requestedTheme&&!read(prefix+':theme-picked',false)&&!search.has('quest'))openThemes();
 else if(requestedTheme&&!linkedSet&&!search.has('quest')&&!read(theorySeenKey,false))void openTheory(true);"""),
        ("  if(!joined()){localCurrent=task;save(prefix+':page',task.id);}",
         """  if(!joined()){localCurrent=task;save(prefix+':page',task.id);
   if(rendered)save(prefix+':theme-picked',true);
  }"""),
        ("const distinct=gradable.filter(t=>!route.some(chosen=>chosen.prototypeId===t.prototypeId));\n     const remaining=distinct.length?distinct:gradable.filter(t=>!route.includes(t));",
         """const track=gradable.filter(t=>t.themeSlug===start.themeSlug);
     const distinct=track.filter(t=>!route.some(chosen=>chosen.prototypeId===t.prototypeId));
     const remaining=distinct.length?distinct:track.filter(t=>!route.includes(t));"""),
        ("const others=gradable.filter(t=>!prototypes.has(t.prototypeId));\n    const candidates=others.length?others:gradable.filter(t=>!seen.has(t.id));",
         """const track=gradable.filter(t=>t.themeSlug===start.themeSlug);
    const others=track.filter(t=>!prototypes.has(t.prototypeId));
    const candidates=others.length?others:track.filter(t=>!seen.has(t.id));"""),
        ("rounds:learning.formulas,renderMath:rich", "rounds:[learning.formulas[config.thematic.themes.indexOf(activeTheme())]],renderMath:rich"),
        (" const linkedQuest=readQuestRoute(location.href,config.exam,graded);",
         """ function thematicQuest(ids){
  if(ids.length!==3||new Set(ids).size!==3||!ids.every(graded))return null;
  const slug=byId.get(ids[0])?.themeSlug;
  return slug&&ids.every(id=>byId.get(id)?.themeSlug===slug)?ids:null;
 }
 const routeQuery=search.getAll('quest');
 const linkedQuest=routeQuery.length===1&&routeQuery[0].length<=64?thematicQuest(routeQuery[0].split(',')):null;"""),
        ("    shareRoute:ids=>createQuestRouteLink(location.href,ids,config.exam),",
         """    shareRoute:ids=>{
     const route=thematicQuest(ids);if(!route)return null;
     const target=new URL('https://arthur200014.github.io/testing-hosting/OGA/1/temy.html');
     target.searchParams.set('theme',byId.get(route[0]).themeSlug);
     target.searchParams.set('quest',route.join(','));
     return target.href;
    },"""),
    )

    return choice_and_feedback(inline_themed_worksheet(source, patch), patch)


INLINE_CONTEXT_METHOD = """
  function renderWorksheetInline(host,common,task,openDialog){
    display.worksheet(host,task,openDialog);
    const context=getContext(task);
    const {group,source}=artifacts(task,'worksheet-inline');
    // Keep the entire original context together. Native MathML, SVG and tables
    // are already present when supported; the source image is the bank fallback.
    common.replaceChildren(...group);
    for(const n of common.querySelectorAll('img')){n.loading='eager';n.decoding='sync';}
    if(source&&task.showSourceInline!==false&&task.sourceImageKey!==context?.imageKey){
      if(task.statement.startsWith('Условие целиком'))host.prepend(source);
      else{
        const details=control('details',null,'of-task-original');
        details.append(control('summary','Оригинал карточки задания'),source);host.append(details);
      }
    }
    if(task.sourceIssue)host.prepend(control('p',task.sourceIssue,'of-source-issue'));
  }
  return {addInline,addWorksheet,addPdf,renderWorksheetInline};
"""


def inline_themed_worksheet(source, patch):
    return patch(source,
        (" const main=$('.oge-main'), paper=document.createElementNS(svgNS,'svg');",
         """ const main=$('.oge-main'), paper=document.createElementNS(svgNS,'svg');
 const sheet=$('.oge-sheet'), materialPane=create('div'),materialViewport=create('div'),materialDoc=create('article');
 const materialInk=document.createElementNS(svgNS,'svg'),common=create('section');
 const commonTitle=create('h3','Общее условие'),questionTitle=create('h3','Задание');
 const question=$('#ogeStatement'),figureBoard=$('#ogeFigure').parentElement;
 materialPane.id='ogeMaterialPane';materialViewport.id='ogeMaterialViewport';materialDoc.id='ogeMaterialDocument';
 materialInk.id='ogeMaterialInk';materialInk.setAttribute('aria-label','Пометки на условии и задании');
 common.id='ogeInlineContext';common.setAttribute('aria-labelledby','ogeInlineContextHeading');
 commonTitle.id='ogeInlineContextHeading';questionTitle.id='ogeInlineQuestionHeading';
 materialViewport.tabIndex=0;materialViewport.setAttribute('role','region');materialViewport.setAttribute('aria-label','Общее условие и задание');
 const positioning=create('nav');positioning.className='oge-material-links';positioning.setAttribute('aria-label','Чтение условия и задания');
 const jumpContext=create('button','К условию'),jumpQuestion=create('button','К заданию');
 const scrollUp=create('button','↑'),scrollDown=create('button','↓');
 for(const b of [jumpContext,jumpQuestion,scrollUp,scrollDown])b.type='button';
 scrollUp.setAttribute('aria-label','Прокрутить условие вверх');scrollDown.setAttribute('aria-label','Прокрутить условие вниз');
 function materialScroll(y,x=materialViewport.scrollLeft){
  pointer?.flush();materialViewport.scrollTo({top:y,left:x,behavior:'instant'});
 }
 jumpContext.onclick=()=>materialScroll(materialViewport.scrollTop+commonTitle.getBoundingClientRect().top-materialViewport.getBoundingClientRect().top-6,0);
 jumpQuestion.onclick=()=>materialScroll(0,0);
 scrollUp.onclick=()=>materialScroll(materialViewport.scrollTop-materialViewport.clientHeight*.65);
 scrollDown.onclick=()=>materialScroll(materialViewport.scrollTop+materialViewport.clientHeight*.65);
 positioning.append(jumpQuestion,jumpContext,scrollUp,scrollDown);
 materialDoc.append(questionTitle,question,figureBoard,commonTitle,common);
 materialViewport.append(materialDoc);materialPane.append(materialViewport,materialInk);
 sheet.append(positioning,materialPane);
 let materialFrame=0;
 function refreshMaterial(){
  if(materialFrame)return;
  materialFrame=requestAnimationFrame(()=>{
   materialFrame=0;
   if(materialViewport.clientHeight){
    scrollUp.disabled=materialViewport.scrollTop<1;
    scrollDown.disabled=materialViewport.scrollTop+materialViewport.clientHeight>=materialViewport.scrollHeight-1;
   }
   if(JSON.stringify(layout())!==JSON.stringify(frames)){pointer?.flush();syncInk();}
  });
 }
 materialViewport.addEventListener('scroll',refreshMaterial,{capture:true,passive:true});
 materialDoc.addEventListener('load',refreshMaterial,true);
 materialDoc.addEventListener('toggle',refreshMaterial,true);
 paper.addEventListener('wheel',e=>{
  const r=materialViewport.getBoundingClientRect();
  if(!r.width||e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;
  let amount=e.deltaMode===1?16:e.deltaMode===2?materialViewport.clientHeight:1;
  const sideways=e.deltaX|| (e.shiftKey?e.deltaY:0);
  if(sideways){
   const scrollable=[...materialDoc.querySelectorAll('.of-scroll')].find(el=>{
    const b=el.getBoundingClientRect();return b.top<=e.clientY&&b.bottom>=e.clientY&&b.left<=e.clientX&&b.right>=e.clientX;
   });
   if(scrollable&&scrollable.scrollWidth>scrollable.clientWidth){scrollable.scrollLeft+=sideways*amount;e.preventDefault();return;}
  }
  materialScroll(materialViewport.scrollTop+(e.shiftKey?0:e.deltaY*amount),materialViewport.scrollLeft);
  e.preventDefault();
 },{passive:false});"""),
        (" const zones=['figure','pad','page'],boards=[$('#ogeInk'),$('#ogePadInk'),paper];",
         " const zones=['figure','pad','page','material'],boards=[$('#ogeInk'),$('#ogePadInk'),paper,materialInk];"),
        ("anchors=['figure','pad','claim1','claim2','claim3','text','left','right'];",
         """anchors=['figure','pad','claim1','claim2','claim3',
  ...Array.from({length:8},(_,i)=>'materialAsset'+i),
  'commonText','text','materialContent','left','right'];"""),
        ("const p=main.getBoundingClientRect(),frames={page:unit};",
         """const p=main.getBoundingClientRect(),frames={page:unit};
  const sourceNodes=[...common.querySelectorAll('svg,img,table'),...question.querySelectorAll('svg,img,table')].slice(0,8);
  const scope={material:materialInk,materialContent:materialDoc,commonText:common.querySelector('.of-text')};
  sourceNodes.forEach((node,index)=>{scope['materialAsset'+index]=node;
   const contain=node.closest('.of-scroll');if(contain)scope['materialClip'+index]=contain;
  });
  for(const [key,node] of Object.entries(scope)){const r=box(node,p);if(r)frames[key]=r;}"""),
        ("   if(!frames[key]){bridge(null);continue;}",
         "   if(!frames[key]||zone==='material'&&!frames.material){bridge(null);continue;}"),
        ("  if(i<0)return;\n  const layer=frames[zones[i]]?i:2;",
         "  if(i<0||zones[i]==='material'&&!frames.material)return;\n  const layer=frames[zones[i]]?i:2;"),
        ("   const i=contains(frames.figure,point)?0:contains(frames.pad,point)?1:2;",
         "   const i=contains(frames.material,point)?3:contains(frames.figure,point)?0:contains(frames.pad,point)?1:2;"),
        ("   const list=editableInk().map(r=>({...r,points:project(r,r.zone,frames)})).filter(r=>r.points.length);",
         "   const list=editableInk().filter(r=>r.zone!=='material'||frames.material).map(r=>({...r,points:project(r,r.zone,frames)})).filter(r=>r.points.length);"),
        (" for(const node of [main,boards[0],boards[1],$('#ogeStatement')])resizeInk.observe(node);",
         """ for(const node of [main,boards[0],boards[1],$('#ogeStatement')])resizeInk.observe(node);
 const materialResize=new ResizeObserver(refreshMaterial);
 for(const node of [materialViewport,materialDoc])materialResize.observe(node);"""),
        ("   const dest=mapPoint(q,source[key],frames[key]);",
         """   const dest=mapPoint(q,source[key],frames[key]);
   const clip=key.startsWith('materialAsset')&&frames['materialClip'+key.slice('materialAsset'.length)];
   if(clip&&!contains(clip,dest)){bridge(null);continue;}"""),
        ("    claims.forEach((c,i)=>out['claim'+(i+1)]=box(c,rect));",
         """    claims.forEach((c,i)=>out['claim'+(i+1)]=box(c,rect));
    const material=p.querySelector('[data-oge-pdf-materials]');
    out.material=unit;out.materialContent=box(material||text,rect);
    out.commonText=box(material?.querySelector('.of-text'),rect);
    [...material?.querySelectorAll('svg,img,table')??[]].slice(0,8).forEach((el,i)=>out['materialAsset'+i]=box(el,rect));"""),
        ("  foundation.addWorksheet($('#ogeStatement'),task,openDialog);",
         """  foundation.renderWorksheetInline($('#ogeStatement'),common,task,openDialog);
  if(changed)materialScroll(0,0);
  refreshMaterial();"""),
    )


def choice_and_feedback(source, patch):
    return patch(source,
        (" function answer(e){\n  e.preventDefault();if(!canWriteSheet()||!graded(current.id))return;\n  remember();",
         """ function usesSingleChoice(task){
  return Array.isArray(task?.choices)&&task.choices.length>1&&!task.matchLabels?.length;
 }
 function answer(e,preparedChoice=false){
  e.preventDefault();if(!canWriteSheet()||!graded(current.id))return false;
  if(!preparedChoice)remember();"""),
        ("  if(good)signalCelebration();\n }",
         "  if(good)signalCelebration();\n  return good;\n }"),
        ("  foundation.renderWorksheetInline($('#ogeStatement'),common,task,openDialog);",
         """  foundation.renderWorksheetInline($('#ogeStatement'),common,task,openDialog);
  const choiceOnly=usesSingleChoice(task);
  $('#ogeAnswer').toggleAttribute('data-choice-only',choiceOnly);
  input.hidden=$('#ogeCheck').hidden=choiceOnly;
  if(choiceOnly)$('#ogeStatement .of-options-grid:not(.of-matching)')?.setAttribute('aria-describedby','ogeResult');"""),
        (" $('#ogeAnswer').onsubmit=answer;input.oninput=remember;",
         """ $('#ogeAnswer').onsubmit=answer;input.oninput=remember;
 $('#ogeStatement').addEventListener('click',event=>{
  const option=event.target?.closest?.('button[data-of-choice]:not([data-of-row])');
  if(!event.isTrusted||!option||option.disabled||!usesSingleChoice(current)||!canWriteSheet()||!graded(current.id))return;
  const group=option.closest('.of-options-grid:not(.of-matching)');
  if(!group||input.value!==option.dataset.ofChoice)return;
  // The normal option control has already stored the exact bank value and
  // emitted one input event. Score only this genuine activation, not draft
  // restores or room subscription updates.
  const good=answer(event,true);
  for(const previous of group.querySelectorAll('[data-oge-choice-result]'))delete previous.dataset.ogeChoiceResult;
  option.dataset.ogeChoiceResult=good?'good':'bad';
 });"""),
        ("  cueSheet(good?'good':sheetSurprise?.wrong(input.value)?'surprise':'bad');",
         """  if(!good)sheetSurprise?.wrong(input.value);
  cueSheet(good?'good':'bad');"""),
        ("good:[520,660,784],bad:[370,294]", "good:[520,660,784],bad:[385,272,192]"),
        ("control.matches('#ogePrev,#ogeNext,#ogeVariant')||control.closest",
         """(usesSingleChoice(current)&&control.matches('#ogeStatement button[data-of-choice]:not([data-of-row])'))||
    control.matches('#ogePrev,#ogeNext,#ogeVariant')||control.closest"""),
    )
