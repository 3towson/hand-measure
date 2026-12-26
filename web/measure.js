// Measuring code shared by every platform: the web page (index.html, with web/stray.js) and the app's calculation page
// (ios/HandMeasure/Engine/engine.html, built by tools/make_engine.py with web/engine_main.js). It measures one frame
// from a colour image, LiDAR depth and the 21 tracked hand points (measureFrame), sums frames up (summarize) and fills
// the results table. It needs the result section of index.html (<section id="out">) and the #status / #prog elements.
// The version the owner sees in the app and next to every result, and the only place it is set (tools/make_engine.py
// copies it into the app). The first number goes up when measured values change, the second when only the rest of the
// app does. Every app file handed out gets a new one and a row in docs/VERSIONS-TH.md, with its errors on real scans.
const VERSION = '20.1';
const $ = id => document.getElementById(id);
const statusEl = $('status'), progEl = $('prog');
const say = (t, p) => { statusEl.textContent = t; if (p != null) progEl.style.width = Math.round(p * 100) + '%'; };
const FINGERS = {thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], little: [17, 18, 19, 20]};
const TH = {thumb: 'นิ้วโป้ง', index: 'นิ้วชี้', middle: 'นิ้วกลาง', ring: 'นิ้วนาง', little: 'นิ้วก้อย'};
const SHORT = {thumb: 'T', index: 'I', middle: 'M', ring: 'R', little: 'L'};

// ------------------------------------------------------------------ small maths
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(...a), dist3 = (a, b) => norm(sub(a, b));
const v2 = (a, b) => [b[0] - a[0], b[1] - a[1]], len2 = a => Math.hypot(a[0], a[1]);
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const unit2 = a => { const l = len2(a) || 1; return [a[0] / l, a[1] / l]; };
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return NaN; const i = (s.length - 1) * q / 100, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
function smallestEig(C) {                                     // Jacobi on a symmetric 3x3
  const A = C.map(r => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 30; it++) {
    let p = 0, q = 1;
    if (Math.abs(A[0][2]) > Math.abs(A[p][q])) { p = 0; q = 2; }
    if (Math.abs(A[1][2]) > Math.abs(A[p][q])) { p = 1; q = 2; }
    if (Math.abs(A[p][q]) < 1e-12) break;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
  }
  let m = 0; for (let i = 1; i < 3; i++) if (A[i][i] < A[m][m]) m = i;
  return [V[0][m], V[1][m], V[2][m]];
}
function rgb2lab(r, g, b) {
  const f = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const R = f(r), G = f(g), B = f(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089;
  const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))];
}
const ramanujan = (a, b) => { const h = (a - b) ** 2 / (a + b) ** 2; return Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h))); };

// ------------------------------------------------------------------ geometry
function scaledK(k, W) { const s = Math.abs(2 * k[2] - W) < 0.1 * W ? 1 : W / (2 * k[2]); return k.map(v => v * s); }
function ray(u, v, K) { return [(u - K[2]) / K[0], (v - K[3]) / K[1], 1]; }
function to3d(pt, h, K, pl) { const r = ray(pt[0], pt[1], K), t = (h - pl.d) / dot(pl.n, r); return [r[0] * t, r[1] * t, r[2] * t]; }
function obliqueCos(q, axis, h, K, pl) {
  const c = to3d(q, h, K, pl), a = sub(to3d([q[0] + axis[0], q[1] + axis[1]], h, K, pl), c), al = norm(a) || 1;
  const a3 = a.map(x => x / al), cl = norm(c), r = c.map(x => x / cl), rp = sub(r, a3.map(x => x * dot(r, a3)));
  return Math.abs(dot(rp, pl.n)) / (norm(rp) || 1);
}
function fitPlane(pts) {
  if (pts.length < 50) return null;
  let best = null, bestN = -1;
  for (let it = 0; it < 300; it++) {
    const a = pts[(Math.random() * pts.length) | 0], b = pts[(Math.random() * pts.length) | 0], c = pts[(Math.random() * pts.length) | 0];
    const n = cross(sub(b, a), sub(c, a)), nl = norm(n);
    if (nl < 1e-6) continue;
    const nn = n.map(x => x / nl), d = -dot(nn, a);
    let cnt = 0;
    for (const p of pts) if (Math.abs(dot(nn, p) + d) < 4) cnt++;
    if (cnt > bestN) { bestN = cnt; best = {nn, d}; }
  }
  const inl = pts.filter(p => Math.abs(dot(best.nn, p) + best.d) < 4);
  const m = [0, 1, 2].map(i => inl.reduce((s, p) => s + p[i], 0) / inl.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of inl) { const q = sub(p, m); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += q[i] * q[j]; }
  let n = smallestEig(C), d = -dot(n, m);
  if (d < 0) { n = n.map(x => -x); d = -d; }
  return {n, d, ratio: bestN / pts.length};
}
function bendDeg(lm) {
  let worst = 0;
  for (const f of ['index', 'middle', 'ring', 'little']) {
    const id = FINGERS[f], a = v2(lm[id[0]], lm[id[1]]), b = v2(lm[id[1]], lm[id[3]]);
    const c = (a[0] * b[0] + a[1] * b[1]) / ((len2(a) * len2(b)) || 1);
    worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI);
  }
  return worst;
}
// Angle between the index and the little finger, knuckle to tip, in the image (degrees): how far the fingers are spread.
function spreadDeg(lm) {
  const a = v2(lm[5], lm[8]), b = v2(lm[17], lm[20]);
  return Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])) * 180 / Math.PI;
}
// Spreading the fingers widens the hand at the knuckles (the muscles between the knuckles bulge, the bases of the index
// and little finger swing out). On the owner's 29 palm-up scans hand width rose 0.10 mm per degree of spread, the same
// frame by frame (0.094) as scan by scan (0.102): fingers spread 50-57° gave about 3-4 mm more than 25-30°. So hand
// width is brought to a spread of SPREAD_REF (fingers relaxed, a little apart), which cut the scan-to-scan spread of
// hand width from 1.34 to 0.81 mm (sd). Only measured on palm-up scans and one hand. Two scans with the fingers closed
// (2026-12-23) follow it too: with 0.115 per degree from 0 to 60°, 41 scans of that hand agree within 0.5 mm (sd).
const SPREAD_REF = 25, SPREAD_K = 0.115;

// ------------------------------------------------------------------ hand or table, by colour
// A sample of Lab colours as up to k groups (k-means, started evenly along the lightness), each with its middle m and
// spread v; groups with under 3% of the samples are left out. One group for the hand and one for the table was not
// enough: on wood, cloth or a table close to skin the red fingers or the bright ball of the thumb went to the table
// (2026-12-22).
function colourGroups(px, k) {
  const byL = [...px].sort((a, b) => a[0] - b[0]);
  let mid = Array.from({length: k}, (_, i) => byL[Math.floor((i + 0.5) * px.length / k)]), groups = [];
  for (let it = 0; it < 12; it++) {
    groups = mid.map(() => []);
    for (const c of px) { let best = 0, bd = Infinity; mid.forEach((q, i) => { const d = (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2; if (d < bd) { bd = d; best = i; } }); groups[best].push(c); }
    mid = mid.map((q, i) => groups[i].length ? [0, 1, 2].map(j => groups[i].reduce((t, c) => t + c[j], 0) / groups[i].length) : q);
  }
  return groups.filter(g => g.length >= 0.03 * px.length).map(g => {
    const m = [0, 1, 2].map(i => median(g.map(c => c[i]))), v = [0, 1, 2].map(i => Math.max(9, median(g.map(c => (c[i] - m[i]) ** 2)) * 2.2));
    return {share: g.length / px.length, m, v, size: Math.log(v[0] * v[1] * v[2]), len: (m[0] + 16) ** 2 / v[0] + m[1] ** 2 / v[1] + m[2] ** 2 / v[2]};
  });
}
// How far (Lab) the skin's main colour lies from the nearest colour that makes up a good part of the table. The edges of the hand
// cannot be trusted under NEAR_SKIN: on a table 1-8 away (2026-12-25) the fingers' outline jumped by 2-10 mm from frame to frame and
// hand width came out 1-1.6 mm too large; the ten other surfaces scanned, 15-60 away, worked.
const NEAR_SKIN = 11;
const colourGap = (skins, tables) => { const s = skins.reduce((a, b) => b.share > a.share ? b : a).m; return Math.min(...tables.filter(g => g.share >= 0.15).map(g => norm(sub(g.m, s)))); };
const NEAR_SKIN_TIP = 'ปูกระดาษขาวหรือแผ่นสีเข้มรองมือ แล้วลองใหม่';
// How badly colour c fits the groups (lower is better). With `shade`, a group's own colour in shadow fits too: less light
// moves a colour along the straight line to black, which in Lab is (-16, 0, 0), so c is compared with the nearest point
// of that line, down to `shade` of the way (0.45 is about a tenth of the light), for a small price. Without this the shadow
// beside the hand on a light table was taken for skin: hand width 6 mm too wide on average (2026-12-22, painted tables).
// Light coming back from the hand makes a real shadow yellower (b 5 -> 14 on rough plaster) but hardly redder (a 1 -> 4,
// shaded skin has 18), so only b may drift; letting a drift too cut the shaded side off the fingers.
function colourFit(c, groups, shade) {
  const L = c[0] + 16, a = c[1], b = c[2];                     // plain numbers: this runs for every pixel of the picture
  let best = Infinity;
  for (let k = 0; k < groups.length; k++) {
    const q = groups[k], m = q.m, v = q.v, mL = m[0] + 16;
    let g = 1;
    if (shade) { g = (L * mL / v[0] + a * m[1] / v[1] + b * m[2] / v[2]) / q.len; g = g > 1 ? 1 : g < shade ? shade : g; }
    const dL = L - g * mL, da = a - g * m[1], db = b - g * m[2];
    const vb = v[2] + 225 * (1 - g) * (1 - g);                 // the deeper the shadow, the yellower it may be
    const d = dL * dL / v[0] + da * da / v[1] + db * db / vb + q.size + (g < 1 ? Math.log(vb / v[2]) : 0) + 2 * Math.min(1, (1 - g) / 0.1);
    if (d < best) best = d;
  }
  return best;
}

// ------------------------------------------------------------------ per frame measurement
const FH = {index: 8, middle: 8, ring: 7.5, little: 6.5, thumb: 9};   // height of each finger's centre line above the table (mm)
// The shape of a finger (alongFinger, fingerShape): a width every SHAPE_STEP mm from the tip, and where the creases of
// the end joint and the middle joint are looked for, as shares of the finger from the tip to the knuckle.
const SHAPE_STEP = 5, CREASE_AT = [[0.17, 0.38], [0.42, 0.62]];
// Without LiDAR: height of the palm-side wrist crease above the table (the back of the hand). LiDAR read 42 mm (median
// of 69 frames, quartiles 41.5-42.9) on the owner's 14 latest scans; with LiDAR's 35 mm fallback a card frame came out
// 1.3 mm long. From one hand: wrists of other sizes will be off by a few mm, about 0.2 mm of hand length per mm.
const CREASE_H_NO_DEPTH = 42;
// A tape laid on the hand follows the skin: down from the wrist crease (about 42 mm above the table) over the palm to the
// fingertip. That is longer than the distance along the table, which a ruler or a caliper gives. Hand length is the tape's
// (owner, 2026-12-23); SKIN_EXTRA is the difference where LiDAR cannot show it (median of 39 scans, 4.4-7.2 mm).
// The scale itself is right: a laptop lid of 253.5 mm measures 254.0 this way, a 420 mm mouse pad 417.1.
// TAPE_EXTRA is calibrated: what the tape still read more, on average over 49 scans of one hand (relaxed fingers lie a
// little bent, a tape does not lie quite straight). On a second hand it pointed the same way. It needs more hands.
const SKIN_EXTRA = 5.1, TAPE_EXTRA = 1.7;
// A nail reaching at least this far past the flesh (mm) is left out of the finger and hand length (fleshEnd). On 43 real
// scans of hands without long nails, 4,200 fingertips read -0.1 mm (median) and all but a few in glare under 1 mm; on
// the scans with long nails 1.3-6 mm.
const NAIL_MIN = 1;
// Without LiDAR (depth null), opt.plane gives the table plane instead (the back of the hand, from a card on the palm:
// web/card.js) and opt.exclude the card's outline, which is neither hand nor background; heights above the table are
// then the anatomical constants below, and there is no palm thickness.
function measureFrame(img, W, H, depth, conf, K, lm, up, opt) {
  // Which side of a right hand is in view: in image pixels (y down) the index knuckle turns one way from the little
  // finger's knuckle around the wrist with the palm up and the other way with the back up. Checked on 33 scans: every
  // frame of the palm-up ones but 8 of one early scan, and every frame of the two scans of the back of the hand.
  const side = (lm[5][0] - lm[0][0]) * (lm[17][1] - lm[0][1]) - (lm[5][1] - lm[0][1]) * (lm[17][0] - lm[0][0]);
  if ((side < 0) !== !!up) return {reject: up ? 'เห็นหลังมือ (หรือเป็นมือซ้าย) ต้องหงายฝ่ามือขวาขึ้น' : 'เห็นฝ่ามือ แต่ตั้งไว้เป็นคว่ำมือ'};
  const hasDepth = !!depth, ex = opt && opt.exclude;
  const dw = hasDepth ? depth.w : W, dh = hasDepth ? depth.h : H, sx = W / dw, sy = H / dh;
  const P3 =(i, j) => { const Z = depth.data[i * dw + j], u = (j + 0.5) * sx - 0.5, v = (i + 0.5) * sy - 0.5; return [(u - K[2]) / K[0] * Z, (v - K[3]) / K[1] * Z, Z]; };
  // table plane: the surface right around the fingers, where the hand rests. Points far away can be the floor
  // past the table edge, and points behind the wrist are the raised forearm, so neither is used.
  const span = len2(v2(lm[5], lm[17]));
  const cen = [0, 5, 9, 13, 17].reduce((s, i) => [s[0] + lm[i][0] / 5, s[1] + lm[i][1] / 5], [0, 0]);
  const reach = Math.max(...lm.map(p => len2(v2(p, cen)))) + 0.6 * span;
  const axisU = unit2(v2(lm[0], lm[9])), palmPoly0 = [0, 1, 2, 5, 9, 13, 17].map(i => lm[i]);
  const inPoly = (q, poly) => { let c = false; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const [xa, ya] = poly[a], [xb, yb] = poly[b]; if ((ya > q[1]) !== (yb > q[1]) && q[0] < (xb - xa) * (q[1] - ya) / (yb - ya) + xa) c = !c; } return c; };
  const fingerPts = []; for (let k = 1; k <= 20; k++) fingerPts.push(lm[k]);
  for (const id of [[3, 4], [7, 8], [11, 12], [15, 16], [19, 20]]) { const a = lm[id[0]], b = lm[id[1]]; fingerPts.push([b[0] + (b[0] - a[0]) * 0.8, b[1] + (b[1] - a[1]) * 0.8]); }
  // on the fingers' side of the wrist: the forearm on the other side is raised, and without LiDAR its skin would be
  // taken for a colour of the table
  const beyondWrist = q => (q[0] - lm[0][0]) * axisU[0] + (q[1] - lm[0][1]) * axisU[1] >= 0.1 * span;
  const near = [], far = [];
  if (hasDepth) for (let i = 0; i < dh; i += 2) for (let j = 0; j < dw; j += 2) {
    const Z = depth.data[i * dw + j];
    if (Z < 100 || Z > 1500 || (conf && conf.data[i * dw + j] < 2)) continue;
    const u = (j + 0.5) * sx, v = (i + 0.5) * sy, q = [u, v];
    if (Math.hypot(u - cen[0], v - cen[1]) >= reach) far.push(P3(i, j));
    if (!beyondWrist(q)) continue;
    if (inPoly(q, palmPoly0)) continue;
    let dmin = 1e9; for (const f of fingerPts) dmin = Math.min(dmin, Math.hypot(u - f[0], v - f[1]));
    if (dmin > 0.3 * span && dmin < 1.3 * span) near.push(P3(i, j));
  }
  const pl = hasDepth ? fitPlane(near.length >= 120 ? near : far) : opt.plane;
  if (!pl) return {reject: 'หาพื้นโต๊ะไม่เจอ'};
  const tilt = Math.acos(Math.abs(pl.n[2])) * 180 / Math.PI;
  if (tilt > 35) return {reject: 'กล้องเอียงเกินไป'};
  const height = hasDepth ? new Float32Array(dw * dh) : null;
  if (hasDepth) for (let i = 0; i < dh; i++) for (let j = 0; j < dw; j++) {
    const Z = depth.data[i * dw + j];
    height[i * dw + j] = (Z > 100 && Z < 1500) ? dot(pl.n, P3(i, j)) + pl.d : 0;
  }
  const hAt = (x, y) => { if (!hasDepth) return 0; const j = Math.floor((x + 0.5) / sx), i = Math.floor((y + 0.5) / sy); return (i >= 0 && j >= 0 && i < dh && j < dw) ? height[i * dw + j] : 0; };
  const hSample = (list, q) => { if (!hasDepth) return null; const v = []; for (const p of list) { const j = Math.floor((p[0] + 0.5) / sx), i = Math.floor((p[1] + 0.5) / sy); if (i >= 0 && j >= 0 && i < dh && j < dw && (!conf || conf.data[i * dw + j] >= 1)) v.push(height[i * dw + j]); } return v.length >= 3 ? pct(v, q) : null; };

  // colour model + hand mask on a downscaled region of interest
  const fw = span / 3.3;
  let x0 = Math.min(...lm.map(p => p[0])), x1 = Math.max(...lm.map(p => p[0])), y0 = Math.min(...lm.map(p => p[1])), y1 = Math.max(...lm.map(p => p[1]));
  const pad = 0.35 * Math.max(x1 - x0, y1 - y0);
  const X0 = Math.max(0, Math.floor(x0 - pad)), Y0 = Math.max(0, Math.floor(y0 - pad)), X1 = Math.min(W, Math.ceil(x1 + pad)), Y1 = Math.min(H, Math.ceil(y1 + pad));
  const s = Math.min(1, 900 / Math.max(X1 - X0, Y1 - Y0)), mw = Math.max(1, Math.round((X1 - X0) * s)), mh = Math.max(1, Math.round((Y1 - Y0) * s));
  const px = (x, y) => { const xi = Math.min(W - 1, Math.max(0, x | 0)), yi = Math.min(H - 1, Math.max(0, y | 0)), o = (yi * W + xi) * 4; return [img[o], img[o + 1], img[o + 2]]; };
  const lab = new Float32Array(mw * mh * 3);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {     // the mean of 2 x 2 pixels: less noise in dim light
    const X = X0 + (x + 0.5) / s, Y = Y0 + (y + 0.5) / s, a = px(X - 0.5, Y - 0.5), b = px(X + 0.5, Y - 0.5), c = px(X - 0.5, Y + 0.5), d = px(X + 0.5, Y + 0.5);
    lab.set(rgb2lab((a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4), (y * mw + x) * 3);
  }
  const segs = [];
  for (const [f, id] of Object.entries(FINGERS)) { const ch = f === 'thumb' ? id : id; for (let k = 0; k < ch.length - 1; k++) segs.push([lm[ch[k]], lm[ch[k + 1]]]); }
  for (const i of [5, 9, 13, 17, 1]) segs.push([lm[0], lm[i]]);
  const distSeg = (p) => { let m = 1e9; for (const [a, b] of segs) { const ab = v2(a, b), ap = v2(a, p), t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1]) / ((ab[0] ** 2 + ab[1] ** 2) || 1))); m = Math.min(m, Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t)); } return m; };
  const skin = [], bg = [];
  for (let k = 0; k < 4000; k++) {
    const x = (Math.random() * mw) | 0, y = (Math.random() * mh) | 0, X = X0 + (x + 0.5) / s, Y = Y0 + (y + 0.5) / s, d = distSeg([X, Y]), c = lab.subarray((y * mw + x) * 3, (y * mw + x) * 3 + 3);
    if (ex && inPoly([X, Y], ex)) continue;
    if (d < 0.18 * fw) skin.push([...c]); else if (d > 1.3 * fw && hAt(X, Y) < 1.5 && beyondWrist([X, Y])) bg.push([...c]);
  }
  if (skin.length < 30 || bg.length < 30) return {reject: 'แยกมือจากพื้นหลังไม่ได้'};
  // The tracked points can lie at the edge of the fingers, so some "skin" samples are table: in half of 1231 real frames
  // they made a skin group of their own, and the table beside the hand went to the hand (width up to 13 mm too large). Such
  // a group is nearer to the table's colours than to the main skin colour and small, 3-12% of the samples; real skin that
  // near to the table (red fingers on beige or wood) was 18% and more.
  const tables = colourGroups(bg, 4), skinGroups = colourGroups(skin, 3), main = [skinGroups.reduce((a, b) => b.share > a.share ? b : a)];
  const skins = skinGroups.filter(g => g.share >= 0.15 || colourFit(g.m, tables, 0.45) > colourFit(g.m, main));
  let mask = new Uint8Array(mw * mh);
  const onCard = ex ? new Uint8Array(mw * mh) : null;          // the card's pixels: not hand, but the hand goes on under it
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const o = y * mw + x, c = lab.subarray(o * 3, o * 3 + 3), X = X0 + (x + 0.5) / s, Y = Y0 + (y + 0.5) / s, h = hAt(X, Y);
    let d = colourFit(c, tables, 0.45) - colourFit(c, skins);
    if (hasDepth) { if (h > 12) d += 6; else if (h > 5) d += 2; else if (h < 0.8) d -= 2; }      // over 12 mm: surely the hand
    if (ex && inPoly([X, Y], ex)) onCard[o] = 1;
    mask[o] = d > 0 && !(onCard && onCard[o]) ? 1 : 0;
  }
  // keep the component that holds the palm, close tiny gaps
  // (a card across the palm would cut the wrist off the fingers: the search walks across it)
  const keep = new Uint8Array(mw * mh), seen = onCard ? new Uint8Array(mw * mh) : keep, st = [];
  // the palm's centre, or without LiDAR where a card may cover it, the first of the knuckles and wrist inside the mask
  for (const p of hasDepth ? [cen] : [cen, lm[9], lm[13], lm[5], lm[0]]) {
    const sx0 = Math.round((p[0] - X0) * s), sy0 = Math.round((p[1] - Y0) * s);
    if (sx0 >= 0 && sy0 >= 0 && sx0 < mw && sy0 < mh && mask[sy0 * mw + sx0]) { st.push(sy0 * mw + sx0); break; }
  }
  while (st.length) { const o = st.pop(); if (seen[o] || !(mask[o] || (onCard && onCard[o]))) continue; seen[o] = 1; if (mask[o]) keep[o] = 1; const x = o % mw, y = (o / mw) | 0; if (x > 0) st.push(o - 1); if (x < mw - 1) st.push(o + 1); if (y > 0) st.push(o - mw); if (y < mh - 1) st.push(o + mw); }
  if (st.length === 0 && keep.reduce((a, b) => a + b, 0) > 50) mask = keep;
  const inMask = (X, Y) => { const x = Math.floor((X - X0) * s), y = Math.floor((Y - Y0) * s); return x >= 0 && y >= 0 && x < mw && y < mh ? mask[y * mw + x] : -1; };

  const labAt = (X, Y) => {                                    // bilinear Lab sample at full resolution
    const x = Math.min(W - 2, Math.max(0, X)), y = Math.min(H - 2, Math.max(0, Y)), xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
    const a = px(xi, yi), b = px(xi + 1, yi), c = px(xi, yi + 1), d = px(xi + 1, yi + 1);
    const m = [0, 1, 2].map(k => a[k] * (1 - fx) * (1 - fy) + b[k] * fx * (1 - fy) + c[k] * (1 - fx) * fy + d[k] * fx * fy);
    return rgb2lab(m[0], m[1], m[2]);
  };
  function edge(p, dir, maxLen) {
    const u = unit2(dir);
    let t = 0, seen = false, last = 0, outRun = 0, dEst = null;
    for (; t <= maxLen; t += 0.5) {
      const m = inMask(p[0] + u[0] * t, p[1] + u[1] * t);
      if (m < 0) return null;
      if (m) { seen = true; last = t; outRun = 0; } else if (seen && ++outRun >= 4) { dEst = last + 0.25; break; }
    }
    if (dEst == null) return null;
    const lo = Math.max(0.35 * dEst, dEst - 16), strip = (a, b) => Array.from({length: 8}, (_, k) => { const t2 = a + (b - a) * k / 7; return labAt(p[0] + u[0] * t2, p[1] + u[1] * t2); });
    const mean = v => [0, 1, 2].map(i => v.reduce((t, c) => t + c[i], 0) / v.length), inside = strip(lo, dEst - 5), ins = mean(inside), outs = mean(strip(dEst + 6, dEst + 14)), df = sub(outs, ins);
    if (norm(df) < 12) return dEst;
    // lightness, a and b count by how steady each is on both sides: a shadow beside the finger changes the lightness step
    // by step, and with equal weights that pulled the half-way point out of the finger
    const near = strip(dEst + 3, dEst + 14), spread = i => (inside.reduce((t, c) => t + (c[i] - ins[i]) ** 2, 0) + near.reduce((t, c) => t + (c[i] - outs[i]) ** 2, 0)) / 16;
    const w = df.map((v, i) => v / (spread(i) + 9)), full = dot(df, w);
    let prevT = null, prevF = null;
    for (let t2 = dEst - 8; t2 <= dEst + 8; t2 += 0.25) {
      const f = dot(sub(labAt(p[0] + u[0] * t2, p[1] + u[1] * t2), ins), w) / full;
      if (f >= 0.5) return prevT == null ? dEst : prevT + (0.5 - prevF) / ((f - prevF) || 1e-9) * 0.25;
      prevT = t2; prevF = f;
    }
    return dEst;
  }

  // distance along the table, ignoring the height difference between the two points
  const flat = (A, B) => { const d = sub(A, B), k = dot(d, pl.n); return norm(sub(d, pl.n.map(x => x * k))); };

  // palm-up: the distal wrist crease is a thin dark line across the wrist. Average the lightness across a strip
  // along the hand axis, remove the slow trend, and take the most distal clear valley near the wrist landmark.
  // In dim light the tracker puts its wrist point up in the heel of the palm, 2-3 cm past the crease, so the
  // search reaches 40 mm back toward the forearm; it stops early where the forearm leaves the image or the mask.
  // Returns {crease, profile, placeAt}: the crease (null when no valley is clear), the whole lightness profile for
  // averagedCrease, and the image point on that line so many mm from the fingertip.
  function findCrease(tip) {
    const ax = unit2(v2(lm[0], lm[9])), pr = [-ax[1], ax[0]];
    const hw = [];
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const v = hAt(lm[0][0] + dx * sx, lm[0][1] + dy * sy); if (v > 5) hw.push(v); }
    const hW = hw.length > 10 ? Math.min(60, Math.max(15, median(hw))) : hasDepth ? 35 : CREASE_H_NO_DEPTH;
    const mmpx = dist3(to3d(lm[0], hW, K, pl), to3d([lm[0][0] + ax[0] * 20, lm[0][1] + ax[1] * 20], hW, K, pl)) / 20;
    const T1 = 12, dt = 0.25, all = [];
    for (let t = -40; t <= T1 + 1e-9; t += dt) {
      const c = [lm[0][0] + ax[0] * t / mmpx, lm[0][1] + ax[1] * t / mmpx];
      let sum = 0, n = 0;
      for (let q = -6; q <= 6; q += 0.5) {
        const X = c[0] + pr[0] * q / mmpx, Y = c[1] + pr[1] * q / mmpx;
        if (X < 0 || Y < 0 || X >= W || Y >= H || inMask(X, Y) !== 1) continue;
        sum += labAt(X, Y)[0]; n++;
      }
      all.push(n >= 12 ? sum / n : NaN);
    }
    // keep the part that runs back from the fingers' side until the strip leaves the hand for 2 mm
    let lo = all.length - 1, gap = 0;
    for (let i = all.length - 1; i >= 0; i--) { if (isNaN(all[i])) { if (++gap >= 8) break; } else { gap = 0; lo = i; } }
    const T0 = -40 + lo * dt, prof = all.slice(lo);
    if (T0 > -16 || prof.filter(isNaN).length > prof.length * 0.1) return {};
    const fill = prof.map((v, i) => isNaN(v) ? prof.find(x => !isNaN(x)) : v);
    const box = (a, r) => a.map((_, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++) { s += a[k]; n++; } return s / n; });
    const trend = box(fill, 14), res = box(fill.map((v, i) => v - trend[i]), 2);
    const noise = median(res.map(Math.abs)) * 1.4826 + 1e-6, cand = [], weak = [];
    for (let i = 6; i < res.length - 6; i++) {
      let isMin = true; for (let k = 1; k <= 6; k++) if (res[i] > res[i - k] || res[i] > res[i + k]) { isMin = false; break; }
      if (!isMin) continue;
      if (-res[i] > Math.max(1.0, 2.5 * noise)) cand.push({i, d: -res[i]});
      else if (-res[i] > Math.max(0.6, 1.5 * noise)) weak.push({i, d: -res[i]});
    }
    const spot = i => {                                        // image point and 3D point of a place in the profile
      const off = T0 + i * dt, pt = [lm[0][0] + ax[0] * off / mmpx, lm[0][1] + ax[1] * off / mmpx];
      const hc = []; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const v = hAt(pt[0] + dx * sx, pt[1] + dy * sy); if (v > 5) hc.push(v); }
      return {off, pt, P: to3d(pt, hc.length > 6 ? Math.min(60, Math.max(15, median(hc))) : hW, K, pl)};
    };
    // [mm from the middle fingertip, darkness against the skin around it]: a share of the light, so the same in dim light
    const spots = res.map((_, i) => spot(i)), profile = res.map((v, i) => [flat(spots[i].P, tip), -v / (trend[i] + 16)]);
    const placeAt = L => spots[profile.reduce((b, p, i) => Math.abs(p[0] - L) < Math.abs(profile[b][0] - L) ? i : b, 0)].pt;
    if (!cand.length) return {profile, placeAt};
    const dmax = Math.max(...cand.map(c => c.d)), pick = cand.filter(c => c.d >= 0.5 * dmax).reduce((a, b) => b.i > a.i ? b : a);
    const at = c => ({...spot(c.i), rel: c.d / dmax});
    const best = at(pick), pt = best.pt;
    return {profile, placeAt, crease: {...best, cands: cand.concat(weak).map(at), e1: [pt[0] + pr[0] * 9 / mmpx, pt[1] + pr[1] * 9 / mmpx], e2: [pt[0] - pr[0] * 9 / mmpx, pt[1] - pr[1] * 9 / mmpx]}};
  }

  // The fingertip: the farthest point of the finger's outline along its axis (knuckle → tracked tip). The tracked tip
  // can sit near one side of the finger, and a single ray from it meets the rounded end early: on the owner's scans
  // that made hand length up to about 2 mm short and changed it from scan to scan. So rays are cast across the
  // finger, from half a finger width back inside it, and the one reaching farthest is kept. With the fingers closed
  // rays run on into the longer finger beside it (index 15 mm too long, 2026-12-23). A finger's own end was at most 0.53
  // finger widths past the tracked tip on 1468 frames with the fingers apart, so a ray over 0.6 is left out.
  function fingertip(chain, hm) {
    const tip = chain[chain.length - 1], u = unit2(v2(chain[0], tip)), pr = [-u[1], u[0]], back = 0.5 * fw;
    let best = null;
    for (let s = -0.45; s <= 0.45 + 1e-9; s += 0.15) {
      const q = [tip[0] + pr[0] * s * fw - u[0] * back, tip[1] + pr[1] * s * fw - u[1] * back];
      if (inMask(q[0], q[1]) !== 1) continue;                  // that ray starts outside this finger
      const t = edge(q, u, 2 * fw);
      if (t == null || t - back > 0.6 * fw) continue;
      if (!best || t > best.t) best = {t, s};
    }
    if (!best) return null;
    const at = (s, e) => [tip[0] + pr[0] * s * fw + u[0] * e, tip[1] + pr[1] * s * fw + u[1] * e];
    const ext = best.t - back;                                 // beyond the tracked tip, along the axis
    const flesh = up ? fleshEnd(at, ext, hm) : null;
    if (flesh && flesh.nail >= NAIL_MIN) return {u, ext: flesh.ext, pt: at(flesh.s, flesh.ext), nail: flesh.nail};
    return {u, ext, pt: at(best.s, ext), nail: flesh && flesh.nail};
  }
  // A long nail is not finger: with the palm up it sticks out past the flesh and the outline ends at the nail. Nails and
  // tables are pale where skin is red (a* of Lab), so the flesh ends where the redness has come a third of the way from
  // the table's to the finger pad's (glare bleaches skin, and a third is still reached there), on the ray along the
  // finger where that is farthest out. nail = how far the outline reaches past it (mm). A nail painted red or pink
  // still counts as finger.
  function fleshEnd(at, ext, hm) {
    const A = at(0, ext), B = at(0, ext - 20), mmpx = dist3(to3d(A, hm, K, pl), to3d(B, hm, K, pl)) / 20, rays = [];
    for (let s = -0.6; s <= 0.61; s += 0.15) rays.push({s, red: Array.from({length: 33}, (_, k) => labAt(...at(s, ext - (k / 2 - 2) / mmpx))[1])});   // 2 mm outside to 14 mm inside
    const pad = pct(rays.flatMap(r => r.red.slice(16)), 85), out = median(rays.flatMap(r => r.red.slice(0, 3))), lim = out + (pad - out) / 3;
    if (pad - out < 8) return null;                            // a reddish table, or light too poor to tell
    let best = null;
    for (const {s, red} of rays) {
      const k = red.findIndex((v, i) => i + 3 < red.length && [0, 1, 2, 3].every(j => red[i + j] >= lim));
      if (k < 1) continue;                                     // no flesh on this ray, or another finger beyond the tip
      const nail = (k - (red[k] - lim) / (red[k] - red[k - 1])) / 2 - 2;
      if (!best || nail < best.nail) best = {s, nail, ext: ext - nail / mmpx};
    }
    return best;
  }

  // Length of a tape on the skin from the crease a to the middle fingertip b, L apart along the table. LiDAR's heights
  // (smoothed over 18 mm) count up to the middle knuckle; the finger is too thin for LiDAR, so its upper side is taken as
  // 17 mm above the table at its base, 15 at the next joint, 12 near the end and 8 at the tip.
  function alongSkin(a, b, L) {
    const N = 60, at = k => [a[0] + (b[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * k / N], u = unit2(v2(a, b)), len = len2(v2(a, b));
    const where = p => L * ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / len, base = where(lm[9]), next = where(lm[10]);
    const h = Array.from({length: N + 1}, (_, k) => hAt(...at(k))), path = [];
    for (let k = 0; k <= N && L * k / N <= base; k++) { const v = h.slice(Math.max(0, k - 3), k + 4); path.push([L * k / N, v.reduce((t, x) => t + x, 0) / v.length]); }
    path.push([(base + next) / 2, 17], [next, 15], [L - 8, 12], [L, 8]);
    return path.slice(1).reduce((t, p, i) => t + len2(v2(path[i], p)), 0);
  }

  // One finger along its own middle, for its shape (fingerShape below): the width every SHAPE_STEP mm from the tip and,
  // palm up, how far from the tip the creases of its two joints are. The tracked points are not used for the joints:
  // on 7 real scans they lie 4-5 mm nearer the palm than the creases (1 to 11), and up to 6 mm to one side of the finger.
  function alongFinger(base, end, hm) {
    const u = unit2(v2(base, end)), pr = [-u[1], u[0]], mm = dist3(to3d(base, hm, K, pl), to3d(end, hm, K, pl)), mmpx = mm / len2(v2(base, end));
    const on = (d, o) => [end[0] - u[0] * d / mmpx + pr[0] * o, end[1] - u[1] * d / mmpx + pr[1] * o];   // d mm from the tip, o px to the side
    const cuts = [];
    for (let d = SHAPE_STEP; d < 0.8 * mm; d += SHAPE_STEP) for (const o of [0, 0.25, -0.25, 0.45, -0.45]) {
      const q = on(d, o * fw);
      if (inMask(q[0], q[1]) !== 1) continue;                  // beside the finger: start from another point across it
      const a = edge(q, pr, fw * 1.6), b = edge(q, [-pr[0], -pr[1]], fw * 1.6);
      if (a == null || b == null || a + b > 1.9 * fw) continue;
      cuts.push({d, o: o * fw + (a - b) / 2, e1: [q[0] + pr[0] * a, q[1] + pr[1] * a], e2: [q[0] - pr[0] * b, q[1] - pr[1] * b]});
      break;
    }
    if (cuts.length < 6) return null;
    // the middle line: a gentle curve (quadratic) through the middles of the cuts, without the cuts far off it
    const fit = c => {
      const A = [0, 1, 2].map(i => [0, 1, 2, 3].map(j => c.reduce((t, q) => t + (q.d / mm) ** i * (j < 3 ? (q.d / mm) ** j : q.o), 0)));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) { const k = A[j][i] / A[i][i]; for (let l = i; l < 4; l++) A[j][l] -= k * A[i][l]; }
      return A.map((r, i) => r[3] / r[i]);
    };
    const off = (c, d) => c[0] + c[1] * d / mm + c[2] * (d / mm) ** 2;
    let c = fit(cuts);
    const res = cuts.map(q => Math.abs(q.o - off(c, q.d))), lim = 4 * (median(res) + 0.3), good = cuts.filter((q, i) => res[i] < lim);
    if (good.length < 6) return null;
    c = fit(good);
    const widths = good.map(q => {
      const slope = (c[1] + 2 * c[2] * q.d / mm) / mm * mmpx;  // the cut is square to the straight axis, not to the curve
      return [q.d, dist3(to3d(q.e1, hm, K, pl), to3d(q.e2, hm, K, pl)) * obliqueCos(lerp2(q.e1, q.e2, 0.5), u, hm, K, pl) / Math.hypot(1, slope)];
    });
    // lightness along the middle line; a crease, or on the back of the hand the folds over a joint, is dark across the finger, and the middle joint often has two
    // side by side, so its place is the centre of the darkness around the darkest spot
    const half = 0.28 * median(widths.map(w => w[1])), prof = [], dt = 0.5;
    for (let d = 0; d <= 0.75 * mm; d += dt) {
      let t = 0, n = 0;
      for (let q = -half; q <= half; q += 1) { const p = on(d, off(c, d) + q / mmpx); if (inMask(p[0], p[1]) === 1) { t += labAt(p[0], p[1])[0]; n++; } }
      prof.push(n >= half ? t / n : NaN);
    }
    const mean = (i, r) => { let t = 0, n = 0; for (let k = Math.max(0, i - r); k <= Math.min(prof.length - 1, i + r); k++) if (!isNaN(prof[k])) { t += prof[k]; n++; } return n ? t / n : NaN; };
    const dark = prof.map((v, i) => Math.max(0, mean(i, 14) - v) || 0);
    const creases = CREASE_AT.map(([lo, hi]) => {
      let at = -1, most = 0;
      for (let i = Math.ceil(lo * mm / dt); i <= hi * mm / dt; i++) { let t = 0; for (let k = -6; k <= 6; k++) t += dark[i + k] || 0; if (t > most) { most = t; at = i; } }
      if (at < 0 || Math.max(...dark.slice(at - 6, at + 7)) < 1) return null;
      let t = 0, n = 0; for (let k = at - 6; k <= at + 6; k++) { t += (dark[k] || 0) * k; n += dark[k] || 0; }
      const d = t / n * dt, o = off(c, d), side = 1.6 * half / mmpx;
      return {d, e1: on(d, o - side), e2: on(d, o + side)};
    });
    // half way between the two creases, where a tape goes round "the middle of the middle segment". A crease lies on top of the finger, twice
    // as high as the outline whose end the distance is counted from
    const far = c => { const d = sub(to3d(lerp2(c.e1, c.e2, 0.5), 2 * hm, K, pl), to3d(end, hm, K, pl)), k = dot(d, pl.n); return norm(sub(d, pl.n.map(x => x * k))); };
    const middle = up && creases[0] && creases[1] ? (far(creases[0]) + far(creases[1])) / 2 : null;
    return {widths, creases: up ? creases : null, folds: up ? null : creases, tip: end, middle};
  }

  const m = {}, lines = [];
  const palmPoly = [0, 5, 9, 13, 17].map(i => lm[i]);
  const palmPts = [cen];
  for (const p of palmPoly) for (const f of [0.2, 0.4, 0.6]) palmPts.push(lerp2(cen, p, f));
  const hp = hSample(palmPts, 75);
  // LiDAR depth is far too coarse for fingers (they vanish into the table or pick up the palm), so finger heights
  // are anatomical constants here. Checked 2026-12-19 on 19 palm-up scans (top of the proximal phalanx above the
  // table, where the back of the finger lies on it): scan-to-scan sd 1.8-3.3 mm per finger against 0.3-0.5 mm for
  // the measured widths, and the little finger read thicker than the index: no use as finger thickness.
  // On cloth over a bed the hand sinks in: the cloth beside it is higher than what it rests on, the palm read 13 mm thick
  // instead of 25-35, and hand length came out 5.6 mm short (2026-12-23). No value is better than that one.
  if (hp != null && hp < 18) return {reject: 'พื้นนุ่มเกินไป มือจมลงไป ให้วางมือบนพื้นแข็ง'};
  if (hp > 50) return {reject: 'มือไม่ได้วางราบบนโต๊ะ'};
  const tipH = ['index', 'middle', 'ring', 'little'].map(f => hSample([0.65, 0.75, 0.85].map(t => lerp2(lm[FINGERS[f][0]], lm[FINGERS[f][3]], t)), 50)).filter(x => x != null);
  if (tipH.length >= 3 && median(tipH) > 24) return {reject: 'มือไม่ได้วางราบบนโต๊ะ'};
  m.palm_thickness = hp;
  const thick = {}, raw = {};
  let midTip = null;
  for (const [f, id] of Object.entries(FINGERS)) {
    const [b0, j1, j2, tip] = id.map(i => lm[i]);
    const [sa, sb] = f === 'thumb' ? [j1, j2] : [b0, j1];
    const [ta, tb] = f === 'thumb' ? [null, null] : [j1, j2];
    const centre = []; for (let k = 0; k < 7; k++) centre.push(lerp2(sa, sb, 0.3 + 0.45 * k / 6));
    const hm = FH[f];
    for (const [tag, a, b, fr] of [['width', sa, sb, 0.55], ['width2', ta, tb, 0.5]]) {
      if (!a) continue;
      const q = lerp2(a, b, fr), ax = v2(a, b), perp = unit2([-ax[1], ax[0]]);
      const d1 = edge(q, perp, fw * 1.6), d2 = edge(q, [-perp[0], -perp[1]], fw * 1.6);
      if (d1 == null || d2 == null || d1 + d2 > 1.9 * fw) { m[f + '_' + tag] = null; continue; }
      const e1 = [q[0] + perp[0] * d1, q[1] + perp[1] * d1], e2 = [q[0] - perp[0] * d2, q[1] - perp[1] * d2];
      const w = dist3(to3d(e1, hm, K, pl), to3d(e2, hm, K, pl)) * obliqueCos(lerp2(e1, e2, 0.5), ax, hm, K, pl);
      m[f + '_' + tag] = w;
      if (tag === 'width') raw[f] = {e1, e2, ax};
      if (tag === 'width') lines.push([e1, e2, SHORT[f] + ' ' + w.toFixed(1)]);
    }
    const chain = (f === 'thumb' ? id.slice(1) : id).map(i => lm[i]);
    const P = chain.map(p => to3d(p, hm, K, pl));
    let L = 0; for (let k = 0; k < P.length - 1; k++) L += dist3(P[k], P[k + 1]);
    const ft = fingertip(chain, hm);
    if (ft == null) m[f + '_length'] = null;
    else {
      (m._nail = m._nail || {})[f] = ft.nail;
      // finger length: the joints, then how far the outline reaches beyond the tracked tip along the finger axis
      const last = chain[chain.length - 1], a = [last[0] + ft.u[0] * ft.ext, last[1] + ft.u[1] * ft.ext];
      m[f + '_length'] = L + Math.sign(ft.ext) * dist3(to3d(a, hm, K, pl), P[P.length - 1]);
      if (f === 'middle') midTip = ft.pt;
      if (f !== 'thumb') (m._along = m._along || {})[f] = alongFinger(b0, ft.pt, hm);
    }
  }
  if (midTip) {
    const Bp = to3d(midTip, FH.middle, K, pl);
    m.hand_length = flat(to3d(lm[0], 12, K, pl), Bp);
    let start = lm[0];
    if (up) {
      const {crease: cr, profile, placeAt} = findCrease(Bp);
      m._crease_profile = profile;
      if (hasDepth && placeAt) m._skin_extra = L => alongSkin(placeAt(L), midTip, L) - L;       // for a crease L from the tip
      if (cr) {
        m._hl_crease = flat(cr.P, Bp); m._crease_off = cr.off; start = cr.pt;
        m._crease_cands = cr.cands.map(c => ({L: flat(c.P, Bp), rel: c.rel, off: c.off}));
        lines.push([cr.e1, cr.e2, 'รอยพับ']);
      }
    }
    if (!up || m._hl_crease) lines.push([start, midTip, 'Len ' + (m._hl_crease || m.hand_length).toFixed(1)]);
  }
  const dv = v2(lm[17], lm[5]);
  const d1 = edge(lm[5], dv, fw * 1.5), d2 = edge(lm[17], [-dv[0], -dv[1]], fw * 1.5);
  if (d1 != null && d2 != null) {
    const u = unit2(dv), e1 = [lm[5][0] + u[0] * d1, lm[5][1] + u[1] * d1], e2 = [lm[17][0] - u[0] * d2, lm[17][1] - u[1] * d2];
    const he = hp == null ? 14 : Math.min(18, Math.max(10, hp / 2));       // the hand's outline is where it is widest: half its height
    let w = dist3(to3d(e1, he, K, pl), to3d(e2, he, K, pl));
    for (const [e, f, b, t] of [[e1, 'index', 5, 6], [e2, 'little', 17, 18]]) {
      const ah = (m[f + '_width'] || 2 * he) / 2, cs = obliqueCos(e, v2(lm[b], lm[t]), he, K, pl);
      w -= ah * (1 / Math.max(cs, 0.5) - 1);
    }
    m._hw_raw = w;
    m._spread = spreadDeg(lm);
    if (up) w -= SPREAD_K * (Math.min(60, m._spread) - SPREAD_REF);
    m.hand_width = w;
    lines.push([e1, e2, 'W ' + w.toFixed(1)]);
  } else m.hand_width = null;
  return {m, gap: colourGap(skins, tables), lines, raw, K, plane: pl, height, mask, roi: {X0, Y0, s, mw, mh}, dist: pl.d, tilt};
}

// ------------------------------------------------------------------ metrics, table, drawing
const METRICS = [['hand_length', 'ความยาวมือ', 'สายวัดแนบผิวฝ่ามือ จากกลางรอยพับข้อมือถึงปลายเนื้อนิ้วกลาง ไม่รวมเล็บ'], ['hand_width', 'ความกว้างมือ', 'ขอบด้านนิ้วชี้ถึงขอบด้านนิ้วก้อย ตรงแนวข้อโคนนิ้ว ไม่รวมนิ้วโป้ง ปรับเป็นท่ากางนิ้วเล็กน้อย']];
const GROUPS = [['ทั้งมือ', 0]];
for (const f of ['index', 'middle', 'ring', 'little', 'thumb']) {
  GROUPS.push([TH[f], METRICS.length]);
  METRICS.push([f + '_length', 'ความยาว', f === 'thumb' ? 'จากข้อที่ใกล้ฝ่ามือถึงปลายนิ้ว' : 'ปุ่มข้อโคนนิ้วหลังมือถึงปลายนิ้ว นิ้วเหยียดตรง']);
  METRICS.push([f + '_width', 'ความกว้าง ท่อนโคน', 'เวอร์เนียกลางท่อนโคนนิ้ว ซ้าย–ขวา']);
  if (f !== 'thumb') METRICS.push([f + '_width2', 'ความกว้าง ท่อนกลาง', 'เวอร์เนียกลางท่อนกลางนิ้ว']);
  METRICS.push([f + '_thickness', 'ความหนา ท่อนโคน', 'ประมาณจากความกว้าง (ปรับเทียบจากมือจริง 1 คน)']);
  if (f !== 'thumb') METRICS.push([f + '_thickness2', 'ความหนา ท่อนกลาง', 'วัดจากภาพด้านข้าง']);   // only from a side recording (web/side.js)
  METRICS.push([f + '_circ', 'เส้นรอบ ท่อนโคน', 'พันสายวัดรอบโคนนิ้ว (ประมาณจากความกว้าง ปรับเทียบจากมือจริง 1 คน)']);
}
GROUPS.push(['ฝ่ามือ', METRICS.length]);
METRICS.push(['palm_thickness', 'ความหนาฝ่ามือ', 'จากโต๊ะถึงหลังมือกลางฝ่ามือ (ค่าประมาณจาก LiDAR)']);
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// A finger of half-width a and half-thickness b, seen at angle θ across its axis, shows a silhouette w with
// (w/2)^2 = a^2 cos^2θ + b^2 sin^2θ. Frames from different angles give a least-squares fit for a^2 and b^2.
function fitFinger(frames, f) {
  const rows = frames.filter(fr => fr.raw && fr.raw[f]);
  if (rows.length < 8) return null;
  const solve2 = pts => {
    let S11 = 0, S12 = 0, S22 = 0, T1 = 0, T2 = 0;
    for (const p of pts) { S11 += p.c2 * p.c2; S12 += p.c2 * p.s2; S22 += p.s2 * p.s2; T1 += p.y * p.c2; T2 += p.y * p.s2; }
    const det = S11 * S22 - S12 * S12;
    return Math.abs(det) < 1e-9 ? null : [(T1 * S22 - T2 * S12) / det, (S11 * T2 - S12 * T1) / det];
  };
  let h = FH[f], ab = null, pts = [];
  for (let it = 0; it < 3; it++) {
    pts = rows.map(fr => {
      const {e1, e2, ax} = fr.raw[f], A = to3d(e1, h, fr.K, fr.plane), B = to3d(e2, h, fr.K, fr.plane);
      const c = obliqueCos(lerp2(e1, e2, 0.5), ax, h, fr.K, fr.plane), w = dist3(A, B);
      return {y: (w * c / 2) ** 2, c2: c * c, s2: 1 - c * c};
    });
    const s2 = pts.map(p => p.s2).sort((x, y) => x - y);
    if (s2[s2.length - 2] - s2[1] < 0.06) return {short: true, spread: Math.asin(Math.sqrt(Math.max(0, s2[s2.length - 2]))) * 180 / Math.PI};
    ab = solve2(pts);
    if (!ab) return null;
    const res = pts.map(p => p.y - ab[0] * p.c2 - ab[1] * p.s2), mad = median(res.map(Math.abs)) + 1e-6;
    pts = pts.filter((p, i) => Math.abs(res[i]) < 3 * 1.4826 * mad);
    ab = solve2(pts) || ab;
    if (ab[0] <= 0 || ab[1] <= 0) return null;
    h = Math.sqrt(ab[1]);
  }
  const a = Math.sqrt(ab[0]), b = Math.sqrt(ab[1]);
  if (b / a < 0.5 || b / a > 1.3) return null;
  const half = k => { const sub = pts.filter((_, i) => i % 2 === k), x = sub.length >= 5 && solve2(sub); return x && x[0] > 0 && x[1] > 0 ? 2 * Math.sqrt(x[1]) : null; };
  const all = [half(0), half(1), 2 * b].filter(Boolean);
  return {thick: 2 * b, n: pts.length, lo: Math.min(...all), hi: Math.max(...all)};
}

const CIRC_K = 0.99;
// How dark a line across the wrist has to be, as a share of the darkest one, to be taken for the first crease. Of the lines that are, the one
// nearest the fingers wins, so a palm line that passes makes the hand too short. It was 0.5 until 2026-12-19 (11.6 mm short) and 0.65 until
// 2026-12-26, when a line 12 mm nearer the fingers, 0.55-0.69 as dark as the crease in every frame, won two rounds of three (12.7 mm short).
// In 150 rounds of 53 scans of two hands the first crease was the darkest line, no palm line reached 0.7 and no line farther up the arm was over
// 0.8 of it: with 0.8 the four wrong rounds come right and the other 145 with a crease do not move at all.
const CREASE_SHARE = 0.8;
// The first wrist crease from all frames together, for light too dim to show it in one: the frames' profiles, lined up by
// their distance from the middle fingertip (the tracker's wrist point drifts by cm in dim light), are averaged, so the
// noise goes down and the crease stays. The valley nearest the palm at least CREASE_SHARE as deep as the deepest, as in the vote,
// and only if it is 5 times as deep as its own uncertainty (the frames' disagreement there); otherwise no answer.
// On 14 real scans dimmed to 25-45% (2026-12-22) it found the crease in 37 of 39 cases, all within 1 mm of the bright
// scan, and gave an answer to 3 of 1560 profiles made of those frames' noise alone.
function averagedCrease(profiles) {
  if (profiles.length < 5) return null;
  const STEP = 0.25, mean = v => v.reduce((a, b) => a + b, 0) / v.length, line = [];
  const frames = profiles.map(profile => { const at = new Map(); for (const [L, d] of profile) { const k = Math.round(L / STEP); at.set(k, (at.get(k) || []).concat(d)); } return at; });
  const places = frames.flatMap(at => [...at.keys()]), last = Math.max(...places);
  for (let k = Math.min(...places); k <= last; k++) {            // darkness at k * STEP mm, each frame smoothed over 1.25 mm
    const v = frames.map(at => [-2, -1, 0, 1, 2].flatMap(i => at.get(k + i) || [])).filter(near => near.length).map(mean);
    if (v.length < 0.6 * frames.length) continue;
    const d = mean(v), off = Math.sqrt(v.reduce((t, x) => t + (x - d) ** 2, 0) / (v.length - 1) / v.length);
    line.push({L: k * STEP, d, clear: d >= 5 * off});
  }
  if (line.length < 60) return null;
  const bar = Math.max(0.004, 2.5 * 1.4826 * median(line.map(p => Math.abs(p.d))));
  const valleys = line.filter((p, i) => i >= 8 && i < line.length - 8 && p.d >= bar && line.slice(i - 6, i + 7).every(q => q.d <= p.d));
  const deepest = Math.max(...valleys.map(p => p.d)), first = valleys.find(p => p.d >= CREASE_SHARE * deepest);
  return first && first.clear ? first.L : null;
}
function summarize(results, up) {
  const out = {};
  // Hand length and hand width, the two values that matter most, come only from frames looking nearly straight down
  // when there are 5 or more: on the owner's scans, frames tilted over 20° gave a crease length about 2.6 mm shorter
  // and frames tilted 10° or more a hand width about 1.2 mm wider than the straight frames of the same scan.
  const straight = results.filter(r => r.tilt < 10), lwFrames = straight.length >= 5 ? straight : results;
  for (const [k] of METRICS) {
    if (/^(index|middle|ring|little|thumb)_(thickness2?|circ)$/.test(k)) continue;
    const v = (k === 'hand_length' || k === 'hand_width' ? lwFrames : results).map(r => r.m[k]).filter(x => x != null && isFinite(x));
    if (!v.length) { out[k] = null; continue; }
    const md = median(v), mad = median(v.map(x => Math.abs(x - md))) + 1e-6;
    const kept = v.filter(x => Math.abs(x - md) <= 3 * 1.4826 * mad + 0.5);
    out[k] = {median: median(kept), p25: pct(kept, 25), p75: pct(kept, 75), n: kept.length};
  }
  // The wrist has several creases about 1 cm apart and frames can lock onto different ones, so the frames vote: each
  // offers its clear valleys (at least CREASE_SHARE as deep as its deepest; fainter ones are often palm lines, which would
  // make the hand too short), and the crease nearest the palm (shortest length) that 40% of the offering frames, and at
  // least 3, share within 2 mm is the first crease. On the owner's 15 scans against tape: mean error 0.6 mm, at most
  // 1.2 mm, where one median per frame had been 5.8 mm long on a scan whose frames split between two creases.
  const offers = lwFrames.map(r => (r.m._crease_cands || []).filter(c => c.rel >= CREASE_SHARE)).filter(o => o.length);
  const need = Math.max(3, 0.4 * offers.length);
  let crease = null, averaged = null;
  for (const first of offers.flat().map(c => c.L).sort((a, b) => a - b)) {
    let v = first, mem = [];
    for (let it = 0; it < 3; it++) {                          // settle the cluster on its own median
      mem = [];
      for (const o of offers) {
        let best = null;
        for (const c of o) if (Math.abs(c.L - v) <= 2 && (!best || Math.abs(c.L - v) < Math.abs(best.L - v))) best = c;
        if (best) mem.push(best);
      }
      if (mem.length < need) break;
      v = median(mem.map(c => c.L));
    }
    if (mem.length >= need) { crease = mem; break; }
  }
  const hc = lwFrames.map(r => r.m._hl_crease).filter(x => x != null && isFinite(x));
  out._crease = {found: hc.length, of: lwFrames.length};
  if (hc.length >= Math.max(3, 0.4 * lwFrames.length) && crease) {
    const v = crease.map(c => c.L);
    out.hand_length = {median: median(v), p25: pct(v, 25), p75: pct(v, 75), n: v.length};
    out._crease.used = true;
  } else if ((averaged = averagedCrease(lwFrames.map(r => r.m._crease_profile).filter(Boolean))) != null) {
    out.hand_length = {median: averaged, p25: averaged, p75: averaged, n: lwFrames.length};
    out._crease.used = out._crease.averaged = true;
  } else {
    // No crease: the tracker's wrist point is no place to measure from. Palm up it can sit 2-3 cm up in the palm; with
    // the back of the hand up (no crease to see) it gave 4.4 mm too long on the owner's hand (2026-12-19). Keep the
    // length only for checking and show none.
    out._hl_vision = out.hand_length;
    out.hand_length = null;
  }
  if (out.hand_length) {                                       // the frames were compared along the table; the result is the tape's
    const L = out.hand_length, extra = lwFrames.map(r => r.m._skin_extra && r.m._skin_extra(L.median)).filter(x => x > 0), e = (extra.length >= 3 ? median(extra) : SKIN_EXTRA) + TAPE_EXTRA;
    out._hl_flat = L.median;
    out.hand_length = {median: L.median + e, p25: L.p25 + e, p75: L.p75 + e, n: L.n};
  }
  out._down = !up;
  out._short = 0;
  out._mv = {};
  // Thickness and circumference: on a real hand the multi-angle fit came out 7-10 mm too thick, so it is kept only for
  // checking (window.__result.summary._mv). The values shown come from the width: the base of a finger is close to round.
  // CIRC_K = measured circumference / (pi x width), from tape measurements of one hand (index 0.99, middle 1.05,
  // ring 0.97, little 0.96). It needs more hands before it can be trusted.
  for (const f of ['index', 'middle', 'ring', 'little', 'thumb']) {
    out[f + '_thickness'] = out[f + '_circ'] = null;
    if (f === 'thumb') continue;                       // the thumb lies on its side; its width in view is not its width
    const w = out[f + '_width'];
    const fit = fitFinger(results, f);
    if (fit && fit.short) out._short = Math.max(out._short, fit.spread);
    else if (fit) out._mv[f] = +fit.thick.toFixed(1);
    if (!w) continue;
    const th = x => 2 * (CIRC_K * x - x / 2), ci = x => CIRC_K * Math.PI * x;
    out[f + '_thickness'] = {median: th(w.median), p25: th(w.p25), p75: th(w.p75), n: w.n};
    out[f + '_circ'] = {median: ci(w.median), p25: ci(w.p25), p75: ci(w.p75), n: w.n};
  }
  return out;
}
// A scan made of several placements (the app's rounds: the hand lifted and put down again in between): each round is
// summarized on its own, and every value is the mean of the rounds, leaving out a round more than 2 mm (or 2%) off the
// median of three or more. Frames of one placement agree within about 0.5 mm, but placing the hand again changed
// hand length by up to about 2 mm (2026-12-17), so averaging placements is what brings the result closer.
// The range shown (p25-p75) becomes the lowest and highest round.
function combineRounds(sums) {
  const out = {};
  for (const [k] of METRICS) {
    const v = sums.map((s, i) => s[k] && {x: s[k], i}).filter(Boolean);
    if (!v.length) { out[k] = null; continue; }
    const vals = v.map(o => o.x.median), md = median(vals);
    const ok = x => vals.length < 3 || Math.abs(x - md) <= Math.max(2, 0.02 * md);
    const keep = vals.filter(ok);
    // used: how many rounds went into the mean; dropped: the indexes (into sums) of rounds left out as too far off
    out[k] = {median: keep.reduce((a, b) => a + b, 0) / keep.length, p25: Math.min(...vals), p75: Math.max(...vals),
      n: v.reduce((a, o) => a + o.x.n, 0), rounds: vals, used: keep.length, dropped: v.filter(o => !ok(o.x.median)).map(o => o.i)};
  }
  const used = sums.filter(s => s._crease.used);
  out._crease = {found: sums.reduce((a, s) => a + s._crease.found, 0), of: sums.reduce((a, s) => a + s._crease.of, 0)};
  if (used.length) { out._crease.used = true; out._crease.averaged = used.some(s => s._crease.averaged); }
  const flats = sums.map(s => s._hl_flat).filter((x, i) => x != null && out.hand_length && !out.hand_length.dropped.includes(i));
  if (flats.length) out._hl_flat = flats.reduce((a, b) => a + b, 0) / flats.length;
  if (!out.hand_length) out._hl_vision = (sums.find(s => s._hl_vision) || {})._hl_vision || null;
  out._short = Math.max(...sums.map(s => s._short || 0));
  out._mv = sums[0]._mv;
  out._down = sums[0]._down;
  return out;
}
// The shape of the four fingers for the 3D hand (backlog E4-05), next to the summary as window.__result.shape: per
// finger its length (knuckle to tip), its three segments [proximal, middle, distal] adding up to that length, and the
// width every SHAPE_STEP mm from the tip ([[mm from the tip, width], ...]). `from` says where the length and the
// segments come from: 'scan' (measured) or 'estimate' (usual proportions), so nothing estimated passes for measured.
// The joints come from the creases on the palm side, not from the tracked points (see alongFinger). A crease lies a
// little nearer the palm than the joint under it. X-rays of 53 hands (Bugbee & Botte 1993, abstract): 2-3 mm at the
// middle joint, 7-8 mm at the end joint. The first is used as it is. With the second, end segments come out shorter
// than the bones in them, and usual bone lengths point to about 3 mm on three of the hands scanned so far, so 5 mm is a
// compromise: the end joint may be off by about 3 mm until it is checked on a bent finger.
const JOINT_PAST_CREASE = [5, 2.5];                            // [end joint, middle joint], mm towards the tip
// Usual proportions for what was not measured: finger length / hand length along the table (set to fit the four hands
// scanned so far, within about 5 mm; not the tape's length, which made these fingers 2.5-3.5 mm too long), then the segments' shares of the finger, from mean bone lengths plus the soft tip (Buryanov &
// Kotiuk 2010, 66 adults, X-ray). That paper could not be opened on 2026-12-23: check the shares against it before
// quoting them. An open X-ray study of 353 adult hands gives index and middle proportions within about 6% of these.
const USUAL = {index: [0.45, 0.486, 0.274, 0.240], middle: [0.51, 0.483, 0.285, 0.232], ring: [0.46, 0.469, 0.291, 0.240], little: [0.36, 0.464, 0.257, 0.279]};
function fingerShape(results, sum) {
  const out = {}, need = Math.max(3, 0.4 * results.length);
  // a scan knows the hand's length along the table; one typed in is a tape's
  const table = !sum.hand_length ? null : sum._hl_flat != null ? sum._hl_flat : sum.hand_length.median - SKIN_EXTRA - TAPE_EXTRA;
  for (const [f, [share, ...segs]] of Object.entries(USUAL)) {
    const L = sum[f + '_length'], length = L ? L.median : table != null ? share * table : null;
    if (length == null) { out[f] = null; continue; }
    const along = results.map(r => r.m._along && r.m._along[f]).filter(Boolean);
    const [end, mid] = [0, 1].map(i => {                       // crease to tip: the median frame, if enough frames see it
      const v = along.map(a => a.creases && a.creases[i]).filter(Boolean).map(c => c.d);
      return v.length >= need ? median(v) - JOINT_PAST_CREASE[i] : null;
    });
    // Fingers held together can hide a crease, and the dark gap beside them is then taken for one: a middle segment more
    // than a third off its usual share of the finger is not believed (0.87-1.28 of it on 240 fingers of real scans).
    const odd = (mid - end) / length / segs[1], seen = L && end != null && mid != null && odd > 0.65 && odd < 1.35;
    const at = {};
    for (const a of along) for (const [d, w] of a.widths) (at[d] = at[d] || []).push(w);
    out[f] = {length, seg: seen ? [length - mid, mid - end, end] : segs.map(x => x * length),
      widths: Object.keys(at).map(Number).sort((a, b) => a - b).filter(d => at[d].length >= need).map(d => [d, median(at[d])]),
      from: {length: L ? 'scan' : 'estimate', seg: seen ? 'scan' : 'estimate'}};
    const middle = along.map(a => a.middle).filter(x => x != null);
    if (seen && middle.length >= need) out[f].middle = median(middle);
    const nail = median(results.map(r => r.m._nail && r.m._nail[f]).filter(x => x != null));
    if (nail >= NAIL_MIN) out[f].nail = nail;                  // mm of nail past the flesh, left out of the length
  }
  return out;
}
// The width of the middle segment is taken half way between the finger's creases (shape[f].middle), not between the tracked joints as in
// measureFrame: those lie 4-5 mm too near the palm, and there a finger's circumference grows by 5-6 mm per cm (2026-12-26, two hands).
function middleSpots(sum, shape) {
  for (const f of ['index', 'middle', 'ring', 'little']) {
    const s = shape && shape[f], old = sum[f + '_width2'], d = s && s.middle, i = d ? s.widths.findIndex(p => p[0] >= d) : -1;
    if (i < 1 || s.widths[i][0] - s.widths[i - 1][0] > 2 * SHAPE_STEP) continue;
    const [a, b] = [s.widths[i - 1], s.widths[i]], w = a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0]), by = old ? w - old.median : 0;
    sum[f + '_width2'] = {median: w, p25: old ? old.p25 + by : w, p75: old ? old.p75 + by : w, n: old ? old.n : 1};
  }
}
// Hand values typed in by the user, for anyone without LiDAR or the printed mat (backlog E1-04): hand length and hand
// width only, the two values that matter most. The summary has the same shape as summarize's, so whatever reads a scan
// result (the 3D hand, the fit score) reads this one too; every other value is null, as on a scan that could not
// measure it, and the fingers' shape is estimated from the hand length (fingerShape). The limits are wide on purpose:
// they catch typing errors (centimetres for millimetres, swapped boxes), not unusual hands; adult hands are
// roughly 160-210 mm long and 70-100 mm wide at the knuckles.
const MANUAL_LIMITS = {hand_length: [120, 250], hand_width: [50, 130]};
function manualHand(input) {
  const errors = {}, vals = {};
  for (const [k, [lo, hi]] of Object.entries(MANUAL_LIMITS)) {
    const label = METRICS.find(m => m[0] === k)[1], raw = input[k] == null ? '' : String(input[k]).trim().replace(',', '.');
    const x = raw === '' ? NaN : Number(raw);
    if (raw === '') errors[k] = `ใส่${label}`;
    else if (!isFinite(x)) errors[k] = 'ใส่เป็นตัวเลข';
    else if (x <= 0) errors[k] = 'ต้องมากกว่า 0';
    else if (x < lo || x > hi) errors[k] = `${label}ต้องอยู่ระหว่าง ${lo}–${hi} มม.` +
      (x * 10 >= lo && x * 10 <= hi ? ` ถ้าวัดเป็นเซนติเมตร ให้คูณ 10 (${x} ซม. = ${+(x * 10).toFixed(1)} มม.)` : '');
    else vals[k] = Math.round(x * 10) / 10;
  }
  if (!Object.keys(errors).length && !(vals.hand_width / vals.hand_length >= 0.3 && vals.hand_width / vals.hand_length <= 0.65))
    errors.hand_width = 'ความกว้างมือไม่เข้ากับความยาวมือ (ปกติราวครึ่งหนึ่งของความยาว) ใส่สลับช่องหรือเปล่า';
  if (Object.keys(errors).length) return {errors};
  const summary = {};
  for (const [k] of METRICS) summary[k] = k in vals ? {median: vals[k], p25: vals[k], p75: vals[k], n: 1, manual: true} : null;
  return {summary, shape: fingerShape([], summary)};
}
function renderTable(sum) {
  let html = '', g = 0;
  METRICS.forEach(([k, label, how], i) => {
    while (g < GROUPS.length && GROUPS[g][1] === i) { html += `<tr class="grp"><td colspan="6">${esc(GROUPS[g][0])}</td></tr>`; g++; }
    const s = sum[k];
    if (!s && k === 'hand_length' && sum._hl_vision) how = sum._down ? 'คว่ำมือแล้วไม่เห็นรอยพับข้อมือ จึงไม่แสดงค่า: สแกนแบบหงายมือ' : 'หารอยพับข้อมือไม่เจอ จึงยังไม่แสดงค่า: สแกนใหม่ในที่สว่าง ให้เห็นข้อมือชัด';
    if (s && s.how) how = s.how;
    if (!s && /_(thickness|circ)$/.test(k) && k !== 'palm_thickness') how =k.startsWith('thumb') ? 'ยังวัดนิ้วโป้งไม่ได้ เพราะนิ้วโป้งวางตะแคง' : 'วัดความกว้างนิ้วนี้ไม่ได้ เลยประมาณไม่ได้';
    // the row stays in the table when hidden: whoever fills the boxes counts the rows
    html += `<tr data-v="${s ? s.median.toFixed(2) : ''}"${!s && k.endsWith('_thickness2') ? ' hidden' : ''}><td class="lab"><b>${esc(label)}</b><div class="how">${esc(how)}</div></td>` +
      `<td class="v">${s ? s.median.toFixed(1) : '—'}</td><td class="v rng">${s ? s.p25.toFixed(1) + '–' + s.p75.toFixed(1) : ''}</td><td class="v n">${s ? s.n : 0}</td>` +
      `<td><input type="number" inputmode="decimal" step="0.1" placeholder="มม." aria-label="${esc(label)} ที่วัดเอง"></td><td class="v diff"></td></tr>`;
  });
  $('tb').innerHTML = html;
  for (const tr of $('tb').querySelectorAll('tr[data-v]')) {
    const inp = tr.querySelector('input'), cell = tr.querySelector('.diff'), v = parseFloat(tr.dataset.v);
    inp.addEventListener('input', () => {
      const x = parseFloat(inp.value);
      if (isNaN(x) || isNaN(v)) { cell.textContent = ''; return; }
      const d = v - x, cls = Math.abs(d) <= 2 ? 'good' : Math.abs(d) <= 5 ? 'mid' : 'bad';
      cell.innerHTML = `<span class="${cls}">${d > 0 ? '+' : ''}${d.toFixed(1)}<br><small>${(d / x * 100).toFixed(1)}%</small></span>`;
    });
  }
}
function renderShape(shape) {
  const mark = (x, from) => from === 'scan' ? x.toFixed(1) : `<span class="est">~${x.toFixed(1)}</span>`;
  const rows = Object.entries(shape).filter(([, s]) => s);
  $('segTb').innerHTML = rows.map(([f, s]) => `<tr><td>${esc(TH[f])}</td>${s.seg.map(x => `<td class="v">${mark(x, s.from.seg)}</td>`).join('')}<td class="v">${mark(s.length, s.from.length)}</td></tr>`).join('');
  const guessed = rows.filter(([, s]) => s.from.seg !== 'scan').map(([f]) => TH[f]);
  $('segNote').textContent = guessed.length ? `~ = ค่าประมาณจากสัดส่วนมือทั่วไป ไม่ได้วัดจากมือนี้ (${guessed.join(', ')}: มองไม่เห็นรอยพับข้อนิ้วพอ)` : 'วัดจากรอยพับข้อนิ้วด้านฝ่ามือ (เส้นฟ้าในภาพ) แล้วเลื่อนไปที่ข้อกระดูกด้วยระยะเฉลี่ยของคนทั่วไป';
}
function drawBest(best, W, H) {
  const lm = best.lm;
  let x0 = Math.min(...lm.map(p => p[0])), x1 = Math.max(...lm.map(p => p[0])), y0 = Math.min(...lm.map(p => p[1])), y1 = Math.max(...lm.map(p => p[1]));
  const pad = 0.32 * Math.max(x1 - x0, y1 - y0);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad);
  const sc = Math.min(1, 1100 / Math.max(x1 - x0, y1 - y0));
  const cv = $('cv'); cv.width = Math.round((x1 - x0) * sc); cv.height = Math.round((y1 - y0) * sc);
  const g = cv.getContext('2d');
  g.drawImage(best.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
  const T = p => [(p[0] - x0) * sc, (p[1] - y0) * sc];
  const r = best.roi, tint = g.getImageData(0, 0, cv.width, cv.height);
  for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
    const X = x / sc + x0, Y = y / sc + y0, mx = Math.floor((X - r.X0) * r.s), my = Math.floor((Y - r.Y0) * r.s);
    if (mx >= 0 && my >= 0 && mx < r.mw && my < r.mh && best.mask[my * r.mw + mx]) { const o = (y * cv.width + x) * 4; tint.data[o] = tint.data[o] * 0.6 + 24; tint.data[o + 1] = tint.data[o + 1] * 0.6 + 90; tint.data[o + 2] = tint.data[o + 2] * 0.6 + 40; }
  }
  g.putImageData(tint, 0, 0);
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2;
  for (const id of Object.values(FINGERS)) { g.beginPath(); [0, ...id].forEach((i, k) => { const p = T(lm[i]); k ? g.lineTo(...p) : g.moveTo(...p); }); g.stroke(); }
  g.fillStyle = '#ff4136'; for (const p of lm) { const q = T(p); g.beginPath(); g.arc(q[0], q[1], 4, 0, 7); g.fill(); }
  g.strokeStyle = '#00d5ff'; g.lineWidth = 3;                  // the finger creases the segments are measured from
  for (const a of Object.values(best.m._along || {})) for (const c of (a && a.creases) || []) if (c) { g.beginPath(); g.moveTo(...T(c.e1)); g.lineTo(...T(c.e2)); g.stroke(); }
  const fs = Math.max(14, cv.width / 42), cen = T([0, 5, 9, 13, 17].reduce((s, i) => [s[0] + lm[i][0] / 5, s[1] + lm[i][1] / 5], [0, 0]));
  g.font = `600 ${fs}px "IBM Plex Mono", monospace`;
  for (const [a, b, label] of best.lines) {
    const A = T(a), B = T(b);
    g.strokeStyle = '#f5c400'; g.lineWidth = 3; g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke();
    const far = len2(v2(A, cen)) >= len2(v2(B, cen)) ? [A, B] : [B, A], u = unit2(v2(far[1], far[0]));
    const tw = g.measureText(label).width, ax = far[0][0] + u[0] * 12, ay = far[0][1] + u[1] * 12;
    const ox = u[0] < -0.3 ? ax - tw : u[0] > 0.3 ? ax : ax - tw / 2, oy = u[1] > 0.3 ? ay + fs : u[1] < -0.3 ? ay : ay + fs / 2;
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(label, ox, oy); g.fillStyle = '#f5c400'; g.fillText(label, ox, oy);
  }
  // height map (none without LiDAR)
  $('hv').parentElement.style.display = best.height ? '' : 'none';
  if (!best.height) return;
  const hv = $('hv'), dw = best.depthW, dh = best.depthH, j0 = Math.floor(x0 / W * dw), j1 = Math.ceil(x1 / W * dw), i0 = Math.floor(y0 / H * dh), i1 = Math.ceil(y1 / H * dh);
  hv.width = Math.max(1, j1 - j0); hv.height = Math.max(1, i1 - i0);
  const hg = hv.getContext('2d'), im = hg.createImageData(hv.width, hv.height);
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
    const t = Math.max(0, Math.min(1, best.height[i * dw + j] / 30)), o = ((i - i0) * hv.width + (j - j0)) * 4;
    im.data[o] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 3))); im.data[o + 1] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 2))); im.data[o + 2] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 1))); im.data[o + 3] = 255;
  }
  hg.putImageData(im, 0, 0);
  hv.style.imageRendering = 'pixelated';
}
