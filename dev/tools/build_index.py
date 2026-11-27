import re, sys, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src')
src = open(os.path.join(ROOT, 'Index.src.html'), encoding='utf8').read()
css = open(os.path.join(ROOT, '_base.css'), encoding='utf8').read()
assert src.count('/*BASE_CSS*/') == 1
out = src.replace('/*BASE_CSS*/', css)
bad = []
for m in re.finditer(r'<script[^>]*>(.*?)</script>', out, re.S):
    body = m.group(1)
    for tok in ('//', '/*'):
        i = body.find(tok)
        while i >= 0:
            line = out[:m.start(1) + i].count('\n') + 1
            bad.append((tok, line, body[max(0, i-40):i+40].replace('\n', ' ')))
            i = body.find(tok, i + 1)
if bad:
    for b in bad[:20]: print('FORBIDDEN', b)
    sys.exit(1)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'index.html')
open(OUT, 'w', encoding='utf8').write(out)
print('built', out.count('\n') + 1, 'lines')
