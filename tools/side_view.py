"""Finger outlines from a side-view recording (the app's ทดลอง → ความหนานิ้วจากด้านข้าง, FingerSideView.swift).

    MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents com.threetowson.handmeasure.H2U99YFYXU /Documents/SideScans scans/<folder>
    python tools/side_view.py scans/<folder>/SideScans/<date> [--picture out.jpg]

For every pose it prints how wide the straight finger's outline is at 15, 25, 35, 45 and 55 mm from the fingertip, per
set (median over the frames), and the same for the flat hand. Which dimension that is depends on the side of the
finger the camera saw: with the hand on its little-finger edge it is the thickness, with the nail facing the camera it
is the width (look at --picture). The thumb is the other way round: lying flat it shows its side.

Scale: the camera's focal length and the distance of the finger. In the finger poses LiDAR's depth along the finger's
middle gives the distance of its near side, and the outline lies half a finger behind it. On the flat hand LiDAR loses
the fingers in the table, so there it is the table plane less the height of the finger's centre (FH in measure.js).
A thumb on the flat hand stands off the table, so LiDAR is used for it as well. Where LiDAR reads under 10 mm above the
table along a finger it has lost the finger: the scale is then wrong, and the line says so.
Edges: 50% between skin and table, sub-pixel, on lines across the finger. Needs a dark, plain table. Needs numpy, pillow.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw

AT = [15, 25, 35, 45, 55]                                            # mm from the fingertip
TIPS = {'index': (6, 8), 'middle': (10, 12), 'ring': (14, 16), 'little': (18, 20), 'thumb': (3, 4)}
FH = {'index': 8, 'middle': 8, 'ring': 7.5, 'little': 6.5, 'thumb': 9}


def bilinear(a, x, y):
    x = np.clip(x, 0, a.shape[1] - 1.001); y = np.clip(y, 0, a.shape[0] - 1.001)
    i, j = y.astype(int), x.astype(int); fy, fx = y - i, x - j
    return a[i, j] * (1 - fx) * (1 - fy) + a[i, j + 1] * fx * (1 - fy) + a[i + 1, j] * (1 - fx) * fy + a[i + 1, j + 1] * fx * fy


def edge(red, p, d, reach):
    """Distance from p along d to where the red channel falls half way from skin to table, or None."""
    t = np.arange(0, reach, 0.5)
    v = bilinear(red, p[0] + d[0] * t, p[1] + d[1] * t)
    skin = np.median(v[:16])
    low = np.flatnonzero(v < 0.45 * skin)
    if skin < 60 or not len(low) or low[0] < 8:
        return None
    k = low[0]
    table = np.median(v[k + 12:k + 36]) if k + 20 < len(v) else v[-1]
    inner = np.median(v[max(0, k - 28):max(1, k - 12)])
    half = (inner + table) / 2
    c = np.flatnonzero(v[max(0, k - 16):] < half)
    if not len(c):
        return None
    q = max(0, k - 16) + c[0]
    return t[q] if q == 0 else t[q - 1] + 0.5 * (v[q - 1] - half) / max(1e-6, v[q - 1] - v[q])


def outline(red, tip, u, half0):
    """From a rough tip and the direction u (towards the tip): the finger's axis, its tip, and its half widths."""
    tip, u = np.array(tip, float), np.array(u, float) / np.hypot(*u)
    back = np.arange(0.8, 5.2, 0.1) * half0
    for _ in range(3):
        n = np.array([-u[1], u[0]]); mid = []
        for b in back[:28]:
            p = tip - u * b
            a, c = edge(red, p, n, 2.2 * half0), edge(red, p, -n, 2.2 * half0)
            if a is not None and c is not None and a + c < 2.9 * half0:
                mid.append(p + n * (a - c) / 2)
        if len(mid) < 10:
            return None
        mid = np.array(mid); m = mid.mean(0); w = np.linalg.svd(mid - m)[2][0]
        u = w if w @ u > 0 else -w
        n = np.array([-u[1], u[0]])
        base = m + u * ((tip - m) @ u) - u * 1.2 * half0
        e = [edge(red, base + n * s * half0, u, 4 * half0) for s in (-0.4, -0.2, 0, 0.2, 0.4)]
        e = [x for x in e if x is not None]
        if not e:
            return None
        tip = base + u * max(e)
    return tip, u


def rough_tip(red, box):
    """Finger poses: the outline's end nearest the top of the screen inside the frame drawn there (small image x)."""
    x0, x1 = int(min(q[0] for q in box)), int(max(q[0] for q in box)); y0, y1 = int(min(q[1] for q in box)) - 40, int(max(q[1] for q in box)) + 40
    m = red[max(0, y0):y1, max(0, x0 - 120):x1] > 95
    cols = np.flatnonzero(m.sum(0) > 25)
    if not len(cols):
        return None
    pts = []
    for k in range(cols[0] + 30, min(cols[0] + 230, m.shape[1]), 10):
        ys = np.flatnonzero(m[:, k])
        if not len(ys):
            continue
        runs = np.split(ys, np.flatnonzero(np.diff(ys) > 3) + 1)
        near = min(runs, key=lambda r: abs(r.mean() - (pts[-1][1] if pts else np.flatnonzero(m[:, cols[0] + 12]).mean())))
        if len(near) < 170:
            pts.append((k, near.mean(), len(near)))
    if len(pts) < 6:
        return None
    P = np.array(pts); s = np.polyfit(P[:, 0], P[:, 1], 1)[0]
    ox, oy = max(0, x0 - 120), max(0, y0)
    return (cols[0] + ox, np.polyval(np.polyfit(P[:, 0], P[:, 1], 1), cols[0]) + oy), (-1.0, -s), np.median(P[:, 2]) / 2


def table_plane(z, K, W, H, keep):
    """Depth of the table at any pixel: least squares on 1/z (a plane in space is linear there), outliers dropped."""
    h, w = z.shape; j, i = np.meshgrid(np.arange(w), np.arange(h)); u = (j + 0.5) * W / w; v = (i + 0.5) * H / h
    A = np.c_[(u.ravel() - K[2]) / K[0], (v.ravel() - K[3]) / K[1], np.ones(w * h)]; q = 1 / np.maximum(z.ravel(), 1); ok = keep.ravel() & (z.ravel() > 100) & (z.ravel() < 900)
    for _ in range(12):
        x = np.linalg.lstsq(A[ok], q[ok], rcond=None)[0]; r = 1 / (A @ x) - z.ravel(); ok = keep.ravel() & (np.abs(r) < 6) if _ > 3 else ok & (r < np.percentile(r[ok], 95)) & (r > np.percentile(r[ok], 5))
    return lambda u, v: 1 / (x[0] * (u - K[2]) / K[0] + x[1] * (v - K[3]) / K[1] + x[2])


def measure(D, f, man):
    """{finger: {mm from the tip: mm across}} for one frame, plus what is needed to draw it."""
    W, H = man['image']['w'], man['image']['h']; dw, dh = man['depth']['w'], man['depth']['h']; K = f['K']
    red = np.asarray(Image.open(os.path.join(D, f['jpg'])).convert('RGB'))[:, :, 0].astype(float)
    z = np.fromfile(os.path.join(D, f['depth']), np.float32).reshape(dh, dw) * 1000
    small = np.asarray(Image.fromarray(red.astype(np.uint8)).resize((dw, dh)))
    plane = table_plane(z, K, W, H, small < 70)
    flat = f['pose'] == 'flat'; out, draw, info = {}, [], {}
    for name in (TIPS if flat else [f['pose']]):
        if flat:
            a, b = (np.array(f['lmc'][k][:2]) for k in TIPS[name]); start = (b, b - a, 0.5 * 0.30 * np.hypot(*(np.array(f['lmc'][5][:2]) - np.array(f['lmc'][17][:2]))))
        else:
            start = rough_tip(red, f['box'])
        o = start and outline(red, *start)
        if not o:
            continue
        tip, u = o; n = np.array([-u[1], u[0]]); half0 = start[2]; res = {}
        d0 = plane(*tip); pxmm = K[0] / d0
        s = np.arange(6, 62, 2.0)
        if flat and name != 'thumb':
            centre = lambda mm, p: plane(*p) - FH[name]
        else:                                                        # near side along the finger's middle, straight line fit
            zz = []
            for mm in s:
                p = tip - u * mm * pxmm; c, r = int(p[0] / W * dw), int(p[1] / H * dh)
                zz.append(np.median(z[r - 1:r + 2, c - 1:c + 2]))
            zz = np.array(zz); ok = np.ones(len(s), bool)
            for _ in range(4):
                fit = np.polyfit(s[ok], zz[ok], 1); ok = np.abs(np.polyval(fit, s) - zz) < 4
                if ok.sum() < 8:
                    break
            info['height'] = float(np.median([plane(*(tip - u * mm * pxmm)) for mm in s]) - np.median(zz)); info['tiltmm'] = float(fit[0])
            centre = None
        for mm in AT:
            zc = d0; w = None
            for _ in range(4):
                p = tip - u * mm * K[0] / zc
                a, c = edge(red, p, n, 2.2 * half0), edge(red, p, -n, 2.2 * half0)
                if a is None or c is None:
                    w = None; break
                zc = centre(mm, p) if centre else np.polyval(fit, mm) + (w or 16) / 2
                w = 2 * zc * np.sin(np.arctan((a + c) / 2 / K[0]))
            if w:
                res[mm] = w; draw.append((p + n * a, p - n * c, name, mm))
        out[name] = res
    return out, draw, info


def note(h):
    if not h:
        return ''
    m = np.median(h)
    return f'  near side {m:.0f} mm above the table' + (': LiDAR LOST THE FINGER, ignore' if m < 10 else ': LiDAR unsteady' if np.std(h) > 4 else '')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    D = sys.argv[1]; man = json.load(open(os.path.join(D, 'manifest.json'), encoding='utf-8')); F = man['frames']
    last = {}
    for f in F:
        last[f['set'], f['pose']] = max(last.get((f['set'], f['pose']), 0), f['take'])
    got, pics = {}, {}
    for f in F:
        if f['take'] < last[f['set'], f['pose']]:
            continue
        r, draw, info = measure(D, f, man); pics[f['set'], f['pose']] = (f, draw)
        for name, res in r.items():
            for mm, w in res.items():
                got.setdefault((name, f['pose'] == 'flat', f['set']), {}).setdefault(mm, []).append(w)
        if info:
            got.setdefault(('height', 'thumb' if f['pose'] == 'flat' else f['pose'], f['pose'] == 'flat', f['set']), []).append(info['height'])
    print('mm across the outline, at mm from the fingertip (median of the frames, largest frame-to-frame sd in brackets)')
    for name in TIPS:
        for flat in (True, False):
            for s in sorted({k[0] for k in last}):
                g = got.get((name, flat, s))
                if g:
                    print(f'{name:7s} {"flat hand  " if flat else "finger pose"} set {s}: ' + '  '.join(f'{mm}: {np.median(g[mm]):5.1f}' if len(g.get(mm, [])) > 2 else f'{mm}:   -  ' for mm in AT) +
                          f'  ({max(np.std(v) for v in g.values()):.2f})' +                           note(got.get(('height', name, flat, s))))
    if '--picture' in sys.argv:
        ims = []
        for (s, p), (f, draw) in sorted(pics.items(), key=lambda x: (x[0][0], man['poses'].index(x[0][1]))):
            a = Image.open(os.path.join(D, f['jpg'])).convert('RGB'); g = ImageDraw.Draw(a)
            for e1, e2, _, _ in draw:
                g.line([tuple(e1), tuple(e2)], fill=(255, 220, 0), width=4)
            b = f['box']; a = a.crop((int(min(q[0] for q in b)) - 40, int(min(q[1] for q in b)) - 40, int(max(q[0] for q in b)) + 40, int(max(q[1] for q in b)) + 40)).rotate(-90, expand=True)
            a.thumbnail((330, 520)); ims.append(a)
        W = Image.new('RGB', (330 * 6, 520 * ((len(ims) + 5) // 6)))
        for i, a in enumerate(ims):
            W.paste(a, (330 * (i % 6), 520 * (i // 6)))
        W.save(sys.argv[sys.argv.index('--picture') + 1], quality=90)
