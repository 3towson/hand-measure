"""Check the fingers' shape for the 3D hand (backlog E4-05: segment lengths and width profile), in a headless browser.

    python tools/test_shape.py

It draws a palm-up hand whose finger widths and creases are known, with the tracked joints put 7 mm too near the palm
and 4 mm to one side (what the tracker does on real scans), and measures it with measureFrame and fingerShape
(web/measure.js). The same hand with long nails (pale, sticking out past the flesh) must give the same lengths. Then:
no creases drawn, back of the hand, and typed-in values must give segments marked as estimated.
Needs no scan and no internet. Exit code 1 on a failure. tools/test_manual.py covers the typed-in form itself.
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import SEEDED, serve  # noqa: E402

# per finger: knuckle x, y (mm, wrist at 0,0, fingers towards -y), direction (degrees from straight up), knuckle to
# tip, width, crease of the end joint and centre of the middle joint's crease pair (mm from the tip)
HAND = {'index': (28, -92, 12, 80, 18, 23, 42), 'middle': (6, -96, 2, 90, 18, 25, 47),
        'ring': (-14, -92, -8, 84, 17, 24, 45), 'little': (-32, -82, -22, 64, 15, 18, 33)}

JS = '''([hand, opt]) => {
  const W = 1920, H = 1440, f = 1450, Zt = 330, K = [f, f, W / 2, H / 2], s = f / (Zt - 8), X = x => W / 2 + x * s, Y = y => H / 2 + 330 + y * s;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', {willReadFrequently: true}), d = document.createElement('canvas'); d.width = 256; d.height = 192;
  const e = d.getContext('2d', {willReadFrequently: true}); e.scale(256 / W, 192 / H);
  g.fillStyle = 'rgb(58,60,66)'; g.fillRect(0, 0, W, H); e.fillStyle = 'rgb(0,0,0)'; e.fillRect(0, 0, W, H);
  const both = (draw, h) => { for (const c of [g, e]) { c.strokeStyle = c.fillStyle = c === g ? 'rgb(205,160,135)' : `rgb(${h},0,0)`; c.lineCap = 'round'; draw(c); } };
  const lm = Array.from({length: 21}, () => [0, 0]), put = (i, x, y) => { lm[i] = [X(x), Y(y)]; };
  both(c => { c.lineWidth = 50 * s; c.beginPath(); c.moveTo(X(0), Y(-5)); c.lineTo(X(0), Y(120)); c.stroke(); }, 30);           // forearm
  both(c => { c.beginPath(); for (const p of [[-28, 0], [-41, -80], [-24, -98], [15, -106], [38, -92], [30, 0]]) c.lineTo(X(p[0]), Y(p[1])); c.fill(); }, 28);
  both(c => { c.lineWidth = 20 * s; c.beginPath(); c.moveTo(X(22), Y(-20)); c.lineTo(X(72), Y(-72)); c.stroke(); }, 18);          // thumb
  [[1, 24, -22], [2, 40, -39], [3, 56, -55], [4, 70, -70]].forEach(p => put(...p)); put(0, 0, 0);
  for (const [n, [x, y, deg, L, w, end, mid]] of Object.entries(hand)) {
    if (opt.nail) {                                             // drawn first, so the flesh lies over its root
      const a = deg * Math.PI / 180, u = [Math.sin(a), -Math.cos(a)]; g.strokeStyle = 'rgb(222,214,190)'; g.lineWidth = opt.nailWidth * w * s; g.lineCap = 'butt';
      g.beginPath(); g.moveTo(X(x + u[0] * (L - 6)), Y(y + u[1] * (L - 6))); g.lineTo(X(x + u[0] * (L + opt.nail)), Y(y + u[1] * (L + opt.nail))); g.stroke();
    }
    const a = deg * Math.PI / 180, u = [Math.sin(a), -Math.cos(a)], r = [-u[1], u[0]], at = (t, o = 0) => [x + u[0] * (L - t) + r[0] * o, y + u[1] * (L - t) + r[1] * o];
    both(c => { c.lineWidth = w * s; c.beginPath(); c.moveTo(X(x), Y(y)); const q = at(w / 2); c.lineTo(X(q[0]), Y(q[1])); c.stroke(); }, 16);
    if (opt.creases) for (const t of [end, mid - 2.2, mid + 2.2]) {
      const p = at(t, -0.47 * w), q = at(t, 0.47 * w); g.strokeStyle = 'rgb(160,112,95)'; g.lineCap = 'butt'; g.lineWidth = 1.2 * s; g.beginPath(); g.moveTo(X(p[0]), Y(p[1])); g.lineTo(X(q[0]), Y(q[1])); g.stroke();
    }
    const id = FINGERS[n]; put(id[0], x, y); put(id[1], ...at(mid + 7, 4)); put(id[2], ...at(end + 7, 4)); put(id[3], ...at(6, 4));
  }
  const hs = e.getImageData(0, 0, 256, 192).data, depth = {w: 256, h: 192, data: new Float32Array(256 * 192)};
  for (let i = 0; i < 256 * 192; i++) depth.data[i] = Zt - hs[i * 4];
  if (!opt.up) for (const p of lm) p[0] = W - p[0];              // mirrored: the back of the same hand
  if (!opt.up) { const m = document.createElement('canvas'); m.width = W; m.height = H; const c = m.getContext('2d'); c.translate(W, 0); c.scale(-1, 1); c.drawImage(cv, 0, 0); g.drawImage(m, 0, 0);
    for (let y = 0; y < 192; y++) depth.data.subarray(y * 256, y * 256 + 256).reverse(); }
  const frames = [0, 1, 2, 3].map(() => measureFrame(g.getImageData(0, 0, W, H).data, W, H, depth, null, K, lm, opt.up));
  if (frames[0].reject) return {reject: frames[0].reject};
  const sum = summarize(frames, opt.up);
  return {shape: fingerShape(frames, sum), length: Object.fromEntries(Object.keys(hand).map(n => [n, sum[n + '_length'] && sum[n + '_length'].median])), past: JOINT_PAST_CREASE,
    hand: median(frames.map(r => r.m.hand_length)), nail: Object.fromEntries(Object.keys(hand).map(n => [n, median(frames.map(r => r.m._nail[n]))]))};
}'''


def main():
    from playwright.sync_api import sync_playwright
    port, fails = serve(), []

    def check(ok, what):
        print(('ok   ' if ok else 'FAIL ') + what)
        if not ok:
            fails.append(what)

    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg = b.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
        pg.add_init_script(SEEDED)
        pg.route('**/cdn.jsdelivr.net/**', lambda r: r.abort())      # MediaPipe: not needed here
        pg.goto(f'http://127.0.0.1:{port}/index.html')
        pg.wait_for_function('() => typeof fingerShape === "function"')

        r = pg.evaluate(JS, [HAND, {'creases': True, 'up': True}])
        check('shape' in r, f'drawn hand measured {r.get("reject", "")}')
        for f, (_, _, _, _, w, end, mid) in HAND.items() if 'shape' in r else ():
            s = r['shape'][f]
            got = [s['seg'][2] + r['past'][0], s['seg'][1] + s['seg'][2] + r['past'][1]]      # back to the creases
            check(s['from'] == {'length': 'scan', 'seg': 'scan'} and abs(got[0] - end) < 0.7 and abs(got[1] - mid) < 0.7,
                  f'{f}: creases {got[0]:.1f} / {got[1]:.1f} mm from the tip, drawn at {end} / {mid}')
            check(abs(sum(s['seg']) - r['length'][f]) < 0.01, f'{f}: segments add up to the finger length')
            inside = [x for d, x in s['widths'] if w * 0.6 < d < mid]
            check(len(inside) >= 4 and all(abs(x - w) < 0.5 for x in inside), f'{f}: {len(inside)} widths, {min(inside):.1f}-{max(inside):.1f} mm, drawn {w}')

        for nail, width in ((5, 0.45), (2.5, 0.7)):
            q = pg.evaluate(JS, [HAND, {'creases': True, 'up': True, 'nail': nail, 'nailWidth': width}])
            off = {f: [q['length'][f] - r['length'][f], q['shape'][f]['seg'][2] - r['shape'][f]['seg'][2]] for f in HAND}
            check(all(abs(x) < 0.4 for v in off.values() for x in v) and abs(q['hand'] - r['hand']) < 0.4,
                  f'nails {nail} mm long: hand length {q["hand"] - r["hand"]:+.2f} mm, fingers ' + ', '.join(f'{v[0]:+.2f}' for v in off.values()))
            check(all(abs(x - nail) < 0.5 for x in q['nail'].values()), 'nails found: ' + ', '.join(f'{x:.1f}' for x in q['nail'].values()) + ' mm')

        for name, opt in (('no creases', {'creases': False, 'up': True}), ('back of the hand', {'creases': False, 'up': False})):
            r = pg.evaluate(JS, [HAND, opt])
            check('shape' in r and all(s and s['from'] == {'length': 'scan', 'seg': 'estimate'} and abs(sum(s['seg']) - s['length']) < 0.01
                                       for s in r['shape'].values()), f'{name}: segments estimated and marked so {r.get("reject", "")}')

        r = pg.evaluate('() => manualHand({hand_length: "185", hand_width: "85"})')
        check(set(r['shape']) == set(HAND) and all(s['from'] == {'length': 'estimate', 'seg': 'estimate'} and s['widths'] == []
              and abs(sum(s['seg']) - s['length']) < 0.01 for s in r['shape'].values()), 'typed-in values: everything estimated and marked so')
        # the same hand scanned without its fingers: 185 by tape, which is 178.2 along the table (_hl_flat)
        q = pg.evaluate('() => fingerShape([], {hand_length: {median: 185}, _hl_flat: 178.2})')
        check(all(abs(q[f]['length'] - r['shape'][f]['length']) < 0.05 for f in HAND) and abs(q['middle']['length'] - 0.51 * 178.2) < 0.05,
              'estimated fingers come from the length along the table, typed in or scanned: middle ' + f"{r['shape']['middle']['length']:.1f}")
        q = pg.evaluate('''() => { const fr = Array.from({length: 6}, () => ({m: {_along: {index: {widths: [], creases: [{d: 15}, {d: 49.5}]}}}}));
            return fingerShape(fr, {index_length: {median: 92}}).index; }''')
        check(q['from'] == {'length': 'scan', 'seg': 'estimate'}, 'a middle segment of 37 mm in a 92 mm finger is not believed')
        check(all(v is None for v in pg.evaluate('() => fingerShape([], summarize([], true))').values()), 'nothing measured: no shape')
        pg.evaluate('s => renderShape(s)', r['shape'])
        note = pg.evaluate('() => [segTb.rows.length, segTb.textContent.split("~").length - 1, segNote.textContent]')
        check(note[0] == 4 and note[1] == 16 and 'ค่าประมาณ' in note[2], f'table marks every estimated number: {note}')
        check(not errors, f'no page errors {errors or ""}')
        b.close()
    print('all passed' if not fails else f'{len(fails)} failed')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
