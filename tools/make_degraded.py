"""Copies of real scans with bad light and difficult tables, to see how far they move the measurement.

    python tools/make_degraded.py scans/pull-1219c/Scans/2026-12-19_08-31-02 ...     # writes scans/_bad/<condition>/<scan>/
    python tools/make_degraded.py --only shadow-white,dim45 --seed 2 --out scans/_bad2 <scans>

The hand's own pixels and the LiDAR depth stay as they were, so the right answer is the value of the untouched copy
(condition "clean"); everything around the hand is painted again as another table, with shadows, or the whole picture is
relit. The hand is cut out with the measuring code's own mask (the engine on disk), so make the copies once and run both
versions of a change on the same ones. Colours, shadow direction and texture differ from scan to scan (--seed).
What it cannot show: how LiDAR itself reads another table, and light that changes the hand's outline or the camera's focus.
Needs numpy, pillow and playwright. The copies show a real hand: keep them inside scans/ (git-ignored).
"""
import argparse, base64, json, os, re, shutil, sys, zlib
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, SEEDED, serve  # noqa: E402

FRAMES = 12                                         # frames per copy: the first round, or the straightest of an old scan
CALL = 'r = measureFrame(img, W, H, depth, conf, fr.K, ch.lm, up);'          # in web/engine_main.js
MASKS = '''async base => { const out = [];
  window.__keep = (r, lm) => { if (r.reject) return; let s = ''; for (let i = 0; i < r.mask.length; i += 8192) s += String.fromCharCode(...r.mask.subarray(i, i + 8192));
    out.push({lm: lm[0], roi: r.roi, dist: r.dist, mask: btoa(s)}); };
  await window.runScan(base); return {err: window.__error || null, out}; }'''


def box(a, r):
    """Mean over a (2r+1)² window, edges repeated."""
    r = int(round(r))
    if r < 1:
        return a
    for ax in (0, 1):
        p = np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in range(a.ndim)], mode='edge')
        c = np.cumsum(p, axis=ax, dtype=np.float64)
        n = a.shape[ax]
        hi, lo = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), ax), np.take(c, np.arange(0, n), ax)
        a = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return a


def blur(a, sigma):
    for _ in range(3):
        a = box(a, sigma)
    return a


def waves(rng, shape, size):
    """Smooth random field, sd 1, features about `size` pixels."""
    k = max(1, int(size / 4))
    small = rng.standard_normal((shape[0] // k + 3, shape[1] // k + 3)).astype(np.float32)
    small = blur(small, 2)
    big = np.asarray(Image.fromarray(small).resize((shape[1], shape[0]), Image.BICUBIC))
    return (big - big.mean()) / (big.std() + 1e-6)


def table(kind, rng, shape, mm, skin):
    """The new table's colours, (h, w, 3); mm = pixels per millimetre."""
    h, w = shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32) / mm
    a = rng.uniform(0, np.pi)
    along, across = x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)
    pick = lambda *c: np.array(c[rng.integers(len(c))], np.float32)
    flat = lambda c: np.broadcast_to(np.asarray(c, np.float32), (h, w, 3)).copy()
    if kind == 'white':
        return flat(pick([222, 222, 218], [205, 208, 212], [232, 226, 214]))
    if kind == 'grey':
        return flat(pick([120, 122, 125], [150, 148, 145], [95, 98, 104]))
    if kind == 'skin':                               # a beige or pinkish table close to this hand's colour
        return flat(skin * rng.uniform([0.82, 0.86, 0.9], [1.05, 1.08, 1.12]))
    if kind in ('wood', 'darkwood'):
        c1, c2 = (np.array(c, np.float32) for c in ((([205, 165, 120], [172, 130, 88]), ([188, 148, 108], [150, 110, 75]))[rng.integers(2)] if kind == 'wood' else ([112, 74, 48], [74, 46, 30])))
        t = 0.5 + 0.5 * np.sin(2 * np.pi * (across / rng.uniform(5, 12) + 0.6 * waves(rng, shape, 40 * mm)))
        t = np.clip(0.7 * t + 0.3 * (0.5 + 0.5 * waves(rng, shape, 1.5 * mm)), 0, 1)[..., None]
        return c1 * t + c2 * (1 - t)
    if kind == 'pattern':                            # a printed cloth or cover: three colours in blobs
        cs = [np.array(c, np.float32) for c in ([[40, 52, 92], [214, 205, 188], [176, 58, 52]], [[230, 228, 220], [62, 96, 74], [196, 150, 96]])[rng.integers(2)]]
        f, g = waves(rng, shape, 14 * mm), waves(rng, shape, 9 * mm)
        out = flat(cs[0])
        out[f > 0.2] = cs[1]
        out[(g > 0.7)] = cs[2]
        return box(out, 1)
    if kind == 'stripes':
        t = np.clip(np.sin(2 * np.pi * across / rng.uniform(8, 18)) * 6 + 0.5, 0, 1)[..., None]
        return np.array([55, 50, 48], np.float32) * t + np.array([205, 198, 188], np.float32) * (1 - t)
    if kind == 'glare':                              # a dark shiny table with the lamp's reflections
        out = flat([38, 38, 42])
        for _ in range(4):
            cx, cy, r = rng.uniform(0, w / mm), rng.uniform(0, h / mm), rng.uniform(8, 22)
            out += (215 * np.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / r ** 2) ** 2))[..., None]
        return np.minimum(out, 250)
    raise ValueError(kind)


# condition: table (None = the scan's own), k = darkness of the cast shadow, c = of the contact shadow, light on everything
CONDITIONS = {
    'clean': {}, 'repaint': {'table': 'same'},       # repaint: the same table painted flat, what the painting itself costs
    'shadow-white': {'table': 'white', 'k': 0.5, 'c': 0.35}, 'contact-white': {'table': 'white', 'c': 0.5},
    'shadow-grey': {'table': 'grey', 'k': 0.55, 'c': 0.35}, 'shadow-own': {'table': 'same', 'k': 0.55, 'c': 0.35},
    'skin': {'table': 'skin', 'k': 0.25, 'c': 0.25}, 'wood': {'table': 'wood', 'k': 0.35, 'c': 0.3},
    'darkwood': {'table': 'darkwood', 'k': 0.35, 'c': 0.3}, 'pattern': {'table': 'pattern', 'k': 0.3, 'c': 0.3},
    'stripes': {'table': 'stripes', 'c': 0.3}, 'glare': {'table': 'glare'},
    'sidelight': {'table': 'grey', 'k': 0.5, 'c': 0.3, 'side': 0.45}, 'warm-dim': {'table': 'grey', 'k': 0.3, 'c': 0.3, 'gain': [0.62, 0.47, 0.28], 'noise': 5},
    'dim45': {'gain': [0.45] * 3, 'noise': 6}, 'dim25': {'gain': [0.25] * 3, 'noise': 8}}


class Frame:
    """One picture taken apart once for all conditions: how much of each pixel is hand (a), and the shadow it can cast."""

    def __init__(self, img, m):
        roi, s, self.img = m['roi'], m['roi']['s'], img
        H, W = img.shape[:2]
        self.box = X0, Y0, X1, Y1 = roi['X0'], roi['Y0'], min(W, int(roi['X0'] + roi['mw'] / s)), min(H, int(roi['Y0'] + roi['mh'] / s))
        self.mm, self.part = m['f'] / m['dist'], img[Y0:Y1, X0:X1].astype(np.float32)
        yy = np.minimum(((np.arange(Y0, Y1) - Y0) * s).astype(int), roi['mh'] - 1)
        xx = np.minimum(((np.arange(X0, X1) - X0) * s).astype(int), roi['mw'] - 1)
        self.hand = m['mask'][yy][:, xx].astype(np.float32)
        near = box(self.hand, 5)
        sure, out = (near > 0.999).astype(np.float32), (near < 0.001).astype(np.float32)
        mean = lambda sel: box(self.part * sel[..., None], 14) / np.maximum(box(sel, 14), 1e-3)[..., None]
        F, B = mean(sure), mean(out)                 # the hand's and the table's own colour next to each edge pixel
        d = F - B
        a = np.clip(((self.part - B) * d).sum(-1) / np.maximum((d * d).sum(-1), 1), 0, 1)
        self.a = np.where(sure > 0, 1, np.where(out > 0, 0, a))[..., None].astype(np.float32)
        self.table = np.where(out[..., None] > 0, self.part, B)
        self.skin, self.own = self.part[sure > 0].mean(0), np.median(self.part[out > 0], 0)

    def shadow(self, dy, dx, sigma):
        """The hand's outline moved by (dy, dx) and blurred, worked out at a quarter of the size."""
        q, h = 4, self.hand[::4, ::4]
        dy, dx = int(round(dy / q)), int(round(dx / q))
        pad = np.pad(h, ((abs(dy), abs(dy)), (abs(dx), abs(dx))), mode='edge')
        h = blur(pad[abs(dy) - dy:, abs(dx) - dx:][:h.shape[0], :h.shape[1]], max(1, sigma / q))
        return np.asarray(Image.fromarray(h.astype(np.float32)).resize(self.hand.shape[::-1], Image.BILINEAR))


def damage(fr, cond, big, rng, noise):
    """The picture of `fr` under a condition; big: that table for the whole picture; rng: the same for every frame of a scan."""
    c, part, (X0, Y0, X1, Y1) = CONDITIONS[cond], fr.part, fr.box
    grain = lambda sd: noise[Y0:Y1, X0:X1] * sd
    if big is not None:
        shade = np.ones(fr.hand.shape, np.float32)
        if c.get('k'):
            th, off, soft = rng.uniform(0, 2 * np.pi), rng.uniform(4, 11) * fr.mm, rng.uniform(1.2, 3.5) * fr.mm
            shade *= 1 - c['k'] * fr.shadow(off * np.sin(th), off * np.cos(th), soft / 1.7)
        if c.get('c'):                               # the dark rim where the hand meets the table
            shade *= 1 - c['c'] * np.clip(2 * fr.shadow(0, 0, 2.2 * fr.mm), 0, 1)
        tint = np.stack([shade ** 1.05, shade, shade ** 0.93], -1)       # shadows are a little blue
        part = part + (big[Y0:Y1, X0:X1] * tint + grain(2.5) - fr.table) * (1 - fr.a)      # picture = a hand + (1 - a) table
    if c.get('side'):
        th = rng.uniform(0, 2 * np.pi)
        y, x = np.mgrid[-1:1:complex(fr.hand.shape[0]), -1:1:complex(fr.hand.shape[1])]
        part = part * (0.9 + c['side'] * np.clip(x * np.cos(th) + y * np.sin(th), -1, 1)).astype(np.float32)[..., None]
    if c.get('gain'):
        part = part * np.array(c['gain'], np.float32) + grain(c['noise'])
    out = fr.img.copy()
    out[Y0:Y1, X0:X1] = np.clip(part, 0, 255)
    return out


def masks(scan):
    """The engine's hand mask for every frame it measures, by the frame's wrist point."""
    from playwright.sync_api import sync_playwright
    port, page = serve(), 'ios/HandMeasure/Engine/engine.html'
    html = open(os.path.join(ROOT, page), encoding='utf-8').read()
    assert html.count(CALL) == 1, 'web/engine_main.js calls measureFrame in another way now'
    html = html.replace(CALL, CALL + ' window.__keep(r, ch.lm);')
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg = b.new_page()
        pg.set_default_timeout(400000)
        pg.add_init_script(SEEDED)
        pg.route(re.compile(r'/the-scan/'), lambda r: r.fulfill(path=os.path.join(scan, r.request.url.split('/the-scan/')[1])))
        pg.route(re.compile(r'/engine\.html'), lambda r: r.fulfill(body=html, content_type='text/html; charset=utf-8'))
        pg.goto(f'http://127.0.0.1:{port}/{page}')
        r = pg.evaluate(MASKS, '/the-scan/')
        b.close()
    if r['err']:
        raise RuntimeError(f'{scan}: {r["err"][:200]}')
    return {tuple(np.round(o['lm'], 2)): o for o in r['out']}


def make(job):
    scan, out, conds, seed = job
    man, name = json.load(open(os.path.join(scan, 'manifest.json'), encoding='utf-8')), os.path.basename(scan)
    man['frames'] = [f for f in man['frames'] if f.get('round', 1) == 1]
    if len(man['frames']) > FRAMES:                  # an old scan from many angles: its straightest frames
        looks = np.array([f['look'] for f in man['frames']])
        mid = np.median(looks[:, 1])
        order = np.argsort(np.abs(looks[:, 1] + 1) if mid < 0 else np.abs(looks[:, 1] - 1))
        man['frames'] = [man['frames'][i] for i in sorted(order[:FRAMES])]
    tmp = os.path.join(out, 'clean', name)
    os.makedirs(tmp, exist_ok=True)
    for f in man['frames']:
        for k in ('jpg', 'depth', 'conf'):
            if f.get(k):
                shutil.copyfile(os.path.join(scan, f[k]), os.path.join(tmp, f[k]))
    json.dump(man, open(os.path.join(tmp, 'manifest.json'), 'w', encoding='utf-8'))
    mk, conds, keep, tables = masks(tmp), [c for c in conds if c != 'clean'], [], {}
    noise = np.random.default_rng(seed).standard_normal((1500, 2000, 3), np.float32)
    for n, f in enumerate(man['frames']):
        m = mk.get(tuple(np.round(f['lm'][0], 2)))
        if m is None:                                # the engine could not measure this frame even untouched
            continue
        m['mask'] = np.frombuffer(base64.b64decode(m['mask']), np.uint8).reshape(m['roi']['mh'], m['roi']['mw'])
        m['f'] = f['K'][0]
        fr = Frame(np.asarray(Image.open(os.path.join(tmp, f['jpg'])).convert('RGB')), m)
        keep.append(f)
        for cond in conds:
            key, kind, d = zlib.crc32(f'{name} {cond} {seed}'.encode()), CONDITIONS[cond].get('table'), os.path.join(out, cond, name)
            if cond not in tables:
                os.makedirs(d, exist_ok=True)
                shape = fr.img.shape[:2]
                tables[cond] = None if not kind else np.broadcast_to(fr.own, shape + (3,)) if kind == 'same' else table(kind, np.random.default_rng(key), shape, fr.mm, fr.skin).astype(np.float32)
            pic = damage(fr, cond, tables[cond], np.random.default_rng(key + 1), np.roll(noise, 37 * n + key % 997, 0))
            Image.fromarray(pic).save(os.path.join(d, f['jpg']), quality=93)
            for k in ('depth', 'conf'):
                if f.get(k):
                    shutil.copyfile(os.path.join(tmp, f[k]), os.path.join(d, f[k]))
    for cond in conds:
        json.dump({**man, 'frames': keep}, open(os.path.join(out, cond, name, 'manifest.json'), 'w', encoding='utf-8'))
    return f'{name}: {len(keep)} of {len(man["frames"])} frames'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('scans', nargs='+', help='scan folders (with manifest.json)')
    ap.add_argument('--out', default=os.path.join(ROOT, 'scans', '_bad'))
    ap.add_argument('--only', help='conditions, comma separated (default: all): ' + ', '.join(CONDITIONS))
    ap.add_argument('--seed', type=int, default=1, help='another number gives other tables, shadows and light')
    ap.add_argument('--jobs', type=int, default=min(8, max(1, (os.cpu_count() or 2) // 2)))
    a = ap.parse_args()
    conds = a.only.split(',') if a.only else list(CONDITIONS)
    with ProcessPoolExecutor(min(a.jobs, len(a.scans))) as ex:
        for line in ex.map(make, [(os.path.abspath(s), os.path.abspath(a.out), conds, a.seed) for s in a.scans]):
            print(line, flush=True)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
