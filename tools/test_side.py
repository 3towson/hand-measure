"""Finger thickness from the side (web/side.js): on recordings from the app, and on simulated hands of known size.

    MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents com.threetowson.handmeasure.H2U99YFYXU /Documents/SideScans scans/<folder>
    python tools/test_side.py scans/<folder>/SideScans/<date> [--picture out.png]    # one or more recordings, anywhere on disk
    python tools/test_side.py                                                        # simulated hands; exit code 1 when a check fails

Runs engine.html headless, the way the app does (make_engine.py first). For a recording it prints every pose with the
reason when it is refused, and each finger's width and thickness (mm) at fixed distances from the fingertip.
The simulated hands check the geometry (distance, camera angle, a hand not quite on its edge, a curled neighbour) and
that a wrong pose is refused. Skin, light and LiDAR are a guess there: they do not show how well it works on a real hand.
Needs numpy and pillow. Real sizes come out of a recording: never copy them into tracked files (public repo).
"""
import base64, io, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, SEEDED, serve  # noqa: E402

FINGERS = ['index', 'middle', 'ring', 'little', 'thumb']
APP = 'window.sent = []; window.webkit = {messageHandlers: {hm: {postMessage: m => window.sent.push(m)}}};'


class Engine:
    """engine.html in a headless browser, with a recording given as {file name: bytes} in place of the app's folder."""

    def __enter__(self):
        from playwright.sync_api import sync_playwright
        self.p, self.port = sync_playwright().start(), serve()
        exe = os.environ.get('CHROME')
        self.b = self.p.chromium.launch(executable_path=exe) if exe else self.p.chromium.launch()
        return self

    def __exit__(self, *a):
        self.b.close()
        self.p.stop()

    def page(self, files, thickness=None):
        pg = self.b.new_page(viewport={'width': 430, 'height': 900})
        pg.add_init_script(SEEDED + APP)
        pg.errors = []
        pg.on('pageerror', lambda e: pg.errors.append(str(e)[:300]))

        def answer(route):
            name = route.request.url.rsplit('/', 1)[1]
            body = json.dumps(thickness).encode() if name == 'thickness.json' and thickness else files(name) if callable(files) else files.get(name)
            route.fulfill(status=200 if body else 404, body=body or b'')
        pg.route('**/scan/*', answer)
        pg.route('**/thickness.json', answer)
        pg.goto(f'http://127.0.0.1:{self.port}/ios/HandMeasure/Engine/engine.html')
        return pg

    @staticmethod
    def run(pg):
        """What the app gets back from one call of runScan: the messages it sent."""
        n = pg.evaluate('() => window.sent.length')
        pg.evaluate("() => window.runScan('scan/')")
        return pg.evaluate('n => window.sent.slice(n)', n)


def side_of(messages):
    got = [m for m in messages if m['type'] == 'side']
    return json.loads(got[-1]['text']) if got else None


def show(side):
    for p in side['poses']:
        extra = ''.join(f'  {k} {p[k]:.2f}' for k in ('ratio', 'near') if p.get(k) is not None)
        print(f"   set {p['set']} {p['pose']:7s} {'ok     ' if p['ok'] else 'REFUSED'}{extra}  {p['why']}")
    cols = [k for k in range(len(side['at'])) if side['at'][k] % 5 == 0 and side['at'][k] <= 70]
    print('   mm from the tip  ' + ' '.join(f"{side['at'][k]:5.0f}" for k in cols) + '    base        middle     sets differ')
    for f in FINGERS:
        s = side['fingers'][f]
        for dim in ('width', 'thickness'):
            v = s.get(dim) or [None] * len(side['at'])
            spot = ' '.join(f"{s[k][dim]:5.1f}{'~' if dim == 'thickness' and s[k]['est'] else ' '}@{s[k]['at']:2.0f}" if s.get(k) and s[k][dim] is not None else '    -    ' for k in ('base', 'mid'))
            print(f'   {f:6s} {dim:9s} ' + ' '.join(f'{v[k]:5.1f}' if v[k] is not None else '   - ' for k in cols) + '  ' + spot + (f"   {s['spread']:.2f}" if dim == 'thickness' and s['spread'] is not None else ''))


def recordings(paths, picture):
    with Engine() as e:
        for path in paths:
            def files(name, d=path):
                f = os.path.join(d, name)
                return open(f, 'rb').read() if os.path.isfile(f) else None
            pg = e.page(files)
            messages = e.run(pg)
            print('==', path)
            side = side_of(messages)
            if side:
                show(side)
            else:
                print('   no result:', messages, pg.errors)
            if picture and side:
                open(picture, 'wb').write(base64.b64decode(pg.evaluate("() => document.getElementById('cv').toDataURL('image/png')").split(',')[1]))
            pg.close()


# ---------------------------------------------------------------- simulated hands
import numpy as np  # noqa: E402

W, H, DW, DH = 1920, 1440, 256, 192
K = [1467.0, 1467.0, 958.0, 719.0]
SHAPE = ([0, 1, 3, 6, 10, 15, 25, 35, 46, 56, 90], [0, .38, .58, .72, .80, .84, .88, .92, 1.0, .97, 1.0])      # width along a finger
RATIO = ([0, 10, 15, 25, 46, 90], [.74, .76, .80, .85, .91, .94])                                             # thickness / width


def width(f, s, hand):
    return hand[f] * np.interp(s, *SHAPE)


def thickness(f, s, hand):
    return width(f, s, hand) * np.interp(s, *RATIO) * hand.get('flat', 1)


class Scene:
    """A picture and a depth map: a dark table seen from above and tubes with an elliptic cross-section."""

    def __init__(self, dist, tilt, rng):
        x, y = np.meshgrid((np.arange(W) - K[2]) / K[0], (np.arange(H) - K[3]) / K[1])
        self.x, self.y, self.rng = x, y, rng
        self.table = dist / (1 + np.tan(np.radians(tilt)) * x)            # the table's depth at every pixel
        self.z, self.skin = self.table.copy(), np.zeros((H, W))

    def tube(self, tip, direction, length, across, high, roll=0.0, lost=False):
        """across(s), high(s): full sizes sideways and towards the camera, s mm from the tip; roll turns it (degrees)."""
        d = np.array(direction, float) / np.linalg.norm(direction)
        e1 = np.cross([0, 0, 1], d); e1 /= np.linalg.norm(e1); e2 = np.cross(d, e1)
        c, s_ = np.cos(np.radians(roll)), np.sin(np.radians(roll))
        e1, e2 = c * e1 + s_ * e2, -s_ * e1 + c * e2
        ends = np.array([tip, np.array(tip) + d * length])
        u, v = ends[:, 0] / ends[:, 2] * K[0] + K[2], ends[:, 1] / ends[:, 2] * K[1] + K[3]
        pad = 190
        j0, j1, i0, i1 = int(max(0, u.min() - pad)), int(min(W, u.max() + pad)), int(max(0, v.min() - pad)), int(min(H, v.max() + pad))
        if j0 >= j1 or i0 >= i1:
            return
        r = np.stack([self.x[i0:i1, j0:j1], self.y[i0:i1, j0:j1], np.ones((i1 - i0, j1 - j0))], -1)
        rd, r1, r2, td, t1, t2 = r @ d, r @ e1, r @ e2, np.dot(tip, d), np.dot(tip, e1), np.dot(tip, e2)
        z = np.full(rd.shape, float(tip[2]))
        for _ in range(6):                                      # where the ray meets the cross-section at its own s
            s = rd * z - td; a = np.maximum(across(s) / 2, 1e-3); b = np.maximum(high(s) / 2, 1e-3)
            A, B, C = (r1 / a) ** 2 + (r2 / b) ** 2, r1 * t1 / a ** 2 + r2 * t2 / b ** 2, (t1 / a) ** 2 + (t2 / b) ** 2 - 1
            disc = B * B - A * C; z = (B - np.sqrt(np.maximum(disc, 0))) / A
        hit = np.where((disc > 0) & (s > 0) & (s < length), z, np.inf)
        new = hit < self.z[i0:i1, j0:j1]
        self.skin[i0:i1, j0:j1][new] = 1
        if not lost:
            self.z[i0:i1, j0:j1][new] = hit[new]

    def frame(self, about, k, files):
        from PIL import Image, ImageFilter
        soft = np.asarray(Image.fromarray((self.skin * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(float)[..., None] / 255
        noise = self.rng.normal(0, 3, (H, W, 1))
        rgb = np.clip(soft * np.array([196., 148, 122]) + (1 - soft) * np.array([22., 24, 28]) + noise, 0, 255).astype(np.uint8)
        b = io.BytesIO(); Image.fromarray(rgb).save(b, 'JPEG', quality=92)
        z = np.asarray(Image.fromarray(self.z.astype(np.float32)).resize((DW, DH), Image.BILINEAR))
        z = z * (1 + self.rng.normal(0, 0.003)) + self.rng.normal(0, 1.0, z.shape)          # one distance error per frame, and speckle
        files[f'f{k:03d}.jpg'], files[f'd{k:03d}.bin'] = b.getvalue(), (z / 1000).astype(np.float32).tobytes()
        return {'jpg': f'f{k:03d}.jpg', 'depth': f'd{k:03d}.bin', 'K': K, 'set': 1, 'take': 0, **about}


def px(p):
    return [p[0] / p[2] * K[0] + K[2], p[1] / p[2] * K[1] + K[3], 0.9]


FLAT_BOX, BOX = [[460, 1100], [460, 340], [1536, 340], [1536, 1100]], [[420, 900], [420, 540], [1100, 540], [1100, 900]]
TOP = {'index': 66, 'middle': 48, 'ring': 29, 'little': 7.5, 'thumb': 78}                 # height of a finger's centre, hand on its edge


def flat_frame(hand, rng, k, files, dist):
    sc, lm, up = Scene(dist, rng.uniform(-3, 3), rng), [[0, 0, 0.9]] * 21, {'index': 8, 'middle': 8, 'ring': 7.5, 'little': 6.5}
    for i, (f, y, x) in enumerate((('index', -36, -62), ('middle', -11, -72), ('ring', 13, -64), ('little', 36, -44))):
        tip = np.array([x, y * hand['index'] / 19, dist - up[f]]); d = np.array([1, -0.06 * (i - 1.5), 0])
        sc.tube(tip, d, 100, lambda s, f=f: width(f, s, hand), lambda s, f=f: thickness(f, s, hand))
        d = d / np.linalg.norm(d)
        for j, s in enumerate((88, 46, 24, 2)):
            lm[5 + 4 * i + j] = px(tip + d * s)
    tip = np.array([-2., -73 - 19 * hand['index'] / 19, dist - 26]); d = np.array([1, 0.75, 0]) / 1.25
    sc.tube(tip, d, 75, lambda s: thickness('thumb', s, hand), lambda s: width('thumb', s, hand))
    for j, s in enumerate((66, 32, 2)):
        lm[2 + j] = px(tip + d * s)
    lm[1], lm[0] = px(tip + d * 95), px(np.array([125., 0, dist - 12]))
    sc.tube(np.array([22., 0, dist - 14]), [1, 0, 0], 130, lambda s: 0 * s + 82 * hand['index'] / 19, lambda s: 0 * s + 24)
    return sc.frame({'pose': 'flat', 'box': FLAT_BOX, 'lmc': lm}, k, files)


def pose_frame(hand, f, rng, k, files, dist, roll, lost=False):
    """Hand on its little-finger edge. roll 0 is a true side view, 90 the nail (for the thumb the other way round)."""
    sc = Scene(dist, rng.uniform(-3, 3), rng)
    tip = np.array([-70 + rng.uniform(-8, 8), rng.uniform(-6, 6), dist - TOP[f]]); d = np.array([1, rng.uniform(-.15, .15), rng.uniform(-.12, .12) if f != 'little' else 0])
    a, b = (lambda s: thickness(f, s, hand)), (lambda s: width(f, s, hand))
    sc.tube(tip, d, 95, a, b, roll, lost=lost or f == 'little')
    sc.tube(tip + [57, 12, 20], [1, 0.1, 0], 60, lambda s: 0 * s + 34, lambda s: 0 * s + 20, lost=lost or f == 'little')   # curled neighbours, a little lower
    sc.tube(tip + [84, 6, 8], [1, 0, 0], 120, lambda s: 0 * s + 70, lambda s: 0 * s + 24, lost=lost or f == 'little')
    return sc.frame({'pose': f, 'box': BOX, 'lmc': []}, k, files)


def recording(hand, seed, roll=0.0, lost=(), dist=300):
    rng, files, frames = np.random.default_rng(seed), {}, []
    for pose in ['flat'] + FINGERS:
        for _ in range(2):
            k, at = len(frames), dist * rng.uniform(.95, 1.05)
            if pose == 'flat':
                frames.append(flat_frame(hand, rng, k, files, at + 20))
            else:
                frames.append(pose_frame(hand, pose, rng, k, files, at, 90 if pose == 'thumb' else roll, pose in lost))
    man = {'version': 1, 'kind': 'side', 'image': {'w': W, 'h': H}, 'depth': {'w': DW, 'h': DH, 'unit': 'm'}, 'frames': frames}
    files['manifest.json'] = json.dumps(man).encode()
    return files, man


HANDS = {'middle': {'index': 19.0, 'middle': 19.5, 'ring': 18.5, 'little': 16.5, 'thumb': 21.0},
         'small, thin': {'index': 15.5, 'middle': 16.0, 'ring': 15.0, 'little': 13.0, 'thumb': 17.5, 'flat': 0.92},
         'large, thick': {'index': 23.0, 'middle': 23.5, 'ring': 22.0, 'little': 19.5, 'thumb': 25.5, 'flat': 1.05}}


def simulated():
    fails = []

    def check(what, ok, got=''):
        print(('ok    ' if ok else 'WRONG ') + what + (f'   {got}' if got not in ('', 0) else ''), flush=True)
        fails.extend([] if ok else [what])
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(4) as pool, Engine() as e:                # drawing a recording takes about 10 s
        made = {(name, roll): pool.submit(recording, hand, 10 * n + roll, roll) for n, (name, hand) in enumerate(HANDS.items()) for roll in (0, 15)}
        hand = HANDS['middle']
        nails, right, lost = pool.submit(recording, hand, 77, 90), pool.submit(recording, hand, 78), pool.submit(recording, hand, 79, 0, ('middle',))
        for name, hand in HANDS.items():
            for roll in (0, 15):
                files, _ = made[name, roll].result()
                pg = e.page(files); side = side_of(e.run(pg))
                off = {'seen': [], 'est': []}
                for f in FINGERS:
                    for spot in ('base', 'mid'):
                        s = side['fingers'][f].get(spot)
                        if s and s['thickness'] is not None:
                            off['est' if s['est'] else 'seen'].append(s['thickness'] - float(thickness(f, s['at'], hand)))
                    p = side['fingers'][f]['thickness']
                    if p and p[4]:
                        off['seen'].append(p[4] - float(thickness(f, 15, hand)))
                bad = [p for p in side['poses'] if not p['ok']]
                text = ', '.join(f"{k}: {np.mean(v):+.2f} mean, {max(map(abs, v)):.2f} most ({len(v)})" for k, v in off.items() if v)
                lim = 0.5 if roll == 0 else 0.9
                check(f'{name} hand, turned {roll}°: every pose taken, thickness within {lim} mm', not bad and len(off['seen'] + off['est']) == 14 and max(map(abs, off['seen'] + off['est'])) < lim, text + (f' refused: {bad}' if bad else ''))
                empty = pg.evaluate("() => [...document.querySelectorAll('#tb tr[data-v=\"\"]')].filter(r => r.getClientRects().length).length")
                check('   the page shows only rows with a value, no page errors', not pg.errors and empty == 0, pg.errors or (empty and f'{empty} empty rows'))
                pg.close()
        files, man = nails.result()                                        # nails to the camera, like the first real recording
        pg = e.page(files); side = side_of(e.run(pg))
        four = [p for p in side['poses'] if p['pose'] in FINGERS[:4]]
        check('nails to the camera: all four refused, no thickness given', not any(p['ok'] for p in four) and all(side['fingers'][f]['thickness'] is None for f in FINGERS[:4]), [round(p['ratio'] or 0, 2) for p in four])
        # the refused poses taken again, the right way: called again on the same page, as the app does after every pose
        again, man2 = right.result()
        for fr in man2['frames']:
            if fr['pose'] in FINGERS[:4]:
                new = {**fr, 'take': 1, 'jpg': 'n' + fr['jpg'], 'depth': 'n' + fr['depth']}
                files[new['jpg']], files[new['depth']] = again[fr['jpg']], again[fr['depth']]
                man['frames'].append(new)
        man['done'] = False
        files['manifest.json'] = json.dumps(man).encode()
        side = side_of(e.run(pg))
        check('taken again: the new take replaces the refused one', all(p['ok'] for p in side['poses']) and all(side['fingers'][f]['thickness'] for f in FINGERS))
        pg.close()
        files, _ = lost.result()
        pg = e.page(files); side = side_of(e.run(pg))
        check('LiDAR loses a raised finger: refused', not next(p for p in side['poses'] if p['pose'] == 'middle')['ok'], next(p for p in side['poses'] if p['pose'] == 'middle')['near'])
        pg.close()
    print('all passed' if not fails else f'{len(fails)} failed')
    return bool(fails)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    args, picture = sys.argv[1:], None
    if '--picture' in args:
        i = args.index('--picture'); picture = args[i + 1]; del args[i:i + 2]
    sys.exit(recordings(args, picture) if args else simulated())
