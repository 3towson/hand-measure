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

# the fist standing on its little-finger edge: curled fingers to the left (palm side), back of the hand to the right
EDGE_FIST = f'''
<rect x="62" y="236" width="80" height="46" rx="23" {SHAPE}/><rect x="56" y="272" width="84" height="46" rx="23" {SHAPE}/>
<path d="M112 238 C112 214 186 206 206 236 C232 274 238 316 262 420 L150 420 C142 380 104 340 104 296 Z" {SHAPE}/>'''


def finger(x0, y0, x1, y1, size=34, nail=0):
    """A straight finger from its knuckle to its tip; nail: the sliver of nail seen from the side, on its left (-1) or right (1)."""
    d = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** .5; u, n = ((x1 - x0) / d, (y1 - y0) / d), (-(y1 - y0) / d, (x1 - x0) / d)
    at = lambda s, k: f'{x1 - u[0] * s + n[0] * k:.0f},{y1 - u[1] * s + n[1] * k:.0f}'
    out = f'<path d="M{x0} {y0} L{x1} {y1}" stroke="{LINE}" stroke-width="{size + 10}" stroke-linecap="round"/><path d="M{x0} {y0} L{x1} {y1}" stroke="{SKIN}" stroke-width="{size}" stroke-linecap="round"/>'
    if nail:
        k = nail * (size / 2 + 1)
        out += f'<path d="M{at(-8, k * .55)} L{at(18, k)}" stroke="{LINE}" stroke-width="9" stroke-linecap="round"/><path d="M{at(-7, k * .55)} L{at(17, k)}" stroke="{NAIL}" stroke-width="4" stroke-linecap="round"/>'
    return out


PICTURES = {
    # the hand on its edge, ring and little finger bent at the knuckles: each stands free of the others
    'fan': f'''
<path d="M150 262 C150 236 176 222 206 228 C236 236 240 300 266 420 L160 420 C156 380 138 330 150 262 Z" {SHAPE}/>
{finger(172, 250, 158, 74, nail=1)}{finger(160, 262, 88, 142, nail=1)}{finger(160, 290, 54, 284, 32, nail=1)}{finger(200, 262, 208, 86, 38, nail=1)}
<path d="M186 246 C196 262 214 262 226 250 L236 300 L160 316 L156 262 Z" fill="{SKIN}"/>
{finger(188, 392, 168, 332, 40)}<path d="M160 326 q8 -12 18 -2 l3 14 q-8 8 -17 4 Z" fill="{NAIL}" stroke="{LINE}" stroke-width="3"/>''',
    # side view: a slim finger with a full pad on the left, the nail only a sliver on its right edge
    'side': EDGE_FIST + f'''
<path d="M133 262 L135 120 C133 84 137 58 153 50 C166 46 173 64 174 92 L180 160 L186 262" {SHAPE}/>
<path d="M163 53 C173 60 177 80 177 98 L171 98 C171 80 169 66 163 53 Z" fill="{NAIL}" stroke="{LINE}" stroke-width="3"/>
<path d="M136 172 q12 4 20 0 M135 118 q9 4 16 0" {FOLD}/>
<path d="M108 330 C92 300 100 272 124 262 C146 254 164 262 160 280 C156 296 138 296 134 312" {SHAPE}/>''',
    # the same finger with the back of the hand up: the whole nail shows, three knuckles beside it
    'nail': f'''
<rect x="150" y="196" width="50" height="76" rx="25" {SHAPE}/><rect x="192" y="206" width="48" height="76" rx="24" {SHAPE}/><rect x="230" y="224" width="42" height="70" rx="21" {SHAPE}/>
<path d="M96 260 C100 236 130 230 160 238 C200 236 256 250 268 284 C276 320 246 360 240 420 L124 420 C120 370 88 330 96 260 Z" {SHAPE}/>
<path d="M96 290 L100 90 C100 62 112 48 126 48 C140 48 152 62 152 90 L156 290" {SHAPE}/>
<path d="M110 92 C108 66 116 58 126 58 C136 58 144 66 142 92 C138 102 114 102 110 92 Z" fill="{NAIL}" stroke="{LINE}" stroke-width="3"/>
<path d="M108 160 q18 8 36 0 M108 172 q18 8 36 0" {FOLD}/>''',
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
