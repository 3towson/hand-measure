"""Run the app's calculation page (ios/HandMeasure/Engine/engine.html) on scans saved by the app, in a headless browser.

Put each scan zip from the app (result page -> share button) into scans/ and unzip it there. scans/ is in .gitignore:
the scans hold photos of a real hand and this repository is public.

    pip install playwright
    python -m playwright install chromium
    python tools/test_engine.py scans/2026-12-15_02-44-10          # one or more scan folders (or zips' parent folders)

It prints the summary the app would show, the hand-length frames that used the wrist crease, and any page error.
"""
import functools, http.server, json, os, sys, threading, time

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


def main(paths):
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
            url = f'http://127.0.0.1:{port}/ios/HandMeasure/Engine/engine.html?scan=/' + rel.replace(os.sep, '/') + '/'
            pg = b.new_page(viewport={'width': 430, 'height': 900})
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
            if r[1] or not r[0]:
                print('   error:', r[1] or 'timed out', errors)
                continue
            s = r[0]['summary']
            vals = {k: round(v['median'], 1) for k, v in s.items() if isinstance(v, dict) and 'median' in v}
            print('  ', json.dumps(vals, ensure_ascii=False))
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
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    main(sys.argv[1:])
