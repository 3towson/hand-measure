"""Finger thickness on other tables: real side recordings from a dark mat with the table painted another colour.

    python tools/paint_side.py scans/<...>/SideScans/<date> ... [--only cream,wood] [--jobs 6]

The hand's own pixels and the LiDAR depth stay, so the sizes of the untouched recording are the right answer. Pictures are
mixed as light (a pixel at the hand's edge is part hand, part table), with a cast shadow and a dark rim beside the hand.
Prints per table which poses were refused and how far widths and thicknesses are off: differences in mm only.
What it cannot show: how LiDAR reads another table, and light a pale table throws back onto the hand. Nothing is saved.
Only for recordings whose dark mat reaches the edge of the picture. Needs numpy, pillow and playwright.
"""
import argparse, io, json, os, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_degraded import blur, box, table, waves  # noqa: E402
from test_side import FINGERS, Engine, side_of  # noqa: E402

FRAMES = 3                                          # of the 6 of a take
TABLES = {'dark': None, 'cream': ([206, 190, 166], .35), 'white': ([222, 222, 218], .4), 'grey': ([140, 142, 145], .4), 'wood': ('wood', .3), 'darkwood': ('darkwood', .3), 'blue': ([70, 95, 150], .35)}
light = lambda x: ((x / 255 + .055) / 1.055) ** 2.4
stored = lambda x: 255 * (1.055 * np.maximum(x, 0) ** (1 / 2.4) - .055)


def cut(img):
    """How much of each pixel is hand, and the dark table's own light beside it."""
    lin, q = light(img), 4
    skin = (box(img, 1)[..., 0] > 80) & (img[..., 0] - img[..., 2] > 12)
    small = Image.fromarray((box(skin.astype(np.float32), 3)[::q, ::q] > .5).astype(np.uint8)).copy()
    for edge in [(0, y) for y in range(0, small.height, 9)] + [(x, 0) for x in range(0, small.width, 9)] + [(x, small.height - 1) for x in range(0, small.width, 9)]:
        if small.getpixel(edge) == 0:
            ImageDraw.floodfill(small, edge, 2)      # the table; what stays 0 is a fold inside the hand
    solid = np.asarray(small.resize(img.shape[1::-1], Image.NEAREST)) != 2
    if not .05 < solid.mean() < .8:
        raise SystemExit(f'the hand was not cut out ({solid.mean():.2f} of the picture): the dark mat has to reach the edge of the picture')
    near = box(solid.astype(np.float32), 5)
    sure, out = (near > .999).astype(np.float32), (near < .001).astype(np.float32)
    mean = lambda sel: box(lin * sel[..., None], 14) / np.maximum(box(sel, 14), 1e-3)[..., None]
    F, B = mean(sure), mean(out)
    d = F - B
    a = np.clip(((lin - B) * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-5), 0, 1)
    return lin, np.where(sure > 0, 1, np.where(out > 0, 0, a)).astype(np.float32), B, solid


def paint(job):
    path, frames, names, seed = job
    files = {}
    for fr in frames:
        img = np.asarray(Image.open(os.path.join(path, fr['jpg'])).convert('RGB')).astype(np.float32)
        lin, a, B, solid = cut(img)
        noise = np.random.default_rng(1).standard_normal(img.shape[:2])[..., None]
        for name in names:
            rng = np.random.default_rng(seed)
            colour, k = TABLES[name]
            new = np.broadcast_to(np.array(colour, np.float32), img.shape) * (1 + .02 * waves(rng, img.shape[:2], 60)[..., None]) if isinstance(colour, list) else table(colour, rng, img.shape[:2], 4.9, None)
            th, h = rng.uniform(0, 2 * np.pi), solid[::4, ::4].astype(np.float32)
            cast = np.roll(blur(h, 4), (int(9 * np.sin(th)), int(9 * np.cos(th))), (0, 1))
            shade = (1 - k * cast) * (1 - .3 * np.clip(2 * blur(h, 2), 0, 1))
            shade = np.asarray(Image.fromarray(shade.astype(np.float32)).resize(img.shape[1::-1], Image.BILINEAR))[..., None]
            out = lin + (light(np.clip(new, 0, 255)) * shade - B) * (1 - a[..., None])
            out = np.where(a[..., None] > 0, out, light(np.clip(new, 0, 255)) * shade)
            b = io.BytesIO(); Image.fromarray(np.clip(stored(out) + 2 * noise, 0, 255).astype(np.uint8)).save(b, 'JPEG', quality=92)
            files[name, fr['jpg']] = b.getvalue()
    return files


def measure(job):
    path, man, files = job
    with Engine() as e:
        body = json.dumps(man).encode()
        pg = e.page(lambda n: body if n == 'manifest.json' else files.get(n) or (open(os.path.join(path, n), 'rb').read() if os.path.isfile(os.path.join(path, n)) else None))
        pg.set_default_timeout(150000); pg.evaluate('() => { window.sideLive = true; }')
        m = e.run(pg)
        return side_of(m) or m


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('recordings', nargs='+'); ap.add_argument('--only'); ap.add_argument('--jobs', type=int, default=6); ap.add_argument('--each', action='store_true', help='every pose and finger')
    a = ap.parse_args()
    names, runs = ['dark'] + [n for n in (a.only.split(',') if a.only else TABLES) if n != 'dark'], []
    with ProcessPoolExecutor(a.jobs) as ex:
        for i, path in enumerate(a.recordings):
            man, side = (json.load(open(os.path.join(path, f), encoding='utf-8')) for f in ('manifest.json', 'side.json'))
            take = {(p['pose'], p['set']): (p.get('kept') or p)['take'] for p in side['poses'] if (p.get('kept') or p)['ok']}
            by = {k: [f for f in man['frames'] if (f['pose'], f['set'], f['take']) == (*k, t)][:FRAMES] for k, t in take.items()}
            man['frames'] = [f for v in by.values() for f in v]
            runs.append((path, man, [ex.submit(paint, (path, man['frames'][k::a.jobs], names[1:], 10 * i + 3)) for k in range(a.jobs)]))
        jobs = []
        for path, man, parts in runs:
            files = {k: v for p in parts for k, v in p.result().items()}
            jobs += [(path, man, {j: v for (n, j), v in files.items() if n == name}) for name in names]
        got = list(ex.map(measure, jobs))
    arr = lambda s, dim: np.array([[np.nan if x is None else x for x in (s['fingers'][f][dim] or [None] * 31)] for f in FINGERS], float)
    for t, name in enumerate(names[1:], 1):
        off, bad, lost, n = {'width': [], 'thickness': []}, [], 0, 0
        for i, path in enumerate(a.recordings):
            ref, s = got[i * len(names)], got[i * len(names) + t]
            if 'fingers' not in s:
                bad.append(f'no result: {s}'); continue
            n += len(s['poses']); bad += [f'{p["pose"]} ({p["why"].split(" · ")[0]})' for p in s['poses'] if not p['ok']]
            for dim in off:
                d = arr(s, dim) - arr(ref, dim); off[dim].append(d); lost += int((np.isnan(arr(s, dim)) & ~np.isnan(arr(ref, dim))).sum())
        line = [f'{dim} {np.nanmean(v):+.2f} mean, {np.nanmean(np.abs(v)):.2f} mean size, {np.nanmax(np.abs(v)):.1f} largest' for dim, v in ((d, np.array(v)[:, :, 1:]) for d, v in off.items() if v)]
        print(f'{name:9} refused {len(bad)} of {n}, {lost} spots lost | ' + ' | '.join(line) + (f'\n          {sorted(bad)}' if bad else ''))
        if a.each and off['width']:
            for dim, v in off.items():
                print('          ', dim, ' '.join(f'{f} {np.nanmean(np.array(v)[:, j, 1:]):+.2f}' if np.isfinite(np.array(v)[:, j, 1:]).any() else f'{f} none' for j, f in enumerate(FINGERS)))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
