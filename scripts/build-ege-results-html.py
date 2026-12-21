#!/usr/bin/env python3
"""Refresh the shared results modules embedded in downloadable ЕГЭ games.

Register new pages in scripts/ege-results-pages.json, then run
python3 scripts/build-ege-results-html.py; add --check to verify bundle bytes.
The registry CI also checks that no tracked portable page was left off the list.
Play HTML directly from disk without neighboring files. Only the original
provider needs a connection, for student code validation and reporting.
"""
import argparse
import base64
import gzip
import json
from pathlib import Path
import re
import subprocess

REGISTRY = 'scripts/ege-results-pages.json'
PAGE_PATH = re.compile(r'EGA/[0-9]+/[^/\\]+\.html')
MODULE_NAME = re.compile(r'[\w.-]+\.m?js')
START_MARKER = '<!-- EGE-RESULTS-RUNTIME:BEGIN -->'
MODULE_DIR = 'shared/interactive/v1'
PREFIX = 'ege-results:'
MARKER = re.compile(
    r'(<!-- EGE-RESULTS-RUNTIME:BEGIN -->).*?(<!-- EGE-RESULTS-RUNTIME:END -->)', re.S
)
LOCAL = re.compile(
    r'''(\b(?:from\s+|import\s*(?:\(\s*)?))(['"])\./([\w.-]+\.m?js)\2'''
)


def unique_keys(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f'Duplicate results registry path: {key}')
        result[key] = value
    return result


def registered_pages(root):
    pages = json.loads((root / REGISTRY).read_text(encoding='utf-8'), object_pairs_hook=unique_keys)
    if not isinstance(pages, dict) or not pages:
        raise ValueError('Expected a non-empty ЕГЭ results registry')
    for page, entries in pages.items():
        if not PAGE_PATH.fullmatch(page) or not (root / page).resolve().is_relative_to(root):
            raise ValueError(f'Invalid ЕГЭ results page: {page}')
        if not isinstance(entries, list) or not entries or any(
            not isinstance(name, str) or not MODULE_NAME.fullmatch(name) for name in entries
        ) or len(set(entries)) != len(entries):
            raise ValueError(f'Invalid module entry list for {page}')
    return pages


def verify_registry(root, pages):
    # Check Git's tracked sources rather than untracked download copies or a
    # caller's optional sparse checkout. Match the marker as a complete line.
    result = subprocess.run(
        ['git', '-C', str(root), 'grep', '--cached', '-l', '-z', '-G',
         '-e', '^' + START_MARKER + '$', '--', ':(glob)EGA/[0-9]*/*.html'],
        capture_output=True, check=False,
    )
    if result.returncode not in (0, 1):
        raise SystemExit('Could not inspect tracked ЕГЭ results markers: ' + result.stderr.decode(errors='replace'))
    packed = set(filter(None, result.stdout.decode('utf-8').split('\0')))
    if set(pages) != packed:
        missing = ', '.join(sorted(packed - set(pages))) or 'none'
        extra = ', '.join(sorted(set(pages) - packed)) or 'none'
        raise SystemExit(f'ЕГЭ results registry mismatch: missing: {missing}; extra: {extra}')
    print(f'{len(packed)} tracked ЕГЭ results pages are registered')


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
    parser.add_argument('--check-registry', action='store_true', help='check all marked pages in the Git index')
    args = parser.parse_args()
    if args.check_registry and not args.check:
        parser.error('--check-registry requires --check')
    root = Path(__file__).resolve().parents[1]
    pages = registered_pages(root)
    if args.check_registry:
        verify_registry(root, pages)
    for page, entry in pages.items():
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
    print(f'{len(pages)} ЕГЭ HTML results bundle(s) match shared modules')


if __name__ == '__main__':
    main()
