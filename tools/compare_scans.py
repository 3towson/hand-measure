"""Old calculation against new, on the same real scans: did a change to web/measure.js make the measurement better?

    python tools/make_engine.py                     # after the change
    python tools/compare_scans.py                   # every scan under scans/, against the engine on main
    python tools/compare_scans.py --old HEAD~1 scans/pull-1219c/Scans/2026-12-19_08-31-02 ...
    python tools/compare_scans.py --jobs 4          # fewer browsers at once (8 keep a laptop busy for 2-3 minutes)

Per scan: hand length and width old -> new, and the rounds of the new one. If scans/tape.txt has hand_length or
hand_width (lines with the result key and mm; the last one counts), the errors against it too; a scan more than 5 mm
off the tape in both versions is probably somebody else's hand and is left out of those. The random parts of the
calculation are seeded, so any difference comes from the change. Nothing leaves this computer and nothing is saved.
Do not paste the output into a tracked file: it holds real measurements and the repository is public.
Without arguments it takes the app's scans at any depth under scans/, not FrontScans, SideScans, simulated scans
(truth.json) or folders whose name starts with "_". Needs playwright and git, as tools/test_engine.py does.
"""
import argparse, json, os, re, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, SEEDED, serve  # noqa: E402

ENGINE = 'ios/HandMeasure/Engine/engine.html'
KEYS = ('hand_length', 'hand_width')
OTHER_HAND = 5.0                                    # mm off the tape in both versions


def tape():
    out, p = {}, os.path.join(ROOT, 'scans', 'tape.txt')
    if os.path.isfile(p):
        for line in open(p, encoding='utf-8-sig', errors='replace'):
            for k in KEYS:
                m = re.search(rf'\b{k}\b\D*?(\d+(?:\.\d+)?)', line)
                if m:
                    out[k] = float(m.group(1))
    return out


def find(top, every):
    """The scan folders at any depth under top; every=False leaves out what is not a scan of a real hand by the app."""
    out = []
    for d, sub, files in os.walk(top):
        if not every:
            sub[:] = [s for s in sub if s not in ('FrontScans', 'SideScans') and not s.startswith('_')]
        sub.sort()
        if 'manifest.json' in files and (every or 'truth.json' not in files):
            out.append(d)
    return out


def serve_page(html):
    return lambda route: route.fulfill(body=html, content_type='text/html; charset=utf-8')


def run(jobs):
    """jobs: (scan folder, version, that version's engine.html) -> (scan folder, version, result or None, error)."""
    from playwright.sync_api import sync_playwright
    port, out = serve(), []
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        for scan, version, html in jobs:
            pg = b.new_page(viewport={'width': 430, 'height': 900})
            pg.add_init_script(SEEDED)
            pg.route(re.compile(r'/engine\.html'), serve_page(html))
            pg.goto(f'http://127.0.0.1:{port}/{ENGINE}?scan=/{os.path.relpath(scan, ROOT).replace(os.sep, "/")}/')
            t0, r = time.time(), [None, None]
            while time.time() - t0 < 400 and not (r[0] or r[1]):
                time.sleep(0.25)
                r = pg.evaluate('''() => [window.__result ? {rounds: window.__result.rounds, summary: Object.fromEntries(['hand_length', 'hand_width'].map(k =>
                    [k, window.__result.summary[k] ? window.__result.summary[k].median : null]))} : null, window.__error || null]''')
            pg.close()
            out.append((scan, version, r[0], None if r[0] else r[1] or 'timed out'))
        b.close()
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('scans', nargs='*', help='scan folders, or folders that hold scans (default: scans/)')
    ap.add_argument('--old', default='main', help='the git version to compare with (default: main)')
    ap.add_argument('--jobs', type=int, default=min(8, max(1, (os.cpu_count() or 2) // 2)), help='browsers at once')
    a = ap.parse_args()
    scans = [os.path.abspath(s) for top in (a.scans or [os.path.join(ROOT, 'scans')]) for s in find(top, bool(a.scans))]
    if not scans:
        raise SystemExit('no scans found; put them in scans/ (see tools/test_engine.py)')
    if any(os.path.relpath(s, ROOT).startswith('..') for s in scans):
        raise SystemExit('the scans must be inside the repository folder (put them under scans/)')
    old = subprocess.run(['git', 'show', f'{a.old}:{ENGINE}'], cwd=ROOT, capture_output=True)
    if old.returncode:
        raise SystemExit(f'git has no {ENGINE} at {a.old}: {old.stderr.decode("utf-8", "replace").strip()}')
    html = {'old': old.stdout.decode('utf-8'), 'new': open(os.path.join(ROOT, ENGINE), encoding='utf-8').read()}
    if html['old'] == html['new'].replace('\r\n', '\n'):
        print(f'NOTE: engine.html is the same as at {a.old}, so every difference below should be 0 (run tools/make_engine.py after a change)')
    jobs, res = [(s, v, html[v]) for s in scans for v in ('old', 'new')], {}
    n = min(a.jobs, len(jobs))
    print(f'{len(scans)} scans, {n} browsers', flush=True)
    with ProcessPoolExecutor(n) as ex:
        for part in ex.map(run, [jobs[i::n] for i in range(n)]):
            for scan, version, r, err in part:
                res[scan, version] = (r, err)
    ref, rows, f = tape(), [], lambda x: '   —  ' if x is None else f'{x:6.1f}'
    for s in scans:
        (o, eo), (w, ew) = res[s, 'old'], res[s, 'new']
        name = os.path.basename(s)
        if not o or not w:
            print(f'{name}: ' + ', '.join(f'{v} engine: {e[:90]}' for v, e in (('old', eo), ('new', ew)) if e))
            continue
        row = {k: (o['summary'][k], w['summary'][k]) for k in KEYS}
        rows.append((name, row))
        print(f'{name}: length {f(row["hand_length"][0])} -> {f(row["hand_length"][1])} | width {f(row["hand_width"][0])} -> {f(row["hand_width"][1])}'
              + (' | rounds ' + ' / '.join(f(x['hand_length']).strip() for x in w['rounds']) if w.get('rounds') else ''))
    print()
    for k in KEYS:
        lost = [n for n, r in rows if r[k][0] is not None and r[k][1] is None]
        both = [(n, r[k]) for n, r in rows if None not in r[k]]
        if lost:
            print(f'{k}: the new engine finds none any more in {", ".join(lost)}')
        if not both:
            print(f'{k}: no scan has a value in both versions, nothing to compare')
            continue
        d = [x[1] - x[0] for _, x in both]
        print(f'{k}: {len(both)} scans, new - old: mean {sum(d) / len(d):+.2f} mm, largest {max(d, key=abs):+.2f}')
        if k not in ref:
            print(f'   no {k} in scans/tape.txt: this shows how far it moved, not whether it got better')
            continue
        other = [n for n, x in both if min(abs(v - ref[k]) for v in x) > OTHER_HAND]
        e = [[v - ref[k] for v in x] for n, x in both if n not in other]
        for i, w in enumerate(('old', 'new')):
            v = [x[i] for x in e]
            if v:
                m = sum(v) / len(v)
                print(f'   {w} against tape: mean {m:+.2f}, mean size {sum(map(abs, v)) / len(v):.2f}, largest {max(map(abs, v)):.2f}, spread (sd) {(sum((x - m) ** 2 for x in v) / len(v)) ** 0.5:.2f} ({len(v)} scans)')
        if e:
            print(f'   new is further from the tape in {sum(abs(x[1]) > abs(x[0]) + 0.05 for x in e)}, closer in {sum(abs(x[1]) < abs(x[0]) - 0.05 for x in e)} of {len(e)} scans')
        if other:
            print(f'   left out, over {OTHER_HAND:.0f} mm off the tape in both (another hand?): {", ".join(other)}')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
