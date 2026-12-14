import json, sys, os, numpy as np
from matplotlib.path import Path
d = sys.argv[1]; m = json.load(open(os.path.join(d, 'manifest.json')))
W, H = m['image']['w'], m['image']['h']; dw, dh = m['depth']['w'], m['depth']['h']
F = {'index': [5, 6, 7, 8], 'middle': [9, 10, 11, 12], 'ring': [13, 14, 15, 16], 'little': [17, 18, 19, 20]}
look0 = np.mean([f['look'] for f in m['frames']], 0); look0 /= np.linalg.norm(look0)
for i, f in enumerate(m['frames']):
    D = np.fromfile(os.path.join(d, f['depth']), np.float32).reshape(dh, dw) * 1000
    C = np.fromfile(os.path.join(d, f['conf']), np.uint8).reshape(dh, dw)
    fx, fy, cx, cy = f['K']; lm = np.array(f['lm'])
    sx, sy = W / dw, H / dh
    jj, ii = np.meshgrid(np.arange(dw), np.arange(dh)); u = (jj + .5) * sx - .5; v = (ii + .5) * sy - .5
    P = np.stack([(u - cx) / fx * D, (v - cy) / fy * D, D], -1)
    cen = lm[[0, 5, 9, 13, 17]].mean(0); span = np.linalg.norm(lm[5] - lm[17])
    reach = np.max(np.linalg.norm(lm - cen, axis=1)) + 0.6 * span
    far = (np.hypot(u - cen[0], v - cen[1]) > reach) & (C == 2) & (D > 100)
    Q = P[far][::4]
    best = None; rng = np.random.default_rng(0)
    for _ in range(300):
        s = Q[rng.choice(len(Q), 3, replace=False)]; n = np.cross(s[1] - s[0], s[2] - s[0]); ln = np.linalg.norm(n)
        if ln < 1e-6: continue
        n /= ln; d0 = -n @ s[0]; k = (np.abs(Q @ n + d0) < 4).sum()
        if best is None or k > best[0]: best = (k, n, d0)
    _, n, d0 = best; inl = Q[np.abs(Q @ n + d0) < 4]; c0 = inl.mean(0)
    n = np.linalg.svd(inl - c0, full_matrices=False)[2][2]; d0 = -n @ c0
    if d0 < 0: n, d0 = -n, -d0
    hgt = -(P @ n + d0)  # camera at origin is on the + side; heights toward camera positive
    hgt = -hgt if np.median(hgt[np.hypot(u - cen[0], v - cen[1]) < span * 0.5]) < 0 else hgt
    hs = lambda pts, q: np.percentile([hgt[int(p[1] / sy), int(p[0] / sx)] for p in pts], q)
    palm = [cen] + [cen + (lm[k] - cen) * t for k in [0, 5, 9, 13, 17] for t in (0.2, 0.4, 0.6)]
    hp = hs(palm, 75)
    tip = np.median([hs([lm[F[f][0]] + (lm[F[f][3]] - lm[F[f][0]]) * t for t in (0.65, 0.75, 0.85)], 50) for f in F])
    tilt = np.degrees(np.arccos(abs(n[2])))
    lk = np.array(f['look']); vt = np.degrees(np.arccos(np.clip(lk @ look0, -1, 1)))
    print(f"{i:2d} dist {d0:6.1f} camtilt {tilt:5.1f} lookdev {vt:5.1f}  palm {hp:5.1f}  tips {tip:5.1f}", 'REJECT' if (hp < 12 or hp > 50 or tip > 24) else '')
