"""Check the 3D hand (web/hand3d.js, backlog E4-01) in a headless browser: its sizes, read off the finished triangles.

    python tools/test_hand3d.py                        # made-up hands, about a minute
    python tools/test_hand3d.py --only made-up         # one part of it (made-up, typed, back or page), to run them at the same time
    python tools/test_hand3d.py scans/<hand>.json      # one real hand ({summary, shape}); prints differences only
    python tools/test_hand3d.py --page                 # also the page hand3d.html, and the app's copy of it (make_engine.py first)

What must hold (E4-01): every size within 2 mm of the value put in; a changed value changes the hand by as much and
nothing else; the finger proportions follow the values. Also: the surface has no holes, bending keeps a finger's sizes, and
hands from small to large can be built. The joints: the knuckles sit where a photo of the back shows them (shape.back; wholly,
partly or not known), every joint stands out on the back and has its folds and creases, also when the fingers bend.
The palm: full from the finger roots to the heel of the hand, no hollow (owner, 2026-12-26). Needs playwright, as tools/test_engine.py does. Exit code 1 on a failure.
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

# what a photo of the back of that hand would add: nobody's numbers either, the ring finger's knuckle close to the middle one
# and its joints further from the palm side's than on any hand so far
BACK = """{from: 'scan', frames: 6,
  knuckles: {index: {side: 24, behind: 3, high: 30}, middle: {side: 0, behind: 0, high: 32}, ring: {side: -17, behind: 8, high: 31}, little: {side: -34, behind: 21, high: 27}},
  joints: {index: {knuckle: 79, middle: 43, end: 21}, middle: {knuckle: 96, middle: 50, end: 25}, ring: {knuckle: 84, middle: 50, end: 29}, little: {knuckle: 64, middle: 33, end: 17}}}"""

# every size: [name, value in, size on the hand]; widths and thicknesses at each spot the values have, the thumb's length too
SIZES = """v => {
  const hand = Hand3D.build(v), mesh = Hand3D.surface(hand), s = Hand3D.measure(hand, mesh), out = [], lost = [];
  out.push(['hand_length', hand.length, s.length], ['hand_width', hand.width, s.width], ['palm_thickness', hand.palm, s.palm]);
  const on = (pts, d) => { for (let i = 1; i < pts.length; i++) if (d <= pts[i][0] + 1e-6 && d >= pts[i - 1][0] - 1e-6) return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * (d - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); return null; };
  for (const f of Hand3D.FINGERS) {
    const F = hand.fingers[f], g = v.shape && v.shape[f] || {};
    out.push([f + '_length', F.len, s.fingers[f].length]);
    const seen = s.fingers[f].at.map(q => q.d), upTo = 0.66 * F.len; if (seen.length < Math.floor(upTo / 5)) lost.push(`${f} from ${5 * seen.length + 5} mm`);
    for (const [k, pts, t] of [['width', g.widths && Hand3D.flesh(g.widths, 'widths'), F.w], ['thickness', g.thickness && Hand3D.flesh(g.thickness, 'thickness'), F.t]]) for (const q of s.fingers[f].at) {
      const x = pts ? on(pts, q.d) : Hand3D.read(t, q.d);
      if (x != null) out.push([`${f}_${k} ${q.d}`, x, q[k]]);
    }
  }
  for (const f of ['index', 'ring', 'little']) out.push([f + '_knuckle', Hand3D.knuckleGap(hand, f), s.fingers[f].knuckle]);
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
  const x = key in old ? old[key] : what === 'knuckle' ? Hand3D.knuckleGap(h0, f) : what === 'length' ? h0.fingers[f].len : Hand3D.read(what === 'width' ? h0.fingers[f].w : h0.fingers[f].t, h0.fingers[f].mid);
  const h1 = Hand3D.build(Hand3D.change(v, h0, key, x + by)), flat = h => { const s = Hand3D.measure(h, Hand3D.surface(h)), o = {hand_length: s.length, hand_width: s.width, palm_thickness: s.palm};
    for (const g of Hand3D.FINGERS) Object.assign(o, {[g + '_length']: s.fingers[g].length, [g + '_width']: s.fingers[g].mid.width, [g + '_thickness']: s.fingers[g].mid.thickness}, s.fingers[g].knuckle ? {[g + '_knuckle']: s.fingers[g].knuckle} : {}); return o; };
  const a = flat(h0), b = flat(h1); return Object.fromEntries(Object.keys(a).map(k => [k, b[k] - a[k]]));
}"""

# width and thickness in the middle of the end and the middle segment, straight and with every joint bent
BENT = """v => {
  const h = Hand3D.build(v), four = [30, 45, 30], a = Hand3D.surface(h), b = Hand3D.surface(h, {flex: {index: four, middle: four, ring: four, little: four, thumb: [10, 30, 0]}}), out = [];
  for (const f of Hand3D.FINGERS) { const seg = h.fingers[f].seg; for (const d of [seg[2] / 2, ...(f === 'thumb' ? [] : [seg[2] + seg[1] / 2])]) { const p = Hand3D.slice(h, a, f, d), q = Hand3D.slice(h, b, f, d); out.push([f, q ? Math.max(Math.abs(p.width - q.width), Math.abs(p.thickness - q.thickness)) : 99]); } }
  return out;
}"""

# The knuckles and joints of a hand, straight and bent. off: how far each knuckle is from where shape.back puts it (null: not known), sideways
# and lengthwise; bones: how far each joint is from the one seen; stands: how far a joint stands out on the back over the skin 0.9
# finger half widths before and behind it, and a knuckle over the valleys beside it; lost: folds that no point of the surface has.
JOINTS = """v => {
  const h = Hand3D.build(v), four = ['index', 'middle', 'ring', 'little'], bent = {flex: {index: [40, 50, 30], middle: [40, 50, 30], ring: [40, 50, 30], little: [40, 50, 30], thumb: [10, 30, 0]}}, out = {off: {}, bones: {}, stands: {}, lost: []};
  const back = v.shape && v.shape.back || {}, K = back.knuckles || {}, J = back.joints || {}, add = (a, b, k) => a.map((x, i) => x + b[i] * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const flat = Hand3D.pose(h);
  for (const f of four) {
    const k = flat.knuckle[f], m = flat.knuckle.middle, q = K[f] || {}, j = J[f] || {}, tips = flat.joints[f].map(x => x.tip);
    out.off[f] = [q.side == null ? null : k[0] - m[0] - q.side, q.behind == null ? null : m[2] - k[2] - q.behind];
    out.bones[f] = [[tips[0], j.knuckle], [tips[1], j.middle], [tips[2], j.end]].map(([a, b]) => b == null ? null : a - b);
  }
  for (const [name, ps] of [['straight', {}], ['bent', bent]]) {
    const mesh = Hand3D.surface(h, ps), p = mesh.pose, P = mesh.positions, W = mesh.folds, top = (o, up) => { let t = 0; while (t < 40 && Hand3D.distance(p, add(o, up, t)) < 0) t += 0.05; return t; };
    let least = 99, knuckle = 99;
    for (const f of four) for (const j of p.joints[f].slice(1)) {
      const b = p.bones[f][j.k], a = p.bones[f][j.k - 1], h0 = top(j.o, j.up);
      least = Math.min(least, name === 'straight' ? h0 - (top(add(j.o, b.d, 0.9 * j.r), b.u) + top(add(j.o, a.d, -0.9 * j.r), a.u)) / 2 : h0 - Hand3D.read(h.fingers[f].t, j.tip) / 2);
    }
    for (let i = 0; i < 3; i++) { const a = p.knuckle[four[i]], b = p.knuckle[four[i + 1]], up = [0, 1, 0], v = a.map((x, c) => (x + b[c]) / 2); knuckle = Math.min(knuckle, (a[1] + top(a, up) + b[1] + top(b, up)) / 2 - v[1] - top(v, up)); }
    out.stands[name] = [least, knuckle];
    // one point of the surface in the middle of every fold, near its joint: 3 on the back, 3 on the palm side; the crease at a finger's
    // base only while it is straight (bent, the palm lies over it)
    Hand3D.FINGERS.forEach((f, n) => { for (const kind of f === 'thumb' ? [1, 2, 4] : [0, 1, 2, 3, 4, ...(name === 'bent' ? [] : [5])]) {
      let ok = false;
      for (let i = 0; i < W.length / 4 && !ok; i++) if (W[4 * i + 2] === 8 * n + kind && W[4 * i + 3] > 0.25 && Math.abs(W[4 * i]) < 0.2 && Math.abs(W[4 * i + 1]) < 0.4) {
        const q = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]; ok = kind > 2 || p.joints[f].some(j => { const v = add(q, j.o, -1); return Math.hypot(...v) < 2.2 * j.r && dot(v, j.up) > 0; });
      }
      if (!ok) out.lost.push(`${name} ${f} ${kind}`);
    } });
  }
  return out;
}"""

# The palm side under the index, middle and ring finger, from the finger's root to the heel: how far the skin lies inside a straight
# line between the two at most (hollow), how much thicker the heel is than the root (rise, seven real scans: 17-24 mm), the steepest place (mm per mm), and which of
# palm lines and nails no point of the surface carries.
PALM = """v => {
  const h = Hand3D.build(v), mesh = Hand3D.surface(h), p = mesh.pose, out = {hollow: 0, rise: [], steep: 0, lost: []}, W = mesh.folds;
  for (const f of ['index', 'middle', 'ring']) {
    const b = p.base[f], low = z => { let y = 0; while (y > -60 && Hand3D.distance(p, [b[0] * (0.6 + 0.4 * z / b[2]), y, z]) < 0) y -= 0.05; return y; }, z0 = b[2] + 6, z1 = 0.3 * b[2], y0 = low(z0), y1 = low(z1);
    out.rise.push(y0 - y1); let last = y0;
    for (let z = z0 - 1; z > z1; z -= 1) { const y = low(z); out.hollow = Math.max(out.hollow, y - (y0 + (y1 - y0) * (z0 - z) / (z0 - z1))); out.steep = Math.max(out.steep, Math.abs(y - last)); last = y; }
  }
  const has = k => { for (let i = 0; i < W.length; i += 4) if (W[i + 2] === k && W[i + 3] > 0.8) return true; return false; };
  Hand3D.FINGERS.forEach((f, n) => { if (!has(8 * n + 7)) out.lost.push('nail ' + f); }); if (!has(46)) out.lost.push('palm lines');
  return out;
}"""

FOLDS_DRAWN = """view => {
  const {look, skin, hand} = window.__hand, p = Hand3D.pose(hand), c = document.getElementById('view'), F = skin.geometry.getAttribute('folds'), keep = F.array.slice(), j = p.joints.middle[1], n = p.joints.middle[2];
  const shot = o => { look(view, 200, o); const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0); return g.getImageData(c.width / 2 - 8, c.height / 2 - c.width * 0.03, 16, c.width * 0.06).data; };
  const side = view === 'back' ? 1 : -1, crease = view === 'back' ? 0 : hand.fingers.middle.crease[1] - j.tip, at = d => j.o.map((x, i) => x + j.along[i] * d + j.up[i] * side * 8), out = {}, spots = {joint: at(-crease), between: at((j.tip - n.tip) / 2 - crease)};
  for (const [k, o] of Object.entries(spots)) { F.array.set(keep); F.needsUpdate = true; const a = shot(o); for (let i = 3; i < F.array.length; i += 4) F.array[i] = 0; F.needsUpdate = true; const b = shot(o); let m = 0; for (let i = 0; i < a.length; i += 4) m = Math.max(m, b[i] - a[i]); out[k] = m; }
  F.array.set(keep); F.needsUpdate = true; look('back'); return out;
}"""


def main():
    from playwright.sync_api import sync_playwright
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    parts = [only] if only else ['made-up', 'typed', 'back'] + ['page'] * ('--page' in sys.argv)
    args = [a for a in sys.argv[1:] if not a.startswith('--') and a != only]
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

    def palm(pg, name, v):
        r = pg.evaluate(PALM, v)
        check(r['hollow'] < 3 and min(r['rise']) > 8 and r['steep'] < 1.8, f'{name}: a full palm, at most {r["hollow"]:.1f} mm inside a straight line from finger root to heel, the heel {min(r["rise"]):.0f}-{max(r["rise"]):.0f} mm thicker, steepest {r["steep"]:.1f}')
        check(not r['lost'], f'{name}: palm lines and nails {r["lost"] or ""}')

    def joints(pg, name, v, seen):
        """seen: how many of the 8 knuckle places and 12 joint places the photo of the back must have settled"""
        r = pg.evaluate(JOINTS, v)
        off, bones = ([abs(x) for q in r[k].values() for x in q if x is not None] for k in ('off', 'bones'))
        if seen:
            check(len(off) == seen[0] and max(off) < 1 and len(bones) == seen[1] and max(bones) < 0.1,
                  f'{name}: knuckles where the back shows them, at most {max(off):.2f} mm off ({len(off)} values), bones bend within {max(bones):.2f} mm of the joints seen ({len(bones)})')
        (js, ks), (jb, kb) = r['stands']['straight'], r['stands']['bent']
        check(min(js, jb) > 0.2 and min(ks, kb) > 0.4, f'{name}: every joint stands out on the back, straight {js:.1f} mm, bent {jb:.1f}; the knuckles over the valleys between them {ks:.1f} and {kb:.1f}')
        check(not r['lost'], f'{name}: folds and creases at every joint, straight and bent {r["lost"] or ""}')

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
                joints(pg, os.path.basename(a), v, None)
                palm(pg, os.path.basename(a), v)
        v = pg.evaluate(MADE_UP)
        full = pg.evaluate(f'v => {{ v.shape.back = {BACK}; return v; }}', v)
        if 'typed' in parts and not args:
            for L, W in ((150, 68), (185, 85), (215, 100), (185, 70), (170, 95)):
                w = pg.evaluate('([L, W]) => manualHand({hand_length: L, hand_width: W})', [L, W])
                sizes(pg, f'only length {L} and width {W}', w)
                joints(pg, f'only length {L} and width {W}', w, None)
                palm(pg, f'only length {L} and width {W}', w)
            check(pg.evaluate('() => Hand3D.build({summary: {hand_length: {median: 180}, hand_width: null}})') is None, 'no hand without a hand width')
        if 'made-up' in parts and not args:
            sizes(pg, 'made-up hand', v)
            joints(pg, 'made-up hand', v, None)
            palm(pg, 'made-up hand', v)
            # one value changed: that size follows, the others stay
            for key, by in (('hand_width', 5), ('hand_width', -5), ('hand_length', 5), ('palm_thickness', 3), ('index_length', 5), ('ring_width', 2),
                            ('middle_thickness', -2), ('thumb_length', 4), ('little_width', 2), ('thumb_width', 2)):
                d = pg.evaluate(CHANGE, [v, key, by])          # knuckles that were not seen are shares of the hand width, so they follow it
                rest = max((abs(x), k) for k, x in d.items() if k != key and not (key == 'hand_width' and k.endswith('_knuckle')))
                check(abs(d[key] - by) < 0.5 and rest[0] < 1, f'{key} {by:+d} mm: the hand changes {d[key]:+.2f}, everything else at most {rest[0]:.2f} ({rest[1]})')
            off = pg.evaluate(BENT, v)
            check(max(x for _, x in off) < 1, f'bending changes a finger by at most {max(x for _, x in off):.2f} mm')
        if 'back' in parts and not args:                     # the knuckles and joints from a photo of the back
            sizes(pg, 'with the back', full)
            joints(pg, 'with the back', full, (8, 12))
            palm(pg, 'with the back', full)
            # wider apart only as far as the hand width has room for them
            for key, by in (('index_knuckle', 2), ('little_knuckle', -3), ('hand_width', 4), ('hand_length', -4), ('ring_length', 4)):
                d = pg.evaluate(CHANGE, [full, key, by])
                rest = max((abs(x), k) for k, x in d.items() if k != key)
                check(abs(d[key] - by) < 0.7 and rest[0] < 1, f'with the back, {key} {by:+d} mm: the hand changes {d[key]:+.2f}, everything else at most {rest[0]:.2f} ({rest[1]})')
            part = pg.evaluate('''v => { const {knuckles: k, joints: j} = v.shape.back; k.ring.side = null; k.little = {side: null, behind: null, high: null}; k.middle.high = null;
                j.index.end = null; j.little = {knuckle: null, middle: null, end: null}; delete j.ring; return v; }''', full)
            sizes(pg, 'with half of the back', part)
            joints(pg, 'with half of the back', part, (5, 5))
            check(pg.evaluate("v => { const f = Hand3D.build(v).from; return [f.index.knuckle, f.middle.knuckle, f.ring.knuckle, f.little.knuckle].join(); }", part) == 'scan,scan,estimate,estimate', 'half of the back: it says which knuckles are guessed')
            wild = pg.evaluate(f'v => {{ v.shape.back = {BACK}; const k = v.shape.back.knuckles; k.index.side = 60; k.little.behind = -30; k.ring.high = 90; v.shape.back.joints.middle = {{knuckle: 200, middle: 5, end: 80}}; return v; }}', v)
            sizes(pg, 'with impossible values from the back', wild)
            check(pg.evaluate("v => { const f = Hand3D.build(v).from; return [f.index.knuckle, f.little.knuckle].join(); }", wild) == 'estimate,estimate', 'impossible values from the back are not used')
        if 'page' in parts:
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
            check(all(now[f + '_knuckle']['from'] == 'estimate' for f in ('index', 'ring', 'little')) and 'สัดส่วนมือทั่วไป' in pg.text_content('#joints') and pg.locator('tr[data-key$=_knuckle] .est').count() == 3,
                  'page: says that the knuckles are guessed')
            for view in ('back', 'palm'):
                # the picture with the folds against the same one without them, at the middle finger's middle joint and half way to the next joint
                r = pg.evaluate(FOLDS_DRAWN, view)
                check(r['joint'] > 8 and r['joint'] > 4 * r['between'], f'page, {view}: the folds are drawn (the darkest pixel changes by {r["joint"]:.0f} of 255 at a joint, {r["between"]:.0f} between two)')
            check(pg.evaluate("""() => { const c = document.getElementById('view'), t = document.createElement('canvas'); t.width = t.height = 60; const g = t.getContext('2d');
                document.querySelector('[data-view=back]').click(); g.drawImage(c, 0, 0, 60, 60); const q = g.getImageData(30, 30, 1, 1).data; return q[0] > 120 && q[0] > q[2]; }"""), 'page: the hand is drawn')
            # the app's page: served as ios/HandMeasure/ResultView.swift does, with the values of the open scan
            engine, three = os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine'), os.path.join(ROOT, 'web', 'vendor', 'three')
            made, outside = full, []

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
            check(all(r[f + '_knuckle']['from'] == 'scan' for f in ('index', 'ring', 'little')) and 'ภาพหลังมือ' in ap.text_content('#joints') and not ap.locator('tr[data-key$=_knuckle] .est').count(), 'app page: says that the knuckles are measured')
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
