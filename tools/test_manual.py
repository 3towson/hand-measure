"""Check the "type the values in" path (backlog E1-04) on the web page (index.html), in a headless browser.

    python tools/test_manual.py

It calls manualHand (web/measure.js) on good and bad values, checks that the same values give the same result twice,
then fills the form on the page and checks what lands in window.__result. MediaPipe's CDN is blocked: the form does
not need it, and the test then runs offline. Needs playwright, as tools/test_engine.py does. Exit code 1 on a failure.
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import serve  # noqa: E402

# (hand_length, hand_width, which boxes must be refused; empty = accepted)
CASES = [
    ('185', '85', set()),
    (185.04, 84.96, set()),          # numbers as well as text; rounded to 0.1 mm
    ('185,5', '85,5', set()),        # decimal comma
    (' 120 ', '50', set()),          # lowest limits, spaces around
    ('250', '130', set()),           # highest limits
    ('', '85', {'hand_length'}),
    (None, None, {'hand_length', 'hand_width'}),
    ('-185', '85', {'hand_length'}),
    ('0', '0', {'hand_length', 'hand_width'}),
    ('250.1', '85', {'hand_length'}),
    ('300', '85', {'hand_length'}),
    ('119.9', '85', {'hand_length'}),
    ('185', '131', {'hand_width'}),
    ('185', '49', {'hand_width'}),
    ('18.5', '8.5', {'hand_length', 'hand_width'}),   # centimetres
    ('abc', '85', {'hand_length'}),
    ('18o', '85', {'hand_length'}),
    ('Infinity', '85', {'hand_length'}),
    ('NaN', '85', {'hand_length'}),
    ('125', '125', {'hand_width'}),  # both within limits, but a width as long as the hand: swapped or mistyped
    ('240', '60', {'hand_width'}),
]


def main():
    from playwright.sync_api import sync_playwright
    port, fails = serve(), []
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg = b.new_page(viewport={'width': 430, 'height': 900})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
        pg.route('**/cdn.jsdelivr.net/**', lambda r: r.abort())
        pg.goto(f'http://127.0.0.1:{port}/index.html')
        pg.wait_for_function('() => typeof manualHand === "function"')

        for L, W, bad in CASES:
            r = pg.evaluate('([L, W]) => manualHand({hand_length: L, hand_width: W})', [L, W])
            got = set((r.get('errors') or {}).keys())
            ok = got == bad and (bad or r['summary']['hand_length']['median'] > 0)
            again = pg.evaluate('([L, W]) => manualHand({hand_length: L, hand_width: W})', [L, W])
            same = json.dumps(r, sort_keys=True) == json.dumps(again, sort_keys=True)
            shown = r['errors'] if bad else {k: r['summary'][k]['median'] for k in ('hand_length', 'hand_width')}
            print(f'{"ok  " if ok and same else "FAIL"} {L!r:>9} {W!r:>9} -> {shown}')
            if not (ok and same):
                fails.append((L, W))

        keys = pg.evaluate('() => METRICS.map(m => m[0])')
        s = pg.evaluate('() => manualHand({hand_length: "185", hand_width: "85"}).summary')
        if sorted(s) != sorted(keys) or any(s[k] is not None for k in keys if k not in ('hand_length', 'hand_width')):
            fails.append('summary keys')
            print('FAIL summary must hold every METRICS key, null except hand length and width')

        # the form: a bad value is refused and leaves no result; good values put the result where a scan's goes
        pg.fill('#mLen', '18.5')
        pg.fill('#mWid', '85')
        pg.click('#manualForm button')
        form_bad = pg.evaluate('() => [window.__result || null, mLenErr.textContent, mWid.getAttribute("aria-invalid"),'
                               ' document.activeElement.id]')
        print('form, 18.5 / 85:', form_bad[1:], form_bad[0])
        if form_bad[0] or not form_bad[1] or form_bad[2] or form_bad[3] != 'mLen':
            fails.append('form refuses')
        pg.fill('#mLen', '185')
        cleared = pg.evaluate('() => mLenErr.textContent')
        pg.click('#manualForm button')
        res = pg.evaluate('() => window.__result')
        out = pg.evaluate('() => manualOut.textContent')
        print('form, 185 / 85:', out)
        if cleared or not res or res['source'] != 'manual' or res['summary']['hand_length']['median'] != 185 \
                or res['summary']['hand_width']['median'] != 85:
            fails.append('form accepts')
        # editing a box after a good result drops that result; a bad value submitted then leaves none either
        pg.fill('#mLen', '18.5')
        edited = pg.evaluate('() => window.__result || null')
        pg.click('#manualForm button')
        stale = pg.evaluate('() => window.__result || null')
        print('form, 185 / 85 then 18.5 / 85:', edited, stale)
        if edited or stale:
            fails.append('old result dropped')
        # a scan's result is not dropped by editing the form
        pg.evaluate('() => { window.__result = {source: "scan"}; }')
        pg.fill('#mLen', '190')
        pg.fill('#mWid', '1')
        pg.click('#manualForm button')
        kept = pg.evaluate('() => window.__result && window.__result.source')
        print('form, scan result then 190 / 1:', kept)
        if kept != 'scan':
            fails.append('scan result kept')
        if errors:
            fails.append('page errors')
            print('page errors:', errors)
        b.close()
    print('all passed' if not fails else f'{len(fails)} failed: {fails}')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')     # the messages are Thai; Windows pipes default to cp1252
    main()
