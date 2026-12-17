#!/usr/bin/env python3
"""Build standalone OGE 1–14 from the canonical MathStart bank and common lesson engine."""
import argparse, base64, gzip, hashlib, html, io, json, re, runpy, tempfile
from functools import lru_cache
from pathlib import Path
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
BANK=ROOT/'EGA/config/oge-bank-v1'
SHARED=ROOT/'shared/interactive/v1'
CONTENT=ROOT/'OGA/foundation/content'
LEGACY=runpy.run_path(str(ROOT/'scripts/build-oge-html.py'))
TITLES={
 1:'Читаем план и таблицы',2:'Данные и простые расчёты',3:'Расчёты по общему условию',
 4:'Сравнение и выбор',5:'Практическая модель',6:'Дроби',7:'Координатная прямая',
 8:'Степени и корни',9:'Уравнения',10:'Вероятности',11:'Графики функций',
 12:'Расчёты по формулам',13:'Неравенства',14:'Прогрессии'}
WORLDS={n:15+(n-1)%5 for n in TITLES}
COLORS=['#24657b','#216055','#57477b','#8b4936','#355c88','#8c522c','#5a457d','#3a5e72','#356247','#803b5d','#335b83','#825834','#584682','#33675d']
APP_IDS={6:'oge-task-06-fractions-guide-v2',7:'oge-task-07-number-line-guide-v4',
 8:'oge08-diary-guide-gravityfalls-v1',9:'oge09-equations-swamp-guide-v1',
 10:'oge10-probability-cars-guide-v1',11:'oge11-graph-holocron-shared-guide-v1',
 12:'oge12-formulas-guide-current-v2',13:'oge13-inequalities-guide-zootopia-dark-v2'}
INLINE_CSS='''
body.oge-guide[data-foundation] { --paper:#fffbef;--pad:#edf4f2;--horizon:var(--oge-foundation-color);--action:var(--oge-foundation-color);--accent:#f5d992;--font-display:Georgia,serif }
.oge-guide[data-foundation] .oge-title {text-wrap:balance}
.oge-guide[data-foundation] .oge-chapter {overflow-wrap:anywhere}
'''

def original_template():
 h=(ROOT/'OGA/19/gaid.html').read_text(encoding='utf-8')
 return LEGACY['unpackSource'](h)

@lru_cache(maxsize=600)
def pack_image(name):
 p=(BANK/name).resolve()
 if BANK.resolve() not in p.parents or p.suffix.lower() not in ('.webp','.png','.jpg'):
  raise ValueError(f'Unsupported reference {name}')
 with Image.open(p) as original:
  im=original.convert('RGB')
  context=name.startswith('contexts/') or 'context' in name
  im.thumbnail((980 if context else 1010,4480),Image.Resampling.LANCZOS)
  data=io.BytesIO()
  im.save(data,format='WEBP',quality=78 if context else 82,method=3)
 return LEGACY['b64'](data.getvalue(),'image/webp')

def pack_images(n,keys):
 return {name:pack_image(name) for name in sorted(keys)}

def load_content():
 d={}
 for f in sorted(CONTENT.glob('*.json')):
  for number,value in json.loads(f.read_text()).items():
   n=int(number)
   if n in d or not 1<=n<=14:raise ValueError(f'{f}: unknown or repeated number {number}')
   d[n]=value
 return d

def prose(s):
 return re.sub(r'[ \t]+',' ',re.sub(r'([а-яёА-ЯЁ])-\s*\n([а-яёА-ЯЁ])',r'\1\2',s)).replace('\n',' ').strip()

def simple_source(n,s):
 # Unequivocal narrative-only questions can be typeset. Do not repair flattened
 # mathematical typography from PDF text; the original visual remains primary.
 if n not in (10,14) or len(s)<50:return False
 if re.search(r'[−=+<>√≤≥𝑎-𝟿]|график|диаграмм|таблиц|рисунк|изображ|см\.\s*рис',s,re.I):return False
 if any(not (c.isascii() or c in '– —«»№ёЁ…' or 'А'<=c<='я') for c in s):return False
 return True

@lru_cache(maxsize=1)
def native_editions():
 tasks,contexts={},{}
 for path in sorted((ROOT/'OGA/foundation/native').glob('*.json')):
  data=json.loads(path.read_text(encoding='utf-8'))
  if path.name.startswith('contexts'):
   for key,item in data.items():
    if key in contexts:raise ValueError(f'{path}: duplicate context {key}')
    contexts[key]=item
  else:
   for raw_n,batch in data.items():
    number=int(raw_n)
    if not 1<=number<=14:raise ValueError(f'{path}: invalid exam {number}')
    dest=tasks.setdefault(number,{})
    for key,item in batch.items():
     if key in dest:raise ValueError(f'{path}: duplicate task {key}')
     dest[key]=item
 return tasks,contexts

def convert(study,n):
 src=json.loads((BANK/f'bank/task{n:02}.json').read_text())
 contexts_path=BANK/'contexts.json'
 contexts_list=json.loads(contexts_path.read_text()) if contexts_path.exists() else []
 if isinstance(contexts_list,dict):contexts_list=contexts_list.get('contexts',[])
 context_lookup={s.get('id',s.get('contextId')):s for s in contexts_list}
 native_tasks,native_contexts=native_editions()
 native_tasks=native_tasks.get(n,{})
 if unknown:=native_tasks.keys()-{raw['id'] for raw in src}:raise ValueError(f'No bank IDs for #{n}: {unknown}')
 model={'exam':n,'title':study.get('title',TITLES[n]),'appId':study.get('appId',APP_IDS.get(n,f'oge-task-{n:02}-foundation-guide-v1')),
  'puzzleName':'Повтори приём','tasks':[],'contexts':{},'learning':{'world':WORLDS[n]},
  'theme':{'ink':'#172a38','paper':'#fffbef','accent':COLORS[n-1],'panel':'#edf4f2','layerToolbar':80,'layerPresence':90}}
 lesson=model['learning']
 if theory:=study.get('theory'):
  lesson['theory']=[[line.get('range',''),line['title'],line['text'],line.get('formula',''),line.get('tip',''),line.get('scene','')] for line in theory]
 if study.get('formulaRounds'):lesson['formulas']=study['formulaRounds']
 if study.get('lab'):lesson['lab']=study['lab']
 examples=study.get('examples',{})
 safe=set(study.get('verifiedTextIds',[]))
 issues=study.get('issues',{})
 if isinstance(issues,list):issues={t.get('id',t.get('sourceId')):t for t in issues}
 files=set()
 for raw in src:
  ex=examples.get(raw['id'],{}) or examples.get(raw['sourceId'],{})
  editorial=native_tasks.get(raw['id'],{})
  conflict=issues.get(raw['id'],issues.get(raw['sourceId']))
  reported=editorial.get('sourceIssue') or ex.get('sourceIssue') or (conflict if isinstance(conflict,str) else (conflict or {}).get('message') or (conflict or {}).get('detail'))
  value={
   'id':raw['id'],'prototypeId':raw['prototypeId'],'sourceId':raw['sourceId'],'prototypeLabel':raw['prototypeLabel'],
   'sourcePage':raw['sourcePage'],'answers':raw['acceptedAnswers'],'sourceAnswers':raw['acceptedAnswers'],
   'statement':editorial.get('statement') or ex.get('statement') or (prose(raw['text']) if raw['id'] in safe or simple_source(n,raw['text']) else 'Условие целиком на карточке банка. При необходимости увеличь его.'),
   'svg':editorial.get('svg') or ex.get('svg') or '',
   'hint':ex.get('hint') or ('Сначала выпиши из общего условия только те данные, которые нужны для этой строки.' if n<=5 else 'Назови правило из вкладки «Теория». Выпиши исходные данные и проверь ответ подстановкой или по смыслу.'),
   'explain':ex.get('explain',''),
   'sourceIssue':reported or '',
  }
  if editorial.get('sourceIssue') or ex.get('sourceIssue') or conflict:
   # Preserve questionable originals for discussion, but never reward a known
   # incompatible key. Scores, quest selection and rally ignore these records.
   value['ungraded']=True
   if not value['sourceIssue']:value['sourceIssue']='Есть расхождение в исходном банке. Проверь задачу вместе с учителем.'
  if 'choices' in editorial:
   choices=editorial['choices']
   if not isinstance(choices,list) or not 2<=len(choices)<=9 or not all(isinstance(x,str) and x.strip() for x in choices):
    raise ValueError(f"Bad native choices: {raw['id']}")
   choice_values=editorial.get('choiceValues')
   if choice_values is not None:
    if (not isinstance(choice_values,list) or len(choice_values)!=len(choices) or
        not all(isinstance(x,str) and x.strip() for x in choice_values) or len(set(choice_values))!=len(choices)):
     raise ValueError(f"Invalid native choice values: {raw['id']}")
    if not value.get('ungraded') and not any(str(k).replace(',','.') in [x.replace(',','.') for x in choice_values] for k in value['answers']):
     raise ValueError(f"Known answer not present among choice values: {raw['id']}")
    value['choiceValues']=choice_values
   elif not value.get('ungraded') and not all(re.fullmatch(r'[1-9]',str(k)) and int(k)<=len(choices) for k in value['answers']):
    raise ValueError(f"Non-index answer marked as single choice: {raw['id']}")
   value['choices']=choices
   if 'choiceSvgs' in editorial:
    if len(editorial['choiceSvgs'])!=len(choices):raise ValueError(f"Choice figure count differs in {raw['id']}")
    value['choiceSvgs']=editorial['choiceSvgs']
  for field in ('matchLabels','matchOptions','table'):
   if field in editorial:value[field]=editorial[field]
  if editorial.get('hideSource'):
   if not editorial.get('statement'):raise ValueError(f"Hidden source needs a substantive native statement: {raw['id']}")
   value['nativeEdition']=True
  elif value['statement'].startswith('Условие целиком') or n<=5 or ex.get('keepImage'):
   key=raw['conditionRef'];files.add(key);value['sourceImageKey']=key
  if n<=5:
   key=raw['contextId'];context_ref=raw['contextRef']
   value.update(contextId=key,setId=raw['setId'])
   info=context_lookup.get(key,{})
   native=native_contexts.get(key,{})
   context={'title':native.get('title') or raw['prototypeLabel'],'setId':raw['setId'],
    'text':native.get('text') or info.get('faithfulText','')}
   for field in ('table','svg'):
    if field in native:context[field]=native[field]
   if native.get('hideSource') and (context['text'] or context.get('table') or context.get('svg')):
    context['nativeEdition']=True
   else:
    files.add(context_ref);context['imageKey']=context_ref
   model['contexts'].setdefault(key,context)
  model['tasks'].append(value)
 return model,files

def build_modules(tmp, thematic=False):
 transform_path=ROOT/'scripts/oge_foundation_overlay.py'
 transformations=runpy.run_path(str(transform_path))
 transform=transformations['transform']
 curriculum=runpy.run_path(str(ROOT/'scripts/oge_practical_curriculum.py')) if thematic else None
 for p in SHARED.iterdir():
  if p.suffix in ('.js','.mjs','.css') and p.is_file():
   source=transform(p.name,p.read_text(encoding='utf8'))
   if curriculum:source=curriculum['theme_transform'](p.name,source,transformations['patch'])
   (tmp/p.name).write_text(source,encoding='utf8')
 return LEGACY['compiled_modules'](tmp,rewrite_quest_link=not thematic),LEGACY['leaves'](tmp,'oge-geometry-guide.css')+INLINE_CSS+LEGACY['leaves'](tmp,'oge-math-games.css')+(curriculum['THEME_CSS'] if curriculum else '')

def make(n,content,modules,css,prepared=None):
 config,files=prepared if prepared else convert(content,n)
 thematic=bool(config.get('thematic'))
 assets={}
 for name in ('oge-reference.css','oge-quest.css','oge-reference-pages/algebra.svg','oge-reference-pages/geometry.svg'):
  f=SHARED/name
  assets[name]=LEGACY['b64'](f.read_bytes(),'image/svg+xml' if name.endswith('.svg') else 'text/css')
 assets['oge-geometry-guide.css']=LEGACY['b64'](css.encode(),'text/css')
 world=WORLDS[n];name='oge-quest-media/'+LEGACY['postcards'][world]+'.webp'
 assets[name]=LEGACY['b64']((SHARED/name).read_bytes(),'image/webp')
 data=LEGACY['packed']({'assets':assets,'imports':modules,'sourceImages':pack_images(n,files)})
 gz=bytearray(gzip.compress(data.encode('ascii'),compresslevel=8,mtime=0));gz[9]=255
 payload=f'<script id="ogeStandalonePayload" type="application/octet-stream" data-sha256="{hashlib.sha256(data.encode("ascii")).hexdigest()}">{base64.b64encode(gz).decode()}</script>'
 loader=LEGACY['loader'].replace('const {assets,imports} =','const {assets,imports,sourceImages} =').replace("await import('oge:oge-geometry-guide.js');","const dataNode=document.getElementById('ogeData'); const page=JSON.parse(dataNode.textContent); page.sourceImages=sourceImages; dataNode.textContent=JSON.stringify(page);\n  await import('oge:oge-geometry-guide.js');")
 template=original_template()
 # Use the proven worksheet DOM, keep the canonical guide path and independent
 # storage identifier; unchanged geometry pages retain their exact prior bytes.
 title_number='1–5' if thematic else str(n)
 template=re.sub(r'<title>.*?</title>',lambda _:f'<title>ОГЭ №{title_number} · {html.escape(config["title"])}</title>',template,count=1)
 template=template.replace('data-exam="19"',f'data-exam="{n}" data-foundation="true" style="--oge-foundation-color:{COLORS[n-1]}"')
 template=template.replace('>№19<',f'>№{n}<').replace('Задание номер 19',f'Задание номер {n}')
 if thematic:
  template=template.replace('>№1<','>№1–5<').replace('Задание номер 1','Задания №1–5 по темам')
 elif n<=5:
  entry='https://arthur200014.github.io/testing-hosting/OGA/1/temy.html'
  template=re.sub(r'(<h1 class="oge-title">.*?</h1>)',lambda m:m[1]+f'<a id="ogeThemeEntry" class="oge-practical-entry" style="display:inline-flex;align-items:center;min-height:44px;padding:0 .6rem;color:#153a34;background:#d9eedf;border:1px solid #34705e;border-radius:.45rem;font-weight:750" href="{entry}">Уроки №1–5 по темам →</a>',template,count=1)
 template=re.sub(r'(<h1 class="oge-title">).*?(</h1>)',lambda m:m[1]+html.escape(config['title'])+m[2],template,count=1)
 template=re.sub(r'(<span class="oge-kicker">).*?(</span>)',r'\1Математика ОГЭ\2',template,count=1)
 config_json=json.dumps(config,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
 template=re.sub(r'(<script id="ogeData" type="application/json">).*?(</script>)',lambda m:m[1]+config_json+m[2],template,count=1,flags=re.S)
 template=LEGACY['preload_ref'].sub('',template)
 template=LEGACY['replace_once'](LEGACY['style_href'],lambda m:'<style id="ogeInlineCss">\n'+css+'\n</style>',template)
 if n<=5 and not thematic:
  legacy_link=r"""<script>
(() => {
 const set=new URLSearchParams(location.search).get('set');
 if(!set||!/^\d+(?:\.\d+)?$/.test(set))return;
 const link=document.querySelector('#ogeThemeEntry');
 if(!link)return;
 const target=new URL(link.href);
 target.searchParams.set('set',set);target.searchParams.set('task','__EXAM__');
 link.href=target.href;
})();
</script>""".replace('__EXAM__',str(n))
 else:
  legacy_link=''
 template=LEGACY['replace_once'](LEGACY['module_href'],lambda m:legacy_link+payload+'\n'+loader,template)
 return template.encode('utf8'),len(config['tasks'])

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--out',type=Path);p.add_argument('--check',action='store_true');p.add_argument('--in-place',action='store_true')
 p.add_argument('--thematic',action='store_true',help='also build the standalone thematic practical guide')
 p.add_argument('--draft',action='store_true',help='allow incomplete pedagogy while testing the runtime')
 p.add_argument('exam',nargs='*',type=int)
 a=p.parse_args()
 if int(bool(a.out))+int(a.check)+int(a.in_place)!=1:p.error('choose --out, --in-place, or --check')
 numbers=a.exam or list(TITLES);study=load_content()
 if not a.draft and any(not study.get(n,{}).get('theory') for n in numbers):p.error('a requested guide lacks the approved theory source')
 with tempfile.TemporaryDirectory() as d:
  modules,css=build_modules(Path(d))
  for n in numbers:
   out,total=make(n,study.get(n,{}),modules,css)
   target=(a.out or ROOT/'OGA')/str(n)/'gaid.html'
   if a.check:
    if target.read_bytes()!=out:raise SystemExit(f'Stale guide {target}')
   else:
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(out)
   print(f'№{n}: {total} source cards · {len(out):,} bytes')
 if a.thematic or not a.exam:
  curriculum=runpy.run_path(str(ROOT/'scripts/oge_practical_curriculum.py'))
  base=[convert(study.get(n,{}),n) for n in range(1,6)]
  config=curriculum['assemble']([model for model,_ in base]); files=set().union(*(files for _,files in base))
  with tempfile.TemporaryDirectory() as d:
   modules,css=build_modules(Path(d),thematic=True)
   out,total=make(1,{},modules,css,prepared=(config,files))
  target=(a.out or ROOT/'OGA')/'1'/'temy.html'
  if a.check:
   if target.read_bytes()!=out:raise SystemExit(f'Stale guide {target}')
  else:
   target.parent.mkdir(parents=True,exist_ok=True)
   target.write_bytes(out)
  print(f'№1–5: {total} cards in thematic guide · {len(out):,} bytes')

if __name__=='__main__':main()
