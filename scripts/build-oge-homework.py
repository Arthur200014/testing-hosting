#!/usr/bin/env python3
"""Build the canonical homework index and task pages from versioned OGE guide tasks."""
from oge_practical_retired import retired_practical_html
import argparse
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT/'OGA/homework/plan.json'
SOLUTIONS = ROOT/'OGA/homework/solutions.json'
PRACTICAL = ROOT/'OGA/homework/thematic-plan.json'
THEMES = {
    1:('остров','Остров ориентиров','⌖'), 2:('дороги','Дорожный атлас','↗'),
    3:('чертёж','Чертёжная мастерская','△'), 4:('дневник','Дневник расчётов','✎'),
    5:('смета','Касса и смета','₽'), 14:('звёзды','Орбиты последовательностей','✦'),
    16:('циркуль','Мастерская циркуля','◯'), 17:('лес','Лесная геометрия','◇'),
    19:('неон','Бюро доказательств','✓'),
}
LEGACY = {
    6:('Дроби',[('dz1.html','Десятичные дроби',12),('dz2.html','Обыкновенные дроби',12)]),
    7:('Остров координат',[('dz.html','Сравнение на прямой',10)]),
    8:('Дневник степеней и корней',[('dz1.html','Дневник I',10),('dz2.html','Дневник II',10)]),
    9:('Уравнения',[('dz1.html','Линейные и неполные квадратные',10),('dz2.html','Квадратные',10)]),
    10:('Кубок вероятности',[('dz.html','Вероятности',12)]),
    11:('Галактика графиков',[('dz1.html','Линейные функции',10),('dz2.html','Квадратичные и смешанные',10)]),
    12:('Морские формулы',[('dz1.html','Линейная зависимость',6),('dz2.html','Квадратичная зависимость',6)]),
    13:('Неравенства',[('dz1.html','Линейные и системы',6),('dz2.html','Метод интервалов',6),('dz3.html','Квадратные и обратные задачи',6)]),
    15:('Треугольники',[('dz1.html','Углы и линии',8),('dz2.html','Равносторонний и площади',8),('dz3.html','Пифагор и тригонометрия',8)]),
    18:('Клетчатая лаборатория',[('dz1.html','Длины, средние линии и отношения',8),('dz2.html','Площади и круги',8)]),
}
TASK_FIELDS = {'id','prototypeId','sourceId','prototypeLabel','answers','statement','svg','table','choices','choiceValues',
               'choiceSvgs','matchLabels','matchOptions','contextId'}
CONTEXT_FIELDS = {'title','text','svg','table'}
def pick(obj, fields):
    return {key: value for key, value in obj.items() if key in fields}

def load(number):
    thematic=number in range(1,6)
    path=ROOT/'OGA/1/temy.html' if thematic else ROOT/f'OGA/{number}/gaid.html'
    data=path.read_text(encoding='utf-8')
    match=re.search(r'<script id="ogeData" type="application/json">(.*?)</script>',data,re.S)
    if not match:
        raise ValueError(f'No OGE guide data for {number}')
    guide=json.loads(match[1])
    if thematic:
        # Project the new common guide onto one original number to keep the archived
        # homework plan order and identifiers as a source of reviewed tasks.
        bank=json.loads((ROOT/f'EGA/config/oge-bank-v1/bank/task{number:02d}.json').read_text(encoding='utf-8'))
        tasks={task['id']:task for task in guide['tasks'] if task['examPosition']==number}
        if set(tasks)!={task['id'] for task in bank}:
            raise ValueError(f'Thematic guide is incomplete for OGE {number}')
        guide['tasks']=[tasks[task['id']] for task in bank]
    return guide

def build_data(number, specs, solutions):
    guide=load(number)
    order=list(dict.fromkeys(t['prototypeId'] for t in guide['tasks']))
    rank={k:i for i,k in enumerate(order)}
    tasks={t['id']:t for t in guide['tasks']}
    chosen={}
    forms=[]
    collected=[]
    if not 1<=len(specs)<=5:
        raise ValueError(f'OGE {number}: expected 1–5 homework forms')
    for num,spec in enumerate(specs,1):
        ids=spec['taskIds']
        if not ids or not spec['title'].strip():
            raise ValueError(f'OGE {number}, part {num}: empty task list/title')
        for ident in ids:
            t=tasks.get(ident)
            if not t or t.get('ungraded') or t.get('sourceIssue') or not t.get('answers') or not t.get('statement') or (number<=14 and not t.get('nativeEdition')) or ident in chosen:
                raise ValueError(f'OGE {number}, part {num}: ungradable, missing, or repeated {ident}')
            collected.append(t['prototypeId'])
            answer=solutions.get(ident,{})
            if not isinstance(answer.get('rule'),str) or not answer['rule'].strip() or not isinstance(answer.get('steps'),list)                 or not answer['steps'] or not all(isinstance(step,str) and step.strip() for step in answer['steps']):
                raise ValueError(f'No worked solution for {ident}')
            chosen[ident]={**pick(t,TASK_FIELDS),'solution':answer}
        forms.append({'id':f'HW-OGE{number:02d}-GUIDE-PART{num}-MONTHLY','title':spec['title'],'taskIds':ids})
    if list(dict.fromkeys(collected))!=order or list(map(rank.get,collected))!=sorted(map(rank.get,collected)):
        raise ValueError(f'OGE {number}: skipped prototype or sequence differs from the guide')
    contexts=guide.get('contexts',{})
    available={key:pick(contexts[key],CONTEXT_FIELDS) for key in dict.fromkeys(t['contextId'] for t in chosen.values() if 'contextId' in t)}
    return {'number':number,'title':guide['title'],'forms':forms,'tasks':list(chosen.values()),'contexts':available,'theme':THEMES[number][0]}

PRACTICAL_FAMILIES = {'routes':{'1','2'}, 'tyres':{'3'}, 'plots':{'4'}, 'paper':{'5'},
                      'stoves':{'6'}, 'apartments':{'7'}, 'tariffs':{'8'}}
PRACTICAL_TITLE = 'Практические задачи'
# The first release used four routes. Map its ordered answer arrays by source ID
# without changing the existing assignment ID, URL or the journal's past scores.
PREVIOUS_PRACTICAL_CASES = {'routes': ('1.2','1.5','2.1','2.3')}

def build_thematic(numbered, specs):
    if [spec['slug'] for spec in specs] != list(PRACTICAL_FAMILIES):
        raise ValueError('Thematic homework must cover the seven practical topics in guide order')
    guides={d['number']:d for d in numbered if d['number'] in range(1,6)}
    by_case={}
    for number, guide in guides.items():
        for task in guide['tasks']:
            ctx=task['contextId']
            slot=(ctx,number)
            if slot in by_case:
                raise ValueError(f'Two reviewed tasks in context {ctx} for №{number}')
            by_case[slot]=(task,guide['contexts'][ctx])
    selected={}
    contexts={}
    forms=[]
    for spec in specs:
        slug=spec['slug']
        case_ids=spec['contextIds']
        families=PRACTICAL_FAMILIES[slug]
        if len(case_ids)!=2 or len(set(case_ids))!=2 or not spec['title'].strip():
            raise ValueError(f'Theme {slug} needs exactly two distinct complete source variants')
        if {ctx.split('.')[0] for ctx in case_ids}!=families:
            raise ValueError(f'Theme {slug} must retain all of its guide subtypes')
        ids=[]
        for ctx in case_ids:
            reference=None
            for number in range(1,6):
                item=by_case.get((ctx,number))
                if not item:
                    raise ValueError(f'{slug}, context {ctx}: no reviewed source item for №{number}')
                task,material=item
                if reference is not None and reference!=material:
                    raise ValueError(f'{slug}, context {ctx}: condition changes within its №1–5 set')
                if task['id'] in selected:
                    raise ValueError(f'Thematic homework repeats {task["id"]}')
                reference=material
                selected[task['id']]={**task,'examNumber':number}
                ids.append(task['id'])
            contexts[ctx]=reference
        form={'id':f'HW-OGE01-PRACTICE-{slug.upper()}-MONTHLY',
              'slug':slug,'title':spec['title'],'taskIds':ids}
        if previous:=PREVIOUS_PRACTICAL_CASES.get(slug):
            form['previousTaskIds']=[by_case[(ctx,n)][0]['id'] for ctx in previous for n in range(1,6)]
        forms.append(form)
    # The integer is the shared reporting anchor; every task carries its true examNumber.
    return {'number':1,'title':PRACTICAL_TITLE,'forms':forms,'tasks':list(selected.values()),
            'contexts':contexts,'theme':'остров','thematic':True}

def start(title, relative, *, reference=False):
    reference_css=f'<link rel="stylesheet" href="{relative}shared/interactive/v1/oge-reference.css">' if reference else ''
    return f'''<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<link rel="stylesheet" href="{relative}shared/interactive/v1/oge-homework.css">{reference_css}</head>'''

def number_html(data):
    n=data['number']
    theme,theme_name,icon=THEMES[n]
    payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    forms=''.join(f'<a href="?form={idx}">ДЗ {idx}. {html.escape(f["title"])}</a>' for idx,f in enumerate(data['forms'],1))
    return start(f'Домашняя работа ОГЭ №{n}: {data["title"]}','../../',reference=True)+f'''
<body data-homework-theme="{theme}">
<header class="homework-header"><nav class="homework-top-nav" aria-label="Навигация"><a href="../homework.html">Все домашние работы</a><a href="gaid.html">Открыть гайд №{n}</a><button type="button" class="homework-reference-trigger" id="homeworkReference" aria-haspopup="dialog">Справочные</button></nav>
<div class="homework-theme-line"><span class="homework-theme-badge" aria-hidden="true">{icon}</span><div><p class="homework-eyebrow">{html.escape(theme_name)} · Практика по гайду</p><h1>ОГЭ №{n}. {html.escape(data['title'])}</h1></div></div>
<nav class="homework-parts" id="homeworkParts" aria-label="Части домашней работы">{forms}</nav></header>
<main id="homeworkHost"><noscript>Для выполнения и отправки домашней работы нужен JavaScript.</noscript></main>
<script id="homeworkData" type="application/json">{payload}</script>
<script type="module" src="../../shared/interactive/v1/oge-homework.js"></script>
</body></html>
'''

def thematic_html(data):
    payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    forms=''.join(f'<a href="?theme={f["slug"]}">{html.escape(f["title"])}</a>' for f in data['forms'])
    return start('Домашние работы ОГЭ №1–5 по темам','../',reference=True)+f'''
<body data-homework-theme="остров">
<header class="homework-header"><nav class="homework-top-nav" aria-label="Навигация"><a href="homework.html">Все домашние работы</a><a id="homeworkGuide" href="1/temy.html">Тематический гайд №1–5</a><button type="button" class="homework-reference-trigger" id="homeworkReference" aria-haspopup="dialog">Справочные</button></nav>
<div class="homework-theme-line"><span class="homework-theme-badge" aria-hidden="true">⌖</span><div><p class="homework-eyebrow">Практика по сюжетам</p><h1>ОГЭ №1–5. Домашние работы по темам</h1></div></div>
<nav class="homework-parts" id="homeworkParts" aria-label="Темы домашней работы">{forms}</nav></header>
<main id="homeworkHost"><noscript>Для выполнения и отправки домашней работы нужен JavaScript.</noscript></main>
<script id="homeworkData" type="application/json">{payload}</script>
<script type="module" src="../shared/interactive/v1/oge-homework.js"></script>
</body></html>
'''

def index_html(collection, thematic):
    cards={}
    for d in collection:
        n=d['number']
        if n in range(1,6):
            continue
        forms=''.join(f'<li><a href="{n}/homework.html?form={i}">ДЗ {i}. {html.escape(f["title"])}</a>'
                      f'<small>Заданий: {len(f["taskIds"])}</small></li>' for i,f in enumerate(d['forms'],1))
        cards[n]=f'<section class="homework-index-card" id="homework-{n}"><h3><a href="{n}/homework.html">№{n}. {html.escape(d["title"])}</a></h3><ol>{forms}</ol></section>'
    for n,(title, forms) in LEGACY.items():
        links=[]
        for path,label,count in forms:
            if not (ROOT/f'OGA/{n}/{path}').exists():
                raise ValueError(f'Homework link OGA/{n}/{path} not found')
            links.append(f'<li><a href="{n}/{path}">{html.escape(label)}</a><small>Заданий: {count}</small></li>')
        cards[n]=f'<section class="homework-index-card" id="homework-{n}"><h3>№{n}. {html.escape(title)}</h3><ol>{"".join(links)}</ol></section>'
    topics=''.join(f'<li><a href="homework-1-5.html?theme={f["slug"]}">{html.escape(f["title"])}</a>'
                   f'<small>Комплектов: {len(f["taskIds"])//5} · заданий: {len(f["taskIds"])}</small></li>'
                   for f in thematic['forms'])
    topics_card=f'<section class="homework-index-card" id="homework-themed"><h3><a href="homework-1-5.html">№1–5. Практические задачи</a></h3><ol>{topics}</ol></section>'
    numbers=''.join(f'<a href="#homework-{n}">{n}</a>' for n in sorted(cards))
    return start('Домашние работы ОГЭ','../')+'''
<body class="homework-directory"><header class="homework-header"><p class="homework-eyebrow">ОГЭ · Математика</p><h1>Домашние работы</h1>
<p>Выбери номер и домашнюю работу. Для №1–5 выбери сюжет: в каждом комплекте пять заданий с одним условием.</p>
<nav class="homework-parts" aria-label="Перейти к номеру"><a href="#homework-themed">1–5</a>'''+numbers+'''</nav></header>
<main><h2 class="homework-index-heading">Все задания ОГЭ №1–19</h2><div class="homework-catalog">'''+topics_card+''.join(cards[n] for n in sorted(cards))+'''</div></main>
</body></html>
'''

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--plan',type=Path,default=PLAN)
    args=parser.parse_args()
    plans=json.loads(args.plan.read_text(encoding='utf-8'))
    if set(plans)!={str(n) for n in THEMES} or set(THEMES)&set(LEGACY) or set(THEMES)|set(LEGACY)!=set(range(1,20)):
        raise SystemExit('Новые формы разрешены только для номеров без старых форм')
    solutions=json.loads(SOLUTIONS.read_text(encoding='utf-8'))
    selected=[ident for specs in plans.values() for f in specs for ident in f['taskIds']]
    if len(set(selected))!=len(selected) or set(selected)!=set(solutions):
        raise SystemExit('Нужно ровно одно решение для каждой выбранной задачи')
    collection=[build_data(n,plans[str(n)],solutions) for n in THEMES]
    thematic=build_thematic(collection,json.loads(PRACTICAL.read_text(encoding='utf-8')))
    outputs={ROOT/'OGA/homework.html':index_html(collection,thematic),
             ROOT/'OGA/homework-1-5.html':thematic_html(thematic)}
    outputs.update({ROOT/f'OGA/{d["number"]}/homework.html':
                    retired_practical_html(d["number"],"homework") if d["number"] in range(1,6) else number_html(d)
                    for d in collection})
    for path,body in outputs.items():
        raw=body.encode('utf-8')
        if args.check:
            if not path.exists() or path.read_bytes()!=raw:
                raise SystemExit(f'Stale generated file: {path}')
        else:
            path.write_bytes(raw)
    active=[d for d in collection if d['number'] not in range(1,6)]
    print(f'{len(thematic["forms"])} thematic assignments; {sum(len(d["forms"]) for d in active)} active numbered forms; 5 retired entry points')
if __name__=='__main__':
    main()
