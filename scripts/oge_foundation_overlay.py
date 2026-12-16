"""Small opt-in build overlay for OGE 1–14 over the shared worksheet runtime.

Do not apply to guides 15–19. The bank DOM, auth, ink, online session and
effects remain the same. Exact matches turn future upstream drift into a
build error rather than shipping a silently incomplete interactive guide.
"""
def one(source, before, after):
    count=source.count(before)
    if count!=1:
        raise ValueError(f'Foundation source drift: {before[:90]} ({count}, expected 1)')
    return source.replace(before,after,1)

def patch(source,*rules):
    for before,after in rules:
        source=one(source,before,after)
    return source

def transform(name, text):
    if name=='oge-geometry-guide.js':
        return foundation_guide(text)
    if name=='oge-theory.js':
        return foundation_theory(text)
    if name=='oge-quest.js':
        return patch(text,
            ('answer.value = journey[index].draft;', "answer.value = journey[index].draft;answer.dispatchEvent(new CustomEvent('oge-draft-refresh',{bubbles:true}));"),
            ('  host, exam, questions, renderQuestion', '  host, exam, worldPreset, questTitle, questions, renderQuestion'),
            ('const world = getQuestWorld(exam);', 'const world = getQuestWorld(exam,{preset:worldPreset,title:questTitle});'))
    if name=='oge-quest-art.js':
        return patch(text,
            ('export function getQuestWorld(exam) {\n  const id = Number(exam);',
             '''export function getQuestWorld(exam,options={}) {
  const ordinary=Number(exam)>=1&&Number(exam)<=14;
  const id=ordinary?options.preset??15+(Number(exam)-1)%5:Number(exam);'''),
            ('    ...worlds[id], stages: worlds[id].stages.slice(),',
             '''    ...worlds[id],
    ...(ordinary?{
      title:options.title||'Маршрут по банку ОГЭ',
      intro:'В маршруте три разных задания из банка. Найди решение для каждого.',
      mission:'Реши задачи и отметь три остановки.',
      finish:'Все остановки пройдены. Посмотри, что помогло решить задачи.',
    }:{}),
    stages: worlds[id].stages.slice(),'''))
    if name=='oge-lesson-scene.js':
        return patch(text,("['sheet','theory','quest','formulas','race','help']",
                           "['sheet','theory','quest','formulas','race','help','mission']"))
    if name=='oge-quest-route.js':
        return patch(text,
            ('(1[5-9])',r'([1-9]|1\d)'))
    if name=='oge-formula-match.js':
        return patch(text,
            ('{host, task, renderMath, onSync, onCorrect}', '{host, task, rounds: authored, renderMath, onSync, onCorrect}'),
            ('const rounds = sets[task];', 'const rounds = authored?.length ? authored : sets[task];'),
            ("meter.textContent = 'Пары: ' + links.length + ' / 4';", "meter.textContent = 'Пары: ' + links.length + ' / ' + (round.length-2);"),
            ('const done = links.length === 4;', 'const done = links.length === round.length-2;'),
            ('Все четыре пары собраны!', 'Все пары собраны!'),
            ('for (let step = 0; step < 4; step++) {','for (let step = 0; step < round.length-2; step++) {'),
            ("    if (disposed || raw?.v !== 1 || !permutation([raw.round],rounds.length,1) ||\n        !permutation(raw.left,4,4) || !permutation(raw.right,4,4)) return false;",
             """    if (disposed || raw?.v !== 1 || !permutation([raw.round],rounds.length,1)) return false;
    const count=rounds[raw.round].length-2;
    if (!permutation(raw.left,count,count) || !permutation(raw.right,count,count)) return false;"""),
            ("!permutation(paired,4,paired?.length)","!permutation(paired,count,paired?.length)"),
            ("[0-3]$/.test(key) && !paired.includes(Number(key.at(-1)))", "[0-5]$/.test(key) && Number(key.at(-1))<count && !paired.includes(Number(key.at(-1)))"))
    if name=='oge-fuel-race.js':
        return patch(text,
            ('applyRoute, exam})','applyRoute, exam, worldPreset})'),
            ('landscape(ctx, W, H, view, station, exam, reduced.matches);',
             'landscape(ctx, W, H, view, station, worldPreset??exam, reduced.matches);'))
    return text

def foundation_guide(text):
    text = ("import {foundationProfile,prepareFoundation,createFoundationLab} from './oge-foundation-practice.js';\n"
        "import {createFoundationPersonalTest} from './oge-foundation-personal-test.js';\n"
        "import {createFoundationMission} from './oge-foundation-mission.js';\n")+text
    return patch(text,
        ("longrightarrow:'⟶',left:'',right:''};",
         "longrightarrow:'⟶',left:'',right:'',infty:'∞',cup:'∪',cap:'∩',varnothing:'∅',emptyset:'∅',iff:'⇔',Longleftrightarrow:'⇔',Longrightarrow:'⇒',leftrightarrow:'↔',rho:'ρ',omega:'ω',Omega:'Ω',Delta:'Δ',ldots:'…',dots:'…',sum:'∑',mid:'∣',to:'→',bigl:'',bigr:''};"),
        ("     if(cmd==='sqrt'){const r=node('msqrt');r.append(token(true));return r;}",
         r"""     if(cmd==='sqrt'){const r=node('msqrt');r.append(token(true));return r;}
     if(cmd==='begin'&&tex.startsWith('{cases}',i)){
       const start=i+7,end=tex.indexOf('\\end{cases}',start);
       if(end>=0){
         const row=node('mrow'),fence=node('mo','{'),table=node('mtable');
         fence.setAttribute('stretchy','true');table.setAttribute('columnalign','left');
         for(const line of tex.slice(start,end).split(/\\\\/)){
           const tr=node('mtr');
           for(const cell of line.split('&')){
             const td=node('mtd');td.append(math(cell).firstElementChild);tr.append(td);
           }
           table.append(tr);
         }
         i=end+'\\end{cases}'.length;row.append(fence,table);return row;
       }
     }
     if(['overline','bar','underline'].includes(cmd)){
       const under=cmd==='underline',row=node(under?'munder':'mover'),line=node('mo',under?'_':'¯');
       row.setAttribute(under?'accentunder':'accent','true');line.setAttribute('stretchy','true');
       row.append(token(true),line);return row;
     }
     if(cmd==='mathbb'){
       const t=token(true),letter=t.textContent, mapped={N:'ℕ',Z:'ℤ',Q:'ℚ',R:'ℝ',C:'ℂ',P:'ℙ'}[letter];
       if(mapped)return node('mi',mapped);
       t.setAttribute('mathvariant','double-struck');return t;
     }"""),
        ("cmd===';'||cmd==='quad'","cmd===';'||cmd==='quad'||cmd==='qquad'"),
        ("""     const t=token(), s=tex[i];
     if(s==='^'||s==='_'){i++;const a=node(s==='^'?'msup':'msub');a.append(t,token(true));r.append(a);}
     else r.append(t);""",
         """     const t=token();let sub,sup;
     while((tex[i]==='_'&&!sub)||(tex[i]==='^'&&!sup)){
       if(tex[i++]==='_')sub=token(true);else sup=token(true);
     }
     if(sub||sup){
       const script=node(sub&&sup?'msubsup':sub?'msub':'msup');
       script.append(t,...(sub?[sub]:[]),...(sup?[sup]:[]));r.append(script);
     }else r.append(t);"""),
        (' const all=config.tasks;', ''' const all=config.tasks;
 let personalTest;
 const learning=foundationProfile(config),foundation=prepareFoundation(config,{rich,diagram});
 const gradable=Array.isArray(all)?all.filter(t=>!t.ungraded&&Array.isArray(t.answers)&&t.answers.length):[];
 const gradedIds=new Set(gradable.map(t=>t.id)), graded=id=>gradedIds.has(id);
 const setParam=new URLSearchParams(location.search).get('set');
 const linkedSet=typeof setParam==='string'&&/^[\\w.-]{1,120}$/.test(setParam)?setParam:null;'''),
        (" let current=byId.get(read(prefix+':page',''))||all[0],localCurrent=current;",
         " let current=(linkedSet&&all.find(t=>t.contextId===linkedSet))||byId.get(read(prefix+':page',''))||all[0],localCurrent=current;"),
        ("""  const done=new Set([...solved].map(id=>byId.get(id)?.prototypeId).filter(Boolean));
  const bar=$('#ogeProgressBar');bar.max=pages.length;bar.value=done.size;
  $('#ogeProgressText').textContent=done.size+' / '+pages.length+' освоено';""",
         """  const done=new Set([...solved].filter(graded).map(id=>byId.get(id)?.prototypeId).filter(Boolean));
  const total=new Set(gradable.map(t=>t.prototypeId)).size;
  const bar=$('#ogeProgressBar');bar.max=Math.max(1,total);bar.value=done.size;
  $('#ogeProgressText').textContent=done.size+' / '+total+' освоено';"""),
        ('readQuestRoute(location.href,config.exam,id=>byId.has(id))','readQuestRoute(location.href,config.exam,graded)'),
        ("  $('#ogeSource').textContent='Банк MathStart · '+task.sourceId;",
         "  $('#ogeSource').textContent=(task.sourceName||config.sourceName||'Банк MathStart')+' · '+task.sourceId;"),
        ("  renderStatement(task);\n  const f=", "  renderStatement(task);\n  foundation.addWorksheet($('#ogeStatement'),task,openDialog);\n  const f="),
        ("  input.disabled=$('#ogeCheck').disabled=!canWriteSheet();\n  for(const c",
         """  input.disabled=!canWriteSheet();
  $('#ogeCheck').disabled=!canWriteSheet()||!graded(task.id);
  if(!graded(task.id))$('#ogeCheck').title='Условие требует разбора; автоматическая проверка выключена';
  else $('#ogeCheck').removeAttribute('title');
  for(const c"""),
        ("    input.disabled=$('#ogeCheck').disabled=!canWriteSheet();\n    for(const c",
         """    input.disabled=!canWriteSheet();
    $('#ogeCheck').disabled=!canWriteSheet()||!graded(current.id);
    for(const c"""),
        ("  notify(solved.has(task.id)?'Решено. Можно перейти дальше.':'');",
         "  notify(!graded(task.id)?'Задание для разбора без автоматической проверки.':solved.has(task.id)?'Решено. Можно перейти дальше.':'');"),
        ("  e.preventDefault();if(!canWriteSheet())return;\n  remember();",
         "  e.preventDefault();if(!canWriteSheet()||!graded(current.id))return;\n  remember();"),
        ("    host:activityHost,exam:config.exam,groups,renderMath:rich,onSync,onClose:closeActivity,onReference:openReference,mountInk:mountTheoryInk,",
         "    host:activityHost,exam:config.exam,groups,pages:learning.theory,renderMath:rich,onSync,onClose:closeActivity,onReference:openReference,mountInk:mountTheoryInk,"),
        ("{host:panel,task:config.exam,renderMath:rich,onSync,onCorrect:signalCelebration}",
         "{host:panel,task:config.exam,rounds:learning.formulas,renderMath:rich,onSync,onCorrect:signalCelebration}"),
        ("  const source=create('p','Банк MathStart · '+task.sourceId);",
         "  const source=create('p',(task.sourceName||config.sourceName||'Банк MathStart')+' · '+task.sourceId);"),
        ("  container.append(card);\n }\n const postcards=", "  foundation.addInline(card,task);\n  container.append(card);\n }\n const postcards="),
        (" async function loadLab(){\n", """ async function loadLab(){
  if(learning.lab)return options=>createFoundationLab(learning.lab,{...options,renderMath:rich});
"""),
        ("  const start=current,group=groups.get(start.prototypeId);",
         """  if(gradable.length<3){notify('Для квеста пока нет трёх проверенных задач.');return;}
  const start=graded(current.id)?current:gradable.find(t=>t.prototypeId===current.prototypeId)??gradable[0];
  const group=groups.get(start.prototypeId).filter(t=>graded(t.id));"""),
        ("     const distinct=all.filter(t=>!route.some(chosen=>chosen.prototypeId===t.prototypeId));\n     const remaining=distinct.length?distinct:all.filter(t=>!route.includes(t));",
         "     const distinct=gradable.filter(t=>!route.some(chosen=>chosen.prototypeId===t.prototypeId));\n     const remaining=distinct.length?distinct:gradable.filter(t=>!route.includes(t));"),
        ("   const data=postcards[config.exam];","   const data=postcards[learning.world];"),
        ("   startActivity('quest','Геометрический квест',questButton,onSync=>createGeometryQuest({",
         "   startActivity('quest','Квест ОГЭ',questButton,onSync=>createGeometryQuest({"),
        ("    host:activityHost,exam:config.exam,questions,postcard,onSync,onCorrect:signalCelebration,",
         "    host:activityHost,exam:config.exam,worldPreset:learning.world,questTitle:learning.questTitle,questions,postcard,onSync,onCorrect:signalCelebration,"),
        ("    resolveQuestion:id=>byId.has(id)?prepare(byId.get(id)):undefined,", "    resolveQuestion:id=>graded(id)?prepare(byId.get(id)):undefined,"),
        ("    loadLab,renderQuestion:renderFuelQuestion,renderMath:rich,",
         "    loadLab:learning.lab?loadLab:undefined,renderQuestion:renderFuelQuestion,renderMath:rich,"),
        ("    checkAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers,config.exam===19),",
         "    checkAnswer:(task,raw)=>graded(task.id)&&geometryAnswerMatches(raw,task.answers,config.exam===19),"),
        ("  const start=current;\n  let route=[];", """  if(gradable.length<3){notify('Для заезда пока нет трёх проверенных задач.');return;}
  const start=graded(current.id)?current:gradable.find(t=>t.prototypeId===current.prototypeId)??gradable[0];
  let route=[];"""),
        ("   const alternatives=groups.get(start.prototypeId).filter(t=>t.id!==start.id);",
         "   const alternatives=groups.get(start.prototypeId).filter(t=>t.id!==start.id&&graded(t.id));"),
        ("    const others=all.filter(t=>!prototypes.has(t.prototypeId));\n    const candidates=others.length?others:all.filter(t=>!seen.has(t.id));",
         "    const others=gradable.filter(t=>!prototypes.has(t.prototypeId));\n    const candidates=others.length?others:gradable.filter(t=>!seen.has(t.id));"),
        ("||!ids.every(id=>byId.has(id)))return false;", "||!ids.every(graded))return false;"),
        ("   checkAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers,config.exam===19),",
         "   checkAnswer:(task,raw)=>graded(task.id)&&geometryAnswerMatches(raw,task.answers,config.exam===19),"),
        ("   onClose:closeActivity,theme:config.theme,exam:config.exam",
         "   onClose:closeActivity,theme:config.theme,exam:config.exam,worldPreset:learning.world"),
        ("  p.append(text);\n  const panels=", "  p.append(text);\n  foundation.addPdf(p,page.task);\n  const panels="),
        ("    else if(scene.kind==='race')drive(scene);", "    else if(scene.kind==='race')drive(scene);\n    else if(scene.kind==='mission')arcade(scene);"),
        (" const sheetTop=$('.oge-sheet-top');", " const sheetTop=$('.oge-sheet-top');\n const arcadeButton=create('button','Игры');\n arcadeButton.id='ogeArcade';arcadeButton.type='button';\n arcadeButton.setAttribute('aria-haspopup','dialog');\n arcadeButton.title='Игровой маршрут с задачами этого листа';sheetTop.append(arcadeButton);\n function arcade(remote){\n  if(remote?.v!==1)remote=null;\n  startActivity('mission','Игровой маршрут по задачам ОГЭ',arcadeButton,onSync=>createFoundationMission({\n   exam:config.exam,host:activityHost,current,renderMath:rich,onSync,onCorrect:signalCelebration,onClose:closeActivity,cue:cueSheet,\n   tasks:gradable,renderQuestion:renderFuelQuestion,mountInk:options=>mountTheoryInk({...options,kind:'mission'}),\n   validAnswer:raw=>!!keyAnswer(raw),\n   correctAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers)\n  }),remote);\n }\n arcadeButton.onclick=()=>arcade();"),
        ("  return raw.length<=32&&/^[+−-]?[0-9.,]+(?:[ /][0-9.,+-]*)?$/.test(raw)?raw:'';", "  const matchSize=current.matchLabels?.length;\n  if(matchSize&&raw.includes('|')&&raw.length<=32){\n   const parts=raw.split('|');\n   return parts.length===matchSize&&parts.every(x=>/^([1-9]|1[0-2]|_)$/.test(x))?raw:'';\n  }\n  if(matchSize&&raw.includes('_')&&raw.length===matchSize)return /^\\d*[\\d_]*$/.test(raw)?raw:'';\n  return raw.length<=32&&/^[+−-]?[0-9.,]+(?:[ /][0-9.,+-]*)?$/.test(raw)?raw:'';"),
        ("  if(!keyAnswer(input.value,config.exam===19)){notify(config.exam===19?'Выберите нужные номера без пробелов.':'Введите число или дробь.');return;}", "  if(!keyAnswer(input.value,config.exam===19)){notify(current.matchLabels?.length?'Заполните все соответствия.':config.exam===19?'Выберите нужные номера без пробелов.':'Введите число или дробь.');return;}"),
        ('questButton.before(theoryButton,sheetSound,surpriseButton,refButton);', 'questButton.before(theoryButton,sheetSound,surpriseButton,refButton,arcadeButton);'),
        ('else sheetTop.append(theoryButton,sheetSound,surpriseButton,refButton);', 'else sheetTop.append(arcadeButton,theoryButton,sheetSound,surpriseButton,refButton);'),
        (' function mountTheoryInk({root,stage,main:content,article,figure,footer,getPage}){', " function mountTheoryInk({root,stage,main:content,article,figure,footer,getPage,kind='theory'}){\n  const mission=kind==='mission',inkLabel=mission?'в задаче':'в теории';"),
        ("['theory',config.exam,page,view].join('__')", "[mission?'mission':'theory',config.exam,page,view].join('__')"),
        ("svg.id='ogeTheoryInk';", "svg.id=mission?'ogeMissionInk':'ogeTheoryInk';"),
        ("svg.setAttribute('aria-label','Пометки на странице теории');", "svg.setAttribute('aria-label',mission?'Пометки к задаче':'Пометки на странице теории');"),
        ("group.id='ogeTheoryInkTools';", "group.id=mission?'ogeMissionInkTools':'ogeTheoryInkTools';"),
        ("group.setAttribute('aria-label','Рисование на странице теории');", "group.setAttribute('aria-label','Рисование '+inkLabel);"),
        ("const toggle=control('tools','✎','Пометки в теории');", "const toggle=control('tools','✎',mission?'Пометки к задаче':'Пометки в теории');"),
        ("const undo=control('undo','↶','Отменить мой последний штрих в теории');", "const undo=control('undo','↶','Отменить мой последний штрих '+inkLabel);"),
        ("const clear=control('clear','⌧','Стереть всё на текущей странице теории');", "const clear=control('clear','⌧',mission?'Стереть пометки к задаче':'Стереть всё на текущей странице теории');"),
        ("['pen','✎','Карандаш в теории'],['eraser','⌫','Ластик в теории']", "['pen','✎','Карандаш '+inkLabel],['eraser','⌫','Ластик '+inkLabel]"),
        ('   if(theoryInk===api)theoryInk=null;', '   if(mission){svg.remove();toggle.remove();group.remove();}\n   if(theoryInk===api)theoryInk=null;'),
        (" function roomUI(){\n", " function roomUI(){\n  personalTest?.refresh();\n"),
        ("\n pointer=lesson.createInkPointerController({",
         """
 personalTest=createFoundationPersonalTest({
  exam:config.exam,title:config.title,appId:config.appId,tasks:gradable,
  renderQuestion:renderFuelQuestion,validAnswer:raw=>!!keyAnswer(raw),
  correctAnswer:(task,raw)=>geometryAnswerMatches(raw,task.answers),
  canUse:()=>!joined(),loadResults:()=>lesson.loadResults(false),
  progressHost:$('.oge-progress'),progressText:$('#ogeProgressText')
 });
 pointer=lesson.createInkPointerController({"""),
    )

def foundation_theory(text):
    return patch(text,
        ("{host,exam,groups,renderMath,onPractice,onClose,onReference,onSync,mountInk}", "{host,exam,groups,pages: authored,renderMath,onPractice,onClose,onReference,onSync,mountInk}"),
        ("  const pages=lessons[exam];", "  const pages=authored?.length?authored:lessons[exam];"),
        ("  const [description,...shapes]=illustration(pages[index][5]);", "  const [description,...shapes]=illustration(pages[index][5]||'steps');"),
        ("    const [first,last=first]=prototypes.split('–').map(Number);",
         "    const [first,last=first]=String(prototypes??'').split('–').map(Number);"),
        ("    default:throw Error('Неизвестная схема теории');", '''    case 'numberline':return ['На числовой прямой одинаковые шаги соответствуют одинаковому изменению числа.',
      line('M24 113H297m-11-8 11 8-11 8M75 103v20m52-20v20m52-20v20m52-20v20'),
      label(127,147,'0'),label(75,147,'−1'),label(179,147,'1'),label(231,147,'2'),
      step('M127 94Q153 63 179 94m-13-7 13 7 0-13')];
    case 'bars':return ['Отрезок представляет целое, выделенная часть даёт долю.',
      line('M26 104H294V136H26ZM93 104v32m67-32v32m67-32v32'),
      step('M27 120H158M27 150v12h133v-12'),label(160,88,'целое'),label(93,187,'часть')];
    case 'balance':return ['Уравнение как весы: к обеим частям применяют одно и то же действие.',
      line('M38 81H282m-122 0v67m-38 0h76M62 81l-24 44h48ZM258 81l-24 44h48Z'),
      step('M28 140h69m126 0h69'),label(66,163,'слева'),label(257,163,'справа')];
    case 'axes':return ['Точка графика связывает значение x на горизонтальной оси и значение y на вертикальной.',
      line('M52 175H295m-10-7 10 7-10 7M52 175V22m-7 10 7-10 7 10'),
      step('M72 156l175-98M175 98v77M52 98h123'),label(277,196,'x'),label(33,34,'y')];
    case 'steps':
    default:return ['Найди данные, примени правило и проверь результат.',
      line('M25 92h66v40H25ZM126 92h68v40h-68ZM229 92h66v40h-66Z'),
      step('M94 111h27m-9-6 9 6-9 6M197 111h27m-9-6 9 6-9 6'),
      label(58,117,'Данные'),label(160,117,'Правило'),label(262,117,'Ответ')];'''))
