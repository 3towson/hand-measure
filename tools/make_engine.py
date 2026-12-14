"""Build ios/HandMeasure/Engine/engine.html (the app's calculation page) from the LiDAR web page index.html.

The measuring code lives once, in index.html at the repo root, which is also the GitHub Pages page. This script keeps
its results table and measuring functions, drops the zip/video reading and MediaPipe parts the app does not need,
and adds tools/engine_main.js, which reads a scan saved by the app. Run it after every change to index.html:

    python tools/make_engine.py
"""
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'index.html')
DST = os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine', 'engine.html')
MAIN = os.path.join(ROOT, 'tools', 'engine_main.js')
src = open(SRC, encoding='utf-8').read().replace('\r\n', '\n'); L = src.split('\n')
def find(prefix, start=0):
    for i in range(start, len(L)):
        if L[i].startswith(prefix): return i
    raise SystemExit('missing ' + prefix)
i_out = find('<section id="out">')
out_style = max(i for i in range(i_out) if L[i].startswith('<style>'))
body = find('<body>')
css2_end = find('</style>', body)                     # page CSS that sits right after <body>
head = '\n'.join(L[:css2_end + 1]).replace('<meta name="claude:search"', '<meta name="x-note"')
head = head.replace('<title>วัดมือด้วย LiDAR</title>', '<title>ผลวัดมือ</title>')
j = i_out; depth = 0
while True:
    depth += L[j].count('<section') - L[j].count('</section>')
    if depth == 0: break
    j += 1
out_html = '\n'.join(L[out_style:j + 1])
script_start = find('<script>', j)
js = '\n'.join(L[script_start + 2:])
def cut(js, a, b):
    i = js.index(a); k = js.index(b, i); return js[:i] + js[k:]
js = js.replace("const MP_FILES = {'hands.binarypb': 'mp_hands_graph.wasm', 'hand_landmark_full.tflite': 'mp_hand_landmark_full.wasm', 'hands_solution_packed_assets.data': 'mp_hands_assets.wasm'};\n", '')
js = cut(js, '// ------------------------------------------------------------------ zip', '// ------------------------------------------------------------------ small maths')
js = cut(js, '// ------------------------------------------------------------------ dataset', '// ------------------------------------------------------------------ geometry')
js = js[:js.index('// ------------------------------------------------------------------ main flow')]
main = open(MAIN, encoding='utf-8').read().replace('\r\n', '\n')
page = head + '''
<main class="wrap">
<section class="step"><div class="bar" aria-hidden="true"><i id="prog"></i></div><div id="status" role="status">กำลังเตรียม…</div></section>
''' + out_html + '\n</main>\n<script>\n{\n' + js + main + '\n}\n</script>\n</body>\n</html>\n'
open(DST, 'w', encoding='utf-8', newline='\n').write(page)
print('engine', len(page))
