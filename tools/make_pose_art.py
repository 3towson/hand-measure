"""Draw the picture of the wrong finger pose for the app: ios/HandMeasure/Poses/pose-nail.png.

    python tools/make_pose_art.py

What the phone should not see from above, fingertips to the top of the screen. A drawing, not a photo: the repo is public.
All other pictures in that folder are not made here: they are drawings the owner gave, cut to 384 x 512 (2026-12-26: the
finger poses from version 19 on, the flat hand and its back from version 20 on).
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


PICTURES = {
    # the usual mistake: a finger pointing left with the back of the hand up, so whole nails show
    'nail': f'''<path d="M118 276 C120 238 160 226 200 228 C244 230 268 250 268 290 C268 340 250 370 246 420 L150 420 C146 372 116 336 118 276 Z" {SHAPE}/>
{finger(156, 268, 142, 92, 36)}{finger(196, 262, 194, 70, 37)}{finger(238, 272, 246, 104, 34)}{finger(156, 292, 58, 256, 36)}
<path d="M134 256 C160 240 236 238 256 256 L256 300 L134 316 Z" fill="{SKIN}"/>
<g fill="{NAIL}" stroke="{LINE}" stroke-width="3"><rect x="131" y="80" width="21" height="28" rx="9" transform="rotate(-4 142 94)"/><rect x="183" y="58" width="22" height="29" rx="9"/><rect x="236" y="92" width="20" height="26" rx="8" transform="rotate(3 246 104)"/><rect x="47" y="245" width="27" height="21" rx="9" transform="rotate(20 60 256)"/></g>
<path d="M132 176 q17 8 34 0 M178 164 q17 8 34 0 M226 182 q16 8 32 0 M116 268 q-8 14 -2 26" {FOLD}/>''',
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
