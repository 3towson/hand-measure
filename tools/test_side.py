"""Finger thickness from the side (web/side.js): on recordings from the app, and on simulated hands of known size.

    MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents com.threetowson.handmeasure.H2U99YFYXU /Documents/SideScans scans/<folder>
    python tools/test_side.py scans/<folder>/SideScans/<date> [--picture out.png]    # one or more recordings, anywhere on disk
    python tools/test_side.py scans/<...>/SideScans/<date> --scan scans/<...>        # and what it changes in a scan of the same hand
    python tools/test_side.py                                                        # simulated hands; exit code 1 when a check fails

Runs engine.html headless, the way the app does (make_engine.py first). For a recording it prints every pose with the
reason when it is refused, and each finger's width and thickness (mm) at fixed distances from the fingertip.
The simulated hands check the geometry (distance, camera angle, a hand not quite on its edge, a curled neighbour) and
that a wrong pose is refused. Skin, light and LiDAR are a guess there: they do not show how well it works on a real hand.
Needs numpy and pillow. Real sizes come out of a recording: never copy them into tracked files (public repo).
"""
import base64, io, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import SEEDED, open_engine, serve  # noqa: E402

FINGERS = ['index', 'middle', 'ring', 'little', 'thumb']
POSES = ['flat', 'index', 'middle', 'fan', 'thumb']            # until version 13; from 14 on the thumb is laid on the table
POSES_14 = ['flat', 'index', 'middle', 'fan', 'print']
LEFT = ['left_index', 'left_middle', 'left_ring', 'left_little']   # from version 18: the four fingers in the same pose
POSES_18 = ['flat', *LEFT, 'print']
LIGHT_DESK, SKIN_DESK = [206., 198, 184], [199., 152, 127]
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
        pg.route('**/engine.html', lambda r: r.fulfill(body=open_engine(), content_type='text/html; charset=utf-8'))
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
        extra = '  ratio ' + ' '.join(f'{f} {x:.2f}' for f, x in p['ratio'].items()) if p['ratio'] else ''
        print(f"   set {p['set']} {p['pose']:7s} {'ok     ' if p['ok'] else 'REFUSED'}{extra}  {p['why']}")
    cols = [k for k in range(len(side['at'])) if side['at'][k] % 5 == 0 and side['at'][k] <= 70]
    print('   mm from the tip  ' + ' '.join(f"{side['at'][k]:5.0f}" for k in cols) + '    base        middle     sets differ')
    for f in FINGERS:
        s = side['fingers'][f]
        for dim in ('width', 'thickness'):
            v = s.get(dim) or [None] * len(side['at'])
            spot = ' '.join(f"{s[k][dim]:5.1f}{'~' if dim == 'thickness' and s[k]['est'] else ' '}@{s[k]['at']:2.0f}" if s.get(k) and s[k][dim] is not None else '    -    ' for k in ('base', 'mid'))
            print(f'   {f:6s} {dim:9s} ' + ' '.join(f'{v[k]:5.1f}' if v[k] is not None else '   - ' for k in cols) + '  ' + spot + (f"   {s['spread']:.2f}" if dim == 'thickness' and s['spread'] is not None else ''))


def folder(path):
    def files(name):
        f = os.path.join(path, name)
        return open(f, 'rb').read() if os.path.isfile(f) else None
    return files


def recordings(paths, picture, scan):
    with Engine() as e:
        for path in paths:
            pg = e.page(folder(path))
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
        if not (scan and side):
            return
        got = []
        for thickness in (None, side):
            pg = e.page(folder(scan), thickness)
            e.run(pg)
            got.append(pg.evaluate('() => window.__result && window.__result.summary') or sys.exit(f'{scan}: no result'))
            pg.close()
        print('==', scan, 'without and with the thickness from the last recording')
        for k in [k for k in got[1] if not k.startswith('_') and (k in ('hand_length', 'hand_width') or got[0].get(k) != got[1][k])]:
            print(f'   {k:18s}', *(f"{v[k]['median']:7.1f}" if v.get(k) else '      -' for v in got), '  ' + ((got[1][k] or {}).get('how') or ''))


# ---------------------------------------------------------------- simulated hands
import numpy as np  # noqa: E402

W, H, DW, DH = 1920, 1440, 256, 192
K = [1467.0, 1467.0, 958.0, 719.0]
SHAPE = ([0, 1, 3, 6, 10, 15, 25, 35, 46, 56, 90], [0, .38, .58, .72, .80, .84, .88, .92, 1.0, .97, 1.0])      # width along a finger
RATIO = ([0, 10, 15, 25, 35, 45, 55, 65, 90], [.74, .85, .88, .88, .93, .96, 1.04, 1.09, 1.10])                # thickness / width, about as on the first real hand


def width(f, s, hand):
    return hand[f] * np.interp(s, *SHAPE)


def thickness(f, s, hand):
    return width(f, s, hand) * np.interp(s, *RATIO) * hand.get('flat', 1)


class Scene:
    """A picture and a depth map: a table (dark, or `desk`) seen from above and tubes with an elliptic cross-section."""
    desk = [22., 24, 28]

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
        light, back = (lambda c: ((np.array(c) / 255 + .055) / 1.055) ** 2.4), (lambda x: 255 * (1.055 * x ** (1 / 2.4) - .055))     # a lens blurs light, not the stored numbers
        rgb = np.clip(back(soft * light([196., 148, 122]) + (1 - soft) * light(Scene.desk)) + noise, 0, 255).astype(np.uint8)
        b = io.BytesIO(); Image.fromarray(rgb).save(b, 'JPEG', quality=92)
        z = np.asarray(Image.fromarray(self.z.astype(np.float32)).resize((DW, DH), Image.BILINEAR))
        z = z * (1 + self.rng.normal(0, 0.003)) + self.rng.normal(0, 1.0, z.shape)          # one distance error per frame, and speckle
        files[f'f{k:03d}.jpg'], files[f'd{k:03d}.bin'] = b.getvalue(), (z / 1000).astype(np.float32).tobytes()
        return {'jpg': f'f{k:03d}.jpg', 'depth': f'd{k:03d}.bin', 'K': K, 'set': 1, 'take': 0, **about}


def px(p):
    return [p[0] / p[2] * K[0] + K[2], p[1] / p[2] * K[1] + K[3], 0.9]


FLAT_BOX, BOX = [[460, 1100], [460, 340], [1536, 340], [1536, 1100]], [[420, 900], [420, 540], [1100, 540], [1100, 900]]
TOP = {'index': 60, 'middle': 47, 'ring': 25, 'little': 10, 'thumb': 78}                  # height of a finger's centre, hand on its edge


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


def fan_frame(hand, rng, k, files, dist, roll, name='fan', ring=38):
    """Hand on its edge, index and middle straight, ring (by `ring` degrees) and little bent at the knuckles, thumb on top."""
    sc, big = Scene(dist, rng.uniform(-3, 3), rng), hand['index'] / 19
    for f, turn, back, up, length in (('index', -2, 0, 72, 82), ('middle', 6, 0, 53, 90), ('ring', ring, 5, 35, 84), ('little', 86, 12, 18, 66)):
        a = np.radians(turn + rng.uniform(-3, 3)); out = np.array([-np.cos(a), np.sin(a), 0])
        tip = np.array([(20 + back) * big, -15 * big, dist - up * big + rng.uniform(-4, 4)]) + out * length * big
        sc.tube(tip, -out, length * big, lambda s, f=f: thickness(f, s, hand), lambda s, f=f: width(f, s, hand), roll)
    sc.tube(np.array([24 * big, -15 * big, dist - 38 * big]), [1, 0, 0], 120, lambda s: 0 * s + 36 * big, lambda s: 0 * s + 76 * big)
    sc.tube(np.array([30 * big, -8 * big, dist - 84 * big]), [1, -.1, 0], 60, lambda s: 0 * s + 20 * big, lambda s: 0 * s + 18 * big)
    return sc.frame({'pose': name, 'box': FLAT_BOX, 'lmc': []}, k, files)


def left_frame(hand, f, rng, k, files, dist, roll, fault=None):
    """Hand on its edge, finger f bent at its knuckle to the left of the screen, the others up. fault: 'two' (a neighbour points left too),
    'up' (none does), 'thumb' (so does the thumb, on top), 'half' (it is bent half way only), 'hangs' (the finger below it hangs down a little)."""
    sc, big = Scene(dist, rng.uniform(-3, 3), rng), hand['index'] / 19
    ways = {'index': (0, 0, 58, 82), 'middle': (5, 2, 46, 90), 'ring': (12, 5, 35, 84), 'little': (15, 12, 18, 66)}                      # turned, set back, height, length
    for g, (turn, back, up, length) in ways.items():
        if g == f and fault != 'up' or fault == 'two' and g == ('middle' if f == 'index' else 'index'):
            turn = 34 if fault == 'half' else 66 if g == f else 48
        elif fault == 'hangs' and g == 'little':
            turn = 34
        a = np.radians(turn + rng.uniform(-3, 3)); out = np.array([-np.cos(a), np.sin(a), 0])
        tip = np.array([(20 + back) * big, -15 * big, dist - up * big + rng.uniform(-4, 4)]) + out * length * big
        sc.tube(tip, -out, length * big, lambda s, g=g: thickness(g, s, hand), lambda s, g=g: width(g, s, hand), roll)
    sc.tube(np.array([24 * big, -15 * big, dist - 34 * big]), [1, 0, 0], 120, lambda s: 0 * s + 36 * big, lambda s: 0 * s + 68 * big)
    a = np.radians(75 if fault == 'thumb' else -25); out = np.array([-np.cos(a), np.sin(a), 0])                                          # the thumb, on top
    sc.tube(np.array([60 * big, -20 * big, dist - 84 * big]) + out * 60 * big, -out, 60 * big, lambda s: 0 * s + 18 * big, lambda s: 0 * s + 20 * big)
    return sc.frame({'pose': 'left_' + f, 'box': FLAT_BOX, 'lmc': []}, k, files)


def pose_frame(hand, f, rng, k, files, dist, roll, lost=False):
    """Hand on its little-finger edge. roll 0 is a true side view, 90 the nail (for the thumb the other way round)."""
    sc = Scene(dist, rng.uniform(-3, 3), rng)
    big = hand['index'] / 19                                            # the fist and the fingers' heights grow with the hand
    tip = np.array([-70 + rng.uniform(-8, 8), rng.uniform(-6, 6), dist - TOP[f] * big + rng.uniform(-5, 5)]); d = np.array([1, rng.uniform(-.15, .15), rng.uniform(-.12, .12) if f != 'little' else 0])
    a, b = (lambda s: thickness(f, s, hand)), (lambda s: width(f, s, hand))
    sc.tube(tip, d, 95, a, b, roll, lost=lost or f == 'little')
    sc.tube(tip + [57, 12, 20], [1, 0.1, 0], 60, lambda s: 0 * s + 34, lambda s: 0 * s + 20, lost=lost or f == 'little')   # curled neighbours, a little lower
    high = (76 if abs(roll) < 45 or f == 'thumb' else 50) * big               # the fist: on its edge, or lying
    sc.tube([tip[0] + 84, tip[1] + 6, dist - high / 2], [1, 0, 0], 120, lambda s: 0 * s + 70 * big, lambda s: 0 * s + high)
    return sc.frame({'pose': f, 'box': BOX, 'lmc': []}, k, files)


def print_frame(hand, rng, k, files, dist, roll, up=0):
    """The thumb on the table, or `up` mm above it on the fist, nail up (roll 0), the closed hand behind it. roll 90: on its side."""
    sc, big = Scene(dist, rng.uniform(-3, 3), rng), hand['index'] / 19
    a, b = (lambda s: width('thumb', s, hand)), (lambda s: thickness('thumb', s, hand))
    tip = np.array([-60 + rng.uniform(-8, 8), rng.uniform(-6, 6), dist - up - (b if roll < 45 else a)(25.) / 2]); d = np.array([1, rng.uniform(-.15, .15), 0])
    sc.tube(tip, d, 95 * big, a, b, roll)                               # into the hand
    sc.tube(tip + [34 * big, 27 * big, -10], [1, .1, 0], 50, lambda s: 0 * s + 20 * big, lambda s: 0 * s + 24 * big)            # the curled index finger beside it
    sc.tube([tip[0] + 62 * big, tip[1] + 14 * big, dist - 30 * big - up / 2], [1, 0, 0], 130, lambda s: 0 * s + 78 * big, lambda s: 0 * s + 60 * big + up)
    return sc.frame({'pose': 'print', 'box': BOX, 'lmc': []}, k, files)


def recording(hand, seed, roll=0.0, wrong=None, dist=300, poses=POSES, desk=None):
    """wrong: {pose: 'lost' (LiDAR does not see the finger), 'shaky', 'fan' (that pose instead), 'hidden' (the ring
    finger behind the middle one), or the angle it is turned by}, the other poses at `roll`."""
    rng, files, frames, Scene.desk = np.random.default_rng(seed), {}, [], desk or [22., 24, 28]
    for pose in poses:
        fault = (wrong or {}).get(pose)
        for i in range(2):
            k, at = len(frames), dist * rng.uniform(.95, 1.05)
            if pose == 'flat':
                frames.append(flat_frame(hand, rng, k, files, at + 20))
            elif pose == 'print':
                frames.append(print_frame(hand, rng, k, files, at, 0, 60) if fault == 'raised' else print_frame(hand, rng, k, files, at, fault or 0))
            else:
                turned = fault if isinstance(fault, (int, float)) else 90 if pose == 'thumb' else roll
                size = {f: v * (1 + .1 * i) if f in ('ring', 'little') else v for f, v in hand.items()} if fault == 'shaky' else hand      # moved: another size in every frame
                if pose in LEFT:
                    frames.append(left_frame(size, pose[5:], rng, k, files, at, turned, fault))
                    continue
                frames.append(fan_frame(size, rng, k, files, at, turned, pose, 8 if fault == 'hidden' else 38) if pose == 'fan' or fault == 'fan' else pose_frame(size, pose, rng, k, files, at, turned, fault == 'lost'))
    man = {'version': 1, 'kind': 'side', 'image': {'w': W, 'h': H}, 'depth': {'w': DW, 'h': DH, 'unit': 'm'}, 'frames': frames}
    files['manifest.json'] = json.dumps(man).encode()
    return files, man


HANDS = {'middle': {'index': 19.0, 'middle': 19.5, 'ring': 18.5, 'little': 16.5, 'thumb': 21.0},
         'small, thin': {'index': 15.5, 'middle': 16.0, 'ring': 15.0, 'little': 13.0, 'thumb': 17.5, 'flat': 0.92},
         'large, thick': {'index': 23.0, 'middle': 23.5, 'ring': 22.0, 'little': 19.5, 'thumb': 25.5, 'flat': 1.05}}


def simulated():
    from concurrent.futures import ProcessPoolExecutor
    fails = []

    def check(what, ok, got=''):
        print(('ok    ' if ok else 'WRONG ') + what + (f'   {got}' if got not in ('', 0) else ''), flush=True)
        fails.extend([] if ok else [what])
    pose = lambda side, name: next(p for p in side['poses'] if p['pose'] == name)
    with ProcessPoolExecutor(6) as pool, Engine() as e:                # drawing a recording takes about 10 s
        made = {(name, roll): pool.submit(recording, hand, 10 * n + roll, roll) for n, (name, hand) in enumerate(HANDS.items()) for roll in (0, 15)}
        nails = pool.submit(recording, HANDS['middle'], 77, 90)
        faults = pool.submit(recording, HANDS['middle'], 79, 0, {'index': 75, 'middle': 'lost', 'fan': 'shaky', 'thumb': 0})
        others = pool.submit(recording, HANDS['middle'], 80, 0, {'index': 'fan', 'fan': 'hidden'}, 300, ['flat', 'index', 'fan'])
        fresh = {(what, hand): pool.submit(recording, HANDS[hand], 90 + i, 0, None, 300, POSES_14, desk)       # the same hand held the same way on both tables
                 for i, hand in enumerate(('middle', 'large, thick')) for what, desk in (('dark table', None), ('light desk', LIGHT_DESK))}
        lying = pool.submit(recording, HANDS['middle'], 95, 0, {'print': 90}, 300, ['flat', 'print'])
        raised = pool.submit(recording, HANDS['middle'], 96, 0, {'print': 'raised'}, 300, ['flat', 'print'])
        left = {(name, roll): pool.submit(recording, hand, 60 + 10 * n + roll, roll, None, 300, POSES_18, desk) for n, (name, hand) in enumerate(HANDS.items()) for roll, desk in ((0, None), (15, LIGHT_DESK)) if roll == 0 or name == 'middle'}
        left_bad = pool.submit(recording, HANDS['middle'], 98, 0, {'left_index': 'two', 'left_middle': 'up', 'left_ring': 75, 'left_little': 'shaky'}, 300, POSES_18)
        left_half = pool.submit(recording, HANDS['middle'], 100, 0, {'left_ring': 'half', 'left_middle': 'hangs'}, 300, ['flat', 'left_ring', 'left_middle'])
        left_thumb = pool.submit(recording, HANDS['middle'], 99, 0, {'left_middle': 'thumb', 'left_little': 'thumb'}, 300, ['flat', 'left_middle', 'left_little'])
        same = pool.submit(recording, HANDS['middle'], 97, 0, None, 300, ['flat'], SKIN_DESK)
        for (name, roll), job in made.items():
            hand, (files, man) = HANDS[name], job.result()
            pg = e.page(files); side = side_of(e.run(pg))
            off = {'thickness': [], 'width': [], 'est': []}             # every spot of every profile, then base and middle
            for f in FINGERS:
                s = side['fingers'][f]
                for dim, true in (('thickness', thickness), ('width', width)):
                    off[dim] += [v - float(true(f, at, hand)) for at, v in zip(side['at'], s[dim] or []) if v is not None and at < 70]
                off['est'] += [s[k]['thickness'] - float(thickness(f, s[k]['at'], hand)) for k in ('base', 'mid') if s.get(k) and s[k]['thickness'] is not None]
            bad, most = [p for p in side['poses'] if not p['ok']], {k: max(map(abs, v), default=99) for k, v in off.items()}
            lim = 0.5 if roll == 0 else 1.1            # the fingers' height is not measured: here up to 5 mm off, on top of the turn
            # base and middle can lie beyond the last spot seen: guessed from the ratio's trend there (1.2 mm off on average on
            # real fingers), so a wider limit; and a width in the narrow gap at a finger's base is a little worse
            check(f'{name} hand, turned {roll}°: every pose taken, every spot within {lim} mm', not bad and len(off['est']) == 9 and max(most['thickness'], most['width'] - 0.1) < lim and most['est'] < 2,
                  ', '.join(f'{k} {np.mean(off[k]):+.2f} mean, {most[k]:.2f} most ({len(off[k])})' for k in off) + (f' refused: {bad}' if bad else ''))
            empty = pg.evaluate("() => [...document.querySelectorAll('#tb tr[data-v=\"\"]')].filter(r => r.getClientRects().length).length")
            check('   the page shows only rows with a value, no page errors', not pg.errors and empty == 0, pg.errors or (empty and f'{empty} empty rows'))
            pg.close()
            if (name, roll) == ('middle', 0):
                good, right, true_hand = side, (files, man), hand

        # version 14: the thumb laid on the table, and tables that are not dark
        def furthest(side, hand):
            off = {(f, dim): [abs(v - float(true(f, at, hand))) for at, v in zip(side['at'], side['fingers'][f][dim] or []) if v is not None and at < 70] for f in FINGERS for dim, true in (('thickness', thickness), ('width', width))}
            return {k: max(v, default=99) for k, v in off.items()}
        twin = {}
        for (what, name), job in fresh.items():
            files, man = job.result()
            pg = e.page(files); side = side_of(e.run(pg)); pg.close()
            bad, most = [p for p in side['poses'] if not p['ok']], furthest(side, HANDS[name])
            check(f'{what}, {name} hand, thumb laid on the table: every pose taken, the thumb within 0.7 mm', not bad and most['thumb', 'width'] < 0.7, f"{most['thumb', 'width']:.2f} most" + (f' refused: {bad}' if bad else ''))
            if what == 'light desk':
                d = [abs(x - y) for f in FINGERS for dim in ('width', 'thickness') for x, y in zip(side['fingers'][f][dim] or [], twin[name]['fingers'][f][dim] or []) if x is not None and y is not None]
                check('   as on the dark table: 98% of the spots within 0.5 mm, the rest within 1.2', len(d) > 180 and np.percentile(d, 98) < 0.5 and max(d) < 1.2, f'{max(d, default=99):.2f} most, {np.mean(d):.2f} on average, {len(d)} spots')
            twin.setdefault(name, side)
            seen = sum(v is not None for v in side['fingers']['thumb']['width'] or [])
            check('   the thumb is seen to its base', seen > 14 and side['fingers']['thumb']['base']['width'] is not None, f'{seen} spots')
            if (what, name) == ('dark table', 'middle'):                                        # its flat hand as it comes from a scan: 21 points, no frame drawn on the screen
                own = [{**{k: v for k, v in f.items() if k not in ('lmc', 'box')}, 'lm': [q[:2] for q in f['lmc']]} if f['pose'] == 'flat' else f for f in man['frames']]
                files['manifest.json'] = json.dumps({**man, 'frames': own}).encode()
                pg = e.page(files); again_ = side_of(e.run(pg)); pg.close()
                check('   the flat hand taken from a scan gives the same', all(p['ok'] for p in again_['poses']) and abs(max(furthest(again_, HANDS[name]).values()) - max(most.values())) < 0.05)
        # version 18: the four fingers in one pose, each pointing to the left
        for (name, roll), job in left.items():
            pg = e.page(job.result()[0]); side = side_of(e.run(pg)); pg.close()
            bad, most, lim = [p for p in side['poses'] if not p['ok']], max(v for (f, dim), v in furthest(side, HANDS[name]).items() if dim == 'thickness' and f != 'thumb'), 0.5 if roll == 0 else 1.1
            base = [s['base']['thickness'] - float(thickness(f, s['base']['at'], HANDS[name])) for f, s in side['fingers'].items() if f != 'thumb' and s.get('base') and s['base']['thickness'] is not None]
            check(f'fingers pointing left, {name} hand, turned {roll}°: every pose taken, every thickness within {lim} mm, the bases within 2', not bad and most < lim and len(base) == 4 and max(map(abs, base)) < 2,
                  f"{most:.2f} most, bases {' '.join(f'{x:+.1f}' for x in base)}" + (f' refused: {bad}' if bad else ''))
        pg = e.page(left_bad.result()[0]); side = side_of(e.run(pg)); pg.close()
        for name, what, word in (('left_index', 'two fingers pointing left', 'หลายนิ้ว'), ('left_middle', 'no finger pointing left', 'ไม่เห็น'), ('left_ring', 'pointing left with the nail up', 'เล็บ'), ('left_little', 'the pointing finger moves', 'ขยับ')):
            p = pose(side, name)
            check(f'{what}: refused', not p['ok'] and word in p['why'], p['why'])
        check('   and none of them measured', side['measured'] == ['thumb'], side['measured'])
        pg = e.page(left_thumb.result()[0]); side = side_of(e.run(pg)); pg.close()
        most = furthest(side, HANDS['middle'])
        check('the thumb points left as well, on top: the finger below it is measured', all(p['ok'] for p in side['poses']) and max(most[f, 'thickness'] for f in ('middle', 'little')) < 0.6, [p['why'] for p in side['poses']])
        pg = e.page(left_half.result()[0]); side = side_of(e.run(pg)); pg.close()
        most = furthest(side, HANDS['middle'])
        check('a ring finger bent half way, and a neighbour hanging down beside the pointing finger: measured', all(p['ok'] for p in side['poses']) and max(most[f, 'thickness'] for f in ('ring', 'middle')) < 0.6, [[p['why'] for p in side['poses']], most['ring', 'thickness'], most['middle', 'thickness']])
        files, _ = lying.result()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        check('the thumb laid on its side: refused at the first take', not pose(side, 'print')['ok'] and 'หันข้าง' in pose(side, 'print')['why'], pose(side, 'print')['why'])

        # version 14 took it as lying on the table: up to 20% too wide on the first real takes
        files, _ = raised.result()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        off = furthest(side, HANDS['middle'])['thumb', 'width']
        check('the thumb held 6 cm above the table: the same size', pose(side, 'print')['ok'] and off < 0.8, f'{off:.2f} most')
        files, _ = same.result()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        check('a table of the skin\'s own colour: refused, and named as the reason', not pose(side, 'flat')['ok'] and 'สีใกล้สีมือ' in pose(side, 'flat')['why'], pose(side, 'flat')['why'])

        files, man = nails.result()                                        # nails to the camera, like the first real recording
        pg = e.page(files); pg.evaluate('() => { window.sideLive = true; }'); side = side_of(e.run(pg))
        four = [p for p in side['poses'] if p['pose'] in POSES[1:4]]
        check('nails to the camera: index to little all refused, no thickness kept', not any(p['ok'] for p in four) and side['measured'] == ['thumb'], [{f: round(x, 2) for f, x in p['ratio'].items()} for p in four])
        # the refused poses taken again, the right way: called again on the same page, as the app does after every pose
        for fr in right[1]['frames']:
            if fr['pose'] in POSES[1:4]:
                new = {**fr, 'take': 1, 'jpg': 'n' + fr['jpg'], 'depth': 'n' + fr['depth']}
                files[new['jpg']], files[new['depth']] = right[0][fr['jpg']], right[0][fr['depth']]
                man['frames'].append(new)
        files['manifest.json'] = json.dumps(man).encode()
        side = side_of(e.run(pg))
        check('taken again: the new take replaces the refused one', all(p['ok'] for p in side['poses']) and side['measured'] == FINGERS)
        check('out of sight: the page stays hidden', pg.evaluate("() => document.getElementById('out').style.display") == 'none')
        pg.close()

        files, _ = faults.result()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        for name, what, word in (('index', 'turned 75°, nearly the nail', 'เล็บ'), ('fan', 'the fingers move', 'ขยับ'), ('thumb', 'the thumb from its side', 'หันข้าง')):
            p = pose(side, name)
            check(f'{what}: refused', not p['ok'] and word in p['why'], p['why'] if word not in p['why'] else '')
        off = [v - float(thickness('middle', at, HANDS['middle'])) for at, v in zip(side['at'], side['fingers']['middle']['thickness'] or []) if v is not None and at < 70]
        check('LiDAR does not see a raised finger: measured all the same', len(off) > 8 and max(map(abs, off)) < 0.5, off and f'{max(map(abs, off)):.2f} most')
        check('   the refused fingers are not measured', side['measured'] == ['middle', 'thumb'] and side['fingers']['thumb']['width'] is None, side['measured'])
        files, _ = others.result()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        p, q = pose(side, 'index'), pose(side, 'fan')
        check('several fingers where one is asked for: refused', not p['ok'] and 'หลายนิ้ว' in p['why'], p['why'])
        check('ring finger behind the middle one: refused, the little finger is kept', not q['ok'] and 'นิ้วนาง' in q['why'] and side['measured'] == ['little', 'thumb'], [q['why'], side['measured']])

        files, man = dict(right[0]), {**right[1], 'frames': [f for f in right[1]['frames'] if f['pose'] != 'flat']}
        files['manifest.json'] = json.dumps(man).encode()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        check('no flat hand: nothing is accepted, nothing is kept', not any(p['ok'] for p in side['poses']) and side['measured'] == [])

        # a pose taken again after a good take: a refused take, or one broken off by closing the camera, does not cost the good one
        def again(change, live=False):
            """The good recording with more frames: change(frame) → that frame's new version, or None. As opened from the list, or after the first call."""
            files, frames = dict(right[0]), list(right[1]['frames'])
            pg = e.page(files)
            if live:
                e.run(pg)
            for fr in right[1]['frames']:
                new = change(dict(fr))
                if new:
                    new['take'], new['jpg'] = 1, 'a' + fr['jpg']
                    files[new['jpg']] = files[fr['jpg']]
                    frames.append(new)
            files['manifest.json'] = json.dumps({**right[1], 'frames': frames}).encode()
            side = side_of(e.run(pg)); pg.close()
            return side

        def same(side):
            """How far the sizes are from those of the good recording alone (mm); 99 when one is missing."""
            pairs = [(a, b) for f in FINGERS for dim in ('width', 'thickness') for a, b in zip(good['fingers'][f][dim], side['fingers'][f][dim] or [None] * 31) if a is not None]
            return max(99 if b is None else abs(a - b) for a, b in pairs)
        first = lambda fr, name: fr if fr['pose'] == name and int(fr['jpg'][1:4]) % 2 == 0 else None                # one of the two frames of a take
        for name in ('index', 'flat'):
            for live in (False, True):
                side = again(lambda fr: first(fr, name), live)
                p = pose(side, name)
                check(f'{name} taken again but broken off after one picture{", while recording" if live else ""}: the good take is used', p['take'] == 1 and not p['ok'] and p.get('kept') == {'take': 0, 'ok': True} and same(side) < 0.1, [p, same(side)])
        side = again(lambda fr: {**fr, 'depth': fr['depth'], 'box': [[0, 0], [0, 40], [40, 40], [40, 0]]} if fr['pose'] == 'middle' else None)
        p = pose(side, 'middle')
        check('taken again and refused: the good take is used, the app still hears why', not p['ok'] and p['why'] and p.get('kept') == {'take': 0, 'ok': True} and same(side) < 0.1, [p, same(side)])
        side = again(lambda fr: fr if fr['pose'] == 'middle' else None)
        check('taken again and accepted: the new take is used', pose(side, 'middle')['ok'] and pose(side, 'middle')['take'] == 1 and 'kept' not in pose(side, 'middle'))

        # a knuckle Vision did not see is saved as [0, 0, 0]
        blind = lambda fr: {**fr, 'lmc': [[0, 0, 0] if i == 17 else q for i, q in enumerate(fr['lmc'])]}
        files = dict(right[0]); files['manifest.json'] = json.dumps({**right[1], 'frames': [blind(f) if f['pose'] == 'flat' else f for f in right[1]['frames']]}).encode()
        pg = e.page(files); side = side_of(e.run(pg)); pg.close()
        check('flat hand with a knuckle not seen: refused, and says so', not pose(side, 'flat')['ok'] and 'ข้อนิ้ว' in pose(side, 'flat')['why'] and side['measured'] == [], pose(side, 'flat'))
        side = again(lambda fr: blind(fr) if fr['pose'] == 'flat' else None, live=True)
        check('the same after a good flat hand: nothing changes', pose(side, 'flat').get('kept') == {'take': 0, 'ok': True} and same(side) < 0.1, same(side))

        # no size near the tip to compare: neither the flat hand nor the pose may pass
        pg = e.page({})
        r = pg.evaluate("""() => { const n = SIDE_AT.length, w = (from, mm) => SIDE_AT.map((_, k) => k >= from && k < 16 ? mm : null), frames = v => [0, 1, 2].map(() => ({views: v, fist: 65}));
          const flat = Object.fromEntries(Object.keys(SIDE_VIEWS).map(f => [f, {w: w(0, 18), lines: []}])), bare = {...flat, index: {w: w(n, 18), lines: []}};
          const p = judgeSidePose('index', frames({index: {w: w(0, 18), lines: []}}), () => w(6, 18), 61), q = judgeSidePose('index', frames({index: {w: w(0, 15.5), lines: []}}), () => w(0, 18), 61);
          return {flat: judgeSidePose('flat', frames(flat)).ok, bare: judgeSidePose('flat', frames(bare)).why, noRatio: p.why, side: q.ok}; }""")
        pg.close()
        check('nothing to compare near the fingertip: refused', r['flat'] and r['side'] and 'นิ้วชี้' in r['bare'] and 'เทียบปลาย' in (r['noRatio'] or ''), r)

        # an unsteady thumb on the flat hand (2026-12-24: 6 right hands in a row refused for it) costs the thumb, not the hand
        pg = e.page({})
        r = pg.evaluate("""() => { const w = (mm, k0, tip) => SIDE_AT.map((_, k) => k < 16 ? mm + (k < k0 ? tip : 0) : null), hand = i => ({views: Object.fromEntries(Object.keys(SIDE_VIEWS).map(f => [f, {w: w(18, 0, 0), lines: []}]))});
          const set = change => [0, 1, 2, 3].map(i => { const h = hand(i); change(h.views, i); return h; }), judge = v => { const p = judgeSidePose('flat', v); return {ok: p.ok, fine: p.fine, tip: p.got.thumb && p.got.thumb.w[1], mid: p.got.thumb && p.got.thumb.w[6]}; };
          return {tip: judge(set((v, i) => { v.thumb.w = w(18, 4, i * 2); })), gone: judge(set(v => { delete v.thumb; })), index: judge(set((v, i) => { v.index.w = w(18, 4, i * 2); }))}; }""")
        pg.close()
        check('flat hand, thumb unsteady near its tip: accepted without those spots', r['tip']['ok'] and 'thumb' in r['tip']['fine'] and r['tip']['tip'] is None and r['tip']['mid'] == 18, r['tip'])
        check('flat hand, thumb not seen: accepted for the other four fingers', r['gone']['ok'] and r['gone']['fine'] == FINGERS[:4], r['gone'])
        check('flat hand, index finger unsteady: refused', not r['index']['ok'], r['index'])

        # round thumbs (2026-12-26: 17 right takes refused): as wide as thick looks like a thumb seen from its side, so the second take is believed
        pg = e.page({})
        r = pg.evaluate("""() => { const w = mm => SIDE_AT.map((_, k) => k < 16 ? mm : null), j = (mm, take) => { const p = judgeSidePose('print', [0, 1, 2].map(() => ({take, fist: 60, seen: 1, views: {thumb: {w: w(mm), lines: []}}})), f => w(18), 61); return [p.ok, (p.why || '').slice(0, 30)]; };
          const cut = v => { thumbEnd(v); return v.filter(x => x != null).length; }, up = [12, 14, 15, 16, 17, 18, 19, 20.2, 20.2, 19.8, 19.6, 19.6, 19.7, 20.25, 21.4, 22.8];
          return {flat: j(19.5, 0), round0: j(17.2, 0), round1: j(17.2, 1), wrong: j(14, 3), web: cut([...up]), even: cut([12, 14, 16, 17, 18, 18.2, 18.4, 18.6, 18.9, 19.2, 19.6, 20, 20.4])}; }""")
        pg.close()
        check('a round thumb: asked for once more, then believed; far too narrow: refused', r['flat'][0] and not r['round0'][0] and r['round1'][0] and not r['wrong'][0], r)
        check('the thumb ends where it joins the web, also when that starts slowly', r['web'] == 14 and r['even'] == 13, r)

        # a half-turned thumb (2026-12-26): pointing left it is refused; not seen to its base, once
        pg = e.page({})
        r = pg.evaluate("""() => { const j = (w, take, left) => { const p = judgeSidePose('print', [0, 1, 2].map(() => ({take, fist: 60, seen: 1, left, views: {thumb: {w: SIDE_AT.map((_, k) => w[k] ?? null), lines: []}}})), f => SIDE_AT.map(() => 16.5), 61); return [p.ok, (p.why || '').split(' · ')[0]]; };
          const nail = [14, 15.5, 16.5, 17.3, 17.9, 18.3, 18.7, 19.2, 19.4, 19.8, 20, 19.6, 19.3, 18.9, 18.6, 18.7, 19.2, 20];
          return {nail: j(nail, 0, 0), left: [j(nail, 0, 1), j(nail, 3, 1)], tip: [j(nail.slice(0, 9), 0, 0), j(nail.slice(0, 9), 1, 0)]}; }""")
        check('a thumb on its nail: taken; pointing left: refused every time', r['nail'][0] and not any(x[0] for x in r['left']) and 'หันข้าง' in r['left'][0][1], r)
        check('a thumb not seen to its base: asked for once more', not r['tip'][0][0] and r['tip'][1][0], r)
        # the middle finger's hidden base: from the thickness for its width there, only in the new pose
        r = pg.evaluate("""() => { const w = SIDE_AT.map((_, k) => k < 28 ? 18 : null), t = SIDE_AT.map((d, k) => d <= 52.5 ? 18 * 0.92 : null), views = x => ({middle: {w: x, lines: [], spots: {base: 70, mid: 40}}}), all = Object.fromEntries(Object.keys(SIDE_VIEWS).map(f => [f, views(w).middle]));
          const base = pose => summarizeSide([0, 1].flatMap(() => [{pose: 'flat', set: 1, take: 0, views: all, span: 61}, {pose, set: 1, take: 0, views: views(t), seen: 1, left: 1, fist: 65}])).fingers.middle.base; return {left: base('left_middle'), old: base('middle')}; }""")
        pg.close()
        check("the middle finger's hidden base: 1.10 of its width in the new pose, the old one as before", r['left']['est'] and abs(r['left']['thickness'] - 19.8) < .01 and abs(r['old']['thickness'] - 16.56) < .01, r)

        # the back of the hand: joints for the 3D hand
        pg = e.page({})
        r = pg.evaluate("""() => { const F = ['index', 'middle', 'ring', 'little'], frame = (by, no) => ({back: {knuckles: Object.fromEntries(F.map((f, i) => [f, {side: 24 - 19 * i + by, behind: 5 * i, high: 26}])),
            joints: Object.fromEntries(F.map(f => [f, f === no ? {middle: null, knuckle: null} : {middle: 45 + by, knuckle: 85 + by}]))}, marks: []}), j = v => judgeSidePose('back', v);
          const ok = j([0, .4, -.4, .2].map(b => frame(b, 'ring'))), seg = [40, 22, 18], shape = addSideShape({index: {length: 80, seg, from: {seg: 'scan'}, nail: 3}, middle: {length: 90, seg, from: {seg: 'estimate'}}, ring: {seg, from: {}}, little: {seg, from: {}}}, {fingers: {}, back: ok.back});
          return {ok: ok.ok, back: shape.back, moved: j([0, 9, -9, 4].map(b => frame(b))).why, palm: j([0, 1, 2].map(() => ({error: 'เห็นฝ่ามือ'}))).why, none: addSideShape({}, {fingers: {}}).back === undefined}; }""")
        pg.close()
        j = r['back']['joints'] if r['ok'] else {}
        check('back of the hand: the joints of a still hand, a long nail left out, the end joint from the palm side', r['ok'] and abs(j['index']['middle'] - 42.1) < .01 and abs(j['index']['knuckle'] - 82.1) < .01 and abs(j['index']['end'] - 20.1) < .01 and j['middle']['end'] is None and j['ring']['middle'] is None, r)
        check('back of the hand: moved, or the palm up: refused; none taken: nothing added', 'ขยับ' in r['moved'] and 'ฝ่ามือ' in r['palm'] and r['none'], r)

        # into a scan of the same hand: made-up values of a scan
        pg = e.page({})
        put = """([side, seen]) => { const v = x => ({median: x, p25: x, p75: x, n: 9}), sum = {hand_length: v(185), hand_width: v(85), index_width: v(18.6), index_width2: v(18), index_thickness: v(18.6), thumb_width: v(17)};
          if (!seen) { side.fingers.thumb.width = null; side.fingers.thumb.base.width = null; }
          const shape = addSideShape({index: {length: 75, widths: [[5, 13]], from: {length: 'scan'}}}, side); return {sum: applySide(sum, side), shape}; }"""
        r = pg.evaluate(put, [good, True]); v = {k: x and x['median'] for k, x in r['sum'].items() if not k.startswith('_')}
        t = float(thickness('index', good['fingers']['index']['base']['at'], true_hand))
        check('in a scan: hand length and width untouched', (v['hand_length'], v['hand_width'], v['index_width']) == (185, 85, 18.6))
        check('in a scan: thickness of the base and the middle, circumference between those of round fingers of either size',
              abs(v['index_thickness'] - t) < 1.5 and v['index_thickness2'] < 18 and np.pi * min(v['index_thickness'], 18.6) < v['index_circ'] < np.pi * max(v['index_thickness'], 18.6), v)
        shape = r['shape']['index']
        check('in the 3D hand\'s shape: thickness next to the widths, the rest kept', shape['length'] == 75 and shape['widths'] == [[5, 13]] and shape['thickness'][0][0] == 5 and .7 < shape['ratio'] < 1.2 and r['shape']['thumb']['widths'])
        # the middle segment at the place the creases give: with the width there, and a long nail added to the way from the tip
        r = pg.evaluate("""side => { const v = x => ({median: x, p25: x - .5, p75: x + .5, n: 9}), sum = {index_width2: v(18)}, shape = {index: {middle: 31, nail: 0, widths: [[25, 16], [30, 17], [35, 18]]}, ring: {middle: null, widths: []}};
          middleSpots(sum, shape); const w = sum.index_width2, a = applySide({...sum}, side, shape).index_thickness2.median, b = applySide({...sum}, side, {index: {...shape.index, nail: 4}}).index_thickness2.median;
          return {w, a, b, at31: sideAt(side.fingers.index.thickness, 31, 0), at35: sideAt(side.fingers.index.thickness, 35, 0), ring: sum.ring_width2 === undefined}; }""", good)
        check('the middle segment is measured between the creases, a long nail counted', abs(r['w']['median'] - 17.2) < 1e-6 and abs(r['w']['p75'] - 17.7) < 1e-6 and r['a'] == r['at31'] and r['b'] == r['at35'] and r['ring'], r)
        r = pg.evaluate(put, [good, False])['sum']
        check('thumb pose left out: no circumference from its thickness alone', 'thumb_circ' not in r and r['thumb_width']['median'] == 17)
        pg.close()
    print('all passed' if not fails else f'{len(fails)} failed')
    return bool(fails)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    args, opt = sys.argv[1:], {}
    for name in ('--picture', '--scan'):
        if name in args:
            i = args.index(name); opt[name] = args[i + 1]; del args[i:i + 2]
    sys.exit(recordings(args, opt.get('--picture'), opt.get('--scan')) if args else simulated())
