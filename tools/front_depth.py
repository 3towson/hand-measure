"""Finger thickness from a front-camera (TrueDepth) test scan, made with the app's "ทดลอง" screen.

Pull the scans from the iPhone over USB (Git Bash; without MSYS_NO_PATHCONV the device path gets mangled):

    MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents com.threetowson.handmeasure.H2U99YFYXU /Documents/FrontScans scans/front
    python tools/front_depth.py scans/front/FrontScans/<date> [--png out.png]

Per frame: the table plane (RANSAC on the depth around the hand, away from it), then each finger's top above that
plane on its proximal and middle phalanx (90th percentile over a small patch along the finger's centre line). Palm up,
the back of the finger lies on the table, so that height is the finger's thickness. It prints per-finger medians, the
frame-to-frame spread (what decides whether this works at all), the palm's height and a profile across the middle
finger. Lens distortion is ignored: small near the image centre, and heights are taken against a plane fitted around
the hand. Needs numpy (and pillow for --png).
"""
import json, os, sys
import numpy as np

FINGERS = {'thumb': [1, 2, 3, 4], 'index': [5, 6, 7, 8], 'middle': [9, 10, 11, 12], 'ring': [13, 14, 15, 16], 'little': [17, 18, 19, 20]}


def intrinsics(man, w):
    """[fx, fy, cx, cy] for an image `w` pixels wide, from the calibration's reference size."""
    c = man.get('calib')
    if not c:
        raise SystemExit('manifest.json has no calib (camera calibration): cannot turn depth into 3D')
    s = w / c['refW']
    return [v * s for v in c['K']]


def seg_dist(p, a, b):
    ab, ap = b - a, p - a
    t = np.clip((ap @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(ap - np.outer(t, ab) if ap.ndim == 2 else ap - t * ab, axis=-1)


def fit_plane(P, tol=2.0, iters=400, rng=np.random.default_rng(1)):
    """Plane n·p + d = 0 (n towards the camera side, mm) by RANSAC then least squares on the inliers."""
    best, bestN = None, -1
    for _ in range(iters):
        a, b, c = P[rng.choice(len(P), 3, replace=False)]
        n = np.cross(b - a, c - a)
        if np.linalg.norm(n) < 1e-6:
            continue
        n /= np.linalg.norm(n)
        cnt = np.sum(np.abs(P @ n - n @ a) < tol)
        if cnt > bestN:
            best, bestN = (n, -n @ a), cnt
    n, d = best
    inl = P[np.abs(P @ n + d) < tol]
    m = inl.mean(0)
    n = np.linalg.svd(inl - m)[2][-1]
    d = -n @ m
    if d < 0:                                   # camera (origin) on the positive side: heights above the table > 0
        n, d = -n, -d
    return n, d, bestN / len(P)


def frame_heights(scan, man, fr, K, profile=False):
    W, H = man['image']['w'], man['image']['h']
    dw, dh = man['depth']['w'], man['depth']['h']
    Z = np.fromfile(os.path.join(scan, fr['depth']), dtype='<f4').reshape(dh, dw) * 1000.0    # mm
    fx, fy, cx, cy = K
    jj, ii = np.meshgrid(np.arange(dw), np.arange(dh))
    P = np.stack([(jj - cx) / fx * Z, (ii - cy) / fy * Z, Z], -1)
    ok = np.isfinite(Z) & (Z > 100) & (Z < 1000)
    lm = np.array(fr['lm'], float) * [dw / W, dh / H]           # landmarks in depth pixels
    span = np.linalg.norm(lm[5] - lm[17])
    fw = span / 3.3                                             # finger width in depth pixels (as in measure.js)
    segs = [(lm[a], lm[b]) for ch in FINGERS.values() for a, b in zip(ch[:-1], ch[1:])] + [(lm[0], lm[i]) for i in (1, 5, 9, 13, 17)]
    for ch in FINGERS.values():                                 # past the tracked tip, where the finger still is
        a, b = lm[ch[-2]], lm[ch[-1]]
        segs.append((b, b + (b - a) * 0.8))
    q = np.stack([jj, ii], -1).reshape(-1, 2).astype(float)
    dmin = np.min([seg_dist(q, a, b) for a, b in segs], axis=0).reshape(dh, dw)
    ax = (lm[9] - lm[0]) / np.linalg.norm(lm[9] - lm[0])
    along = ((q - lm[0]) @ ax).reshape(dh, dw)
    table = ok & (dmin > 0.45 * span) & (dmin < 1.4 * span) & (along > 0.1 * span)
    if table.sum() < 200:
        return None
    n, d, ratio = fit_plane(P[table][::2])
    hgt = np.where(ok, P @ n + d, np.nan)

    def patch(a, b, t0=0.3, t1=0.7, half=0.25):
        u = (b - a) / np.linalg.norm(b - a)
        pr = np.array([-u[1], u[0]])
        vals = []
        for t in np.linspace(t0, t1, 9):
            for s in np.linspace(-half, half, 7):
                p = a + (b - a) * t + pr * s * fw
                j, i = int(round(p[0])), int(round(p[1]))
                if 0 <= i < dh and 0 <= j < dw and np.isfinite(hgt[i, j]):
                    vals.append(hgt[i, j])
        return float(np.percentile(vals, 90)) if len(vals) >= 10 else None

    out = {'dist': fr.get('dist'), 'tilt': fr.get('tilt'), 'inliers': ratio,
           'table_sd': float(np.nanstd(hgt[table])), 'holes': float(1 - ok.mean())}
    for f, ch in FINGERS.items():
        a, b, c = (lm[ch[1]], lm[ch[2]], lm[ch[3]]) if f == 'thumb' else (lm[ch[0]], lm[ch[1]], lm[ch[2]])
        out[f] = (patch(a, b), patch(b, c))
    cen = lm[[0, 5, 9, 13, 17]].mean(0)
    pv = [hgt[int(round(p[1])), int(round(p[0]))] for i in (0, 5, 9, 13, 17) for p in [cen + (lm[i] - cen) * k for k in (0.2, 0.4)]]
    pv = [v for v in pv if np.isfinite(v)]
    out['palm'] = float(np.median(pv)) if pv else None
    if profile:
        a, b = lm[9], lm[10]
        u = (b - a) / np.linalg.norm(b - a)
        pr = np.array([-u[1], u[0]])
        m = (a + b) / 2
        prof = []
        for s in np.arange(-1.5, 1.51, 0.1):
            p = m + pr * s * fw
            j, i = int(round(p[0])), int(round(p[1]))
            prof.append(round(float(hgt[i, j]), 1) if 0 <= i < dh and 0 <= j < dw and np.isfinite(hgt[i, j]) else None)
        out['profile'] = prof
        out['_hgt'], out['_lm'] = hgt, lm
    return out


def main(scan, png=None):
    man = json.load(open(os.path.join(scan, 'manifest.json'), encoding='utf-8'))
    K = intrinsics(man, man['depth']['w'])
    c = man.get('calib', {})
    print(f"== {scan}: {len(man['frames'])} frames, image {man['image']['w']}x{man['image']['h']}, depth {man['depth']['w']}x{man['depth']['h']},"
          f" absolute={c.get('absolute')} filtered={c.get('filtered')}")
    rows = []
    for k, fr in enumerate(man['frames']):
        r = frame_heights(scan, man, fr, K, profile=(k == len(man['frames']) // 2))
        if r:
            rows.append(r)
    if not rows:
        raise SystemExit('no frame had enough table around the hand')
    med = lambda v: float(np.median(v)) if v else float('nan')
    sd = lambda v: float(np.std(v)) if len(v) > 1 else float('nan')
    print(f"   camera to palm {med([r['dist'] * 1000 for r in rows if r['dist']]):.0f} mm, tilt {med([r['tilt'] for r in rows if r.get('tilt') is not None]):.1f}°,"
          f" table fit: inliers {med([r['inliers'] for r in rows]):.2f}, sd {med([r['table_sd'] for r in rows]):.2f} mm, depth holes {med([r['holes'] for r in rows]):.1%}")
    print('   finger    proximal: median  sd   (n)   |  middle phalanx: median  sd   (n)')
    for f in FINGERS:
        p = [r[f][0] for r in rows if r[f][0] is not None]
        m = [r[f][1] for r in rows if r[f][1] is not None]
        print(f'   {f:7s}  {med(p):8.1f} {sd(p):5.2f} ({len(p):2d})   |  {med(m):8.1f} {sd(m):5.2f} ({len(m):2d})')
    pv = [r['palm'] for r in rows if r['palm'] is not None]
    print(f'   palm height {med(pv):.1f} mm (sd {sd(pv):.2f})')
    mid = next((r for r in rows if 'profile' in r), None)
    if mid:
        print('   height across the middle finger (proximal phalanx, -1.5..+1.5 finger widths):', mid['profile'])
        if png:
            from PIL import Image, ImageDraw
            h = mid['_hgt']
            v = np.clip(np.nan_to_num(h, nan=0) / 40.0, 0, 1)
            im = Image.fromarray((np.stack([v, v * 0.6, 1 - v], -1) * 255).astype(np.uint8)).resize((h.shape[1] * 2, h.shape[0] * 2))
            dr = ImageDraw.Draw(im)
            for x, y in mid['_lm'] * 2:
                dr.ellipse([x - 3, y - 3, x + 3, y + 3], outline=(255, 255, 255))
            im.save(png)
            print('   height map (0 mm blue .. 40 mm orange) saved to', png)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    png = sys.argv[sys.argv.index('--png') + 1] if '--png' in sys.argv else None
    if png in args:
        args.remove(png)
    if not args:
        raise SystemExit(__doc__)
    for a in args:
        main(a, png)
