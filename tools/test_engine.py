"""Run the app's calculation page (ios/HandMeasure/Engine/engine.html) on scans saved by the app, in a headless browser.

Put each scan zip from the app (result page -> share button) into scans/ and unzip it there. scans/ is in .gitignore:
the scans hold photos of a real hand and this repository is public.

    pip install playwright
    python -m playwright install chromium
    python tools/test_engine.py scans/2026-12-15_02-44-10          # one or more scan folders (or zips' parent folders)
    python tools/test_engine.py --mat scans/<scan on the mat>      # also find the printed mat in every frame
    python tools/test_engine.py --seed scans/...                   # same random numbers every run (see below)

It prints the summary the app would show, the hand-length frames that used the wrist crease, and any page error.
With --mat it first prints, frame by frame, what the mat gives next to LiDAR and the app's camera pose (see
print_mat); a scan made by tools/make_sim_scan.py also has truth.json, the true camera positions.
The measurement samples at random (plane fit, colour model), so two runs of one scan differ a little (thumb length up
to ~3 mm, hand length and width up to 0.1 mm). --seed replaces Math.random with a fixed sequence, so a code change that
should not move the numbers can be checked to give exactly the same output.
"""
import functools, http.server, json, math, os, sys, threading, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def find_scan(path):
    """The folder holding manifest.json: the path itself or one level down (an unzipped app zip has a dated folder)."""
    path = os.path.abspath(path)
    if os.path.isfile(os.path.join(path, 'manifest.json')):
        return path
    for name in sorted(os.listdir(path)):
        if os.path.isfile(os.path.join(path, name, 'manifest.json')):
            return os.path.join(path, name)
    raise SystemExit(f'no manifest.json in {path} or the folders right under it')


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=ROOT)
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd.server_address[1]


def print_mat(rows, scan):
    """One line per frame: markers read, their pixel error, camera height above the table from the mat and from LiDAR,
    angle between the two table planes, LiDAR's height of the mat centre (0 if both agree), and with truth.json the
    error of the camera position. Last, how far the mat centre moves in the app's world (camera pose) between frames."""
    tp = os.path.join(scan, 'truth.json')
    truth = {t['k']: t for t in json.load(open(tp))} if os.path.isfile(tp) else {}
    found = [r for r in rows if 'ids' in r]
    print(f'   mat: found in {len(found)}/{len(rows)} frames')
    print('     frame markers px-err  height mat|LiDAR  planes  mat-centre' + ('  camera-error' if truth else ''))
    for r in rows:
        if 'ids' not in r:
            print(f'     {r["k"]:5d}  no mat')
            continue
        s = f'     {r["k"]:5d} {r["ids"]:6d} {r["rms"]:6.2f}px {r["h"]:7.1f}|'
        s += f'{r["hl"]:6.1f} mm {r["ang"]:5.2f}° {r["dz"]:+7.2f} mm' if 'hl' in r else '   —  (no LiDAR plane)'
        if r['k'] in truth:
            s += f'  {math.dist(r["cam"], truth[r["k"]]["cam"]):6.2f} mm'
        print(s)
    med = lambda v: sorted(v)[len(v) // 2] if v else float('nan')
    lid = [r for r in found if 'hl' in r]
    if lid:
        print(f'     median: planes {med([r["ang"] for r in lid]):.2f}°, mat centre {med([abs(r["dz"]) for r in lid]):.2f} mm,'
              f' height mat-LiDAR {med([r["h"] - r["hl"] for r in lid]):+.2f} mm')
    world = [r['world'] for r in found if 'world' in r]
    if len(world) >= 2:
        c = [med([w[i] for w in world]) for i in range(3)]
        print(f'     mat centre in the app\'s world: moves up to {max(math.dist(w, c) for w in world):.2f} mm from its median')


def open_engine():
    """engine.html with its script's names reachable from outside (make_engine.py wraps them in a block)."""
    html = open(os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine', 'engine.html'), encoding='utf-8').read()
    a, z = '<script>\n{\n// Measuring code', '\n}\n</script>\n</body>'
    if html.count(a) != 1 or html.count(z) != 1:
        raise SystemExit('engine.html is wrapped differently now: update open_engine')
    return html.replace(a, a.replace('{\n', '')).replace(z, z.replace('}\n', ''))


SEEDED = '''(() => { let a = 20261220; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })();'''


def main(paths, mat=False, seed=False):
    from playwright.sync_api import sync_playwright
    port = serve()
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')            # optional: a Chrome/Chromium to use instead of Playwright's own
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        for path in paths:
            scan = find_scan(path)
            rel = os.path.relpath(scan, ROOT)
            if rel.startswith('..'):
                raise SystemExit(f'{scan} must be inside the repository (put it under scans/)')
            url = f'http://127.0.0.1:{port}/ios/HandMeasure/Engine/engine.html?scan=/' + rel.replace(os.sep, '/') + '/' + ('&mat' if mat else '')
            pg = b.new_page(viewport={'width': 430, 'height': 900})
            if seed:
                pg.add_init_script(SEEDED)
            errors = []
            pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
            pg.goto(url)
            t0, r = time.time(), [None, None]
            while time.time() - t0 < 400:
                r = pg.evaluate('() => [window.__result || null, window.__error || null]')
                if r[0] or r[1]:
                    break
                time.sleep(1)
            print('==', rel)
            man = json.load(open(os.path.join(scan, 'manifest.json'), encoding='utf-8'))
            if man.get('skipped'):                  # app builds from 2026-12-17: why looked-at frames were not saved
                print('   app skipped frames:', ', '.join(f'{k} {v}' for k, v in sorted(man['skipped'].items(), key=lambda x: -x[1])),
                      f'| saved {len(man["frames"])}')
            if mat:
                rows = pg.evaluate('() => window.__mat || null')
                if rows is None:
                    print('   mat: no result (the page stopped before the mat check)')
                else:
                    print_mat(rows, scan)
            if r[1] or not r[0]:
                print('   error:', r[1] or 'timed out', errors)
                continue
            s = r[0]['summary']
            vals = {k: round(v['median'], 1) for k, v in s.items() if isinstance(v, dict) and 'median' in v}
            print('  ', json.dumps(vals, ensure_ascii=False))
            if r[0].get('rounds'):                  # several placements: the values above are their mean
                print('   rounds:', ', '.join(f"#{x['round']} length {x['hand_length']} width {x['hand_width']}" for x in r[0]['rounds']))
            print('   crease:', s.get('_crease'), '| tracker-wrist length (not shown):',
                  s['_hl_vision'] and round(s['_hl_vision']['median'], 1) if s.get('_hl_vision') else '-')
            print('   crease length per frame:', [x.get('C') for x in r[0]['per']])
            print('   note:', pg.evaluate('() => document.getElementById("meta").textContent'))
            if errors:
                print('   page errors:', errors)
            pg.close()
        b.close()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')     # the page's note is Thai; Windows pipes default to cp1252
    args = [a for a in sys.argv[1:] if a not in ('--mat', '--seed')]
    if not args:
        raise SystemExit(__doc__)
    main(args, mat='--mat' in sys.argv[1:], seed='--seed' in sys.argv[1:])
