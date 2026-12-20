"""Run the webcam page (webcam.html) end to end in a headless Chrome whose camera is a fake one playing frames of a
LiDAR scan with a card drawn on the palm (tools/card_test.js), and compare its result with LiDAR on the same frames.

    pip install playwright numpy pillow
    python tools/test_webcam.py scans/<scan> [--frames 8]

The fake video goes to scans/_fake_webcam.y4m (git-ignored with scans/). MediaPipe is loaded from its CDN, so this
needs the internet. The page guesses the focal length from a 70° field of view, as it does with a real webcam; an
iPhone's camera is about 67°, so the result also shows what a wrong guess costs.
"""
import base64, io, json, os, statistics as st, sys, time

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_engine import ROOT, find_scan, serve  # noqa: E402

FRAMES_JS = '''async ([base, n]) => {
  const man = await (await fetch(base + 'manifest.json')).json(), frames = man.frames.filter(f => f.depth), out = [];
  for (let k = 0; k < frames.length && out.length < n; k += Math.max(1, Math.floor(frames.length / n))) {
    const fr = frames[k], f = await loadFrame(base, man, fr), r0 = measureFrame(f.img, f.W, f.H, f.depth, f.conf, fr.K, fr.lm, true);
    if (r0.reject || !r0.m._hl_crease || r0.m.palm_thickness == null) continue;
    const d = drawCard(f.img, f.W, f.H, fr.K, r0.plane, r0.m.palm_thickness, fr.lm);
    const cv = document.createElement('canvas'); cv.width = f.W; cv.height = f.H;
    cv.getContext('2d').putImageData(new ImageData(d.img, f.W, f.H), 0, 0);
    const ys = fr.lm.map(p => p[1]);   // the fake webcam is 16:9: keep frames whose hand fits the middle 1080 rows
    if (Math.min(...ys) < (f.H - 1080) / 2 + 40 || Math.max(...ys) > (f.H + 1080) / 2 - 40) continue;
    out.push({png: cv.toDataURL('image/png'), L: r0.m._hl_crease, W: r0.m.hand_width});
  }
  return out;
}'''


def to_y4m(pngs, path):
    imgs = [Image.open(io.BytesIO(base64.b64decode(p.split(',')[1]))).convert('RGB') for p in pngs]
    w, h = imgs[0].size
    if h * 16 > w * 9:                  # a webcam's 16:9, cut from the middle so the optical centre stays central
        top = (h - w * 9 // 16) // 2
        imgs = [im.crop((0, top, w, top + w * 9 // 16)) for im in imgs]
        h = w * 9 // 16
    with open(path, 'wb') as f:
        f.write(f'YUV4MPEG2 W{w} H{h} F1:1 Ip A1:1 C420jpeg\n'.encode())
        for im in imgs:
            a = np.asarray(im).astype(np.float32)
            y = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
            u = (a[..., 2] - y) * 0.564 + 128
            v = (a[..., 0] - y) * 0.713 + 128
            sub = lambda c: c.reshape(h // 2, 2, w // 2, 2).mean(axis=(1, 3))
            f.write(b'FRAME\n')
            for plane in (y, sub(u), sub(v)):
                f.write(np.clip(plane + 0.5, 0, 255).astype(np.uint8).tobytes())
    return w, h


def main(path, n):
    from playwright.sync_api import sync_playwright
    scan = find_scan(path)
    rel = os.path.relpath(scan, ROOT).replace(os.sep, '/')
    port, y4m = serve(), os.path.join(ROOT, 'scans', '_fake_webcam.y4m')
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.goto(f'http://127.0.0.1:{port}/tools/card_test.html')
        pg.wait_for_function('() => typeof window.testScan === "function"')
        frames = pg.evaluate(FRAMES_JS, [f'/{rel}/', n])
        b.close()
        if not frames:
            raise SystemExit('no usable palm-up frames in ' + rel)
        w, h = to_y4m([f['png'] for f in frames], y4m)
        print(f'{len(frames)} frames {w}x{h} -> {os.path.relpath(y4m, ROOT)}; LiDAR on them: length {st.median(f["L"] for f in frames):.1f}, width {st.median(f["W"] for f in frames):.1f} mm')
        b = p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={y4m}'])
        pg = b.new_page(viewport={'width': 1100, 'height': 1200})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
        pg.goto(f'http://127.0.0.1:{port}/webcam.html?mind=200&shots=5')   # scans are from ~30 cm, nearer than a webcam; headless tracking is slow
        pg.click('#camBtn')
        pg.wait_for_function('() => !document.getElementById("shotBtn").disabled', timeout=120000)
        print('camera:', pg.evaluate('() => document.getElementById("status").textContent'))
        pg.click('#shotBtn')
        t0, last = time.time(), ''
        while time.time() - t0 < 900:
            r = pg.evaluate('() => [window.__result || null, window.__error || null, document.getElementById("status").textContent, document.getElementById("hint").textContent]')
            if r[0] or r[1]:
                break
            if r[2] + r[3] != last:
                last = r[2] + r[3]
                print(f'  {time.time() - t0:5.0f}s  {r[2]} | {r[3]}')
            time.sleep(1)
        if r[1]:
            print('error:', r[1])
        if r[0]:
            s = r[0]['summary']
            v = lambda k: s[k]['median'] if s.get(k) else None
            print('meta:', pg.evaluate('() => document.getElementById("meta").textContent'))
            print(f'webcam page: length {v("hand_length")}, width {v("hand_width")} mm; source {r[0]["source"]}, focal {r[0].get("focal")}')
            for k, ref in (('hand_length', st.median(f['L'] for f in frames)), ('hand_width', st.median(f['W'] for f in frames))):
                if v(k):
                    print(f'  {k}: {v(k) - ref:+.2f} mm against LiDAR')
        if errors:
            print('page errors:', errors)
        b.close()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    a = sys.argv[1:]
    n = 8
    if '--frames' in a:
        i = a.index('--frames'); n = int(a[i + 1]); del a[i:i + 2]
    if len(a) != 1:
        raise SystemExit(__doc__)
    main(a[0], n)
