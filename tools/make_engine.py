"""Build ios/HandMeasure/Engine/engine.html, the app's calculation page, as one self-contained file.

    python tools/make_engine.py

Run it after every change to a file in web/ or mat/. It puts together, without changing them:
  web/style.css       the page style (the same as the web page's)
  index.html          only its result section, <section id="out"> ... </section>
  web/vendor/js-aruco2/cv.js, aruco.js   ArUco marker reader (js-aruco2 2.0.0 from npm, MIT, unchanged)
  web/measure.js      the measuring code shared with the web page
  mat/hm-mat-a4.json  the printed mat's layout, as the constant MAT
  web/mat.js          finds the mat in a frame: table plane and camera position
  web/card.js         finds a card pressed on the palm: plane and scale without LiDAR
  web/handscan.js     palm, wrist and skin of the scanned hand, for the 3D hand
  web/side.js         finger thickness from a side recording
  web/engine_main.js  reads a scan saved by the app and posts the result to Swift
The app loads this single file from its bundle (ResultView.swift), so the files are copied in, not linked.
From hand3d.html it builds the app's page of the 3D hand, ios/HandMeasure/Engine/hand3d.html, in the same way.
It also copies index.html's result section into webcam.html, so the two pages show results the same way, and VERSION
of web/measure.js into ios/project.yml, so the app shows the same number.
"""
import json, os, re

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
aruco = read('web', 'vendor', 'js-aruco2', 'cv.js').rstrip() + '\n' + read('web', 'vendor', 'js-aruco2', 'aruco.js').rstrip()
mat = 'const MAT = ' + json.dumps(json.loads(read('mat', 'hm-mat-a4.json')), separators=(',', ':')) + ';\n' + read('web', 'mat.js')
mat = mat.rstrip() + '\n\n' + read('web', 'card.js').rstrip() + '\n\n' + read('web', 'handscan.js').rstrip() + '\n\n' + read('web', 'side.js')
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
{aruco}
</script>
<script>
{{
{js.rstrip()}

{mat.rstrip()}

{main.rstrip()}
}}
</script>
</body>
</html>
'''
open(DST, 'w', encoding='utf-8', newline='\n').write(page)
print('engine', len(page), '->', os.path.relpath(DST, ROOT))

# the version the app shows (Info.plist) is the one of the measuring code
version = re.search(r"^const VERSION = '([\d.]+)';$", js, re.M).group(1)
yml = os.path.join(ROOT, 'ios', 'project.yml')
text = open(yml, encoding='utf-8', newline='').read()
new, n = re.subn(r'(CFBundleShortVersionString: ")[^"]*"', lambda m: m.group(1) + version + '"', text)
if n != 1:
    raise SystemExit('ios/project.yml: CFBundleShortVersionString not found once')
if new != text:
    open(yml, 'w', encoding='utf-8', newline='').write(new)
print('version', version)

# the 3D hand (hand3d.html) for the app: one file, with the values of the scan that is open. The app serves three.js and
# OrbitControls next to it from its bundle (ios/project.yml takes them from web/vendor/three), so it works offline.
hand = read('hand3d.html')
for a, b in (
        ('<link rel="stylesheet" href="web/style.css">', '<style>\n' + css.rstrip() + '\n</style>'),
        ('./web/vendor/three/three.module.min.js', './three.module.min.js'),
        ('./web/vendor/three/OrbitControls.js', './OrbitControls.js'),
        ('<body>', '<!-- Built by tools/make_engine.py from hand3d.html and web/. Do not edit by hand. -->\n<body data-app>'),
        ('<script src="web/measure.js"></script>', '<script>\n' + js.rstrip() + '\n</script>'),
        ('<script src="web/hand3d.js"></script>', '<script>\n' + read('web', 'hand3d.js').rstrip() + '\n</script>'),
        ('<script type="module" src="web/hand3d_page.js"></script>', '<script type="module">\n' + read('web', 'hand3d_page.js').rstrip() + '\n</script>')):
    if hand.count(a) != 1:
        raise SystemExit(f'hand3d.html: {a[:60]} not found once')
    hand = hand.replace(a, b)
if 'src="web/' in hand or 'href="web/' in hand or 'https://cdn' in hand:
    raise SystemExit('hand3d.html loads something the app does not have')
open(os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine', 'hand3d.html'), 'w', encoding='utf-8', newline='\n').write(hand)
print('3D hand', len(hand))

cam = read('webcam.html')
# engine_main.js runs on webcam.html too, so every web/ file built into the engine has to be loaded there (2026-12-23:
# side.js was not, and every measurement of that page stopped with "applySide is not defined")
for name in ('measure', 'mat', 'card', 'handscan', 'side', 'engine_main'):
    if f'src="web/{name}.js"' not in cam:
        raise SystemExit(f'webcam.html does not load web/{name}.js')
old = result_section(cam)
if old != out_html:
    open(os.path.join(ROOT, 'webcam.html'), 'w', encoding='utf-8', newline='\n').write(cam.replace(old, out_html))
    print('webcam.html: result section copied from index.html')
