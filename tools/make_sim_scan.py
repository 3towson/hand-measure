"""Make a simulated app scan of the printed mat, to check the mat code before there is a real scan of it.

    pip install numpy pillow
    python tools/make_sim_scan.py                  # writes scans/sim-mat/ (git-ignored, like real scans)
    python tools/test_engine.py --mat scans/sim-mat

It draws mat/hm-mat-a4 (the layout of tools/make_mat.py) as an iPhone camera would see it at 1920x1440, from the 5
directions of the app's guidance (straight down, and tilted 25 degrees toward the thumb, the little finger, the
fingertips and the wrist), with a flat skin-coloured right hand and forearm 20 mm above the paper that hide part of it.
It writes what the app saves: JPEG, depth in metres (256x192), K, camera pose and 21 hand points, and truth.json with
the true camera position on the mat for every frame. The hand is only a flat shape: the hand measurement is not
expected to work on it.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import make_mat  # noqa: E402  (the printed layout: marker codes and positions, palm patch, wrist ticks)

W, H, DW, DH = 1920, 1440, 256, 192
K = [1450.0, 1450.0, 959.5, 719.5]          # fx, fy, cx, cy in image pixels (about an iPhone 13 Pro wide camera)
SS = 2                                      # samples per pixel along each axis
PX_MM = 10                                  # resolution of the drawn mat
HAND_H = 20.0                               # height of the flat hand above the paper, mm
TABLE, SKIN = (46, 48, 53), (196, 148, 122)

# right hand, palm up, fingertips toward the top of the page (y small): the thumb is on the right (x large)
WRIST = (104.0, 226.0)
MCP = {'index': (128.0, 142.0), 'middle': (110.0, 138.0), 'ring': (92.0, 142.0), 'little': (76.0, 152.0)}
LEN = {'index': 72.0, 'middle': 80.0, 'ring': 74.0, 'little': 60.0}
RAD = {'index': 8.5, 'middle': 8.5, 'ring': 8.0, 'little': 7.5}
THUMB = [(128.0, 205.0), (144.0, 182.0), (154.0, 164.0), (161.0, 148.0)]
PALM = [(72, 228), (68, 152), (76, 140), (128, 134), (136, 146), (142, 170), (138, 228)]
FOREARM = (74.0, 134.0, 226.0, 400.0)       # x0, x1, y0, y1


def landmarks():
    """The 21 hand points in mat mm, in the order Vision and MediaPipe use."""
    pts = [WRIST] + THUMB
    for f in ['index', 'middle', 'ring', 'little']:
        x, y = MCP[f]
        pts += [(x, y - LEN[f] * k) for k in (0.0, 0.45, 0.75, 1.0)]
    return np.array(pts)


def mat_texture():
    """The printed sheet as grey levels, PX_MM pixels per mm (row = y, column = x)."""
    pw, ph = make_mat.PAPER
    tex = np.full((int(ph * PX_MM), int(pw * PX_MM)), 238, np.uint8)
    box = lambda x0, y0, x1, y1, v: tex.__setitem__((slice(round(y0 * PX_MM), round(y1 * PX_MM)), slice(round(x0 * PX_MM), round(x1 * PX_MM))), v)
    cell = make_mat.MARK / 8
    for code, (x, y) in zip(make_mat.CODES, make_mat.layout()):
        box(x, y, x + make_mat.MARK, y + make_mat.MARK, 22)
        bits = format(code, '036b')
        for r in range(6):
            for c in range(6):
                if bits[r * 6 + c] == '1':
                    box(x + (c + 1) * cell, y + (r + 1) * cell, x + (c + 2) * cell, y + (r + 2) * cell, 238)
    P = make_mat.PALM
    yy, xx = np.mgrid[0:tex.shape[0], 0:tex.shape[1]]
    X, Y = (xx + 0.5) / PX_MM, (yy + 0.5) / PX_MM
    qx = np.clip(X, P['x'] + P['r'], P['x'] + P['w'] - P['r']); qy = np.clip(Y, P['y'] + P['r'], P['y'] + P['h'] - P['r'])
    tex[(X - qx) ** 2 + (Y - qy) ** 2 <= P['r'] ** 2] = 222
    for x0, x1 in make_mat.TICKS:
        box(x0, make_mat.WRIST_Y - 0.25, x1, make_mat.WRIST_Y + 0.25, 168)
    return tex


def in_hand(X, Y):
    """True where the mat point (X, Y) lies under the flat hand or forearm."""
    def seg(a, b, r):
        a, b = np.array(a), np.array(b)
        ab = b - a
        t = np.clip(((X - a[0]) * ab[0] + (Y - a[1]) * ab[1]) / ab.dot(ab), 0, 1)
        return (X - a[0] - t * ab[0]) ** 2 + (Y - a[1] - t * ab[1]) ** 2 <= r * r
    inside = np.zeros(X.shape, bool)
    for a in range(len(PALM)):                                  # even-odd rule
        (xa, ya), (xb, yb) = PALM[a], PALM[a - 1]
        inside ^= ((ya > Y) != (yb > Y)) & (X < (xb - xa) * (Y - ya) / (yb - ya + 1e-12) + xa)
    x0, x1, y0, y1 = FOREARM
    inside |= (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1)
    for f, (x, y) in MCP.items():
        inside |= seg((x, y), (x, y - LEN[f]), RAD[f])
    for a, b in zip(THUMB, THUMB[1:]):
        inside |= seg(a, b, 10.0)
    return inside


def hit(C, d, h):
    """Where the rays C + s d meet the plane h mm above the paper (z = -h): s, X, Y."""
    s = (-h - C[2]) / d[..., 2]
    return s, C[0] + s * d[..., 0], C[1] + s * d[..., 1]


def look_at(C, target, roll):
    """Camera axes (x right, y down, z forward) in mat coordinates, as the columns of a rotation matrix."""
    z = np.array(target, float) - C
    z /= np.linalg.norm(z)
    xd = np.array([-np.sin(roll), np.cos(roll), 0.0])          # image x roughly along the page, toward the wrist
    x = xd - xd.dot(z) * z
    x /= np.linalg.norm(x)
    return np.column_stack([x, np.cross(z, x), z])


def render(Rcm, C, tex, rng):
    fx, fy, cx, cy = K
    out = np.zeros((H, W, 3), np.float32)
    uu = (np.arange(W * SS) + 0.5) / SS - 0.5
    for r0 in range(0, H, 160):
        vv = (np.arange(r0 * SS, (r0 + 160) * SS) + 0.5) / SS - 0.5
        U, V = np.meshgrid(uu, vv)
        d = np.stack([(U - cx) / fx, (V - cy) / fy, np.ones_like(U)], -1) @ Rcm.T
        _, Xh, Yh = hit(C, d, HAND_H)
        _, X, Y = hit(C, d, 0.0)
        ix, iy = np.floor(X * PX_MM).astype(int), np.floor(Y * PX_MM).astype(int)
        on = (ix >= 0) & (iy >= 0) & (ix < tex.shape[1]) & (iy < tex.shape[0])
        g = np.where(on, tex[np.clip(iy, 0, tex.shape[0] - 1), np.clip(ix, 0, tex.shape[1] - 1)], 0).astype(np.float32)
        rgb = np.where(on[..., None], g[..., None] * np.array([1.0, 0.99, 0.95], np.float32), np.array(TABLE, np.float32))
        rgb = np.where(in_hand(Xh, Yh)[..., None], np.array(SKIN, np.float32), rgb)
        out[r0:r0 + 160] = rgb.reshape(160, SS, W, SS, 3).mean(axis=(1, 3))
    yy, xx = np.mgrid[0:H, 0:W]
    light = 1.02 - 0.18 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (W / 2)) ** 2) + 0.06 * (xx / W - 0.5)
    img = Image.fromarray(np.clip(out * light[..., None], 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    arr = np.asarray(img).astype(np.float32) + rng.normal(0, 2.5, (H, W, 1))
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def depth_map(Rcm, C, rng):
    fx, fy, cx, cy = K
    j, i = np.meshgrid(np.arange(DW), np.arange(DH))
    U, V = (j + 0.5) * W / DW - 0.5, (i + 0.5) * H / DH - 0.5          # depth pixel centres in image pixels
    d = np.stack([(U - cx) / fx, (V - cy) / fy, np.ones_like(U)], -1) @ Rcm.T
    sh, Xh, Yh = hit(C, d, HAND_H)
    s0, _, _ = hit(C, d, 0.0)
    z = np.where(in_hand(Xh, Yh), sh, s0) + rng.normal(0, 1.5, s0.shape)  # z along the optical axis, as LiDAR depth
    return (z / 1000).astype('<f4')


def arkit_pose(Rcm, C):
    """camera.transform as the app stores it: ARKit camera axes (x right, y up, z back) to a y-up world, metres,
    column by column. World here: x = mat x, y = up (-mat z), z = mat y."""
    Rw = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
    A = Rw @ Rcm @ np.diag([1.0, -1.0, -1.0])
    T = Rw @ C / 1000
    return [float(v) for col in range(4) for v in (list(A[:, col]) + [0.0] if col < 3 else list(T) + [1.0])]


def main(out):
    os.makedirs(out, exist_ok=True)
    rng = np.random.default_rng(7)
    tex = mat_texture()
    lm3 = landmarks()
    zones = [(0, 0, 0), (25, 1, 0), (25, -1, 0), (25, 0, -1), (25, 0, 1)]   # tilt, direction on the page (x, y)
    frames, truth = [], []
    for n, ((tilt, dx, dy), dist) in enumerate((z, d) for z in zones for d in (330.0, 365.0, 400.0)):
        target = np.array([104.0, 170.0, 0.0]) + np.r_[rng.uniform(-10, 10, 2), 0]
        t = np.radians(tilt + rng.uniform(-3, 3))
        C = target + dist * np.array([np.sin(t) * dx, np.sin(t) * dy, -np.cos(t)])
        Rcm = look_at(C, target, np.radians(rng.uniform(-8, 8)))
        render(Rcm, C, tex, rng).save(os.path.join(out, f'f{n:03d}.jpg'), quality=92)
        depth_map(Rcm, C, rng).tofile(os.path.join(out, f'd{n:03d}.bin'))
        P = np.column_stack([lm3, np.full(len(lm3), -HAND_H)]) - C
        pc = P @ Rcm                                                    # hand points in camera coordinates
        lm = [[K[0] * x / z + K[2], K[1] * y / z + K[3]] for x, y, z in pc]
        pose = arkit_pose(Rcm, C)
        frames.append({'jpg': f'f{n:03d}.jpg', 'depth': f'd{n:03d}.bin', 'K': K, 'look': [-pose[8], -pose[9], -pose[10]],
                       'pose': pose, 'lm': lm, 't': n * 0.1})
        truth.append({'k': n, 'cam': [round(float(v), 3) for v in C], 'height': round(float(-C[2]), 3)})
        print(f'frame {n:2d}: camera at ({C[0]:6.1f}, {C[1]:6.1f}) mm on the page, {-C[2]:5.1f} mm above it')
    man = {'version': 1, 'palmUp': True, 'device': 'simulated', 'image': {'w': W, 'h': H},
           'depth': {'w': DW, 'h': DH, 'unit': 'm'}, 'frames': frames}
    json.dump(man, open(os.path.join(out, 'manifest.json'), 'w'))
    json.dump(truth, open(os.path.join(out, 'truth.json'), 'w'), indent=0)
    print('->', os.path.relpath(out, ROOT))


if __name__ == '__main__':
    main(os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, 'scans', 'sim-mat'))
