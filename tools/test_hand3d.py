"""Check the 3D hand (web/hand3d.js, backlog E4-01) in a headless browser: its sizes, read off the finished triangles.

    python tools/test_hand3d.py                        # made-up hands, about half a minute
    python tools/test_hand3d.py scans/<hand>.json      # one real hand ({summary, shape}); prints differences only
    python tools/test_hand3d.py --page                 # also the page hand3d.html, and the app's copy of it (make_engine.py first)

What must hold (E4-01): every size within 2 mm of the value put in; a changed value changes the hand by as much and
nothing else; the finger proportions follow the values. Also: the surface has no holes, bending keeps a finger's sizes, and
hands from small to large can be built. Needs playwright, as tools/test_engine.py does. Exit code 1 on a failure.
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, serve  # noqa: E402

LIMIT = 2.0      # mm, the acceptance criterion

# A hand nobody has: round numbers, a thick index finger and a short ring finger, so a ready-made hand would not fit it.
MADE_UP = """() => {
  const F = {index: [74, [34, 22, 18], 21, 20], middle: [90, [44, 25, 21], 18, 16], ring: [70, [31, 21, 18], 17, 16], little: [58, [27, 16, 15], 14, 13], thumb: [66, null, 20, 19]};
  const summary = {hand_length: {median: 180}, hand_width: {median: 88}, palm_thickness: {median: 30}, thumb_length: {median: 66}}, shape = {};
  for (const [f, [L, seg, w, t]] of Object.entries(F)) {
    const at = (x, end) => [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60].filter(d => d < end * L).map(d => [d, x * (d === 5 ? 0.78 : d === 10 ? 0.9 : 1)]);
    shape[f] = {widths: at(w, f === 'thumb' ? 0.4 : 0.75), thickness: at(t, 0.7), from: {length: 'scan', seg: 'scan', thickness: 'scan'}};
    if (seg) Object.assign(shape[f], {length: L, seg});
  }
  return {summary, shape};
}"""

# every size: [name, value in, size on the hand]; widths and thicknesses at each spot the values have, the thumb's length too
SIZES = """v => {
  const hand = Hand3D.build(v), mesh = Hand3D.surface(hand), s = Hand3D.measure(hand, mesh), out = [], lost = [];
  out.push(['hand_length', hand.length, s.length], ['hand_width', hand.width, s.width], ['palm_thickness', hand.palm, s.palm]);
  const on = (pts, d) => { for (let i = 1; i < pts.length; i++) if (d <= pts[i][0] + 1e-6 && d >= pts[i - 1][0] - 1e-6) return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * (d - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); return null; };
  for (const f of Hand3D.FINGERS) {
    const F = hand.fingers[f], g = v.shape && v.shape[f] || {};
    out.push([f + '_length', F.len, s.fingers[f].length]);
    const seen = s.fingers[f].at.map(q => q.d), upTo = 0.66 * F.len; if (seen.length < Math.floor(upTo / 5)) lost.push(`${f} from ${5 * seen.length + 5} mm`);
    for (const [k, pts, t] of [['width', g.widths, F.w], ['thickness', g.thickness, F.t]]) for (const q of s.fingers[f].at) {
      const x = pts ? on(pts, q.d) : Hand3D.read(t, q.d);
      if (x != null) out.push([`${f}_${k} ${q.d}`, x, q[k]]);
    }
  }
  // holes: in a closed surface every edge belongs to two triangles, run through in opposite directions
  const I = mesh.index, edges = new Map(); let open = 0;
  for (let t = 0; t < I.length; t += 3) for (const [a, b] of [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t + 2], I[t]]]) edges.set(a * 1e7 + b, (edges.get(a * 1e7 + b) || 0) + 1);
  for (const [k, n] of edges) if (edges.get(k % 1e7 * 1e7 + Math.floor(k / 1e7)) !== n) open++;
  let vol = 0; const P = mesh.positions;                       // > 0 when the triangles face outwards
  for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map(i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]); vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
  return {out, lost, open, ml: vol / 1000, tris: I.length / 3};
}"""

CHANGE = """([v, key, by]) => {
  const h0 = Hand3D.build(v), old = {hand_length: h0.length, hand_width: h0.width, palm_thickness: h0.palm}, [f, what] = key.split('_');
  const x = key in old ? old[key] : what === 'length' ? h0.fingers[f].len : Hand3D.read(what === 'width' ? h0.fingers[f].w : h0.fingers[f].t, h0.fingers[f].mid);
  const h1 = Hand3D.build(Hand3D.change(v, h0, key, x + by)), flat = h => { const s = Hand3D.measure(h, Hand3D.surface(h)), o = {hand_length: s.length, hand_width: s.width, palm_thickness: s.palm};
    for (const g of Hand3D.FINGERS) Object.assign(o, {[g + '_length']: s.fingers[g].length, [g + '_width']: s.fingers[g].mid.width, [g + '_thickness']: s.fingers[g].mid.thickness}); return o; };
  const a = flat(h0), b = flat(h1); return Object.fromEntries(Object.keys(a).map(k => [k, b[k] - a[k]]));
}"""

# width and thickness in the middle of the end and the middle segment, straight and with every joint bent
BENT = """v => {
  const h = Hand3D.build(v), four = [30, 45, 30], a = Hand3D.surface(h), b = Hand3D.surface(h, {flex: {index: four, middle: four, ring: four, little: four, thumb: [10, 30, 0]}}), out = [];
  for (const f of Hand3D.FINGERS) { const seg = h.fingers[f].seg; for (const d of [seg[2] / 2, ...(f === 'thumb' ? [] : [seg[2] + seg[1] / 2])]) { const p = Hand3D.slice(h, a, f, d), q = Hand3D.slice(h, b, f, d); out.push([f, q ? Math.max(Math.abs(p.width - q.width), Math.abs(p.thickness - q.thickness)) : 99]); } }
  return out;
}"""


def main():
    from playwright.sync_api import sync_playwright
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    port, fails = serve(), []

    def check(ok, text):
        print(('ok   ' if ok else 'FAIL ') + text)
        if not ok:
            fails.append(text)

    def sizes(pg, name, v):
        r = pg.evaluate(SIZES, v)
        off = sorted(((b - a, k) for k, a, b in r['out']), key=lambda x: -abs(x[0]))
        key = {k: b - a for k, a, b in r['out'][:3]}
        check(abs(off[0][0]) <= LIMIT and len(off) > 20, f'{name}: {len(off)} sizes, hand length {key["hand_length"]:+.2f}, width {key["hand_width"]:+.2f}, '
              f'palm {key["palm_thickness"]:+.2f}; largest difference {off[0][0]:+.2f} mm ({off[0][1]}), mean size {sum(abs(d) for d, _ in off) / len(off):.2f}')
        check(not r['lost'], f'{name}: every finger stands free for two thirds of its length {r["lost"] or ""}')
        check(r['open'] == 0 and r['ml'] > 100, f'{name}: closed surface facing outwards ({r["tris"]} triangles, {r["open"]} open edges)')
        return r

    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        flags = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        b = p.chromium.launch(executable_path=exe, args=flags) if exe else p.chromium.launch(args=flags)
        pg, errors = b.new_page(), []
        pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
        pg.route('**/cdn.jsdelivr.net/**', lambda r: r.abort())
        pg.goto(f'http://127.0.0.1:{port}/index.html')
        pg.add_script_tag(url='/web/hand3d.js')
        if args:
            for a in args:
                v = json.load(open(a, encoding='utf-8'))
                sizes(pg, os.path.basename(a), v)
                off = [x for _, x in pg.evaluate(BENT, v)]
                check(max(off) < 1, f'{os.path.basename(a)}: bending changes a finger by at most {max(off):.2f} mm')
        else:
            v = pg.evaluate(MADE_UP)
            sizes(pg, 'made-up hand', v)
            for L, W in ((150, 68), (185, 85), (215, 100), (185, 70), (170, 95)):
                sizes(pg, f'only length {L} and width {W}', pg.evaluate('([L, W]) => manualHand({hand_length: L, hand_width: W})', [L, W]))
            check(pg.evaluate('() => Hand3D.build({summary: {hand_length: {median: 180}, hand_width: null}})') is None, 'no hand without a hand width')

            # one value changed: that size follows, the others stay
            for key, by in (('hand_width', 5), ('hand_width', -5), ('hand_length', 5), ('palm_thickness', 3), ('index_length', 5), ('ring_width', 2),
                            ('middle_thickness', -2), ('thumb_length', 4), ('little_width', 2), ('thumb_width', 2)):
                d = pg.evaluate(CHANGE, [v, key, by])
                rest = max((abs(x), k) for k, x in d.items() if k != key)
                check(abs(d[key] - by) < 0.5 and rest[0] < 1, f'{key} {by:+d} mm: the hand changes {d[key]:+.2f}, everything else at most {rest[0]:.2f} ({rest[1]})')
            off = pg.evaluate(BENT, v)
            check(max(x for _, x in off) < 1, f'bending changes a finger by at most {max(x for _, x in off):.2f} mm')
        if '--page' in sys.argv:
            pg.goto(f'http://127.0.0.1:{port}/index.html#manual')
            pg.fill('#mLen', '178')
            pg.fill('#mWid', '80')
            pg.click('#manualForm button')
            pg.click('#to3d a')
            pg.wait_for_function('() => window.__hand', timeout=30000)
            r = {x['k']: x for x in pg.evaluate('() => window.__hand.rows')}
            check(r['hand_length']['in'] == 178 and all(abs(x['on'] - x['in']) <= LIMIT for x in r.values()), f'page: typed-in values arrive, {len(r)} sizes shown')
            pg.fill('tr[data-key="hand_width"] input', '85')
            pg.press('tr[data-key="hand_width"] input', 'Tab')
            pg.wait_for_function('() => Math.abs(window.__hand.hand.width - 85) < 0.01')
            now = {x['k']: x for x in pg.evaluate('() => window.__hand.rows')}
            check(abs(now['hand_width']['on'] - r['hand_width']['on'] - 5) < 0.5, 'page: hand width +5 makes the hand 5 mm wider')
            check(pg.evaluate("""() => { const c = document.getElementById('view'), t = document.createElement('canvas'); t.width = t.height = 60; const g = t.getContext('2d');
                document.querySelector('[data-view=back]').click(); g.drawImage(c, 0, 0, 60, 60); const q = g.getImageData(30, 30, 1, 1).data; return q[0] > 120 && q[0] > q[2]; }"""), 'page: the hand is drawn')
            # the app's page: served as ios/HandMeasure/ResultView.swift does, with the values of the open scan
            engine, three = os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine'), os.path.join(ROOT, 'web', 'vendor', 'three')
            made, outside = v, []

            def app(route):
                name = route.request.url.split('/app/', 1)[1] if '/app/' in route.request.url else None
                if name == 'scan/hand.json':
                    return route.fulfill(body=json.dumps(made), content_type='application/json') if made else route.fulfill(status=404, body='')
                folder = engine if name == 'hand3d.html' else three if name in ('three.module.min.js', 'OrbitControls.js') else None
                if not folder:
                    if 'fonts.googleapis.com' not in route.request.url:      # the font of style.css; offline another one is used
                        outside.append(route.request.url)
                    return route.abort()
                route.fulfill(body=open(os.path.join(folder, name), encoding='utf-8').read(), content_type='text/html; charset=utf-8' if name.endswith('html') else 'text/javascript')
            ap = b.new_page(viewport={'width': 390, 'height': 760})
            ap.on('pageerror', lambda e: errors.append(str(e)[:300]))
            ap.route('**/*', app)
            ap.goto(f'http://127.0.0.1:{port}/app/hand3d.html')
            ap.wait_for_function('() => window.__hand', timeout=30000)
            r = {x['k']: x for x in ap.evaluate('() => window.__hand.rows')}
            check(r['hand_length']['in'] == 180 and all(abs(x['on'] - x['in']) <= LIMIT for x in r.values()), f"app page: the scan's values arrive, {len(r)} sizes shown")
            check(ap.evaluate("""() => { const c = document.getElementById('view'), t = document.createElement('canvas'); t.width = t.height = 60; const g = t.getContext('2d');
                document.querySelector('[data-view=palm]').click(); g.drawImage(c, 0, 0, 60, 60); const q = g.getImageData(30, 30, 1, 1).data; return q[0] > 90 && q[0] > q[2]; }"""), 'app page: the hand is drawn')
            check(ap.evaluate("() => [...document.querySelectorAll('.web')].every(e => !e.getClientRects().length) && document.documentElement.scrollWidth <= innerWidth"), 'app page: no web-only parts, fits the width')
            made = None
            ap.goto(f'http://127.0.0.1:{port}/app/hand3d.html')
            ap.wait_for_function("() => document.getElementById('whose').textContent.includes('ปั้นมือ 3D ไม่ได้')", timeout=15000)
            check(True, 'app page: a scan without a hand says so')
            check(not outside, f'app page: nothing but the font from the internet {outside or ""}')
        if errors:
            fails.append('page errors')
            print('page errors:', errors)
        b.close()
    print('all passed' if not fails else f'{len(fails)} failed')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
