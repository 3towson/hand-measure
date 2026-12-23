// ------------------------------------------------------------------ finger thickness from the side
// The flat palm-up hand shows how wide each finger is; its thickness needs a view from the side. With the hand standing
// on its little-finger edge and the camera above, a finger shows its thickness as its outline. Index and middle are held
// straight one at a time ('index', 'middle'). Few people can hold the ring finger straight with the others curled (the owner,
// 2026-12-23), and the hand hides it and the little finger; so these two are bent at the knuckles instead, away from the
// straight index and middle: one picture shows both, almost to the base ('fan'). The thumb is turned a quarter against the
// other fingers: the flat hand shows its side, the standing hand its nail.
// SIDE_VIEWS says which recorded poses show which size of which finger; everything below reads it from there. ('ring' and
// 'little', one straight finger each, are in the recordings of version 9 and before.)
const SIDE_VIEWS = {
  index: {width: ['flat'], thickness: ['index']}, middle: {width: ['flat'], thickness: ['middle']}, ring: {width: ['flat'], thickness: ['fan', 'ring']},
  little: {width: ['flat'], thickness: ['fan', 'little']}, thumb: {width: ['thumb'], thickness: ['flat']},
};
// Sizes are taken at fixed distances from the fingertip (mm), so that width and thickness belong to the same spot.
const SIDE_AT = Array.from({length: 31}, (_, i) => 5 + 2.5 * i);
const SIDE_JUMP = 1.5;        // mm between two neighbouring spots; a finger itself changes by up to 1.2 (the thumb's pad)
// Whether the outline has left the finger at a spot: no size before it, a jump, or (past the pad) a sudden narrowing, which is
// the narrow gap beside the next finger, not this one.
const sideLeft = (at, mm, before) => at > 15 && (before == null || mm == null || Math.abs(mm - before) > SIDE_JUMP || (at > 30 && before - mm > 0.9));
const SIDE_BENT = 14;         // degrees a finger of the fan is bent away from straight, at least
const SIDE_SHAKE = 0.6;       // sd (mm) of one spot over the frames of a pose; a still hand gave 0.05-0.42
// How high a finger's centre lies above the table with the hand on its edge, as a share of the distance between the index
// and little knuckles on the flat hand (SIDE_SPAN: the owner's, mm). LiDAR on the finger itself is not used: it often lets a
// finger fade into the table towards its tip (height 5 mm where the finger was at 55), which made it up to 13% too thick
// and had right poses refused as wrong ones. Over 12 takes of one index finger the thickness 15 mm from the tip varied by
// 0.6 mm (sd) with LiDAR's height and by 0.2 with this one. 10 mm off in height is about 0.4 mm of thickness. SIDE_FAN: the
// same in the fan, where the knuckles stand one above the other. From the takes where LiDAR did see the finger; the ring finger
// comes out the same (within 0.2 mm) in the fan and held straight.
const SIDE_HEIGHT = {index: 0.95, middle: 0.75, ring: 0.41, little: 0.16}, SIDE_FAN = {ring: 0.58, little: 0.30}, SIDE_SPAN = 61;
// Thickness over width near the fingertip (7.5-17.5 mm from it): a pose that shows the nail gives the finger's width, so
// both are the same size. One hand so far: right poses 0.85-0.89 (little finger 0.92-0.97), wrong ones 0.92-1.02 (1.08-1.17).
// Between SIDE_MAYBE and SIDE_NAIL the fist decides: standing on its edge it was 59-72 mm high, lying 49-53. The thumb is
// nearly as thick as it is wide and lies on the fist, where LiDAR is good.
const SIDE_NAIL = {index: 0.95, middle: 0.95, ring: 0.95, little: 0.985, thumb: 0.97}, SIDE_MAYBE = 0.91;
const SIDE_TIP = [1, 2, 3, 4, 5];                                     // the spots of SIDE_AT where the two are compared
// Of the flat hand's tracked points the knuckles and joints are needed; Vision gives one it does not see as [0, 0, 0], and
// a knuckle in the picture's corner made the hand several times too wide. The app asks as much of a scan's points. (On the
// owner's 108 flat frames the least sure of them had 0.80.)
const SIDE_SURE = 0.3;
const SIDE_LYING = 0.92, SIDE_LIFTED = 1.4;                          // the fist's height over the span: below the one it lies, above the other it is off the table

// A picture stores brightness curved (sRGB); light itself adds up straight.
const toLight = x => ((x / 255 + 0.055) / 1.055) ** 2.4, fromLight = x => 255 * (1.055 * x ** (1 / 2.4) - 0.055);
// Distance (px) from p along the unit vector d to where the light in the red channel falls half way from skin to table, or
// null. Half way in light, not in the stored numbers: a blurred edge lets half the light through at the edge itself, and half
// the stored number lies about 0.2 mm farther out (found 2026-12-23: every circumference came out 1-2 mm above the tape).
// Needs a dark, plain table.
function sideEdge(img, W, H, p, d, reach) {
  const v = [];
  for (let t = 0; t < reach; t += 0.5) {
    const x = Math.min(W - 1.001, Math.max(0, p[0] + d[0] * t)), y = Math.min(H - 1.001, Math.max(0, p[1] + d[1] * t));
    const j = x | 0, i = y | 0, fx = x - j, fy = y - i, o = (i * W + j) * 4, q = o + W * 4;
    v.push(img[o] * (1 - fx) * (1 - fy) + img[o + 4] * fx * (1 - fy) + img[q] * (1 - fx) * fy + img[q + 4] * fx * fy);
  }
  const skin = median(v.slice(0, 16)), k = v.findIndex(x => x < 0.55 * skin);        // a smudged lens lights up the gap between two fingers to half the skin's level
  if (skin < 60 || k < 8) return null;
  const table = pct(v.slice(k, k + 36), 25);                       // the darker part: the gap to the next finger can be narrow
  const half = fromLight((toLight(median(v.slice(Math.max(0, k - 28), Math.max(1, k - 12)))) + toLight(table)) / 2);
  let c = Math.max(0, k - 16);
  while (c < v.length && v[c] >= half) c++;
  if (c === v.length) return null;
  return c === 0 ? 0 : 0.5 * (c - 1 + (v[c - 1] - half) / Math.max(1e-6, v[c - 1] - v[c]));
}
// From a rough tip, direction u (towards the tip) and half width (px): the finger's axis and tip from its own outline.
function sideOutline(img, W, H, tip, u, half0) {
  u = unit2(u);
  const edge = (p, d, reach) => sideEdge(img, W, H, p, d, reach);
  for (let it = 0; it < 3; it++) {
    const n = [-u[1], u[0]], mid = [];
    for (let b = 0; b < 28; b++) {
      const r = (0.8 + 0.1 * b) * half0, p = [tip[0] - u[0] * r, tip[1] - u[1] * r];
      // the point can lie beside the finger's middle (a tracked tip near its edge): then from a little to either side
      for (const k of [0, 0.4, -0.4, 0.8, -0.8]) {
        const q = [p[0] + n[0] * k * half0, p[1] + n[1] * k * half0], a = edge(q, n, 2.2 * half0), c = edge(q, [-n[0], -n[1]], 2.2 * half0);
        if (a != null && c != null && a + c < 2.9 * half0) { mid.push([q[0] + n[0] * (a - c) / 2, q[1] + n[1] * (a - c) / 2]); break; }
      }
    }
    if (mid.length < 10) return null;
    const m = [0, 1].map(i => mid.reduce((s, q) => s + q[i], 0) / mid.length);
    let xx = 0, xy = 0, yy = 0;
    for (const q of mid) { const x = q[0] - m[0], y = q[1] - m[1]; xx += x * x; xy += x * y; yy += y * y; }
    const ang = 0.5 * Math.atan2(2 * xy, xx - yy), w = [Math.cos(ang), Math.sin(ang)], s = w[0] * u[0] + w[1] * u[1] > 0 ? 1 : -1;
    u = [w[0] * s, w[1] * s];
    const along = (tip[0] - m[0]) * u[0] + (tip[1] - m[1]) * u[1] - 1.2 * half0, base = [m[0] + u[0] * along, m[1] + u[1] * along];
    const ends = [-0.4, -0.2, 0, 0.2, 0.4].map(k => edge([base[0] - u[1] * k * half0, base[1] + u[0] * k * half0], u, 4 * half0)).filter(x => x != null);
    if (!ends.length) return null;
    const e = Math.max(...ends);
    tip = [base[0] + u[0] * e, base[1] + u[1] * e];
  }
  return {tip, u};
}
// Finger poses: the hand tracker is no help with a hand seen from the side, so the fingers are found in the skin itself.
// Skin is told from the table by its colour: on the first real recording the striped desk beyond the mouse pad was as
// bright as skin, and 8 right poses were refused because its edge was taken for the fingertip.
// The hand in the picture, on a grid of S px: the largest piece of skin that comes into the frame drawn on the screen (box,
// image pixels) from the hand's side (large image x). It may leave the frame sideways and by 120 px beyond the fingertips.
function sideSkin(img, W, H, box) {
  const xs = box.map(q => q[0]), ys = box.map(q => q[1]), S = 4, w = W / S | 0, h = H / S | 0;
  const skin = (i, j) => { const o = (i * S * W + j * S) * 4; return img[o] > 95 && img[o] - img[o + 2] > 25; };
  const x0 = Math.max(0, (Math.min(...xs) - 120) / S) | 0, x1 = Math.min(w - 1, Math.max(...xs) / S) | 0, y0 = Math.max(0, Math.min(...ys) / S) | 0, y1 = Math.min(h - 1, Math.max(...ys) / S) | 0;
  const seen = new Uint8Array(w * h);
  let best = null, id = 0;
  for (let j = x1; j > x0 && !best; j--) for (let i = y0; i <= y1; i++) {
    if (seen[i * w + j] || !skin(i, j)) continue;
    const todo = [i * w + j]; let n = 0; seen[todo[0]] = ++id;
    while (todo.length) {
      const o = todo.pop(), a = o / w | 0, b = o - a * w; n++;
      for (const [c, d] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (c >= 0 && c < h && d >= x0 && d <= x1 && !seen[c * w + d] && skin(c, d)) { seen[c * w + d] = id; todo.push(c * w + d); }
    }
    if (n > 600 && (!best || n > best.n)) best = {n, id};             // 600 cells: about a fingertip and a half
    if (id > 250) return null;
  }
  return best && {S, w, h, x0, x1, is: (i, j) => i >= 0 && i < h && j >= 0 && j < w && seen[i * w + j] === best.id};
}
// One straight finger, the others curled: the hand's end nearest the top of the screen (small image x).
function sideRoughTip(img, W, H, box) {
  const s = sideSkin(img, W, H, box);
  if (!s) return null;
  const {S, h, x0, x1} = s, runsAt = j => { const runs = []; for (let i = 0; i < h; i++) if (s.is(i, j)) { const r = runs[runs.length - 1]; if (r && i - r[1] <= 1) r[1] = i; else runs.push([i, i]); } return runs; };
  let first = x0;
  while (first < x1 && runsAt(first).reduce((n, r) => n + r[1] - r[0] + 1, 0) < 6) first++;
  // from there towards the hand: runs of skin across, each next to the one before
  const pts = []; let at = null;
  for (let j = first + 7; j < Math.min(first + 58, x1); j += 2) {
    const cand = runsAt(j).map(r => ({mid: (r[0] + r[1] + 1) / 2 * S, size: (r[1] - r[0] + 1) * S})).filter(r => r.size > 8);
    if (!cand.length) continue;
    const near = at == null ? cand.reduce((a, b) => b.size > a.size ? b : a) : cand.reduce((a, b) => Math.abs(b.mid - at) < Math.abs(a.mid - at) ? b : a);
    if (near.size > 170) break;                                      // the hand, or a curled finger beside it
    pts.push([j * S, near.mid, near.size]); at = near.mid;
  }
  if (pts.length < 5) return null;
  const line = fitLine(pts.map(p => p[0]), pts.map(p => p[1]));
  return {tip: [first * S, line[0] + line[1] * first * S], u: [-1, -line[1]], half: median(pts.map(p => p[2])) / 2};
}
// Every fingertip of the hand: the ends of the skin farthest from the wrist, walking inside the skin. {tip, u (towards the
// tip), half} in image pixels; turn: how far it points from the top of the screen towards the palm's side (degrees).
function sideTips(s) {
  const {S, w, h, x1, is} = s, far = new Int32Array(w * h).fill(-1), buckets = [[]], around = [[1, 0, 5], [-1, 0, 5], [0, 1, 5], [0, -1, 5], [1, 1, 7], [1, -1, 7], [-1, 1, 7], [-1, -1, 7]];
  for (let i = 0; i < h; i++) if (is(i, x1)) { far[i * w + x1] = 0; buckets[0].push(i * w + x1); }
  const order = [];
  for (let d = 0; d < buckets.length; d++) for (const o of buckets[d] || []) {
    if (far[o] !== d) continue;
    order.push(o);
    const a = o / w | 0, b = o - a * w;
    for (const [e, g, c] of around) if (is(a + e, b + g)) { const q = (a + e) * w + b + g; if (far[q] < 0 || far[q] > d + c) { far[q] = d + c; (buckets[d + c] = buckets[d + c] || []).push(q); } }
  }
  const tips = [], R = 12;
  for (const o of order.reverse()) {
    const a = o / w | 0, b = o - a * w;
    if (tips.some(t => Math.abs(t.a - a) <= R && Math.abs(t.b - b) <= R)) continue;
    let top = true;
    for (let i = Math.max(0, a - R); top && i <= Math.min(h - 1, a + R); i++) for (let j = Math.max(0, b - R); j <= Math.min(w - 1, b + R); j++) if (is(i, j) && far[i * w + j] > far[o]) { top = false; break; }
    if (!top) continue;
    // the skin within 27 cells of the tip, in slices across: its middle and size 11 and 25 cells down
    const near = new Set([o]), todo = [o], slice = {11: [0, 0, 0], 25: [0, 0, 0]};
    while (todo.length) {
      const q = todo.pop(), c = q / w | 0, d = q - c * w, back = (far[o] - far[q]) / 5;
      for (const [k, v] of Object.entries(slice)) if (Math.abs(back - k) <= 2) { v[0]++; v[1] += c; v[2] += d; }
      for (const [e, g] of around.slice(0, 4)) { const n = (c + e) * w + d + g; if (is(c + e, d + g) && !near.has(n) && far[n] >= far[o] - 135) { near.add(n); todo.push(n); } }
    }
    const [p, q] = [slice[11], slice[25]].map(v => ({size: v[0] / 4.6, at: [(v[2] / v[0] + 0.5) * S, (v[1] / v[0] + 0.5) * S]}));      // a slice 2 cells to either side
    if (!(p.size > 7 && p.size < 28 && q.size > 7 && q.size < 32)) continue;                                                      // not a finger: too thick, or an edge of the palm
    const u = unit2(v2(q.at, p.at));
    tips.push({a, b, tip: [p.at[0] + u[0] * 11 * S, p.at[1] + u[1] * 11 * S], u, half: p.size * S / 2, turn: Math.atan2(u[1], -u[0]) * 180 / Math.PI, at: p.at});
  }
  return tips;
}
// The fan: index and middle straight, ring and little bent at the knuckles towards the palm, each farther than the one before,
// so that both stand free of the others. {ring, little}, each as from sideRoughTip. The thumb, on top of the hand and
// much nearer the camera, can point the same way.
function sideFan(tips, W, H, depth, K, pl, span) {
  const high = q => { const c = Math.floor(q[0] / W * depth.w), r = Math.floor(q[1] / H * depth.h); return to3d(q, 0, K, pl)[2] - depth.data[r * depth.w + c]; };
  const bent = tips.filter(t => t.turn > SIDE_BENT && t.turn < 150 && high(t.at) < 1.15 * (span || SIDE_SPAN)).sort((a, b) => b.turn - a.turn);
  return {...(bent[0] && bent[0].turn > 60 ? {little: bent[0]} : {}), ...(bent[1] && bent[0].turn - bent[1].turn > 25 && bent[1].turn > SIDE_BENT + 4 ? {ring: bent[1]} : {})};
}
function fitLine(x, y) {                                         // y = a + b x, least squares
  const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0; return [my - b * mx, b];
}
// The table: LiDAR points where the picture is dark.
function sideTable(img, W, H, depth, K) {
  const {w, h, data} = depth, pts = [];
  for (let i = 1; i < h; i += 3) for (let j = 1; j < w; j += 3) {
    const Z = data[i * w + j], u = (j + 0.5) * W / w, v = (i + 0.5) * H / h;
    if (Z > 100 && Z < 900 && img[((v | 0) * W + (u | 0)) * 4] < 70) pts.push([(u - K[2]) / K[0] * Z, (v - K[3]) / K[1] * Z, Z]);
  }
  return fitPlane(pts);
}
// The size across (mm) of a tube whose two edges are seen along rays r1 and r2: centre is a point on its axis, axis its
// direction. Exact for a round tube anywhere in the picture: away from the middle the picture is stretched, which made
// a thumb 3-4% too thick when its outline was simply scaled by the distance.
function tubeWidth(r1, r2, centre, axis) {
  const across = v => { const k = dot(v, axis); return sub(v, axis.map(x => x * k)); }, a = across(r1), b = across(r2);
  return 2 * norm(across(centre)) * Math.sin(Math.acos(Math.min(1, dot(a, b) / (norm(a) * norm(b)))) / 2);
}
// How high the fist stands: LiDAR on the skin in the hand's half of the on-screen frame, a surface large enough for it.
function sideFist(img, W, H, depth, K, pl, box) {
  const {w, h, data} = depth, xs = box.map(q => q[0]), ys = box.map(q => q[1]), x1 = Math.max(...xs), x0 = (Math.min(...xs) + x1) / 2, v = [];
  for (let i = Math.max(0, Math.min(...ys) / H * h) | 0; i < Math.min(h, Math.max(...ys) / H * h); i++) for (let j = Math.max(0, x0 / W * w) | 0; j < Math.min(w, x1 / W * w); j++) {
    const q = [(j + 0.5) * W / w, (i + 0.5) * H / h], o = ((q[1] | 0) * W + (q[0] | 0)) * 4;
    if (img[o] > 95 && img[o] - img[o + 2] > 25) v.push(to3d(q, 0, K, pl)[2] - data[i * w + j]);
  }
  return v.length > 50 ? median(v) : null;
}
// Sizes across a finger seen from the side, followed from its tip along its own middle, so it may be bent. depth(q): how far
// its centre is at a point of the picture. {w: [mm at SIDE_AT, null where not seen], lines}.
function sideAlong(img, W, H, K, tip, u, half, depth) {
  const w = SIDE_AT.map(() => null), lines = [], mids = [[...tip, 0]];
  let p = tip, d = [-u[0], -u[1]], s = 0;
  const cross = (q, d) => { const n = [-d[1], d[0]], a = sideEdge(img, W, H, q, n, 2.2 * half), c = sideEdge(img, W, H, q, [-n[0], -n[1]], 2.2 * half);
    return a == null || c == null ? null : {mid: [q[0] + n[0] * (a - c) / 2, q[1] + n[1] * (a - c) / 2], e: [[q[0] + n[0] * a, q[1] + n[1] * a], [q[0] - n[0] * c, q[1] - n[1] * c]]}; };
  for (let k = 0; k < SIDE_AT.length; k++) {
    const step = (SIDE_AT[k] - s) * K[0] / depth(p);
    let q = [p[0] + d[0] * step, p[1] + d[1] * step], r = null;
    for (let it = 0; it < 2; it++) {                                 // across the way the middle runs over the last 10 mm
      r = cross(q, d); if (!r) break;
      q = r.mid; const b = mids[Math.max(0, mids.length - 4)]; if (SIDE_AT[k] - b[2] >= 7.5) d = unit2(v2(b, q));
    }
    if (!r) { if (SIDE_AT[k] > 15) break; p = [p[0] + d[0] * step, p[1] + d[1] * step]; s = SIDE_AT[k]; continue; }
    const at = x => ray(x[0], x[1], K).map(v => v * depth(x)), axis = sub(at([q[0] + d[0] * 25, q[1] + d[1] * 25]), at(q)), l = norm(axis);
    const mm = tubeWidth(ray(...r.e[0], K), ray(...r.e[1], K), at(q), axis.map(x => x / l));
    // the outline ends where it meets the hand or another finger: a jump, or no edge
    if (sideLeft(SIDE_AT[k], mm, w[k - 1])) break;
    w[k] = mm; lines.push(r.e); mids.push([...q, SIDE_AT[k]]); p = q; s = SIDE_AT[k];
  }
  return {w, lines};
}
// One frame: {views: {finger: {w: [mm at SIDE_AT, null where not seen], lines}}, fist, span}. The outline gives an angle; the
// distance turns it into mm. It comes from the table plane and how high the finger's centre lies above it: FH on the flat
// hand, SIDE_HEIGHT times span (mm between the index and little knuckles, from the flat hand) on its edge. Only the thumb,
// lying on the fist, has it from LiDAR along its middle: that gives its near side, and the outline lies half a thumb behind it.
function measureSideFrame(img, W, H, depth, K, fr, span) {
  const pl = sideTable(img, W, H, depth, K), out = {};
  if (!pl) return {error: 'หาพื้นโต๊ะไม่เจอ'};
  const flat = fr.pose === 'flat', lm = fr.lmc || [];
  if (flat && lm.length !== 21) return {error: 'ไม่เห็นมือแบนทั้งมือ'};
  if (flat && lm.some((p, i) => i > 1 && !(p[2] > SIDE_SURE))) return {error: 'เห็นข้อนิ้วไม่ครบ'};
  const skin = sideSkin(img, W, H, fr.box), tips = skin ? sideTips(skin) : [];
  if (fr.pose === 'fan') for (const [f, start] of Object.entries(sideFan(tips, W, H, depth, K, pl, span))) {
    const o = sideOutline(img, W, H, start.tip, start.u, start.half);
    if (o) out[f] = sideAlong(img, W, H, K, o.tip, o.u, start.half, q => to3d(q, SIDE_FAN[f] * (span || SIDE_SPAN), K, pl)[2]);
  }
  for (const f of flat ? Object.keys(SIDE_VIEWS) : fr.pose === 'fan' ? [] : [fr.pose]) {
    const id = FINGERS[f];
    // the flat hand: the fingertip in the skin nearest to the tracked one, which can lie well beside the finger's middle
    const near = flat && tips.reduce((a, b) => !a || len2(v2(b.tip, lm[id[3]])) < len2(v2(a.tip, lm[id[3]])) ? b : a, null);
    const start = !flat ? sideRoughTip(img, W, H, fr.box) : near && len2(v2(near.tip, lm[id[3]])) < 90 ? near : {tip: lm[id[3]], u: v2(lm[id[2]], lm[id[3]]), half: 0.15 * len2(v2(lm[5], lm[17]))};
    const o = start && sideOutline(img, W, H, start.tip, start.u, start.half), reach = 2.2 * (flat ? 0.15 * len2(v2(lm[5], lm[17])) : start ? start.half : 0);
    if (!o) continue;
    if (!flat && f !== 'thumb') { out[f] = sideAlong(img, W, H, K, o.tip, o.u, start.half, q => to3d(q, SIDE_HEIGHT[f] * (span || SIDE_SPAN), K, pl)[2]); continue; }
    const {tip, u} = o, n = [-u[1], u[0]], tableZ = q => to3d(q, 0, K, pl)[2], perMm = K[0] / tableZ(tip);
    const at = (s, z) => [tip[0] - u[0] * s * K[0] / z, tip[1] - u[1] * s * K[0] / z];
    let centre = q => to3d(q, flat ? FH[f] : SIDE_HEIGHT[f] * (span || SIDE_SPAN), K, pl)[2];
    if (f === 'thumb') {
      const s = [], z = [];
      for (let mm = 6; mm < 62; mm += 2) {
        const p = [tip[0] - u[0] * mm * perMm, tip[1] - u[1] * mm * perMm], c = Math.floor(p[0] / W * depth.w), r = Math.floor(p[1] / H * depth.h), v = [];
        for (let i = r - 1; i <= r + 1; i++) for (let j = c - 1; j <= c + 1; j++) if (i >= 0 && j >= 0 && i < depth.h && j < depth.w) v.push(depth.data[i * depth.w + j]);
        if (v.length) { s.push(mm); z.push(median(v)); }
      }
      let keep = s.map((_, i) => i), line = null;
      for (let it = 0; it < 4 && keep.length >= 8; it++) { line = fitLine(keep.map(i => s[i]), keep.map(i => z[i])); keep = s.map((_, i) => i).filter(i => Math.abs(line[0] + line[1] * s[i] - z[i]) < 4); }
      if (!line) continue;
      centre = (q, mm, w) => line[0] + line[1] * mm + (w || 16) / 2;
    }
    const w = SIDE_AT.map(() => null), lines = [];
    for (let k = 0; k < SIDE_AT.length; k++) {
      let z = tableZ(tip), mm = null, e = null;
      const point = s => { const q = at(s, z); return ray(q[0], q[1], K).map(x => x * centre(q, s, mm)); };
      for (let it = 0; it < 4; it++) {
        const p = at(SIDE_AT[k], z), a = sideEdge(img, W, H, p, n, reach), c = sideEdge(img, W, H, p, [-n[0], -n[1]], reach);
        if (a == null || c == null) { mm = null; break; }
        z = centre(p, SIDE_AT[k], mm);
        e = [[p[0] + n[0] * a, p[1] + n[1] * a], [p[0] - n[0] * c, p[1] - n[1] * c]];
        const axis = sub(point(SIDE_AT[k] + 5), point(SIDE_AT[k])), l = norm(axis);
        mm = tubeWidth(ray(...e[0], K), ray(...e[1], K), point(SIDE_AT[k]), axis.map(x => x / l));
      }
      // the outline ends where it meets the hand or a curled neighbour: a jump, or no edge
      if (sideLeft(SIDE_AT[k], mm, w[k - 1])) break;
      if (mm == null) continue;
      w[k] = mm; lines.push(e);
    }
    out[f] = {w, lines};
    if (flat) {                                                    // mm from the tip to the spots measureFrame measures
      const [b0, j1, j2] = id.map(i => lm[i]), z = centre(tip, 0, null), from = q => ((tip[0] - q[0]) * u[0] + (tip[1] - q[1]) * u[1]) * z / K[0];
      out[f].spots = f === 'thumb' ? {base: from(lerp2(j1, j2, 0.55))} : {base: from(lerp2(b0, j1, 0.55)), mid: from(lerp2(j1, j2, 0.5))};
    }
  }
  return {views: out, ...(flat ? {span: norm(sub(to3d(lm[5], 15, K, pl), to3d(lm[17], 15, K, pl)))} : {fist: sideFist(img, W, H, depth, K, pl, fr.box), seen: tips.length})};
}
// One recorded pose (its frames measured): {ok, why, got: {finger: its profile}, fine: [fingers it gives a size of]}. flatOf(f):
// the finger's profile from the flat hand, which shows its other side. In the fan each finger is judged on its own, so one
// of them can be used when the pose is refused for the other.
function judgeSidePose(pose, frames, flatOf, span) {
  const shows = (f, dim) => SIDE_VIEWS[f][dim].includes(pose), need = Object.keys(SIDE_VIEWS).filter(f => shows(f, 'thickness') || shows(f, 'width')), got = {};
  for (const f of need) {
    const v = frames.map(fr => fr.views && fr.views[f]).filter(Boolean), enough = Math.max(2, frames.length / 2);
    if (v.length < enough) continue;
    const w = SIDE_AT.map((_, k) => { const x = v.map(q => q.w[k]).filter(a => a != null); return x.length >= enough ? x : null; });
    const sd = x => { const m = x.reduce((a, b) => a + b, 0) / x.length; return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length); };
    got[f] = {w: w.map(x => x && median(x)), shake: Math.max(0, ...w.slice(1, 14).filter(Boolean).map(sd)),
      spots: v[0].spots && Object.fromEntries(Object.keys(v[0].spots).map(k => [k, median(v.map(q => q.spots[k]))]))};
  }
  const bad = (why, fine = []) => ({ok: false, why, got, fine}), of = key => { const v = frames.map(fr => fr[key]).filter(x => x != null); return v.length ? median(v) : null; };
  if (pose === 'flat') {
    const failed = frames.filter(fr => fr.error);
    if (failed.length > frames.length / 2) return bad(`${failed[0].error} · ต้องเห็นทั้งมือในกรอบ บนโต๊ะสีเข้ม แสงสว่างพอ`);
    // a finger without a size near its tip is no use either: the other poses are compared with it there
    const lost = need.filter(f => !got[f] || !SIDE_TIP.some(k => got[f].w[k] != null));
    if (lost.length) return bad(`ไม่เห็นขอบ${lost.map(f => TH[f]).join(' ')} · ต้องเห็นทั้งมือในกรอบ นิ้วไม่ติดกัน บนโต๊ะสีเข้ม ถ้าภาพดูฟุ้งให้เช็ดเลนส์กล้อง`);
    if (Math.max(...need.map(f => got[f].shake)) > SIDE_SHAKE) return bad('มือหรือมือถือขยับ · ถือนิ่ง ๆ แล้วถ่ายใหม่');
    return {ok: true, got, fine: need};
  }
  const fan = pose === 'fan', fist = fan ? null : of('fist') == null ? null : of('fist') / (span || SIDE_SPAN);
  if (!fan && of('seen') > 1) return bad(`เห็นหลายนิ้ว · เหยียด${TH[pose]}นิ้วเดียว นิ้วอื่นงอเก็บ`);
  if (!fan && pose !== 'thumb' && fist > SIDE_LIFTED) return bad('มือลอยจากโต๊ะ · วางสันมือลงบนโต๊ะ แล้วถ่ายใหม่');
  const wrong = f => {
    const g = got[f], name = TH[f], n = g ? g.w.filter(x => x != null).length : 0;
    if (fan && !g) return f === 'ring' ? 'ไม่เห็นนิ้วนางแยกจากนิ้วกลาง · พับนิ้วนางลงมาอีก ให้อยู่ระหว่างนิ้วกลางกับนิ้วก้อย' : 'ไม่เห็นนิ้วก้อย · พับนิ้วก้อยจากโคนนิ้วไปทางซ้ายให้เกือบเป็นมุมฉาก อย่าให้นิ้วโป้งบัง';
    const enough = f === 'thumb' ? 6 : 8;                              // the thumb lies on the fist, its outline ends sooner
    if (f === 'thumb' && n >= 4 && n < enough) return 'เห็นนิ้วโป้งแค่ช่วงปลาย · เหยียดนิ้วโป้งไปข้างหน้าให้พ้นกำปั้น';
    if (n >= 4 && n < enough) return `นิ้วอื่นบัง${name} · ${fan ? 'กางนิ้วให้ห่างกันอีก และเก็บนิ้วโป้งลงมาทางข้อมือ' : `งอนิ้วอื่นให้ลึกขึ้น หรือเหยียด${name}ออกมาอีก`}`;
    if (n < enough) return `หาขอบ${name}ไม่เจอ · ให้นิ้วชี้ขึ้นขอบบนจอ อยู่ในกรอบ บนโต๊ะสีเข้ม`;
    if (g.shake > SIDE_SHAKE) return 'นิ้วหรือมือถือขยับ · ถือนิ่ง ๆ แล้วถ่ายใหม่';
    // without the flat hand nobody can tell which side this is, and a width would pass for a thickness
    const flat = flatOf(f);
    if (!flat) return 'ยังไม่มีภาพมือแบนที่ใช้ได้ · กลับไปถ่ายมือแบนก่อน';
    const side = shows(f, 'thickness'), r = SIDE_TIP.filter(k => g.w[k] != null && flat[k] != null).map(k => side ? g.w[k] / flat[k] : flat[k] / g.w[k]);
    g.ratio = r.length ? median(r) : null;
    if (g.ratio == null) return `เทียบปลาย${name}กับภาพมือแบนไม่ได้ · ถ่ายใหม่ให้เห็นปลายนิ้วชัด บนโต๊ะสีเข้ม`;
    if (!(g.ratio <= SIDE_NAIL[f]) || (side && f !== 'little' && g.ratio > SIDE_MAYBE && fist != null && fist < SIDE_LYING))
      return side ? `${name}: เห็นเล็บเต็ม ไม่ใช่ด้านข้าง · ตั้งมือบนสันมือ หมุนจนเล็บหันไปทาง${fan ? 'ขอบบนจอ' : 'ขวา'}` : `${name}: เห็นด้านข้าง ท่านี้ต้องเห็นเล็บเต็ม · หมุนมือจนเล็บหันเข้าหากล้อง`;
    return '';
  };
  const why = need.map(wrong), fine = need.filter((_, i) => !why[i]);                         // the little finger first: without it the ring finger is not found either
  return fine.length === need.length ? {ok: true, got, fine} : bad(why.reverse().find(Boolean), fine);
}
// A profile's value s mm from the tip, or null; up to `past` mm beyond the last spot seen it is that spot's value.
function sideAt(profile, s, past) {
  if (!profile || !(s >= SIDE_AT[0])) return null;
  let last = SIDE_AT.length - 1; while (last > 0 && profile[last] == null) last--;
  if (s >= SIDE_AT[last]) return s <= SIDE_AT[last] + past ? profile[last] : null;
  const x = (s - SIDE_AT[0]) / (SIDE_AT[1] - SIDE_AT[0]), i = Math.floor(x);
  return profile[i] == null || profile[i + 1] == null ? null : profile[i] + (profile[i + 1] - profile[i]) * (x - i);
}
// The frames of a recording as [{pose, set, takes: [{take, part, frames}, newest first]}, ...].
function sideTakes(frames) {
  const groups = new Map();
  for (const fr of frames) {
    const key = fr.set + ' ' + fr.pose, take = fr.take || 0;
    if (!groups.has(key)) groups.set(key, {pose: fr.pose, set: fr.set, takes: []});
    const g = groups.get(key), t = g.takes.find(q => q.take === take);
    if (t) t.frames.push(fr); else g.takes.push({take, part: !!fr.part, frames: [fr]});
  }
  for (const g of groups.values()) g.takes.sort((a, b) => b.take - a.take);
  return [...groups.values()];
}
// A whole recording. frames: [{pose, set, take, part, views | error}], part: from a take that was broken off (it has fewer
// frames than another take of that pose). The result is what the 3D hand reads:
//   {v: 2, app: VERSION, at: SIDE_AT, measured: [fingers with a thickness], poses: [{pose, set, take, ok, why, kept, sizes: {finger: mm 15 mm from its tip}, ratio: {finger: thickness/width there}}],
//    fingers: {index: {width: [mm at each `at`, or null], thickness: [...], ratio, base: {at, width, thickness, est}, mid: {...}, sets, spread}}}
// base and mid are the spots of index_width and index_width2 in a scan. ratio: thickness over width at the last 3 spots
// where both were seen. est: the side view does not reach that spot (curled neighbours hide it), so the thickness there
// is worked out from the width: a finger gets thicker for its width towards the base, so the ratio goes on as over the last
// 20 mm seen, up to 1.1 (hiding the last 10 mm of fingers seen that far: 1.2 mm off on average, 1.6 with the ratio kept). spread: the largest difference between the sets at one spot. A refused pose gives nothing.
// Of a pose taken again the newest whole take that was accepted counts; until 2026-12-23 the newest one always did, so a
// retake that was refused, or broken off by closing the camera, threw the good one away. take, ok and why are about the
// newest take (the app asks for that one); kept: {take, ok} is the earlier one used in its place, if there is one.
function summarizeSide(frames) {
  const all = sideTakes(frames), order = g => g.pose === 'flat' ? 0 : 1, mean = v => v.reduce((a, b) => a + b, 0) / v.length;
  const worth = t => t.ok ? (t.part ? 8 : 9) : t.fine.length;      // a refused fan can still give one finger
  const judge = (g, ...than) => {
    for (const t of g.takes) Object.assign(t, judgeSidePose(g.pose, t.frames, ...than));
    g.used = g.takes.reduce((a, b) => worth(b) > worth(a) ? b : a);           // newest first, so the newest of equals
    return Object.assign(g, {frames: g.used.frames, got: g.used.got, fine: g.used.fine, ok: g.used.ok});
  };
  const flats = all.filter(g => g.pose === 'flat').map(g => judge(g)).filter(g => g.ok);
  // the mean of several sets; where only some of them still see the finger, their way on from the spot before
  const merge = profiles => { const out = []; if (!profiles.length) return null;
    SIDE_AT.forEach((_, k) => { const v = profiles.map(p => p[k]).filter(x => x != null), on = profiles.filter(p => k && p[k] != null && p[k - 1] != null);
      out.push(v.length === profiles.length ? mean(v) : on.length && out[k - 1] != null ? out[k - 1] + mean(on.map(p => p[k] - p[k - 1])) : null); });
    return out; };
  const flatOf = f => merge(flats.map(g => g.got[f].w));
  const spans = flats.flatMap(g => g.frames.map(fr => fr.span)).filter(Boolean), span = spans.length ? median(spans) : null;
  for (const g of all) if (g.pose !== 'flat') judge(g, flatOf, span);
  const fingers = {};
  for (const [f, view] of Object.entries(SIDE_VIEWS)) {
    const seen = poses => all.filter(g => poses.includes(g.pose) && g.fine.includes(f)).map(g => g.got[f].w), out = {};
    for (const dim of ['width', 'thickness']) out[dim] = merge(seen(view[dim]));
    const own = seen(view.thickness);
    out.sets = own.length;
    out.spread = own.length > 1 ? Math.max(0, ...SIDE_AT.map((_, k) => own.every(p => p[k] != null) ? Math.max(...own.map(p => p[k])) - Math.min(...own.map(p => p[k])) : 0)) : null;
    const both = SIDE_AT.map((_, k) => k).filter(k => SIDE_AT[k] >= 15 && out.width && out.thickness && out.width[k] != null && out.thickness[k] != null).slice(-3);
    out.ratio = both.length === 3 ? mean(both.map(k => out.thickness[k] / out.width[k])) : null;
    const late = SIDE_AT.map((_, k) => k).filter(k => both.length === 3 && SIDE_AT[k] >= SIDE_AT[both[2]] - 20 && k <= both[2] && out.width[k] != null && out.thickness[k] != null);
    const trend = both.length === 3 && SIDE_AT[both[2]] >= 40 ? fitLine(late.map(k => SIDE_AT[k]), late.map(k => out.thickness[k] / out.width[k])) : null;
    const ratioAt = s => trend ? Math.max(out.ratio, Math.min(1.1, trend[0] + trend[1] * s)) : out.ratio;
    for (const spot of ['base', 'mid']) {
      const at = flats.length && flats[0].got[f].spots[spot] != null ? mean(flats.map(g => g.got[f].spots[spot])) : null;
      if (at == null) continue;
      const width = sideAt(out.width, at, 8), t = sideAt(out.thickness, at, 2.5), est = t == null && width != null && out.ratio != null;
      out[spot] = {at, width, thickness: est ? width * ratioAt(at) : t, est};
    }
    fingers[f] = out;
  }
  const poses = all.sort((a, b) => a.set - b.set || order(a) - order(b)).map(({pose, set, takes: [t], used}) => ({pose, set, take: t.take, ok: t.ok, why: t.why || '',
    ...(used !== t ? {kept: {take: used.take, ok: used.ok}} : {}),
    sizes: pose === 'flat' ? {} : Object.fromEntries(t.fine.map(f => [f, t.got[f].w[4]]).filter(([, x]) => x != null)),
    ratio: pose === 'flat' ? {} : Object.fromEntries(Object.entries(t.got).filter(([, q]) => q.ratio != null).map(([f, q]) => [f, q.ratio]))}));
  return {v: 2, app: VERSION, at: SIDE_AT, poses, fingers, measured: Object.keys(fingers).filter(f => fingers[f].thickness)};
}
// Puts the thickness measured from the side into a scan's summary, in place of the one estimated from the width, with the
// circumference of the ellipse the two make. side: summarizeSide's result for the same hand, or null (nothing changes).
function applySide(sum, side) {
  if (!side || !side.fingers) return sum;
  for (const [f, s] of Object.entries(side.fingers)) {
    const put = (key, x, how) => { const d = (s.spread || 0) / 2; sum[key] = {median: x, p25: x - d, p75: x + d, n: s.sets, how}; };
    // a scan's thumb lies on its side, so its width there is really the thickness: only the side recording has both
    if (f === 'thumb' && s.base && s.base.width != null) put('thumb_width', s.base.width, 'วัดจากภาพที่เห็นเล็บนิ้วโป้ง');
    for (const [spot, wide, key] of [['base', '_width', '_thickness'], ['mid', '_width2', '_thickness2']]) {
      const at = s[spot], w = sum[f + wide];
      if (at && at.thickness != null && !at.est) put(f + key, at.thickness, 'วัดจากภาพด้านข้าง');
      else if (at && s.ratio != null && w) put(f + key, (at.est ? at.thickness / at.width : s.ratio) * w.median, 'ภาพด้านข้างมองไม่ถึงจุดนี้: คิดจากสัดส่วนหนาต่อกว้างที่วัดได้ของนิ้วนี้');
    }
    const w = f === 'thumb' && !(s.base && s.base.width != null) ? null : sum[f + '_width'], t = sum[f + '_thickness'];
    if (w && t && t.how) put(f + '_circ', ramanujan(w.median / 2, t.median / 2), 'คิดจากความกว้างกับความหนาที่วัดจากด้านข้าง');
  }
  sum._side = side;
  return sum;
}
// The same for the fingers' shape (window.__result.shape, backlog E4-05: per finger widths [[mm from the tip, mm], ...]):
// adds thickness in the same form, only where it was seen, and ratio (thickness/width) for the spots that were not.
// The thumb, which has no shape from a scan, gets its widths from here too.
function addSideShape(shape, side) {
  const pairs = p => SIDE_AT.map((d, k) => [d, p && p[k]]).filter(([, x]) => x != null);
  for (const [f, s] of Object.entries((side && side.fingers) || {})) {
    if (!s.thickness) continue;
    const own = shape[f] || (shape[f] = {widths: pairs(s.width), from: {}});
    own.thickness = pairs(s.thickness); own.ratio = s.ratio; own.from.thickness = 'scan';
  }
  return shape;
}

// ------------------------------------------------------------------ a side recording saved by the app
// Measures the frames not measured yet, so the app can call it again after every pose. Posts the result to Swift
// ('side'). window.sideLive: the page runs out of sight, only for the message.
const sideSeen = new Map();                                        // jpg name → its measured frame, by: the span it was measured with
async function sideFromFrames(man, file) {
  const W = man.image.w, H = man.image.h, canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', {willReadFrequently: true});
  const grab = async fr => { const bmp = await createImageBitmap(await file(fr.jpg)); g.drawImage(bmp, 0, 0, W, H); if (bmp.close) bmp.close(); };
  const measured = async (fr, take, span) => {
    if (!sideSeen.has(fr.jpg) || sideSeen.get(fr.jpg).by !== span) {
      await grab(fr);
      const data = new Float32Array(await (await file(fr.depth)).arrayBuffer()).map(x => x * 1000);     // metres -> mm
      sideSeen.set(fr.jpg, {by: span, ...measureSideFrame(g.getImageData(0, 0, W, H).data, W, H, {w: man.depth.w, h: man.depth.h, data}, fr.K, fr, span)});
    }
    return {...sideSeen.get(fr.jpg), pose: fr.pose, set: fr.set, take: take.take, part: take.part};
  };
  const poses = sideTakes(man.frames), frames = [];
  for (const g of poses) { const most = Math.max(...g.takes.map(t => t.frames.length)); for (const t of g.takes) t.part = t.frames.length < most; }
  // the newest take of every pose, and earlier ones only as long as no whole one is accepted. The flat hands first: every other
  // pose is compared with them, and measured with the span of those accepted up to its own set
  const flat = g => g.pose === 'flat';
  let done = 0, spans = [];
  for (const g of [...poses.filter(flat), ...poses.filter(g => !flat(g))]) {
    const near = spans.filter(s => s.set <= g.set), of = (near.length ? near : spans).flatMap(s => s.mm), span = !flat(g) && of.length ? median(of) : null;
    say(`วัดท่า ${++done}/${poses.length}`, 0.05 + 0.85 * done / poses.length);
    for (const t of g.takes) {
      for (const fr of t.frames) frames.push(await measured(fr, t, span));
      const p = summarizeSide(frames).poses.find(q => q.pose === g.pose && q.set === g.set), used = p.kept ? p.kept : p;
      if (used.ok && !g.takes.find(q => q.take === used.take).part) break;
    }
    if (flat(g)) {
      const p = summarizeSide(frames).poses.find(q => q.pose === 'flat' && q.set === g.set), used = p.kept ? p.kept : p;
      if (used.ok) spans.push({set: g.set, mm: frames.filter(fr => fr.pose === 'flat' && fr.set === g.set && fr.take === used.take).map(fr => fr.span).filter(Boolean)});
    }
  }
  const side = summarizeSide(frames);
  if (!window.sideLive) {
    const sum = {_down: false};
    for (const [k] of METRICS) sum[k] = null;
    for (const [f, s] of Object.entries(side.fingers)) for (const [spot, key] of [['base', '_width'], ['mid', '_width2']])
      if (s[spot] && s[spot].width != null) sum[f + key] = {median: s[spot].width, p25: s[spot].width, p75: s[spot].width, n: s.sets};
    renderTable(applySide(sum, side));
    for (const tr of $('tb').querySelectorAll('tr[data-v=""]')) tr.hidden = true;
    for (const tr of $('tb').querySelectorAll('tr.grp')) { let n = tr.nextElementSibling; while (n && n.hidden) n = n.nextElementSibling; tr.hidden = !n || n.classList.contains('grp'); }
    await drawSide(man, side, canvas, grab);
    const bad = side.poses.filter(p => !p.ok && !(p.kept && p.kept.ok)), why = [...new Set(bad.map(p => p.why.split(' · ')[0]))];
    $('meta').textContent = `เวอร์ชัน ${VERSION} · ใช้ได้ ${side.poses.length - bad.length} จาก ${side.poses.length} ท่า` +
      why.map(w => ` · ${w} (รอบ ${bad.filter(p => p.why.startsWith(w)).map(p => p.set).join(', ')})`).join('');
    lastText = METRICS.map(([k, label]) => `${k}\t${label}\t${sum[k] ? sum[k].median.toFixed(1) : ''}`).join('\n') + `\nversion\t${VERSION}`;
    window.__result = {version: VERSION, source: 'side', summary: sum, side, shape: addSideShape({}, side)};
    $('out').style.display = 'block';
    say('เสร็จแล้ว', 1);
  }
  native({type: 'side', text: JSON.stringify(side)});
  if (!window.sideLive) await window.loadReal();
}
// The poses side by side, fingertips up, with the lines measured; a refused pose has a red frame.
async function drawSide(man, side, canvas, grab) {
  const cv = $('cv'), g = cv.getContext('2d'), tw = 240, th = 330, cols = 3, last = side.poses.filter(p => p.set === Math.max(...side.poses.map(q => q.set)));
  cv.width = tw * cols; cv.height = th * Math.ceil(last.length / cols);
  $('hv').parentElement.style.display = 'none';
  $('cv').nextElementSibling.textContent = 'เส้นเหลือง = ตำแหน่งที่วัด · กรอบแดง = ท่าที่ใช้ไม่ได้';
  for (const [i, p] of last.entries()) {
    const used = p.kept || p, fr = man.frames.find(q => q.pose === p.pose && q.set === p.set && (q.take || 0) === used.take), seen = sideSeen.get(fr.jpg), xs = fr.box.map(q => q[0]), ys = fr.box.map(q => q[1]);
    const x0 = Math.min(...xs) - 60, y1 = Math.max(...ys) + 60, sc = Math.min(th / (Math.max(...xs) + 60 - x0), tw / (y1 - Math.min(...ys) + 60));
    await grab(fr);
    g.save();
    g.beginPath(); g.rect(i % cols * tw, Math.floor(i / cols) * th, tw, th); g.clip();
    // the camera's picture lies on its side: image x runs down the screen, image y from right to left
    g.setTransform(0, sc, -sc, 0, i % cols * tw + y1 * sc, Math.floor(i / cols) * th - x0 * sc);
    g.drawImage(canvas, 0, 0);
    g.strokeStyle = '#f5c400'; g.lineWidth = 2 / sc;
    for (const v of Object.values(seen.views || {})) for (const [a, b] of v.lines) { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (!used.ok) { g.strokeStyle = '#ff4136'; g.lineWidth = 8; g.strokeRect(i % cols * tw + 4, Math.floor(i / cols) * th + 4, tw - 8, th - 8); }
    g.restore();
  }
}
