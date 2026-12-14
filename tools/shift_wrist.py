"""Make copies of an app scan whose wrist landmark is moved toward the middle-finger knuckle,
the way the iPhone's hand tracker misplaces it in dim light. Files are symlinked (copied where links are not allowed); only manifest.json changes.

    python tools/shift_wrist.py scans/<scan>/<dated folder> scans/shifted 0.1 0.2 0.27
    python tools/test_engine.py scans/shifted/shift10 scans/shifted/shift20 scans/shifted/shift27

Hand length should stay about the same as on the original scan."""
import json, os, shutil, sys
src, dst_root = sys.argv[1], sys.argv[2]
for frac in map(float, sys.argv[3:]):
    dst = os.path.join(dst_root, 'shift%02d' % round(frac * 100))
    os.makedirs(dst, exist_ok=True)
    for f in os.listdir(src):
        if f != 'manifest.json' and not os.path.exists(os.path.join(dst, f)):
            try:
                os.symlink(os.path.abspath(os.path.join(src, f)), os.path.join(dst, f))
            except OSError:                       # Windows without symlink rights
                shutil.copy(os.path.join(src, f), os.path.join(dst, f))
    m = json.load(open(os.path.join(src, 'manifest.json')))
    for fr in m['frames']:
        w, k = fr['lm'][0], fr['lm'][9]
        fr['lm'][0] = [w[0] + (k[0] - w[0]) * frac, w[1] + (k[1] - w[1]) * frac]
    json.dump(m, open(os.path.join(dst, 'manifest.json'), 'w'))
    print(dst)
