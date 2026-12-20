// A bank or student card (ISO/IEC 7810 ID-1, 85.60 x 53.98 mm) pressed flat on the palm gives the scale when there is
// no LiDAR: a webcam in a web page now, an iPhone without LiDAR later. findCard finds the card's four edges in a frame,
// cardPose turns its corners into the plane of the palm's surface (poseFromMat in web/mat.js), and focalFromCards
// estimates a webcam's focal length from cards seen at an angle. Needs web/mat.js and the small maths of measure.js.
// The research behind it (accuracy of each way to get scale from a webcam): reports/ on the owner's machine, not in git.
const CARD = {w: 85.60, h: 53.98};
// From the card, which lies on the palm's surface, back to the plane measureFrame calls the table (the back of the hand):
// the palm's thickness. Assumed; the owner's LiDAR scans read 29-32 mm. 1 mm off moves hand length about 0.2%.
const CARD_PALM_T = 30;
const CARD_OBJ = [[0, 0], [CARD.w, 0], [CARD.w, CARD.h], [0, CARD.h]];
// Largest corner misfit of the card's pose (rms, in mm on the card) before a frame is refused: a guessed focal length
// alone leaves some, a bent or half-hidden card more.
const CARD_RMS_MM = 1.5;
// The card must stand upright on the palm (its long side along the hand): lying across it, the 85.6 mm side covers
// both edges of the hand at the knuckles, where hand width is measured. Largest angle, in degrees, from the hand's axis.
const CARD_UPRIGHT_DEG = 30;
// Angle (0-90 degrees) between the card's long side and the hand's axis (wrist to middle knuckle) in the image.
function cardAxisDeg(corners, lm) {
  const a = unit2(v2(corners[0], corners[1])), h = unit2(v2(lm[0], lm[9]));
  return Math.acos(Math.min(1, Math.abs(a[0] * h[0] + a[1] * h[1]))) * 180 / Math.PI;
}

const lineX = (a, b) => {                                       // intersection of lines {c, s, r}: x c + y s = r
  const det = a.c * b.s - a.s * b.c;
  return Math.abs(det) < 1e-9 ? null : [(a.r * b.s - a.s * b.r) / det, (a.c * b.r - a.r * b.c) / det];
};
const shoelace = q => q.reduce((s, p, i) => { const r = q[(i + 1) % q.length]; return s + p[0] * r[1] - r[0] * p[1]; }, 0) / 2;
// Four corners in order around the card, clockwise in the image (y down) as CARD_OBJ is, first side a long one.
function orderCard(q) {
  if (shoelace(q) < 0) q = [q[0], q[3], q[2], q[1]];
  const L = (a, b) => len2(v2(a, b));
  return L(q[0], q[1]) + L(q[2], q[3]) >= L(q[1], q[2]) + L(q[3], q[0]) ? q : [q[1], q[2], q[3], q[0]];
}

// Find the card in an RGBA image near the palm of the tracked hand (lm: 21 points in pixels). Coarse: colour edges
// and a Hough transform on a downscaled region around the palm, then the pair of near-parallel line pairs that best
// makes a card-shaped quadrilateral. Fine: each side's edge found at full resolution (the 50% point of the colour
// step, as measureFrame's edge() does) and fitted with a straight line, leaving out the rounded corners and anything
// covering the edge (a fingertip pressing the card); the corners are where the lines cross.
// Returns {corners (ordered as CARD_OBJ), support (coarse, per side, 0-1), pts (edge points of each side), lines} or null.
function findCard(img, W, H, lm) {
  const span = len2(v2(lm[5], lm[17]));
  if (!(span > 20)) return null;
  const cen = [0, 5, 9, 13, 17].reduce((s, i) => [s[0] + lm[i][0] / 5, s[1] + lm[i][1] / 5], [0, 0]);
  const pp = [0, 1, 5, 9, 13, 17].map(i => lm[i]), mg = 0.9 * span;
  const X0 = Math.max(0, Math.floor(Math.min(...pp.map(p => p[0])) - mg)), X1 = Math.min(W, Math.ceil(Math.max(...pp.map(p => p[0])) + mg));
  const Y0 = Math.max(0, Math.floor(Math.min(...pp.map(p => p[1])) - mg)), Y1 = Math.min(H, Math.ceil(Math.max(...pp.map(p => p[1])) + mg));
  const s = Math.min(1, 150 / span), w = Math.max(8, Math.round((X1 - X0) * s)), h = Math.max(8, Math.round((Y1 - Y0) * s));
  // box-filtered RGB at scale s
  const ch = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)], cnt = new Float32Array(w * h);
  for (let Y = Y0; Y < Y1; Y++) {
    const ty = Math.min(h - 1, Math.floor((Y - Y0) * s));
    for (let X = X0; X < X1; X++) {
      const o = ty * w + Math.min(w - 1, Math.floor((X - X0) * s)), q = (Y * W + X) * 4;
      ch[0][o] += img[q]; ch[1][o] += img[q + 1]; ch[2][o] += img[q + 2]; cnt[o]++;
    }
  }
  for (let o = 0; o < w * h; o++) if (cnt[o]) { ch[0][o] /= cnt[o]; ch[1][o] /= cnt[o]; ch[2][o] /= cnt[o]; }
  // Sobel on each channel; keep the strongest channel's gradient
  const mag = new Float32Array(w * h), gxA = new Float32Array(w * h), gyA = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const o = y * w + x;
    let best = 0, bx = 0, by = 0;
    for (const c of ch) {
      const gx = c[o - w + 1] + 2 * c[o + 1] + c[o + w + 1] - c[o - w - 1] - 2 * c[o - 1] - c[o + w - 1];
      const gy = c[o + w - 1] + 2 * c[o + w] + c[o + w + 1] - c[o - w - 1] - 2 * c[o - w] - c[o - w + 1];
      const m = gx * gx + gy * gy;
      if (m > best) { best = m; bx = gx; by = gy; }
    }
    mag[o] = Math.sqrt(best) / 4; gxA[o] = bx; gyA[o] = by;
  }
  const strong = [];
  for (let o = 0; o < w * h; o++) if (mag[o] > 0) strong.push(mag[o]);
  const thr = Math.max(12, pct(strong, 85));
  // Hough: lines x cos(th) + y sin(th) = r, 1° by 1 px, each edge pixel voting near its gradient direction
  const D = Math.ceil(Math.hypot(w, h)), NR = 2 * D + 1, acc = new Float32Array(180 * NR);
  const COS = [], SIN = [];
  for (let t = 0; t < 180; t++) { COS.push(Math.cos(t * Math.PI / 180)); SIN.push(Math.sin(t * Math.PI / 180)); }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const o = y * w + x;
    if (mag[o] < thr) continue;
    const tg = Math.round(Math.atan2(gyA[o], gxA[o]) * 180 / Math.PI);
    for (let dt = -3; dt <= 3; dt++) {
      const t = ((tg + dt) % 180 + 180) % 180;
      acc[t * NR + Math.round(x * COS[t] + y * SIN[t]) + D] += Math.min(mag[o], 3 * thr);   // capped: a black stripe must not drown the card's own edge
    }
  }
  const peaks = [];
  let amax = 0;
  for (let i = 0; i < acc.length; i++) amax = Math.max(amax, acc[i]);
  for (let t = 0; t < 180; t++) for (let r = 2; r < NR - 2; r++) {
    const v = acc[t * NR + r];
    if (v < 0.12 * amax) continue;
    let isMax = true;
    for (let dt = -3; dt <= 3 && isMax; dt++) for (let dr = -3; dr <= 3; dr++) {
      if (!dt && !dr) continue;
      let tt = t + dt, rr = r + dr;
      if (tt < 0) { tt += 180; rr = 2 * D - rr; } else if (tt >= 180) { tt -= 180; rr = 2 * D - rr; }
      if (rr < 0 || rr >= NR) continue;
      const u = acc[tt * NR + rr];
      if (u > v || (u === v && (dt < 0 || (dt === 0 && dr < 0)))) { isMax = false; break; }
    }
    if (isMax) peaks.push({t, r: r - D, v});
  }
  peaks.sort((a, b) => b.v - a.v);
  const lines = peaks.slice(0, 40).map(p => ({c: COS[p.t], s: SIN[p.t], r: p.r, t: p.t}));
  // edge support of a segment (downscaled pixels): share of points with a strong gradient across it
  const support = (a, b) => {
    const d = v2(a, b), L = len2(d), u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
    let hit = 0, N = 0;
    for (let f = 0.12; f <= 0.88 + 1e-9; f += 0.76 / 29) {
      N++;
      const p = lerp2(a, b, f);
      for (let k = -2; k <= 2; k++) {
        const x = Math.round(p[0] + n[0] * k), y = Math.round(p[1] + n[1] * k);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        const o = y * w + x, m = mag[o];
        if (m >= thr && Math.abs(gxA[o] * n[0] + gyA[o] * n[1]) >= 0.85 * Math.hypot(gxA[o], gyA[o])) { hit++; break; }
      }
    }
    return hit / N;
  };
  // pairs of near-parallel lines a card's width or length apart
  const sS = span * s, pairs = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j], dt = Math.abs(a.t - b.t);
    let sep;
    if (dt <= 12) sep = Math.abs(a.r - b.r); else if (dt >= 168) sep = Math.abs(a.r + b.r); else continue;
    if (sep > 0.4 * sS && sep < 2.0 * sS) pairs.push([a, b, sep]);
  }
  const cs = [cen[0] - X0, cen[1] - Y0].map(v => v * s);
  let best = null;
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const [a, b] = pairs[i], [c, d] = pairs[j];
    const ang = Math.abs(((a.t - c.t) % 180 + 180) % 180 - 90);
    if (ang > 30) continue;
    const q = [lineX(a, c), lineX(c, b), lineX(b, d), lineX(d, a)];
    if (q.some(p => !p || p[0] < 0 || p[1] < 0 || p[0] >= w || p[1] >= h)) continue;
    const L = [0, 1, 2, 3].map(k => len2(v2(q[k], q[(k + 1) % 4])));
    const l1 = (L[0] + L[2]) / 2, l2 = (L[1] + L[3]) / 2, lo = Math.max(l1, l2), sh = Math.min(l1, l2);
    if (lo / sh < 1.3 || lo / sh > 1.95 || lo < 0.9 * sS || lo > 1.9 * sS) continue;
    const mid = q.reduce((t, p) => [t[0] + p[0] / 4, t[1] + p[1] / 4], [0, 0]);
    if (len2(v2(mid, cs)) > 0.8 * sS) continue;
    const sup = [0, 1, 2, 3].map(k => support(q[k], q[(k + 1) % 4]));
    if (Math.min(...sup) < 0.2) continue;
    const score = sup.reduce((x, y) => x + y, 0) / 4 - 0.4 * Math.abs(Math.log(lo / sh / (CARD.w / CARD.h)));
    if (!best || score > best.score) best = {q, sup, score};
  }
  if (!best || best.score < 0.45) return null;
  // The stripe on the back of a card, or a printed band, makes a strong edge parallel to the card's own edge a few mm
  // inside it. The card's edge is the outermost: move each side out to a parallel line up to 18% of the short side
  // further out that the image supports.
  {
    const q = best.q, mid = q.reduce((t, p) => [t[0] + p[0] / 4, t[1] + p[1] / 4], [0, 0]);
    const side = k => { const a = q[k], b = q[(k + 1) % 4], n0 = unit2([-(b[1] - a[1]), b[0] - a[0]]), out = dot([...v2(mid, a), 0], [...n0, 0]) > 0 ? n0 : [-n0[0], -n0[1]]; return {c: out[0], s: out[1], r: out[0] * a[0] + out[1] * a[1]}; };
    const short = Math.min(len2(v2(q[0], q[1])) + len2(v2(q[2], q[3])), len2(v2(q[1], q[2])) + len2(v2(q[3], q[0]))) / 2;
    const L = [0, 1, 2, 3].map(side);
    for (let k = 0; k < 4; k++) {
      let far = null;
      for (const l of lines) {
        const dt = Math.acos(Math.min(1, Math.abs(l.c * L[k].c + l.s * L[k].s))) * 180 / Math.PI;
        if (dt > 4) continue;
        const same = l.c * L[k].c + l.s * L[k].s > 0, ll = same ? l : {c: -l.c, s: -l.s, r: -l.r}, off = ll.r - L[k].r;
        if (off < 1.5 || off > 0.18 * short || (far && off <= far.off)) continue;
        const M = L.map((x, i) => i === k ? ll : x), nq = [lineX(M[3], M[0]), lineX(M[0], M[1]), lineX(M[1], M[2]), lineX(M[2], M[3])];
        if (nq.some(p => !p || p[0] < 0 || p[1] < 0 || p[0] >= w || p[1] >= h)) continue;
        if (support(nq[k], nq[(k + 1) % 4]) < 0.5) continue;
        // the strip between the two lines must be card, not skin: unlike the skin just past the new line (a wrist
        // crease or a palm line parallel to the card's edge passes the other tests)
        const band = [], outside = [];
        for (let f = 0.2; f <= 0.8 + 1e-9; f += 0.05) {
          const a = lerp2(q[k], q[(k + 1) % 4], f), o0 = [L[k].c, L[k].s];
          for (const [list, dd] of [[band, off / 2], [outside, off + 3]]) {
            const x = Math.round(a[0] + o0[0] * dd), y = Math.round(a[1] + o0[1] * dd);
            if (x >= 0 && y >= 0 && x < w && y < h) list.push([ch[0][y * w + x], ch[1][y * w + x], ch[2][y * w + x]]);
          }
        }
        const mean = l => [0, 1, 2].map(c => l.reduce((z, v) => z + v[c], 0) / (l.length || 1));
        if (band.length >= 5 && outside.length >= 5 && norm(sub(mean(band), mean(outside))) >= 30) far = {off, l: ll};
      }
      if (far) L[k] = far.l;
    }
    best.q = [lineX(L[3], L[0]), lineX(L[0], L[1]), lineX(L[1], L[2]), lineX(L[2], L[3])];
    if (best.q.some(p => !p)) return null;
  }
  // fine: every side at full resolution
  const rgb = (X, Y) => {                                       // bilinear RGB
    const x = Math.min(W - 2, Math.max(0, X)), y = Math.min(H - 2, Math.max(0, Y)), xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
    const o = (yi * W + xi) * 4, o2 = o + W * 4;
    return [0, 1, 2].map(k => img[o + k] * (1 - fx) * (1 - fy) + img[o + 4 + k] * fx * (1 - fy) + img[o2 + k] * (1 - fx) * fy + img[o2 + 4 + k] * fx * fy);
  };
  const full = best.q.map(p => [X0 + (p[0] + 0.5) / s - 0.5, Y0 + (p[1] + 0.5) / s - 0.5]);
  const hw = Math.max(8, 4 / s), fitted = [], ptsAll = [];
  for (let k = 0; k < 4; k++) {
    const a = full[k], b = full[(k + 1) % 4], d = v2(a, b), L = len2(d), u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
    const pts = [], step = Math.max(1.5, L / 120);
    for (let t = 0.1 * L; t <= 0.9 * L; t += step) {
      const p = [a[0] + u[0] * t, a[1] + u[1] * t], prof = [];
      for (let e = -hw; e <= hw + 1e-9; e += 0.5) prof.push([e, rgb(p[0] + n[0] * e, p[1] + n[1] * e)]);
      const mean = (lo, hi) => { const sel = prof.filter(x => x[0] >= lo && x[0] <= hi); return [0, 1, 2].map(c => sel.reduce((z, x) => z + x[1][c], 0) / sel.length); };
      const cin = mean(-hw, -hw / 2), cout = mean(hw / 2, hw), df = sub(cout, cin), con = norm(df);
      if (con < 20) continue;
      let prev = null, at = null;
      for (const [e, c] of prof) {
        if (e < -hw / 2) continue;
        if (e > hw / 2) break;
        const f = dot(sub(c, cin), df) / (con * con);
        if (prev && prev[1] < 0.5 && f >= 0.5) { at = prev[0] + (0.5 - prev[1]) / ((f - prev[1]) || 1e-9) * 0.5; break; }
        prev = [e, f];
      }
      if (at != null) pts.push([p[0] + n[0] * at, p[1] + n[1] * at]);
    }
    // straight line through the points (total least squares), dropping points off it (corners, a covering finger)
    let use = pts, line = null;
    for (let it = 0; it < 4 && use.length >= 8; it++) {
      const m = use.reduce((z, p) => [z[0] + p[0] / use.length, z[1] + p[1] / use.length], [0, 0]);
      let sxx = 0, sxy = 0, syy = 0;
      for (const p of use) { const dx = p[0] - m[0], dy = p[1] - m[1]; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), nn = [-Math.sin(th), Math.cos(th)];
      line = {c: nn[0], s: nn[1], r: nn[0] * m[0] + nn[1] * m[1]};
      const res = pts.map(p => Math.abs(p[0] * line.c + p[1] * line.s - line.r)), lim = Math.max(0.7, 3 * 1.4826 * median(use.map(p => Math.abs(p[0] * line.c + p[1] * line.s - line.r))));
      use = pts.filter((p, i) => res[i] <= lim);
    }
    if (!line || use.length < 8 || use.length < 0.25 * (0.8 * L / step)) return null;
    fitted.push(line); ptsAll.push(use);
  }
  const q = [lineX(fitted[3], fitted[0]), lineX(fitted[0], fitted[1]), lineX(fitted[1], fitted[2]), lineX(fitted[2], fitted[3])];
  if (q.some((p, k) => !p || len2(v2(p, full[k])) > Math.max(12, 6 / s))) return null;
  return {corners: orderCard(q), support: best.sup, pts: ptsAll, lines: fitted};
}

// Card pose for camera K ([fx, fy, cx, cy]): R, t (card mm -> camera mm), pixel error, the card plane {n, d} (n toward
// the camera, d its distance: n·p + d = 0 on the card), tilt from facing the camera (degrees), and the plane
// measureFrame needs, the back of the hand: CARD_PALM_T behind the card.
function cardPose(corners, K) {
  const pose = poseFromMat(CARD_OBJ, corners, K);
  if (!pose) return null;
  const {R, t} = pose, r3 = [R[0][2], R[1][2], R[2][2]], n = r3.map(x => -x), d = dot(r3, t);
  if (!(d > 0)) return null;
  const rms = Math.sqrt(CARD_OBJ.reduce((z, P, k) => { const q = camToPx(matToCam(R, t, P), K); return z + (q[0] - corners[k][0]) ** 2 + (q[1] - corners[k][1]) ** 2; }, 0) / 4);
  return {R, t, rms, n, d, tilt: Math.acos(Math.min(1, Math.abs(n[2]))) * 180 / Math.PI, plane: {n, d: d + CARD_PALM_T}};
}

// Focal length (pixels) of one card view, principal point at (cx, cy), square pixels: from a homography H (card mm ->
// pixels), r1 and r2 of the rotation must be perpendicular and of equal length. Needs the card turned away from facing
// the camera; returns null when that leaves f undetermined.
function focalOfCard(corners, cx, cy) {
  const S = 1000, px = corners.map(p => [(p[0] - cx) / S, (p[1] - cy) / S]);
  const A = [...Array(8)].map(() => new Array(8).fill(0)), b = new Array(8).fill(0);
  for (let i = 0; i < 4; i++) {
    const X = CARD_OBJ[i][0] / 50, Y = CARD_OBJ[i][1] / 50, x = px[i][0], y = px[i][1];
    for (const [row, rhs] of [[[X, Y, 1, 0, 0, 0, -x * X, -x * Y], x], [[0, 0, 0, X, Y, 1, -y * X, -y * Y], y]])
      for (let a = 0; a < 8; a++) { b[a] += row[a] * rhs; for (let c = 0; c < 8; c++) A[a][c] += row[a] * row[c]; }
  }
  const hv = solveLin(A, b);
  if (!hv) return null;
  const [h11, h12, , h21, h22, , h31, h32] = hv;
  const a1 = h11 * h12 + h21 * h22, b1 = h31 * h32, a2 = h11 * h11 + h21 * h21 - h12 * h12 - h22 * h22, b2 = h31 * h31 - h32 * h32;
  const u = -(a1 * b1 + a2 * b2) / (b1 * b1 + b2 * b2 || 1e-30);  // u = f² (in units of S)
  return u > 0 ? Math.sqrt(u) * S : null;
}
// A webcam's focal length from the cards of many frames: each view's estimate, kept only when moving every corner by
// half a pixel changes it by less than 4%; the median of 3 or more. Returns {f, n} or null.
function focalFromCards(cornerSets, cx, cy) {
  const fs = [];
  for (const c of cornerSets) {
    const f = focalOfCard(c, cx, cy);
    if (!f) continue;
    const jit = [];
    for (let k = 0; k < 8; k++) {
      const cc = c.map((p, i) => [p[0] + 0.5 * Math.cos(k * 0.79 + i * 1.7), p[1] + 0.5 * Math.sin(k * 0.79 + i * 2.3)]), g = focalOfCard(cc, cx, cy);
      jit.push(g ? Math.abs(g - f) / f : 1);
    }
    if (Math.max(...jit) < 0.04) fs.push(f);
  }
  return fs.length >= 3 ? {f: median(fs), n: fs.length} : null;
}
