"""The measuring code on simulated hands whose true sizes are known (tools/sim_hand.js), old version against new.

    python tools/test_sim.py               # 6 hands, 4 frames each, web/measure.js as it is now against main
    python tools/test_sim.py 12 8          # more hands, more frames
    python tools/test_sim.py --old HEAD~1

Needs no scan. Each hand has its own size, thickness, skin, table, finger spread and curl of the fingers; both versions
see exactly the same pictures. It prints measured minus true (mm) and fails (exit code 1) when the new version's mean
error of hand length or hand width is more than WORSE larger than the old one's.
The truth of hand length is the hand with its fingers stretched; "as it lies" is the same hand seen from above with its
fingers curled. Width is compared before the correction for spread, which the simulated hand does not have.
**Passing is not enough.** The simulated LiDAR is a guess (blur, slow waves, noise). On 2026-12-22 a change that cut the
simulated length error to a third made it larger on 20 of 26 real scans, because real LiDAR cannot see single fingers:
always run tools/compare_scans.py as well. Needs playwright and git, as tools/test_engine.py does.
"""
import argparse, os, subprocess, sys
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, SEEDED, serve  # noqa: E402

WORSE = 0.2                                 # mm
ONE_FRAME = '''n => { const s = window.__sim ||= {}; if (!s.p) { s.p = SIM.cases(1, {}, n)[0]; s.h = SIM.build(s.p); s.R = SIM.rng(s.p.seed); s.rs = []; s.bad = []; }
  const f = SIM.render(s.h, SIM.camera(s.R), s.R), r = measureFrame(f.img, f.W, f.H, f.depth, null, f.K, f.lm, true);
  if (r.reject) s.bad.push(r.reject); else { r.mask = r.height = null; s.rs.push(r); } }'''
RESULT = '''() => { const c = window.__sim, s = c.rs.length ? summarize(c.rs, true) : {}, T = c.h.truth, e = {};
  const put = (k, v, t) => { e[k] = v == null || !isFinite(v) ? null : v - t; }, md = k => s[k] && s[k].median;
  put('hand_length', md('hand_length'), T.hand_length_flat); put('hand_length as it lies', md('hand_length'), T.hand_length);
  put('hand_width', median(c.rs.map(r => r.m._hw_raw).filter(x => x != null)), T.hand_width);
  for (const f of ['index', 'middle', 'ring', 'little']) for (const q of ['_length', '_width', '_width2']) put(f + q, md(f + q), T[f + q]);
  return {e, curl: c.p.curl, bad: c.bad}; }'''


def run(jobs):
    """jobs: (hand number, version, that version's web/measure.js, frames) -> (hand number, version, result)."""
    from playwright.sync_api import sync_playwright
    port, out = serve(), []
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        for n, version, code, frames in jobs:
            pg = b.new_page()
            pg.set_default_timeout(120000)
            pg.add_init_script(SEEDED)
            pg.goto(f'http://127.0.0.1:{port}/mat/hm-mat-a4.json')       # any small page of ours, emptied
            pg.set_content('<p id="status"></p><p id="prog"></p>')
            pg.add_script_tag(content=code)
            pg.add_script_tag(url=f'http://127.0.0.1:{port}/tools/sim_hand.js')
            for _ in range(frames):
                pg.evaluate(ONE_FRAME, n)
            out.append((n, version, pg.evaluate(RESULT)))
            pg.close()
        b.close()
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('hands', nargs='?', type=int, default=6)
    ap.add_argument('frames', nargs='?', type=int, default=4)
    ap.add_argument('--old', default='main', help='the git version to compare with (default: main)')
    ap.add_argument('--jobs', type=int, default=min(6, max(1, (os.cpu_count() or 2) // 2)), help='browsers at once')
    a = ap.parse_args()
    old = subprocess.run(['git', 'show', f'{a.old}:web/measure.js'], cwd=ROOT, capture_output=True)
    if old.returncode:
        raise SystemExit(f'git has no web/measure.js at {a.old}: {old.stderr.decode("utf-8", "replace").strip()}')
    code = {'old': old.stdout.decode('utf-8'), 'new': open(os.path.join(ROOT, 'web', 'measure.js'), encoding='utf-8').read()}
    jobs, res = [(n, v, code[v], a.frames) for n in range(a.hands) for v in ('old', 'new')], {}
    k = min(a.jobs, len(jobs))
    with ProcessPoolExecutor(k) as ex:
        for part in ex.map(run, [jobs[i::k] for i in range(k)]):
            for n, v, r in part:
                res[n, v] = r
    f = lambda x: '   —  ' if x is None else f'{x:+6.2f}'
    for n in range(a.hands):
        o, w = res[n, 'old'], res[n, 'new']
        print(f'hand {n}: fingertips {w["curl"]:4.1f} mm up | length {f(o["e"]["hand_length"])} -> {f(w["e"]["hand_length"])} | width {f(o["e"]["hand_width"])} -> {f(w["e"]["hand_width"])}'
              + (f' | rejected {w["bad"]}' if w['bad'] else ''))
    print(f'\nmeasured minus true, mm      {a.old} (mean, mean size, largest)      now')
    failed = False
    for key in res[0, 'new']['e']:
        size, text = {}, {}
        for v in ('old', 'new'):
            e = [res[n, v]['e'][key] for n in range(a.hands) if res[n, v]['e'][key] is not None]
            size[v] = (sum(map(abs, e)) / len(e), len(e)) if e else (float('inf'), 0)
            text[v] = f'{sum(e) / len(e):+7.2f} {size[v][0]:6.2f} {max(map(abs, e)):6.2f}' if e else '        no value    '
        bad = key in ('hand_length', 'hand_width') and (size['new'][0] > size['old'][0] + WORSE or size['new'][1] < size['old'][1])
        failed |= bad
        print(f'  {key:24s} {text["old"]}      {text["new"]}' + ('   <-- worse' if bad else ''))
    print('FAILED: worse than before' if failed else 'ok: not worse than before. Now run tools/compare_scans.py on the real scans')
    return failed


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
