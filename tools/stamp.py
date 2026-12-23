#!/usr/bin/env python3
"""Puts one version tag (?v=...) on every script, style and module import of the site.

Phones keep files for up to 10 minutes (GitHub Pages). Without a tag a phone can mix a new page with an
old script (that happened on the DJ screen on 23.12). With the tag, a new page always asks for the
scripts of its own version, and an old page keeps using its old scripts, so the two always match.
Run before every commit: python3 tools/stamp.py
"""
import hashlib, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
TAG = re.compile(r'\?v=[0-9a-f]+')
files = sorted([*root.glob('assets/*.js'), *root.glob('assets/*.css'), *root.glob('assets/vendor/*.js'), *root.glob('gas/*.js'), *root.glob('*.html')])
h = hashlib.sha1()
for f in files:
    h.update(f.name.encode()); h.update(TAG.sub('', f.read_text(encoding='utf-8')).encode())
v = h.hexdigest()[:8]

def tag(m):
    return m.group(1) + '?v=' + v + m.group(3)

rules = [
    (root.glob('*.html'), re.compile(r'((?:src|href)="assets/[\w./-]+\.(?:js|css))(\?v=[0-9a-f]+)?(")')),
    ([*root.glob('assets/*.js'), *root.glob('assets/vendor/*.js')], re.compile(r"(from '\./[\w./-]+\.js)(\?v=[0-9a-f]+)?(')")),
    ([root / 'assets/core.js'], re.compile(r"('gas/(?:mock|Code)\.js)(\?v=[0-9a-f]+)?(')")),
]
changed = 0
for paths, rx in rules:
    for f in paths:
        t = f.read_text(encoding='utf-8')
        n = rx.sub(tag, t)
        if n != t:
            f.write_text(n, encoding='utf-8'); changed += 1
print('version', v, '·', changed, 'files tagged')
