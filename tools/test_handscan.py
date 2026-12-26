"""web/handscan.js on simulated hands whose true shape is known (tools/sim_hand.js), and the 3D hand built from what it found.

    python tools/test_handscan.py              # 4 hands, about a minute
    python tools/test_handscan.py --pictures scans/_out   # also pictures of the finished hands: nobody's, so they may be looked at

What must hold: the outline of palm and wrist, the places where the fingers start, their tips and the height of the palm are those of the simulated
hand; the skin picture holds skin and no table, in the hand's own colour; the 3D hand takes all of it over, keeps its measured sizes, and its fingertips lie
on the picture's; a palm that cannot be right is not used; no measured value changes. The simulated LiDAR and light are a guess: this checks the geometry,
not a real hand. Needs playwright. Exit code 1 on a failure.
"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import SEEDED, serve  # noqa: E402

FRAMES = 7
ONE_FRAME = """n => { const s = window.__sim ||= {}; if (!s.p) { s.p = SIM.cases(1, {spread: 30, curl: 4}, n)[0]; s.h = SIM.build(s.p); s.R = SIM.rng(s.p.seed); s.rs = []; s.bad = []; }
  const f = SIM.render(s.h, {...SIM.camera(s.R), tilt: 3}, s.R), r = measureFrame(f.img, f.W, f.H, f.depth, null, f.K, f.lm, true);
  if (r.reject) { s.bad.push(r.reject); return; } Object.assign(r, {lm: f.lm, depthW: f.depth.w, depthH: f.depth.h, img: f.img, w: f.W, h: f.H}); s.rs.push(r); }"""
RESULT = r"""async () => {
  const s = window.__sim, out = {bad: s.bad, frames: s.rs.length}, sum = summarize(s.rs, true), shape = fingerShape(s.rs, sum), before = JSON.stringify([sum, shape]);
  await HandScan.add(shape, sum, s.rs, async r => ({data: r.img, width: r.w, height: r.h}));
  const q = shape.palm; out.same = before === JSON.stringify([sum, Object.fromEntries(Object.entries(shape).filter(([k]) => k !== 'palm'))]); if (!q) return out;
  // the true hand in the same frame: from the middle of the wrist at the crease to the middle finger's knuckle
  const {cones, J, tips, p} = s.h, inside = (x, y) => cones.some(c => { const dx = c.b[0] - c.a[0], dy = c.b[1] - c.a[1], l = dx * dx + dy * dy; for (let k = 0; k <= 1.0001; k += 0.05) if (Math.hypot(x - c.a[0] - dx * k, y - c.a[1] - dy * k) < c.ra + (c.rb - c.ra) * k) return true; return false; });
  const edge = (x, y, ux, uy) => { let d = 0; while (d < 140 && inside(x + ux * d, y + uy * d)) d += 0.1; return d; }, O = [(edge(0, -7, 1, 0) - edge(0, -7, -1, 0)) / 2, 0], l = Math.hypot(J[9][0] - O[0], J[9][1]), z = [(J[9][0] - O[0]) / l, J[9][1] / l], x = [z[1], -z[0]];
  const to = v => [O[0] + v[0] * x[0] + v[1] * z[0], O[1] + v[0] * x[1] + v[1] * z[1]], from = v => { const a = v[0] - O[0], b = v[1] - O[1]; return [a * x[0] + b * x[1], a * z[0] + b * z[1]]; };
  out.sides = []; for (const [at, a, b] of q.sides) for (const [i, v] of [[-1, a], [1, b]]) if (v != null && !(i > 0 && q.web && Math.abs(at - q.web[1]) < 5)) { const m = (q.bases.index.x + q.bases.little.x) / 2 * Math.min(1, Math.max(0, at / q.bases.index.z)), t = to([m, at]); out.sides.push(+(Math.abs(v - m) - edge(t[0], t[1], i * x[0], i * x[1])).toFixed(2)); }
  out.bases = ['index', 'middle', 'ring', 'little'].map((f, i) => { const t = from(J[5 + 4 * i]); return +(q.bases[f].x - t[0]).toFixed(2); });
  out.tips = ['index', 'middle', 'ring', 'little'].map(f => { const g = tips[f], t = from([g.pts[3][0] + g.u[0] * g.R[3], g.pts[3][1] + g.u[1] * g.R[3]]), k = q.skin.tips[f]; return +Math.hypot(k[0] - t[0], k[1] - t[1]).toFixed(2); });
  const top = (X, Y) => { let h = 0; for (const c of cones) for (let k = 0; k <= 1.0001; k += 0.04) { const r = c.ra + (c.rb - c.ra) * k, d = Math.hypot(X - c.a[0] - (c.b[0] - c.a[0]) * k, Y - c.a[1] - (c.b[1] - c.a[1]) * k); if (d < r) h = Math.max(h, c.a[2] + (c.b[2] - c.a[2]) * k + Math.sqrt(r * r - d * d)); } return h; };
  const e = q.heights.filter(([a, b]) => Math.abs(a) < 30 && b < 75).map(([a, b, h]) => h - top(...to([a, b])));  out.heights = [e.length, e.reduce((a, b) => a + b, 0) / e.length, Math.sqrt(e.reduce((a, b) => a + b * b, 0) / e.length)];
  // the picture: only skin where the hand is, in the hand's colour
  const im = new Image(); im.src = q.skin.url; await im.decode(); const c = document.createElement('canvas'); c.width = q.skin.w; c.height = q.skin.h; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const D = g.getImageData(0, 0, c.width, c.height).data, px = (u, v) => { const k = (Math.round(Math.max(0, Math.min(1, 1 - v)) * (c.height - 1)) * c.width + Math.round(Math.max(0, Math.min(1, u)) * (c.width - 1))) * 4; return [D[k], D[k + 1], D[k + 2]]; }, share = v => { const t = v[0] + v[1] + v[2]; return v.map(a => a / t); }, far = (a, b) => Math.hypot(...share(a).map((v, i) => v - share(b)[i]));
  out.tone = far(q.skin.tone, p.skin);
  const v = {summary: sum, shape}, h = Hand3D.build(v), mesh = Hand3D.surface(h); let n = 0, odd = 0; out.from = [h.from.outline, h.from.relief, h.from.index.knuckle];
  for (let i = 0; i < mesh.skin.length; i += 5) if (mesh.skin[i + 4] < -0.4) { const a = px(mesh.skin[i], mesh.skin[i + 1]); n++; if (far(a, p.skin) > 0.06 || a[0] < 60) odd++; } out.odd = odd / n;
  const m = Hand3D.measure(h, mesh); out.sizes = [m.length - h.length, m.width - h.width];
  // the fingertips of the 3D hand, straight and bent, on those of the picture (mm)
  out.on = []; for (const ps of [{}, {flex: {index: [40, 50, 30], middle: [40, 50, 30], ring: [40, 50, 30], little: [40, 50, 30]}, close: 0.7}]) { const w = Hand3D.surface(h, ps), P = w.positions; for (const f of ['index', 'middle', 'ring', 'little']) { const b = w.pose.bones[f][2], T = b.o.map((a, i) => a + b.d[i] * b.len); let best = 1e9, k = 0; for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i] - T[0], P[i + 1] - T[1], P[i + 2] - T[2]); if (d < best) { best = d; k = i / 3; } } const t = q.skin.tips[f]; out.on.push(+Math.hypot(w.skin[5 * k] * q.skin.w / q.skin.px + q.skin.x0 - t[0], q.skin.z1 - (1 - w.skin[5 * k + 1]) * q.skin.h / q.skin.px - t[1]).toFixed(2)); } }
  // a palm that cannot be right
  const wrong = [w => { w.sides.forEach(r => { if (r[1] != null) r[1] *= 1.6; }); }, w => { w.bases.middle.z = 20; }, w => { w.sides = w.sides.slice(0, 5); }, w => { delete w.bases; }].map(f => { const w = JSON.parse(JSON.stringify(v)); f(w.shape.palm); return Hand3D.build(w).from.outline; }); out.wrong = wrong.join();
  out.value = v; return out;
}"""


def one(n):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(); errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)[:300])); pg.add_init_script(SEEDED); pg.route('**/cdn.jsdelivr.net/**', lambda r: r.abort())
        port = serve(); pg.goto(f'http://127.0.0.1:{port}/index.html')
        for f in ('tools/sim_hand.js', 'web/hand3d.js'):
            pg.add_script_tag(url=f'/{f}')
        for _ in range(FRAMES):
            pg.evaluate(ONE_FRAME, n)
        r = pg.evaluate(RESULT); b.close()
        return n, r, errors


def pictures(folder, made):
    from playwright.sync_api import sync_playwright
    os.makedirs(folder, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']); port = serve()
        for n, v in made:
            pg = b.new_page(viewport={'width': 1500, 'height': 1000}); pg.add_init_script(f"sessionStorage.setItem('hand', {json.dumps(json.dumps({**v, 'source': 'scan'}))});")
            pg.route('**/fonts.googleapis.com/**', lambda r: r.abort()); pg.goto(f'http://127.0.0.1:{port}/hand3d.html'); pg.wait_for_function('() => window.__hand', timeout=40000); pg.wait_for_timeout(700)
            for view in ('palm', 'start'):
                pg.evaluate('v => window.__hand.look(v)', view); pg.wait_for_timeout(200); pg.locator('#view').screenshot(path=os.path.join(folder, f'sim-{n}-{view}.png'))
            pg.close()
        b.close()


def main():
    fails = []

    def check(ok, text):
        print(('ok   ' if ok else 'FAIL ') + text)
        if not ok:
            fails.append(text)
    size = lambda v: sum(abs(x) for x in v) / len(v)
    with ThreadPoolExecutor(2) as ex:
        made = []
        for n, r, errors in ex.map(one, (0, 1, 3, 4)):
            who = f'simulated hand {n}'
            check(not errors, f'{who}: no page errors {errors or ""}')
            check(r['same'], f'{who}: no measured value changed')
            if 'sides' not in r:
                check(False, f'{who}: the palm was not read ({r["frames"]} frames measured, refused: {r["bad"]})')
                continue
            check(size(r['sides']) < 1 and max(map(abs, r['sides'])) < 3, f'{who}: outline of palm and wrist {size(r["sides"]):.2f} mm off on average, {max(map(abs, r["sides"])):.1f} at most ({len(r["sides"])} places)')
            check(max(map(abs, r['bases'])) < 2.5 and max(r['tips']) < 3, f'{who}: where the fingers start at most {max(map(abs, r["bases"])):.1f} mm off, where they end {max(r["tips"]):.1f}')
            check(abs(r['heights'][1]) < 2 and r['heights'][2] < 3, f'{who}: height of the palm {r["heights"][1]:+.1f} mm on average, {r["heights"][2]:.1f} (rms) at {r["heights"][0]} places')
            check(r['tone'] < 0.03 and r['odd'] < 0.02, f'{who}: skin picture in the hand\'s colour (off by {r["tone"]:.3f}), {100 * r["odd"]:.1f}% of the palm side shows something else')
            check(r['from'] == ['scan'] * 3 and max(map(abs, r['sizes'])) < 1, f'{who}: the 3D hand uses it, length {r["sizes"][0]:+.2f}, width {r["sizes"][1]:+.2f}')
            check(max(r['on']) < 3, f'{who}: fingertips on those of the picture, straight and bent, at most {max(r["on"]):.1f} mm off')
            check(r['wrong'] == ','.join(['estimate'] * 4), f'{who}: a palm that cannot be right is not used ({r["wrong"]})')
            made.append((n, r['value']))
        if '--pictures' in sys.argv:
            pictures(sys.argv[sys.argv.index('--pictures') + 1], made)
    print('all passed' if not fails else f'{len(fails)} failed')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
