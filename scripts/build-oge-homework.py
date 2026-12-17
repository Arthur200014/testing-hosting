#!/usr/bin/env python3
"""Build the canonical homework index and task pages from versioned OGE guide tasks."""
import argparse
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT/'OGA/homework/plan.json'
TASK_FIELDS = {'id','prototypeId','sourceId','prototypeLabel','answers','statement','svg','table','choices','choiceValues',
               'choiceSvgs','matchLabels','matchOptions','contextId'}
CONTEXT_FIELDS = {'title','text','svg','table'}
def pick(obj, fields):
    return {key: value for key, value in obj.items() if key in fields}

def load(number):
    data = (ROOT/f'OGA/{number}/gaid.html').read_text(encoding='utf-8')
    match = re.search(r'<script id="ogeData" type="application/json">(.*?)</script>', data, re.S)
    if not match:
        raise ValueError(f'No OGE guide data for {number}')
    return json.loads(match[1])

def build_data(number, specs):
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
            chosen[ident]=pick(t,TASK_FIELDS)
        forms.append({'id':f'HW-OGE{number:02d}-GUIDE-PART{num}-MONTHLY','title':spec['title'],'taskIds':ids})
    if list(dict.fromkeys(collected))!=order or list(map(rank.get,collected))!=sorted(map(rank.get,collected)):
        raise ValueError(f'OGE {number}: skipped prototype or sequence differs from the guide')
    contexts=guide.get('contexts',{})
    available={key:pick(contexts[key],CONTEXT_FIELDS) for key in dict.fromkeys(t['contextId'] for t in chosen.values() if 'contextId' in t)}
    return {'number':number,'title':guide['title'],'forms':forms,'tasks':list(chosen.values()),'contexts':available}

def start(title, relative):
    return f'''<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<link rel="stylesheet" href="{relative}shared/interactive/v1/oge-homework.css"></head>'''

def number_html(data):
    n=data['number']
    payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    forms=''.join(f'<a href="?form={idx}">ДЗ {idx}. {html.escape(f["title"])}</a>' for idx,f in enumerate(data['forms'],1))
    return start(f'Домашняя работа ОГЭ №{n}: {data["title"]}','../../')+f'''
<body>
<header class="homework-header"><nav aria-label="Навигация"><a href="../homework.html">Все домашние работы</a><a href="gaid.html">Открыть гайд №{n}</a></nav>
<p class="homework-eyebrow">Практика по порядку гайда</p><h1>ОГЭ №{n}. {html.escape(data['title'])}</h1>
<nav class="homework-parts" id="homeworkParts" aria-label="Части домашней работы">{forms}</nav></header>
<main id="homeworkHost"><noscript>Для выполнения и отправки домашней работы нужен JavaScript.</noscript></main>
<script id="homeworkData" type="application/json">{payload}</script>
<script type="module" src="../../shared/interactive/v1/oge-homework.js"></script>
</body></html>
'''

def index_html(collection):
    rows=[]
    for d in collection:
        n=d['number']
        forms=''.join(f'<li><a href="{n}/homework.html?form={i}">ДЗ {i}. {html.escape(f["title"])}</a>'
                      f'<small>{len(f["taskIds"])} заданий</small></li>' for i,f in enumerate(d['forms'],1))
        rows.append(f'<section class="homework-index-card"><h2><a href="{n}/homework.html">№{n}. {html.escape(d["title"])}</a></h2><ol>{forms}</ol></section>')
    return start('Домашние работы ОГЭ','../')+'''
<body><header class="homework-header"><p class="homework-eyebrow">ОГЭ · Математика</p><h1>Домашние работы №1–19</h1>
<p>Выбери номер и часть. В каждом номере новые прототипы идут в том же порядке, что и в гайде.</p></header>
<main class="homework-catalog">'''+''.join(rows)+'''</main>
</body></html>
'''

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--plan',type=Path,default=PLAN)
    args=parser.parse_args()
    plans=json.loads(args.plan.read_text(encoding='utf-8'))
    if set(plans)!={str(n) for n in range(1,20)}:
        raise SystemExit('План должен покрывать номера 1–19')
    collection=[build_data(n,plans[str(n)]) for n in range(1,20)]
    outputs={ROOT/'OGA/homework.html':index_html(collection)}
    outputs.update({ROOT/f'OGA/{d["number"]}/homework.html':number_html(d) for d in collection})
    for path,body in outputs.items():
        raw=body.encode('utf-8')
        if args.check:
            if not path.exists() or path.read_bytes()!=raw:
                raise SystemExit(f'Stale generated file: {path}')
        else:
            path.write_bytes(raw)
    print(f'{len(collection)} numbers, {sum(len(d["forms"]) for d in collection)} forms, {sum(len(d["tasks"]) for d in collection)} tasks')
if __name__=='__main__':
    main()
