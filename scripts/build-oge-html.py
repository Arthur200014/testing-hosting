#!/usr/bin/env python3
"""Bundle the five public OGE slides into independent browser-openable files.

python3 build-oge-html.py --source /path/to/testing-hosting --out /path/to/output
No installation, external packages, or network access required by the builder.
Shared lessons/profile verification still require the real online service.
"""
from argparse import ArgumentParser
import base64
import collections
import gzip
import hashlib
import json
import mimetypes
from pathlib import Path
import re

assets_base = 'shared/interactive/v1'
exams = range(15, 20)
local_module = r'\./([\w./-]+\.m?js)(?:\?[^\'"]*)?'
direct = re.compile(r'''((?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+))(?P<quote>['"])''' + local_module + r'(?P=quote)')
dynamic = {
    'oge-geometry-guide.js': {'src': 5},
    'oge-fuel-race.js': {'moduleUrl': 1},
    'oge-lesson-surprise.js': {'entry': 1},
    'oge-quest.js': {'artSrc': 1, 'entry': 1},
}
computed_name = {
    'oge-geometry-guide.js': ['oge-lesson-surprise.js','oge-reference.js','oge-theory.js','oge-quest.js','oge-geometry-lab.js'],
    'oge-fuel-race.js': ['oge-lesson-surprise.js'],
    'oge-lesson-surprise.js': ['oge-surprise-photo.js'],
    'oge-quest.js': ['oge-quest-art.js','oge-lesson-surprise.js'],
}
local_url = re.compile(r'new URL\(\s*(\'\./[^\r\n,]+?),\s*import\.meta\.url\s*\)\.href')
styles_import = re.compile(r'''(?m)^\s*@import\s+(["'])(?:\./)?([\w./-]+\.css)(?:\?[^'"]*)?\1\s*;''')
module_href = re.compile(r'<script\s+type="module"\s+src="[^"]*/oge-geometry-guide\.js(?:\?[^"]*)?"\s*>\s*</script>', re.I)
style_href = re.compile(r'<link\s+rel="stylesheet"\s+href="[^"]*/oge-geometry-guide\.css(?:\?[^"]*)?"\s*>', re.I)
preload_ref = re.compile(r'<link\s+rel="modulepreload"\s+href="[^"]*/oge-geometry-guide\.js(?:\?[^"]*)?"\s*>\s*', re.I)
public = 'https://arthur200014.github.io/testing-hosting/OGA/'
postcards = {15:'madagascar',16:'lighthouse',17:'glider',18:'grid',19:'tiles'}

def b64(data, mime):
    return 'data:' + mime + ';base64,' + base64.b64encode(data).decode('ascii')

def packed(mapping):
    return json.dumps(mapping,ensure_ascii=True,separators=(',',':'),sort_keys=True).replace('<','\\u003c')

def replace_once(pattern, make, text):
    updated, count = pattern.subn(make, text)
    if count != 1:
        raise ValueError(f'Expected exactly one match, got {count}: {pattern.pattern}')
    return updated

def leaves(root, name, stack=()):
    if name in stack:
        raise ValueError('Cyclic CSS: ' + '/'.join(stack + (name,)))
    raw = (root/name).read_text(encoding='utf-8')
    output = styles_import.sub(lambda m:leaves(root,m[2],stack+(name,)),raw)
    if re.search(r'(?m)^\s*@import',output) or re.search(r'''url\(\s*['"]?(?!data:|#)[\w/.]''',output):
        raise ValueError('Unsupported external CSS resource in ' + name)
    return output

def compiled_modules(root, *, rewrite_quest_link=True):
    modules = {}
    pending = collections.deque(['oge-geometry-guide.js'])
    while pending:
        name = pending.popleft()
        if 'oge:'+name in modules:
            continue
        if not re.fullmatch(r'[\w.-]+\.m?js',name):
            raise ValueError('Unexpected local module path ' + name)
        text = (root/name).read_text(encoding='utf-8')
        def rewrite_direct(match):
            dep = match[3]
            pending.append(dep)
            return match[1] + match[2] + 'oge:' + dep + match[2]
        text = direct.sub(rewrite_direct,text)
        loader = dynamic.get(name,{})
        for variable,count in loader.items():
            text,n = re.subn(r'\bimport\(\s*'+variable+r'\s*\)',f'import(packModule({variable}))',text)
            if n != count:
                raise ValueError(f'Dynamic import count drifted in {name}: {variable}: {n} != {count}')
        if loader:
            deps = computed_name[name]
            pending.extend(deps)
            text = "const packModule=href=>'oge:'+href.slice(2).split('?')[0];\n" + text
        if name == 'oge-geometry-guide.js' and rewrite_quest_link:
            hosted = "('"+public+"'+config.exam+'/gaid.html')"
            text,n = re.subn(r'createQuestRouteLink\(location\.href,ids,config\.exam\)',
                'createQuestRouteLink('+hosted+',ids,config.exam)',text)
            if n != 1:
                raise ValueError('Quest sharing entry drifted')
        text,n = local_url.subn(r'packAsset(\1)',text)
        if n:
            text = ("const packAsset=href=>{const key=href.slice(2).split('?')[0],"
                "value=JSON.parse(document.getElementById('ogeEmbeddedAssets').textContent)[key];"
                "if(!value)throw new Error('В гайд не включён ресурс '+key);return value;};\n") + text
        if re.search(r'''\b(?:from\s+|import\s*\(\s*|import\s+)['"]\./''',text) or re.search(
            r'\bimport\(\s*(?!packModule\()[a-zA-Z_$][\w$]*',text):
            raise ValueError('Unpackaged import in '+name)
        modules['oge:'+name] = b64(text.encode('utf-8'),'text/javascript')
    return modules

bundle_marker = re.compile(
    r'<!-- OGE-STANDALONE:(CSS|RUNTIME|PRELOAD):BEGIN ([A-Za-z0-9+/=]+) -->.*?'
    r'<!-- OGE-STANDALONE:\1:END -->', re.S
)
begin_marker = '<!-- OGE-STANDALONE:'

def wrap(kind, original, content):
    token = base64.b64encode(original.encode('utf-8')).decode('ascii')
    return f'{begin_marker}{kind}:BEGIN {token} -->\n{content}\n{begin_marker}{kind}:END -->'

def unpackSource(page):
    restored = bundle_marker.sub(lambda m:base64.b64decode(m[2],validate=True).decode('utf-8'),page)
    if begin_marker in restored:
        raise ValueError('Malformed standalone generated section')
    return restored

loader = r"""<script>
(async () => {
  const packed = document.getElementById('ogeStandalonePayload').textContent.trim();
  const bytes = Uint8Array.from(atob(packed), char => char.charCodeAt(0));
  const decoded = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const {assets,imports} = await new Response(decoded).json();
  const make = (type,id,text) => {
    const node = document.createElement('script');
    node.type = type;
    if (id) node.id = id;
    node.textContent = text;
    return node;
  };
  document.body.append(make('application/json','ogeEmbeddedAssets',JSON.stringify(assets)));
  document.head.append(make('importmap','ogeEmbeddedModules',JSON.stringify({imports})));
  await import('oge:oge-geometry-guide.js');
})().catch(error => {
  console.error(error);
  document.getElementById('ogeResult').textContent =
    'Не удалось открыть встроенный гайд. Попробуйте открыть файл в актуальном браузере.';
});
</script>"""

def build(source,out,selected,unpack,check):
    root = source/assets_base
    if not unpack:
        css = leaves(root,'oge-geometry-guide.css')
        embeds = {'oge-geometry-guide.css':b64(css.encode('utf-8'),'text/css')}
        for name in ('oge-reference.css','oge-quest.css','oge-reference-pages/algebra.svg','oge-reference-pages/geometry.svg'):
            mime = mimetypes.guess_type(name)[0]
            embeds[name] = b64((root/name).read_bytes(),mime)
        modules = compiled_modules(root)
        if '</style' in css.lower():
            raise ValueError('Invalid embedded CSS')
    interim = []
    for exam in selected:
        original = source/f'OGA/{exam}/gaid.html'
        # decode() preserves original line endings and bank content byte for byte.
        page=unpackSource(original.read_bytes().decode('utf-8'))
        bank=re.search(r'<script id="ogeData" type="application/json">(.*?)</script>',page,re.S)
        if not bank or json.loads(bank[1]).get('exam') != exam:
            raise ValueError(f'Missing embedded bank for guide {exam}')
        if not unpack:
            unchanged=page
            page=preload_ref.sub(lambda m:wrap('PRELOAD',m[0],''),page)
            page=replace_once(style_href,lambda m:wrap('CSS',m[0],'<style id="ogeInlineCss">\n'+css+'\n</style>'),page)
            postcard='oge-quest-media/'+postcards[exam]+'.webp'
            payload=packed({'assets':{**embeds,postcard:b64((root/postcard).read_bytes(),'image/webp')},'imports':modules})
            digest=hashlib.sha256(payload.encode('ascii')).hexdigest()
            gz=bytearray(gzip.compress(payload.encode('ascii'),compresslevel=9,mtime=0))
            gz[9]=255 # Standardise the gzip OS byte across Python versions.
            compressed=base64.b64encode(gz).decode('ascii')
            packed_tag=f'<script id="ogeStandalonePayload" type="application/octet-stream" data-sha256="{digest}">{compressed}</script>'
            page=replace_once(module_href,lambda m:wrap('RUNTIME',m[0],packed_tag+'\n'+loader),page)
            if unpackSource(page)!=unchanged:
                raise ValueError(f'Guide {exam}: changes outside generated sections')
        target=out/f'OGE-{exam}.html' if out is not None else original
        interim.append((target,page,len(json.loads(bank[1])['tasks'])))
    if check:
        stale=[str(target) for target,page,_ in interim if target.read_bytes()!=page.encode('utf-8')]
        if stale:
            raise SystemExit('Rebuild with --in-place: ' + ', '.join(stale))
        print(f'{len(interim)} canonical OGE guides match generated bytes.')
        return
    for target,page,total in interim:
        target.parent.mkdir(parents=True,exist_ok=True)
        tmp=target.with_suffix('.html.tmp')
        tmp.write_bytes(page.encode('utf-8'))
        tmp.replace(target)
        print(f'{target} · {target.stat().st_size:,} bytes · {total} bank cards')

if __name__ == '__main__':
    p=ArgumentParser(description=__doc__)
    p.add_argument('--source',type=Path,required=True)
    output=p.add_mutually_exclusive_group(required=True)
    output.add_argument('--out',type=Path)
    output.add_argument('--in-place',action='store_true')
    p.add_argument('--unpack',action='store_true',help='restore original stylesheet/module tags')
    p.add_argument('--check',action='store_true',help='verify canonical files without writing; use with --in-place')
    p.add_argument('exam',type=int,nargs='*')
    args=p.parse_args()
    selected=args.exam or list(exams)
    if any(n not in exams for n in selected) or len(set(selected))!=len(selected):
        p.error('Choose distinct exam numbers 15–19')
    if args.check and (not args.in_place or args.unpack):
        p.error('--check requires --in-place without --unpack')
    build(args.source,args.out,selected,args.unpack,args.check)
