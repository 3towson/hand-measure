"""Draw the pictures of the finger-thickness poses for the app: ios/HandMeasure/Poses/pose-*.png.

    python tools/make_pose_art.py

What the phone should see from above, fingertips to the top of the screen. Drawings, not photos: the repo is public.
Needs playwright (as test_engine.py). FingerSideView.swift shows them by name.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = os.path.join(ROOT, 'ios', 'HandMeasure', 'Poses')
SKIN, DARK, LINE, NAIL = '#dba88b', '#c98f72', '#6b4030', '#f7dfd2'
SHAPE = f'fill="{SKIN}" stroke="{LINE}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"'
FOLD = f'fill="none" stroke="{LINE}" stroke-width="4" stroke-linecap="round" opacity=".55"'

def finger(x0, y0, x1, y1, size=34, nail=0):
    """A straight finger from its knuckle to its tip; nail: the sliver of nail seen from the side, on its left (-1) or right (1)."""
    d = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** .5; u, n = ((x1 - x0) / d, (y1 - y0) / d), (-(y1 - y0) / d, (x1 - x0) / d)
    at = lambda s, k: f'{x1 - u[0] * s + n[0] * k:.0f},{y1 - u[1] * s + n[1] * k:.0f}'
    out = f'<path d="M{x0} {y0} L{x1} {y1}" stroke="{LINE}" stroke-width="{size + 10}" stroke-linecap="round"/><path d="M{x0} {y0} L{x1} {y1}" stroke="{SKIN}" stroke-width="{size}" stroke-linecap="round"/>'
    if nail:
        k = nail * (size / 2 + 1)
        out += f'<path d="M{at(-8, k * .55)} L{at(18, k)}" stroke="{LINE}" stroke-width="9" stroke-linecap="round"/><path d="M{at(-7, k * .55)} L{at(17, k)}" stroke="{NAIL}" stroke-width="4" stroke-linecap="round"/>'
    return out


def left(which):
    """The hand on its edge, one finger bent at its knuckle and pointing to the left of the screen, the others up. Drawn from the lowest finger to the
    highest: the little finger lies on the table, the index finger is nearest to the camera."""
    up = {'little': (166, 282, 126, 128, 30), 'ring': (172, 268, 152, 90, 34), 'middle': (186, 262, 186, 68, 36), 'index': (204, 262, 222, 88, 36)}
    out = ''
    for f, (x0, y0, x1, y1, size) in up.items():
        long = {'little': 108, 'ring': 128, 'middle': 134, 'index': 126}[f]
        out += finger(x0, y0, x0 - .94 * long, y0 - .34 * long, size, nail=1) if f == which else finger(x0, y0, x1, y1, size, nail=1)
    return f'''<path d="M150 272 C152 240 182 224 210 230 C240 238 244 300 268 420 L164 420 C160 380 142 336 150 272 Z" {SHAPE}/>{out}
<path d="M176 252 C190 244 212 244 224 254 L240 316 L172 332 L166 286 Z" fill="{SKIN}"/>
{finger(206, 384, 240, 246, 38, nail=1)}'''


PICTURES = {
    # the four fingers, one at a time, all in the same pose (from version 18)
    **{f'left-{f}': left(f) for f in ('index', 'middle', 'ring', 'little')},
    # the same with the back of the hand up: whole nails show
    'nail': f'''<path d="M118 276 C120 238 160 226 200 228 C244 230 268 250 268 290 C268 340 250 370 246 420 L150 420 C146 372 116 336 118 276 Z" {SHAPE}/>
{finger(156, 268, 142, 92, 36)}{finger(196, 262, 194, 70, 37)}{finger(238, 272, 246, 104, 34)}{finger(156, 292, 58, 256, 36)}
<path d="M134 256 C160 240 236 238 256 256 L256 300 L134 316 Z" fill="{SKIN}"/>
<g fill="{NAIL}" stroke="{LINE}" stroke-width="3"><rect x="131" y="80" width="21" height="28" rx="9" transform="rotate(-4 142 94)"/><rect x="183" y="58" width="22" height="29" rx="9"/><rect x="236" y="92" width="20" height="26" rx="8" transform="rotate(3 246 104)"/><rect x="47" y="245" width="27" height="21" rx="9" transform="rotate(20 60 256)"/></g>
<path d="M132 176 q17 8 34 0 M178 164 q17 8 34 0 M226 182 q16 8 32 0 M116 268 q-8 14 -2 26" {FOLD}/>''',
    # the closed hand palm down, the thumb laid on the table beside it, the whole nail up
    'print': f'''
<path d="M150 250 C196 214 262 226 280 268 C296 312 276 360 268 420 L136 420 C128 372 118 300 150 250 Z" {SHAPE}/>
<path d="M176 262 q14 -26 34 -8 M212 252 q18 -22 34 0 M246 262 q18 -14 28 10" {FOLD}/>
<path d="M120 420 C104 372 96 330 98 286 L94 118 C92 78 104 54 122 54 C142 54 154 78 154 118 L158 236 C170 286 168 340 172 420 Z" {SHAPE}/>
<path d="M106 104 C104 76 112 66 123 66 C134 66 142 76 141 104 C137 114 110 114 106 104 Z" fill="{NAIL}" stroke="{LINE}" stroke-width="3"/>
<path d="M107 166 q17 8 36 0 M106 178 q18 8 38 0" {FOLD}/>''',
    # the flat hand from its back: thumb on the left, nails and the folds over the joints
    'back': f'''<g transform="translate(340 0) scale(-1 1)">
<rect x="66" y="112" width="34" height="150" rx="17" transform="rotate(-12 83 262)" {SHAPE}/><rect x="102" y="66" width="37" height="190" rx="18" transform="rotate(-3 120 256)" {SHAPE}/>
<rect x="142" y="46" width="38" height="210" rx="19" {SHAPE}/><rect x="184" y="68" width="37" height="190" rx="18" transform="rotate(5 202 256)" {SHAPE}/>
<rect x="206" y="222" width="42" height="124" rx="21" transform="rotate(40 227 330)" {SHAPE}/>
<path d="M78 240 C96 226 200 226 218 240 C230 280 226 330 204 366 L200 420 L108 420 L102 366 C80 330 72 280 78 240 Z" fill="{SKIN}"/>
<path d="M78 244 C72 280 80 330 102 366 L108 420 M200 420 L204 366 C214 350 220 336 224 322" fill="none" stroke="{LINE}" stroke-width="5" stroke-linecap="round"/>
<g fill="{NAIL}" stroke="{LINE}" stroke-width="3"><rect x="74" y="118" width="18" height="24" rx="8" transform="rotate(-12 83 262)"/><rect x="111" y="73" width="20" height="27" rx="9" transform="rotate(-3 120 256)"/>
<rect x="151" y="53" width="20" height="28" rx="9"/><rect x="193" y="75" width="20" height="27" rx="9" transform="rotate(5 202 256)"/><rect x="216" y="228" width="22" height="26" rx="9" transform="rotate(40 227 330)"/></g>
<path d="M60 188 q12 5 24 0 M60 196 q12 5 24 0 M105 158 q14 6 28 0 M105 167 q14 6 28 0 M147 146 q14 6 28 0 M147 155 q14 6 28 0 M196 160 q14 6 28 0 M195 169 q14 6 28 0" {FOLD}/>
<path d="M88 262 q10 -10 20 0 M116 250 q12 -10 24 0 M150 246 q12 -10 24 0 M186 252 q12 -10 22 2" {FOLD}/></g>''',
    'flat': f'''
<rect x="66" y="112" width="34" height="150" rx="17" transform="rotate(-12 83 262)" {SHAPE}/><rect x="102" y="66" width="37" height="190" rx="18" transform="rotate(-3 120 256)" {SHAPE}/>
<rect x="142" y="46" width="38" height="210" rx="19" {SHAPE}/><rect x="184" y="68" width="37" height="190" rx="18" transform="rotate(5 202 256)" {SHAPE}/>
<rect x="206" y="222" width="42" height="124" rx="21" transform="rotate(40 227 330)" {SHAPE}/>
<path d="M78 240 C96 226 200 226 218 240 C230 280 226 330 204 366 L200 420 L108 420 L102 366 C80 330 72 280 78 240 Z" fill="{SKIN}"/>
<path d="M78 244 C72 280 80 330 102 366 L108 420 M200 420 L204 366 C214 350 220 336 224 322" fill="none" stroke="{LINE}" stroke-width="5" stroke-linecap="round"/>
<path d="M96 284 q50 -22 104 -6 M92 306 q44 -10 76 18 M150 344 q8 -50 48 -58" {FOLD}/>''',
}


def main():
    from playwright.sync_api import sync_playwright
    os.makedirs(DST, exist_ok=True)
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg = b.new_page(viewport={'width': 300, 'height': 400}, device_scale_factor=1.5)
        for name, svg in PICTURES.items():
            pg.set_content(f'<style>body{{margin:0;background:#15191c}}svg{{display:block}}</style><svg width="300" height="400" viewBox="20 10 300 400">{svg}</svg>')
            pg.screenshot(path=os.path.join(DST, f'pose-{name}.png'))
        b.close()
    print('pictures ->', os.path.relpath(DST, ROOT), sorted(os.listdir(DST)))


if __name__ == '__main__':
    main()
