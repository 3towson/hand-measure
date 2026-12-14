"""Convert a Stray Scanner folder into the iPhone app's scan format (for testing engine.html)."""
import sys, os, csv, json, subprocess, shutil
import numpy as np
from PIL import Image
import mediapipe as mp
src, out, every, palm_up = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4] == 'up'
if os.path.exists(out): shutil.rmtree(out)
os.makedirs(out)
rows = list(csv.reader(open(os.path.join(src, 'odometry.csv'))))
od = {int(r[1]): [float(x) for x in r[2:13]] for r in rows[1:]}
tmp = os.path.join(out, '_tmp'); os.makedirs(tmp)
subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(src, 'rgb.mp4'), '-vf', f"select='not(mod(n\\,{every}))'", '-vsync', '0',
                '-q:v', '3', '-start_number', '0', os.path.join(tmp, 'f%04d.jpg')], check=True)
hands = mp.solutions.hands.Hands(static_image_mode=True, max_num_hands=1, model_complexity=1)
frames = []
for i, name in enumerate(sorted(os.listdir(tmp))):
    n = i * every
    if n not in od or not os.path.exists(os.path.join(src, 'depth', f'{n:06d}.png')): continue
    im = Image.open(os.path.join(tmp, name)).convert('RGB'); W, H = im.size
    r = hands.process(np.array(im))
    if not r.multi_hand_landmarks: continue
    lm = [[p.x * W, p.y * H] for p in r.multi_hand_landmarks[0].landmark]
    d = np.array(Image.open(os.path.join(src, 'depth', f'{n:06d}.png'))).astype(np.float32) / 1000.0
    c = np.array(Image.open(os.path.join(src, 'confidence', f'{n:06d}.png'))).astype(np.uint8)
    k = len(frames)
    shutil.copy(os.path.join(tmp, name), os.path.join(out, f'f{k:03d}.jpg'))
    d.tofile(os.path.join(out, f'd{k:03d}.bin')); c.tofile(os.path.join(out, f'c{k:03d}.bin'))
    x, y, z, qx, qy, qz, qw, fx, fy, cx, cy = od[n]
    look = [-(2 * (qx * qz + qy * qw)), -(2 * (qy * qz - qx * qw)), -(1 - 2 * (qx * qx + qy * qy))]
    frames.append({'jpg': f'f{k:03d}.jpg', 'depth': f'd{k:03d}.bin', 'conf': f'c{k:03d}.bin', 'K': [fx, fy, cx, cy], 'look': look, 'lm': lm, 't': n / 60})
shutil.rmtree(tmp)
dh, dw = d.shape
json.dump({'version': 1, 'palmUp': palm_up, 'image': {'w': W, 'h': H}, 'depth': {'w': dw, 'h': dh, 'unit': 'm'}, 'frames': frames}, open(os.path.join(out, 'manifest.json'), 'w'))
print('frames', len(frames), 'image', W, H, 'depth', dw, dh)
