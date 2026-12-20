"""Check the card path (web/card.js, measureFrame without depth) on real hand frames, before there is a webcam scan.

    python tools/test_card.py scans/<scan> [scans/<scan> ...] [--frames 4]

For a few frames of each palm-up LiDAR scan it draws an ID-1 card onto the palm where LiDAR puts the palm's surface
(white back, black stripe, rounded corners; tools/card_test.js), finds it again with findCard, and measures the frame
three ways against the LiDAR measurement of the same frame:
  exactT   card plane + the true camera K + the true palm thickness: only what losing the depth map costs
  cardT30  the palm thickness assumed (CARD_PALM_T), as the webcam page does
  guessK   and the focal length guessed from a 70° field of view, as a webcam without a usable card angle gets
It prints the card corner error (pixels) and, per way, hand length and hand width minus LiDAR's (mm).
A drawn card is cleaner than a real one and the hand lies flat on a table, so this is a best case for the geometry,
not a measure of real webcam accuracy. Needs playwright, as tools/test_engine.py does.
"""
import json, os, statistics as st, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, find_scan, serve  # noqa: E402


def main(paths, frames):
    from playwright.sync_api import sync_playwright
    port, rows = serve(), []
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg = b.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
        pg.goto(f'http://127.0.0.1:{port}/tools/card_test.html')
        pg.wait_for_function('() => typeof window.testScan === "function"')
        for path in paths:
            scan = find_scan(path)
            rel = os.path.relpath(scan, ROOT).replace(os.sep, '/')
            t0 = time.time()
            got = pg.evaluate('([b, n]) => window.testScan(b, n)', [f'/{rel}/', frames])
            for r in got:
                r['scan'] = os.path.basename(scan)
            rows += got
            ok = [r for r in got if r.get('cardT30') and r['cardT30'].get('L')]
            line = f'{os.path.basename(scan)}: {len(got)} frames, card found {sum(1 for r in got if r.get("card", 1) is not None)}'
            if ok:
                line += f', length {st.mean(r["cardT30"]["L"] - r["lidar"]["L"] for r in ok):+.2f} mm (card, T30)'
            print(line + f'  [{time.time() - t0:.0f} s]')
        if errors:
            print('page errors:', errors)
        b.close()
    print()
    found = [r for r in rows if r.get('cornerErr') is not None]
    print(f'frames {len(rows)}, card found in {len(found)}')
    if found:
        ce = [r['cornerErr'] for r in found]
        print(f'worst corner error per frame (px): median {st.median(ce):.2f}, max {max(ce):.2f}')
        up = [r['upDeg'] for r in found]
        ac = [r['acrossDeg'] for r in found if r.get('acrossDeg') is not None]
        print(f'card vs hand axis (page refuses over 30°): upright max {max(up):.1f}°; lying across: found in '
              f'{len(ac)}/{len(found)}' + (f', min {min(ac):.1f}°' if ac else ''))
    for way in ('exactT', 'cardT30', 'guessK'):
        for key, name in (('L', 'hand length'), ('W', 'hand width')):
            d = [r[way][key] - r['lidar'][key] for r in found if r.get(way) and r[way].get(key) and r['lidar'].get(key)]
            if len(d) >= 2:
                print(f'{way:8s} {name:12s} n={len(d):3d}  mean {st.mean(d):+.2f}  sd {st.stdev(d):.2f}  max|d| {max(map(abs, d)):.2f} mm')
        rej = [r[way]['reject'] for r in found if r.get(way) and r[way].get('reject')]
        if rej:
            print(f'{way:8s} rejected: {rej}')
    de = [r['cardT30']['dErr'] for r in found if r.get('cardT30') and 'dErr' in r['cardT30']]
    an = [r['cardT30']['ang'] for r in found if r.get('cardT30') and 'ang' in r['cardT30']]
    if de:
        print(f'card plane vs LiDAR palm surface: distance {st.mean(de):+.2f} mm (max |{max(map(abs, de)):.2f}|), angle median {st.median(an):.2f}°')
    hp = [r['hp'] for r in rows]
    if hp:
        print(f'LiDAR palm thickness on these frames: {min(hp):.1f}-{max(hp):.1f} mm (the page assumes 30)')
    json.dump(rows, open(os.path.join(ROOT, 'scans', 'card_test_rows.json'), 'w'), indent=1)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    a = sys.argv[1:]
    n = 4
    if '--frames' in a:
        i = a.index('--frames'); n = int(a[i + 1]); del a[i:i + 2]
    if not a:
        raise SystemExit(__doc__)
    main(a, n)
