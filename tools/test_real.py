"""Check the real sizes typed into the app's results table: filled in per person, sent back on every change, slips refused.

    python tools/test_real.py

Headless and offline, needs no scan: engine.html with a stand-in for the app (the message handler and real.json), and a
made-up result in the table. What the app does with the messages is in ios/HandMeasure/People.swift, not checked here.
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, serve  # noqa: E402

APP = '''window.sent = []; window.webkit = {messageHandlers: {hm: {postMessage: m => window.sent.push(m)}}};'''
BOX = '''([k, v]) => { const b = document.querySelectorAll('#tb tr[data-v]')[METRICS.findIndex(m => m[0] === k)].querySelector('input'); b.value = v; b.dispatchEvent(new Event('input', {bubbles: true})); }'''
STATE = '''() => { const r = [...document.querySelectorAll('#tb tr[data-v]')], at = k => r[METRICS.findIndex(m => m[0] === k)], q = k => ({box: at(k).querySelector('input').value, off: at(k).querySelector('input').disabled, diff: at(k).querySelector('.diff').textContent});
  return {len: q('hand_length'), wid: q('hand_width'), idx: q('index_width'), note: document.getElementById('realnote')?.textContent, last: window.sent.at(-1) || null, n: window.sent.length}; }'''


def main():
    from playwright.sync_api import sync_playwright
    port, fails, people = serve(), [], {'name': 'P01', 'real': {'hand_length': 184}}

    def check(what, ok, got=''):
        print(('ok    ' if ok else 'WRONG ') + what + ('' if ok else f'   {got}'))
        fails.extend([] if ok else [what])
    # make_engine.py wraps the page's script in a block, so its names cannot be reached from outside: taken off here
    html = open(os.path.join(ROOT, 'ios', 'HandMeasure', 'Engine', 'engine.html'), encoding='utf-8').read()
    a, z = '<script>\n{\n// Measuring code', '\n}\n</script>\n</body>'
    if html.count(a) != 1 or html.count(z) != 1:
        raise SystemExit('engine.html is wrapped differently now: update this test')
    html = html.replace(a, a.replace('{\n', '')).replace(z, z.replace('}\n', ''))
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg, errors = b.new_page(viewport={'width': 390, 'height': 844}), []
        pg.on('pageerror', lambda e: errors.append(str(e)[:200]))
        pg.add_init_script(APP)
        pg.route('**/real.json', lambda r: r.fulfill(body=json.dumps(people), content_type='application/json'))
        pg.route('**/engine.html', lambda r: r.fulfill(body=html, content_type='text/html; charset=utf-8'))
        pg.goto(f'http://127.0.0.1:{port}/ios/HandMeasure/Engine/engine.html')
        pg.evaluate("() => { $('out').style.display = 'block'; const s = manualHand({hand_length: '185', hand_width: '85'}).summary; s.index_width = {median: 19, p25: 19, p75: 19, n: 12}; renderTable(s); }")
        pg.evaluate('() => window.loadReal()')
        s = pg.evaluate(STATE)
        check('the size known for this person is filled in, with its error', s['len']['box'] == '184' and s['len']['diff'].startswith('+1.0'), s)
        check('filling in sends nothing back', s['n'] == 0, s)
        check('the note names the person', 'P01' in (s['note'] or ''), s)
        pg.evaluate(BOX, ['hand_width', '86.5'])
        s = pg.evaluate(STATE)
        check('a new size is sent together with the known ones', s['last'] == {'type': 'real', 'values': {'hand_length': 184, 'hand_width': 86.5}}, s)
        check('its error is shown', s['wid']['diff'].replace('−', '-').startswith('-1.5'), s)
        pg.evaluate(BOX, ['hand_length', '18.4'])
        s = pg.evaluate(STATE)
        check('centimetres are not kept, and the page says so', 'hand_length' not in s['last']['values'] and s['last']['values'].get('hand_width') == 86.5 and '18.4' in s['note'], s)
        pg.evaluate(BOX, ['hand_length', '184'])
        pg.evaluate(BOX, ['index_width', '20'])
        s = pg.evaluate(STATE)
        check('a finger is kept too', s['last']['values'] == {'hand_length': 184, 'hand_width': 86.5, 'index_width': 20}, s)
        pg.evaluate(BOX, ['index_width', ''])
        check('an emptied box is forgotten', 'index_width' not in pg.evaluate(STATE)['last']['values'])
        people = {'name': 'P02', 'real': {}}                         # the scan was given another name
        before = pg.evaluate(STATE)['n']
        pg.evaluate('() => window.loadReal()')
        s = pg.evaluate(STATE)
        check('another person: empty boxes, nothing sent', s['len']['box'] == '' and s['wid']['box'] == '' and s['len']['diff'] == '' and s['n'] == before, s)
        people = {'name': '', 'real': {}}
        pg.evaluate('() => window.loadReal()')
        s = pg.evaluate(STATE)
        check('no name: boxes locked, and the page says what to do', s['len']['off'] and 'ชื่อ' in s['note'], s)
        check('no page errors', not errors, errors)
        b.close()
    print('all passed' if not fails else f'{len(fails)} failed')
    return bool(fails)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
