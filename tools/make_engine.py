"""Build ios/HandMeasure/Engine/engine.html, the app's calculation page, as one self-contained file.

    python tools/make_engine.py

Run it after every change to a file in web/. It puts together, without changing them:
  web/style.css       the page style (the same as the web page's)
  index.html          only its result section, <section id="out"> ... </section>
  web/measure.js      the measuring code shared with the web page
  web/engine_main.js  reads a scan saved by the app and posts the result to Swift
The app loads this single file from its bundle (ResultView.swift), so the files are copied in, not linked.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine', 'engine.html')


def read(*parts):
    return open(os.path.join(ROOT, *parts), encoding='utf-8').read().replace('\r\n', '\n')


def result_section(html):
    """<section id="out"> ... its matching </section>, from the web page."""
    start = html.index('<section id="out">')
    depth, i = 0, start
    while True:
        a, b = html.find('<section', i), html.find('</section>', i)
        if b < 0:
            raise SystemExit('index.html: <section id="out"> is not closed')
        if 0 <= a < b:
            depth, i = depth + 1, a + len('<section')
        else:
            depth, i = depth - 1, b + len('</section>')
            if depth == 0:
                return html[start:i]


css, out_html = read('web', 'style.css'), result_section(read('index.html'))
js, main = read('web', 'measure.js'), read('web', 'engine_main.js')
page = f'''<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ผลวัดมือ</title>
<!-- Built by tools/make_engine.py from web/ and index.html. Do not edit by hand. -->
<style>
{css.rstrip()}
</style>
</head>
<body>
<main class="wrap">
<section class="step"><div class="bar" aria-hidden="true"><i id="prog"></i></div><div id="status" role="status">กำลังเตรียม…</div></section>
{out_html}
</main>
<script>
{{
{js.rstrip()}

{main.rstrip()}
}}
</script>
</body>
</html>
'''
open(DST, 'w', encoding='utf-8', newline='\n').write(page)
print('engine', len(page), '->', os.path.relpath(DST, ROOT))
