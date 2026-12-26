"""Every version of the measuring code on the same real scans: which version is good and which is bad?

    python tools/compare_versions.py                # the versions in docs/VERSIONS-TH.md and the working copy
    python tools/compare_versions.py 6 8 now        # only these ("now" = the working copy)
    python tools/compare_versions.py --set W:/somewhere/version-set.tsv --jobs 4

docs/VERSIONS-TH.md has one table row per version: | version | date | `commit` | ...; that commit's engine.html is run.
The scans and the real sizes come from scans/version-set.tsv (git-ignored), one line per scan, tab between the fields:
    pull-1223b/Scans/2026-12-23_04-06-24<TAB>name<TAB>hand_length in mm<TAB>hand_width in mm
(folder as seen from the .tsv file; name = whose hand; leave a size empty when it is not known).
Per version and hand: how far hand length and width are from the real sizes, and how many scans gave none. Only
differences are printed, never a size, so the numbers may go into docs/VERSIONS-TH.md (not the names).
Results are kept next to the .tsv file in _versions/, so a new version only costs its own runs (about 12 s per scan and
browser). The random parts of the calculation are seeded. Needs playwright and git, as tools/test_engine.py does.
"""
import argparse, hashlib, json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, SEEDED, serve  # noqa: E402

ENGINE = 'ios/HandMeasure/Engine/engine.html'
KEYS = {'hand_length': 'length', 'hand_width': 'width'}


def versions():
    """[(version, commit)] from the table in docs/VERSIONS-TH.md, oldest first."""
    text = open(os.path.join(ROOT, 'docs', 'VERSIONS-TH.md'), encoding='utf-8').read()
    return re.findall(r'^\|\s*([\d.]+)\s*\|[^|]*\|\s*`([0-9a-f]{7,40})`', text, re.M)


def engine(commit):
    if commit is None:
        return open(os.path.join(ROOT, ENGINE), encoding='utf-8').read()
    r = subprocess.run(['git', 'show', f'{commit}:{ENGINE}'], cwd=ROOT, capture_output=True)
    return None if r.returncode else r.stdout.decode('utf-8')


def give_page(html):
    return lambda route: route.fulfill(body=html, content_type='text/html; charset=utf-8')


def give_file(scan):
    return lambda route: route.fulfill(path=os.path.join(scan, route.request.url.split('/the-scan/')[1]))


def run(jobs):
    """jobs: (cache file, scan folder, engine.html) -> [(cache file, scan folder, {key: mm or None} or {'error': text})]"""
    from playwright.sync_api import sync_playwright
    port, out = serve(), []
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        for cache, scan, html in jobs:
            pg = b.new_page(viewport={'width': 430, 'height': 900})
            pg.set_default_timeout(120000)
            pg.add_init_script(SEEDED)
            pg.route(re.compile('/the-scan/'), give_file(scan))
            pg.route(re.compile(r'/engine\.html'), give_page(html))
            pg.goto(f'http://127.0.0.1:{port}/{ENGINE}')
            try:
                r = pg.evaluate('''async keys => { await window.runScan('/the-scan/'); const q = window.__result;
                    return q ? Object.fromEntries(keys.map(k => [k, q.summary[k] ? q.summary[k].median : null])) : {error: String(window.__error)}; }''', list(KEYS))
            except Exception as e:                  # a crashed page: not kept, so the next run tries it again
                r = {'crash': str(e)[:200]}
            pg.close()
            out.append((cache, scan, r))
        b.close()
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('versions', nargs='*', help='versions to show, "now" = the working copy (default: all and now)')
    ap.add_argument('--set', default=os.path.join(ROOT, 'scans', 'version-set.tsv'), help='scans and real sizes')
    ap.add_argument('--jobs', type=int, default=4, help='browsers at once')
    ap.add_argument('--scans', action='store_true', help='also the differences of every scan')
    a = ap.parse_args()
    top, scans = os.path.dirname(os.path.abspath(a.set)), []
    for line in open(a.set, encoding='utf-8-sig'):
        f = line.rstrip('\n').split('\t')
        if len(f) >= 4 and not line.startswith('#'):
            scans.append((os.path.join(top, f[0]), f[1], {k: float(x) if x.strip() else None for k, x in zip(KEYS, f[2:4])}))
    missing = [s for s, _, _ in scans if not os.path.isfile(os.path.join(s, 'manifest.json'))]
    if missing or not scans:
        raise SystemExit(f'{a.set}: ' + ('no manifest.json in ' + ', '.join(missing) if missing else 'no scans'))
    want, cached = [(v, c) for v, c in versions() + [('now', None)] if not a.versions or v in a.versions], os.path.join(top, '_versions')
    os.makedirs(cached, exist_ok=True)
    files, have, jobs = {}, {}, []
    for v, c in want:
        html = engine(c)
        if html is None:
            print(f'{v}: git does not have {c}, left out')
            continue
        files[v] = p = os.path.join(cached, hashlib.sha1(html.replace('\r', '').encode()).hexdigest()[:12] + '.json')
        if p not in have:
            have[p] = json.load(open(p, encoding='utf-8')) if os.path.isfile(p) else {}
            jobs += [(p, s, html) for s, _, _ in scans if os.path.basename(s) not in have[p]]
    if jobs:
        n = min(a.jobs, len(jobs))
        print(f'{len(jobs)} runs, {n} browsers', flush=True)
        with ProcessPoolExecutor(n) as ex:
            for part in ex.map(run, [jobs[i:i + 4] for i in range(0, len(jobs), 4)]):
                for p, s, r in part:
                    if 'crash' in r:
                        print(f'{os.path.basename(s)}: {r["crash"]}')
                        continue
                    have[p][os.path.basename(s)] = r
                    json.dump(have[p], open(p, 'w', encoding='utf-8'), indent=0, sort_keys=True)
    f = lambda v: '   — ' if v is None else f'{v:+5.1f}'
    for hand in sorted({h for _, h, _ in scans}):
        own = [(s, real) for s, h, real in scans if h == hand]
        print(f'\n{hand}: {len(own)} scans, app minus real size in mm')
        for k, label in KEYS.items():
            sel = [(os.path.basename(s), real[k]) for s, real in own if real[k] is not None]
            for v, p in files.items():
                got = {s: have[p].get(s, {}).get(k) for s, _ in sel}
                e = [got[s] - x for s, x in sel if got[s] is not None]
                m = sum(e) / len(e) if e else 0
                print(f'  {label:6} version {v:5}' + (f' mean size {sum(map(abs, e)) / len(e):4.1f}  mean {m:+5.1f}  worst {max(map(abs, e)):4.1f}  spread (sd) '
                      f'{(sum((x - m) ** 2 for x in e) / len(e)) ** 0.5:3.1f}' if e else ' no value') + f'  no value in {len(sel) - len(e)} of {len(sel)}')
                if a.scans:
                    print('         ' + ' '.join(f(None if got[s] is None else got[s] - x) for s, x in sel))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
