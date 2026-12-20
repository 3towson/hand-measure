// Test harness for tools/test_card.py (not part of any page): real hand frames from LiDAR scans, with a card drawn
// onto the palm where LiDAR puts the palm's surface, measured through the card path (web/card.js, measureFrame
// without depth) and compared with the LiDAR measurement of the same frame.
const DEG = Math.PI / 180;
async function loadFrame(base, man, fr) {
  const W = man.image.w, H = man.image.h, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', {willReadFrequently: true}), bmp = await createImageBitmap(await (await fetch(base + fr.jpg)).blob());
  g.drawImage(bmp, 0, 0, W, H);
  const dm = new Float32Array(await (await fetch(base + fr.depth)).arrayBuffer()), data = new Float32Array(dm.length);
  for (let i = 0; i < dm.length; i++) data[i] = dm[i] * 1000;
  const conf = fr.conf ? {w: man.depth.w, h: man.depth.h, data: new Uint8Array(await (await fetch(base + fr.conf)).arrayBuffer())} : null;
  return {W, H, img: g.getImageData(0, 0, W, H).data, depth: {w: man.depth.w, h: man.depth.h, data}, conf};
}
// Draw an ID-1 card (white back, black magnetic stripe, grey signature panel, rounded corners) lying on the plane
// at height hp above the table plane pl, upright on the palm as the webcam page asks: long side along the hand,
// centred on the wrist point -> middle knuckle line, its near edge 20 mm past the wrist point; with across, lying
// across the palm instead, centred 65 mm past the wrist point (the wrong way the page must refuse). 3x3 samples per
// pixel, then a light blur like a camera's. Returns the new image and the true (sharp) corners in pixels.
function drawCard(img, W, H, K, pl, hp, lm, across) {
  const out = new Uint8ClampedArray(img), W0 = to3d(lm[0], hp, K, pl);
  const A = sub(to3d(lm[9], hp, K, pl), W0), a0 = sub(A, pl.n.map(x => x * dot(pl.n, A)));
  const h = a0.map(x => x / norm(a0)), v0 = cross(pl.n, h), hv = v0.map(x => x / norm(v0)), r = 3.18;
  const u = across ? hv : h, v = across ? h : hv;                        // u: the card's long side, v: its short side
  const P = W0.map((x, i) => x + h[i] * (across ? 65 : 20 + CARD.w / 2));
  const at = (X, Y) => [0, 1, 2].map(i => P[i] + u[i] * (X - CARD.w / 2) + v[i] * (Y - CARD.h / 2));
  const proj = Q => [K[0] * Q[0] / Q[2] + K[2], K[1] * Q[1] / Q[2] + K[3]];
  const corners = [[0, 0], [CARD.w, 0], [CARD.w, CARD.h], [0, CARD.h]].map(([X, Y]) => proj(at(X, Y)));
  const x0 = Math.max(1, Math.floor(Math.min(...corners.map(p => p[0]))) - 3), x1 = Math.min(W - 2, Math.ceil(Math.max(...corners.map(p => p[0]))) + 3);
  const y0 = Math.max(1, Math.floor(Math.min(...corners.map(p => p[1]))) - 3), y1 = Math.min(H - 2, Math.ceil(Math.max(...corners.map(p => p[1]))) + 3);
  const colour = (X, Y) => {
    if (X < 0 || Y < 0 || X > CARD.w || Y > CARD.h) return null;
    const cx = X < r ? r : X > CARD.w - r ? CARD.w - r : X, cy = Y < r ? r : Y > CARD.h - r ? CARD.h - r : Y;
    if ((X - cx) ** 2 + (Y - cy) ** 2 > r * r) return null;
    if (Y >= 5.5 && Y <= 16) return [30, 30, 34];
    if (Y >= 22 && Y <= 31 && X >= 6 && X <= 58) return [200, 200, 195];
    return [225, 225, 220];
  };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let n = 0; const acc = [0, 0, 0];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const Q = to3d([x + (j + 0.5) / 3 - 0.5, y + (i + 0.5) / 3 - 0.5], hp, K, pl), d = sub(Q, P);
      const c = colour(dot(d, u) + CARD.w / 2, dot(d, v) + CARD.h / 2);
      if (c) { n++; acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; }
    }
    if (!n) continue;
    const o = (y * W + x) * 4, al = n / 9;
    for (let k = 0; k < 3; k++) out[o + k] = (acc[k] / n) * al + img[o + k] * (1 - al);
  }
  const src = new Uint8ClampedArray(out);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (let k = 0; k < 3; k++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy) * W + x + dx) * 4 + k] * (dx ? 1 : 2) * (dy ? 1 : 2);
    out[(y * W + x) * 4 + k] = s / 16;
  }
  return {img: out, corners};
}
const pick = m => ({L: m._hl_crease || null, W: m.hand_width || null});
window.testScan = async (base, maxFrames) => {
  const man = await (await fetch(base + 'manifest.json')).json(), up = man.palmUp !== false, rows = [];
  if (!up) return rows;
  const frames = man.frames.filter(f => f.depth), step = Math.max(1, frames.length / maxFrames);
  for (let k = 0; k < frames.length && rows.length < maxFrames; k = Math.round(k + step)) {
    const fr = frames[k], f = await loadFrame(base, man, fr), K = fr.K, lm = fr.lm;
    const r0 = measureFrame(f.img, f.W, f.H, f.depth, f.conf, K, lm, up);
    if (r0.reject || !r0.m._hl_crease || r0.m.palm_thickness == null) continue;
    const hp = r0.m.palm_thickness, pl = r0.plane, d = drawCard(f.img, f.W, f.H, K, pl, hp, lm);
    const row = {k, hp: +hp.toFixed(1), lidar: pick(r0.m)};
    const card = findCard(d.img, f.W, f.H, lm);
    if (!card) { row.card = null; rows.push(row); continue; }
    row.cornerErr = +Math.max(...card.corners.map(p => Math.min(...d.corners.map(q => len2(v2(p, q)))))).toFixed(2);
    // the page's upright check: the upright card must pass it, the same card lying across the palm must not
    row.upDeg = +cardAxisDeg(card.corners, lm).toFixed(1);
    const across = findCard(drawCard(f.img, f.W, f.H, K, pl, hp, lm, true).img, f.W, f.H, lm);
    row.acrossDeg = across ? +cardAxisDeg(across.corners, lm).toFixed(1) : null;
    const run = (Kx, T) => {
      const cp = cardPose(card.corners, Kx);
      if (!cp) return null;
      const r = measureFrame(d.img, f.W, f.H, null, null, Kx, lm, up, {plane: {n: cp.n, d: cp.d + T}, exclude: card.corners});
      return r.reject ? {reject: r.reject} : {...pick(r.m), dErr: +(cp.d - (pl.d - hp)).toFixed(1), ang: +(Math.acos(Math.min(1, dot(cp.n, pl.n))) / DEG).toFixed(2)};
    };
    const f70 = f.W / 2 / Math.tan(35 * DEG);
    row.exactT = run(K, hp);                   // card + true K + the true palm thickness: what losing depth costs
    row.cardT30 = run(K, CARD_PALM_T);         // as the page will run it, but with the true K
    row.guessK = run([f70, f70, (f.W - 1) / 2, (f.H - 1) / 2], CARD_PALM_T);   // and with a webcam's guessed focal length
    rows.push(row);
  }
  return rows;
};
