#!/usr/bin/env python3
"""Refresh the shared results modules embedded in downloadable ЕГЭ games.

Run python3 scripts/build-ege-results-html.py; add --check for CI.
Play HTML directly from disk without neighboring files. Only the original
provider needs a connection, for student code validation and reporting.
"""
import argparse
import base64
import gzip
import json
from pathlib import Path
import re

PAGES = {
    'EGA/11/сбор.html': ('personal-game-results.js',),
    'EGA/12/formula.html': ('platform-data.js', 'realtime-result-queue.js'),
    'EGA/12/mix.html': ('personal-game-results.js',),
    'EGA/12/флэшбэк.html': ('personal-game-results.js',),
}
MODULE_DIR = 'shared/interactive/v1'
PREFIX = 'ege-results:'
MARKER = re.compile(
    r'(<!-- EGE-RESULTS-RUNTIME:BEGIN -->).*?(<!-- EGE-RESULTS-RUNTIME:END -->)', re.S
)
LOCAL = re.compile(
    r'''(\b(?:from\s+|import\s*(?:\(\s*)?))(['"])\./([\w.-]+\.m?js)\2'''
)


def portable_modules(root, entry):
    imports = {}
    pending = list(entry)
    while pending:
        name = pending.pop()
        specifier = PREFIX + name
        if specifier in imports:
            continue
        source = (root / MODULE_DIR / name).read_text(encoding='utf-8')

        def rewrite(match):
            prefix, quote, dependency = match.groups()
            pending.append(dependency)
            return prefix + quote + PREFIX + dependency + quote

        body = LOCAL.sub(rewrite, source)
        # This graph is the deliberately network-independent, personal-data
        # slice; fail on a new external or computed module until reviewed.
        checked = re.sub(r'(?m)^\s*//.*$', '', body)
        for match in re.finditer(r'''\b(?:from\s+|import\s*(?:\(\s*)?)(['"])([^'"]+)\1''', checked):
            if not match[2].startswith(PREFIX):
                raise ValueError(f'Unsupported import in {name}: {match[2]}')
        if re.search(r'''\bimport\(\s*[^'"]''', checked):
            raise ValueError(f'Unexpected computed import in {name}')
        imports[specifier] = 'data:text/javascript;base64,' + base64.b64encode(body.encode()).decode('ascii')
    payload = json.dumps({'imports': imports}, separators=(',', ':'), sort_keys=True).encode('ascii')
    zipped = bytearray(gzip.compress(payload, compresslevel=9, mtime=0))
    zipped[9] = 255
    return base64.b64encode(zipped).decode('ascii')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    for page, entry in PAGES.items():
        packed = portable_modules(root, entry)
        file = root / page
        original = file.read_bytes().decode('utf-8')
        tag = f'<script id="egeResultsModules" type="application/octet-stream">{packed}</script>'
        updated, marks = MARKER.subn(lambda m: f'{m[1]}\n{tag}\n{m[2]}', original)
        if marks != 1:
            raise SystemExit(f'Expected one generated results section in {page}, got {marks}')
        if args.check and updated != original:
            raise SystemExit(f'{page} needs a rebuild: python3 scripts/build-ege-results-html.py')
        if not args.check:
            file.write_bytes(updated.encode('utf-8'))
    print(f'{len(PAGES)} ЕГЭ HTML results bundle(s) match shared modules')


if __name__ == '__main__':
    main()
