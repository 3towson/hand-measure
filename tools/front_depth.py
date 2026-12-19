"""Finger heights from a front-camera (TrueDepth) test scan, made with the app's "ทดลอง" screen.

Pull the scans from the iPhone over USB (Git Bash; without MSYS_NO_PATHCONV the device path gets mangled):

    MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents com.threetowson.handmeasure.H2U99YFYXU /Documents/FrontScans scans/front
    python tools/front_depth.py scans/front/FrontScans/<date> [more scans...]

Per frame: lens distortion removed with the calibration's inverse table, the table plane fitted (RANSAC) on depth
around the hand but away from it, then for each finger cross-sections every 2.5% of its length (knuckle to tip),
sampled across the finger. The cross-sections are taken as the median over all frames, and on each the finger's top
is the highest point of the (lightly smoothed) profile: the depth map sits about 5 mm off the colour image on the
owner's scans (2026-12-19), so the tracked points are not the finger's centre in depth. A cross-section counts only
where the profile comes back to within 4 mm of the table on both sides (the finger stands free of its neighbours).

What the height means: with the fingers lying flat on the table it is their thickness. Palm up it is not, at the
proximal phalanx: on the owner's first three scans every finger read 21-22 mm there, the little finger as high as the
index, so the fingers' bases stand off the table (they rest on the knuckles). See docs/PLAN-TH.md.
Needs numpy.
"""
import json, os, sys
import numpy as np

FINGERS = {'index': [5, 6, 7, 8], 'middle': [9, 10, 11, 12], 'ring': [13, 14, 15, 16], 'little': [17, 18, 19, 20]}
OFFS = np.arange(-1.4, 1.401, 0.05)      # across the finger, in finger widths (span / 3.3, as in measure.js)
SF = np.arange(0.10, 0.951, 0.025)       # along the finger, fraction of knuckle-to-tip


def undistorted_grid(man, w, h):
    """Pixel positions with the lens distortion taken out (Apple's lookup tables: radial magnification)."""
    c = man['calib']
    jj, ii = np.meshgrid(np.arange(w, dtype=float), np.arange(h, dtype=float))
    if 'invLut' not in c:
        return jj, ii
    s = w / c['refW']
    ocx, ocy = c['distCenter'][0] * s, c['distCenter'][1] * s
    lut = np.array(c['invLut'])
    rmax = np.hypot(max(ocx, w - ocx), max(ocy, h - ocy))
    vx, vy = jj - ocx, ii - ocy
    val = np.clip(np.hypot(vx, vy) * (len(lut) - 1) / rmax, 0, len(lut) - 1 - 1e-9)
    idx = val.astype(int)
    frac = val - idx
    mag = (1 - frac) * lut[idx] + frac * lut[np.minimum(idx + 1, len(lut) - 1)]
    return ocx + vx * (1 + mag), ocy + vy * (1 + mag)


def fit_plane(P, tol=2.0, iters=300):
    """Plane n·p + d = 0 in mm, camera on the positive side, by RANSAC then least squares; also inlier share and sd."""
    rng = np.random.default_rng(1)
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
    if d < 0:
        n, d = -n, -d
    r = P @ n + d
    return n, d, float(np.mean(np.abs(r) < tol)), float(np.std(r[np.abs(r) < 3 * tol]))


def seg_dist(q, a, b):
    ab = b - a
    t = np.clip(((q - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(q - a - t[:, None] * ab, axis=1)


def profiles(scan):
    man = json.load(open(os.path.join(scan, 'manifest.json'), encoding='utf-8'))
    if 'calib' not in man:
        raise SystemExit('manifest.json has no calib (camera calibration): cannot turn depth into 3D')
    W, H = man['image']['w'], man['image']['h']
    dw, dh = man['depth']['w'], man['depth']['h']
    c = man['calib']
    s = dw / c['refW']
    fx, fy, cx, cy = [v * s for v in c['K']]
    uu, vv = undistorted_grid(man, dw, dh)
    allp, unit, tables = {f: [] for f in FINGERS}, [], []
    for fr in man['frames']:
        Z = np.fromfile(os.path.join(scan, fr['depth']), dtype='<f4').reshape(dh, dw) * 1000.0
        ok = np.isfinite(Z) & (Z > 100) & (Z < 1000)
        P = np.stack([(uu - cx) / fx * Z, (vv - cy) / fy * Z, Z], -1)
        lm = np.array(fr['lm'], float) * [dw / W, dh / H]
        span = np.linalg.norm(lm[5] - lm[17])
        fw = span / 3.3
        g = np.stack(np.meshgrid(np.arange(0, dw, 4), np.arange(0, dh, 4)), -1).reshape(-1, 2).astype(float)
        segs = [(lm[a], lm[b]) for ch in FINGERS.values() for a, b in zip(ch[:-1], ch[1:])]
        segs += [(lm[0], lm[i]) for i in (1, 5, 9, 13, 17)] + [(lm[1], lm[2]), (lm[2], lm[3]), (lm[3], lm[4])]
        for ch in list(FINGERS.values()) + [[1, 2, 3, 4]]:      # past the tracked tip, where the finger still is
            a, b = lm[ch[-2]], lm[ch[-1]]
            segs.append((b, b + (b - a) * 0.8))
        dmin = np.min([seg_dist(g, a, b) for a, b in segs], axis=0)
        ax = (lm[9] - lm[0]) / np.linalg.norm(lm[9] - lm[0])
        sel = (dmin > 0.45 * span) & (dmin < 1.6 * span) & (((g - lm[0]) @ ax) > 0.1 * span)   # not the forearm
        gi, gj = g[sel, 1].astype(int), g[sel, 0].astype(int)
        keep = ok[gi, gj]
        if keep.sum() < 200:
            continue
        n, d, inl, sd = fit_plane(P[gi[keep], gj[keep]])
        tables.append((inl, sd))
        hgt = np.where(ok, P @ n + d, np.nan)
        y0, x0 = int(lm[9][1]), int(lm[9][0])
        unit.append(fw * np.nanmedian(Z[max(0, y0 - 3):y0 + 3, max(0, x0 - 3):x0 + 3]) / fx)    # mm per finger width
        for f, ch in FINGERS.items():
            pts = lm[ch]
            seglen = np.linalg.norm(np.diff(pts, axis=0), axis=1)
            cum = np.concatenate([[0], np.cumsum(seglen)])
            prof = np.full((len(SF), len(OFFS)), np.nan)
            for a_, sf in enumerate(SF):
                t = sf * cum[-1]
                k = min(np.searchsorted(cum, t, side='right') - 1, 2)
                u = (pts[k + 1] - pts[k]) / seglen[k]
                cpt = pts[k] + u * (t - cum[k])
                pr = np.array([-u[1], u[0]])
                for b_, o in enumerate(OFFS):
                    j, i = np.round(cpt + pr * o * fw).astype(int)
                    if 0 <= i < dh and 0 <= j < dw:
                        prof[a_, b_] = hgt[i, j]
            allp[f].append(prof)
    return man, {f: np.array(v) for f, v in allp.items()}, float(np.median(unit)), tables


def main(scan):
    man, allp, unit, tables = profiles(scan)
    c = man['calib']
    print(f"== {scan}: {len(man['frames'])} frames, depth {man['depth']['w']}x{man['depth']['h']}, absolute={c.get('absolute')}"
          f" filtered={c.get('filtered')}, camera to palm {np.median([f['dist'] for f in man['frames']]) * 1000:.0f} mm,"
          f" table fit: inliers {np.median([t[0] for t in tables]):.2f}, sd {np.median([t[1] for t in tables]):.2f} mm")
    lm = np.array(man['frames'][0]['lm'])
    for f, A in allp.items():
        M = np.nanmedian(A, 0)
        Ms = np.array([np.nanmean(M[max(0, a - 1):a + 2], 0) for a in range(len(M))])          # along the finger
        Ms = np.array([np.convolve(np.nan_to_num(r, nan=0), np.ones(3) / 3, 'same') for r in Ms])  # across it
        ch = FINGERS[f]
        seg = np.linalg.norm(np.diff(lm[ch], axis=0), axis=1)
        pip, dip = seg[0] / seg.sum(), (seg[0] + seg[1]) / seg.sum()
        rows = []
        for a_, sf in enumerate(SF):
            r = Ms[a_]
            k = int(np.argmax(np.where(np.abs(OFFS) <= 0.6, r, -99)))
            left, right = r[OFFS < OFFS[k] - 0.5], r[OFFS > OFFS[k] + 0.5]
            free = len(left) and len(right) and left.min() < 4 and right.min() < 4
            rows.append((sf, r[k], OFFS[k] * unit, free))
        rows = np.array(rows, dtype=float)

        def top(lo, hi):
            m = (rows[:, 3] > 0) & (rows[:, 0] >= lo) & (rows[:, 0] < hi)
            return f'{np.median(rows[m, 1]):5.1f} mm (n{m.sum():2d}, centre {np.median(rows[m, 2]):+.1f} mm off the tracked line)' if m.any() else '   —'
        print(f'   {f:7s} proximal phalanx {top(0, pip)} | middle phalanx {top(pip, dip)}')
        print('           along the finger (position: height, * = free of neighbours):',
              ' '.join(f"{r[0]:.2f}:{r[1]:.1f}{'*' if r[3] else ''}" for r in rows[::2]))


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    for a in sys.argv[1:]:
        main(a)
