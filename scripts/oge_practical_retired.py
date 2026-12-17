"""Minimal bookmark forwarding pages for retired number-first OGE №1–5."""

def retired_practical_html(number, kind):
    if not 1 <= number <= 5 or kind not in ('guide', 'homework'):
        raise ValueError('Only old OGE №1–5 practical pages may be retired')
    title = 'Тематический гайд №1–5' if kind == 'guide' else 'Домашние работы №1–5 по темам'
    url = '../1/temy.html' if kind == 'guide' else '../homework.html#homework-themed'
    story = ('Материалы теперь организованы по темам. В каждом комплекте пять заданий к одному условию.'
             if kind == 'guide' else
             'Прежние домашние работы по отдельным номерам закрыты. Выберите тему в каталоге. Уже отправленные результаты сохраняются в журнале.')
    redirect = r"""
 const set=new URLSearchParams(location.search).get('set');
 if(set && /^\d{1,2}(?:\.\d{1,2})?$/.test(set)){
   target.searchParams.set('set',set);
   target.searchParams.set('task','__EXAM__');
 }
""".replace('__EXAM__', str(number)) if kind == 'guide' else ''
    return f'''<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>{title}</title></head>
<body><main><h1>{title}</h1><p>{story}</p><p><a id="ogeReplacement" href="{url}">Открыть актуальные материалы</a></p></main>
<script>
(() => {{
 const link=document.getElementById('ogeReplacement');
 const target=new URL(link.href);
{redirect} link.href=target.href;
 location.replace(target.href);
}})();
</script></body></html>
'''
