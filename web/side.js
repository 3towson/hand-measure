// ------------------------------------------------------------------ finger thickness from the side
// The flat palm-up hand shows how wide each finger is; its thickness needs a view from the side. With the hand standing
// on its little-finger edge and the camera above, a finger shows its thickness as its outline. Index and middle are held
// straight one at a time ('index', 'middle'). Few people can hold the ring finger straight with the others curled (the owner,
// 2026-12-23), and the hand hides it and the little finger; so these two are bent at the knuckles instead, away from the
// straight index and middle: one picture shows both, almost to the base ('fan'). The thumb is turned a quarter against the
// other fingers: the flat hand shows its side. Its nail shows with the hand closed and the thumb's pad laid on the table, as for
// a thumbprint ('print', from version 14). Before that it was stretched out from the standing fist ('thumb'), where it leaned
// up to about 30 degrees either way and was seen for 20-27 mm only.
// From version 18 the four fingers are taken the same way ('left_index' ... 'left_little', SIDE_LEFT): the hand on its edge, that finger alone
// bent at its knuckle until it points to the left of the screen, the others up. The three different poses before confused people (the owner,
// 2026-12-26). The neighbours hide a little more of the index and middle finger's base than in the old poses.
// SIDE_VIEWS says which recorded poses show which size of which finger; everything below reads it from there. ('ring' and
// 'little', one straight finger each, are in the recordings of version 9 and before; 'index', 'middle' and 'fan' in those before version 18.)
const SIDE_VIEWS = {
  index: {width: ['flat'], thickness: ['left_index', 'index']}, middle: {width: ['flat'], thickness: ['left_middle', 'middle']}, ring: {width: ['flat'], thickness: ['left_ring', 'fan', 'ring']},
  little: {width: ['flat'], thickness: ['left_little', 'fan', 'little']}, thumb: {width: ['print', 'thumb'], thickness: ['flat']},
};
const SIDE_LEFT = {left_index: 'index', left_middle: 'middle', left_ring: 'ring', left_little: 'little'};
// Degrees from the top of the screen from which on a finger points to the left, and how far behind it one is that only hangs down beside it. In three
// rounds the finger asked for pointed 57-71, once a ring finger 33: measured all the same (within 0.7 mm of the next take at 61). The others up to 19, a ring
// finger to 25. A thumb is only refused from SIDE_THUMB_LEFT on: right ones lean up to 15, the wrong ones 71-87.
const SIDE_LEFTWARDS = 30, SIDE_HANGS = 25, SIDE_THUMB_LEFT = 40;
// Sizes are taken at fixed distances from the fingertip (mm), so that width and thickness belong to the same spot.
const SIDE_AT = Array.from({length: 31}, (_, i) => 5 + 2.5 * i);
const SIDE_JUMP = 1.5;        // mm between two neighbouring spots; a finger itself changes by up to 1.2 (the thumb's pad)
// Whether the outline has left the finger at a spot: no size before it, a jump, or (past the pad) a sudden narrowing, which is
// the narrow gap beside the next finger, not this one.
const sideLeft = (at, mm, before, jump) => at > 15 && (before == null || mm == null || Math.abs(mm - before) > (jump || SIDE_JUMP) || (at > 30 && before - mm > 0.9));
// The poses of SIDE_LEFT show where a finger widens into its web from the side: the ring finger's step there is 1.6 mm. An index finger's base is
// also wider than 2.2 times half its tip on one side of the line followed.
const SIDE_LEFT_JUMP = 2, SIDE_LEFT_REACH = 3.4;
const SIDE_BENT = 14;         // degrees a finger of the fan is bent away from straight, at least
const SIDE_SHAKE = 0.6;       // sd (mm) of one spot over the frames of a pose; a still hand gave 0.05-0.42
const SIDE_SHAKE_C = 1;       // the same where the edges come from colours, which has more grain: a still hand on a light desk gave 0.34-0.58
// How high a finger's centre lies above the table with the hand on its edge, as a share of the distance between the index
// and little knuckles on the flat hand (SIDE_SPAN: the owner's, mm). LiDAR on the finger itself is not used: it often lets a
// finger fade into the table towards its tip (height 5 mm where the finger was at 55), which made it up to 13% too thick
// and had right poses refused as wrong ones. Over 12 takes of one index finger the thickness 15 mm from the tip varied by
// 0.6 mm (sd) with LiDAR's height and by 0.2 with this one. 10 mm off in height is about 0.4 mm of thickness. SIDE_FAN: the
// same in the fan, where the knuckles stand one above the other. From the takes where LiDAR did see the finger; the ring finger
// comes out the same (within 0.2 mm) in the fan and held straight.
const SIDE_HEIGHT = {index: 0.95, middle: 0.75, ring: 0.41, little: 0.16}, SIDE_FAN = {ring: 0.58, little: 0.30}, SIDE_SPAN = 61;
const SIDE_APART = 0.1;                                              // two colours this far apart in hue (sine) are told apart by it
const SIDE_PRINT = 9.5;                                               // mm: the thumb lying on the table, half its thickness; only where LiDAR gives no height for it
// Thickness over width near the fingertip (7.5-17.5 mm from it): a pose that shows the nail gives the finger's width, so
// both are the same size. One hand so far: right poses 0.85-0.89 (little finger 0.92-0.97), wrong ones 0.92-1.02 (1.08-1.17).
// Between SIDE_MAYBE and SIDE_NAIL the fist decides: standing on its edge it was 59-72 mm high, lying 49-53. The thumb is
// nearly as thick as it is wide and lies on the fist, where LiDAR is good. A second hand (2026-12-26) has round thumbs, 1.05-1.10 beside a long
// nail and 1.0 behind it, and had 17 right takes refused: a round thumb and one seen from its side cannot be told apart by size. So up to
// SIDE_ROUND the first take is refused with a request to look at the nail, and the next one is believed.
const SIDE_NAIL = {index: 0.95, middle: 0.95, ring: 0.95, little: 0.985, thumb: 0.97}, SIDE_MAYBE = 0.91;
const SIDE_ROUND = 1.12;
// On the flat hand the thumb's thickness is seen free of the web up to about here (mm from its tip); behind it a thumb goes on as thick for its
// width as at the last three spots before.
const SIDE_WEB = 32.5;
// How far from its tip a thumb must be seen on its nail, else one more take is asked for: its size at the base is wanted, at about 45 mm. All 33 right
// takes of two hands reached 47.5 mm or more.
const SIDE_THUMB_SEEN = 37.5;
// Thickness over width at the middle finger's base, where the neighbours hide it in the pose 'left_middle' from about 52 mm on. It rises late, from 0.95
// there to this, so the trend up to there misses it by 3 mm. Seen in the old pose (57-67 mm from the tip): 1.10 (sd 0.02) in 10 recordings of one hand,
// 1.09 in the one of a second. The index finger's differs between the two (1.13, 1.01), so it has none.
const SIDE_BASE = {middle: 1.10};
const SIDE_TIP = [1, 2, 3, 4, 5];                                     // the spots of SIDE_AT where the two are compared
// Of the flat hand's tracked points the knuckles and joints are needed; Vision gives one it does not see as [0, 0, 0], and
// a knuckle in the picture's corner made the hand several times too wide. The app asks as much of a scan's points. (On the
// owner's 108 flat frames the least sure of them had 0.80.)
const SIDE_SURE = 0.3;
const SIDE_NEAR = 'โต๊ะสีใกล้สีมือเกินไป จึงหาขอบนิ้วไม่ได้';
const SIDE_LYING = 0.92, SIDE_LIFTED = 1.4;                          // the fist's height over the span: below the one it lies, above the other it is off the table

// A picture stores brightness curved (sRGB); light itself adds up straight.
const toLight = x => ((x / 255 + 0.055) / 1.055) ** 2.4, fromLight = x => 255 * (1.055 * x ** (1 / 2.4) - 0.055);
// Distance (px) from p along the unit vector d to where the light in the red channel falls half way from skin to table, or
// null. Half way in light, not in the stored numbers: a blurred edge lets half the light through at the edge itself, and half
// the stored number lies about 0.2 mm farther out (found 2026-12-23: every circumference came out 1-2 mm above the tape).
// Needs a dark, plain table (sideColours does the others).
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
// How a picture is read: {skin(x, y): is this pixel skin?, edge(p, d, reach): as sideEdge}.
// On a dark table by the red channel alone, as before version 14. On any other (the owner's light desk refused 19 of 19 flat hands,
// 2026-12-24) by colour, the way measureFrame does it: groups of skin and of table colours, a table colour in shadow still being
// table. `flat`: the hand's 21 points when it lies flat; otherwise the skin's colours come from where LiDAR sees the fist stand up.
// `lies`: the finger measured touches the table.
// null when the two cannot be told apart.
function sideColours(img, W, H, depth, K, pl, box, flat, lies) {
  const lab = (x, y) => {                                              // the mean of 2 x 2 pixels
    const j = Math.min(W - 2, Math.max(0, x | 0)), i = Math.min(H - 2, Math.max(0, y | 0)), o = (i * W + j) * 4, q = o + W * 4;
    return rgb2lab((img[o] + img[o + 4] + img[q] + img[q + 4]) / 4, (img[o + 1] + img[o + 5] + img[q + 1] + img[q + 5]) / 4, (img[o + 2] + img[o + 6] + img[q + 2] + img[q + 6]) / 4);
  };
  const high = (x, y) => { const j = Math.floor(x / W * depth.w), i = Math.floor(y / H * depth.h), Z = depth.data[i * depth.w + j]; return Z > 100 && Z < 900 ? dot(pl.n, ray(x, y, K)) * Z + pl.d : null; };
  const xs = box.map(q => q[0]), ys = box.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const skin = [], table = [], bones = [];
  let fw = 0;
  if (flat) {
    fw = len2(v2(flat[5], flat[17])) / 3.3;
    for (const id of Object.values(FINGERS)) for (let k = 0; k < 3; k++) bones.push([flat[id[k]], flat[id[k + 1]]]);
    for (const i of [1, 5, 9, 13, 17]) bones.push([flat[0], flat[i]]);
  }
  const toBone = p => Math.min(...bones.map(([a, b]) => { const ab = v2(a, b), ap = v2(a, p), t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1]) / (len2(ab) ** 2 || 1))); return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t); }));
  for (let y = Math.max(2, y0 - 160); y < Math.min(H - 2, y1 + 160); y += 13) for (let x = Math.max(2, x0 - 160); x < Math.min(W - 2, x1); x += 13) {
    const h = high(x, y);
    if (h == null) continue;
    if (flat) { const d = toBone([x, y]); if (d < 0.18 * fw) skin.push(lab(x, y)); else if (d > 1.3 * fw && Math.abs(h) < 6) table.push(lab(x, y)); }
    else if (h > 25 && x > (x0 + x1) / 2 && y > y0 && y < y1) skin.push(lab(x, y));
    else if (Math.abs(h) < 6) table.push(lab(x, y));
  }
  if (skin.length < 30 || table.length < 60) return null;
  // stray samples: a finger LiDAR lost in the table counts as table, a tracked point beside the finger as skin. Such a group is
  // small and nearer to the other side's colours
  const all = colourGroups(table, 4), both = colourGroups(skin, 3), top = g => [g.reduce((a, b) => b.share > a.share ? b : a)], mainSkin = top(both), mainTable = top(all);
  const tables = all.filter(g => g.share >= 0.15 || colourFit(g.m, mainSkin) > colourFit(g.m, mainTable, 0.45)), skins = both.filter(g => g.share >= 0.15 || colourFit(g.m, tables, 0.45) > colourFit(g.m, mainSkin));
  const gap = colourGap(both, all);
  const w = W >> 1, known = new Int8Array(w * (H >> 1));               // 0 not looked at yet, 1 skin, -1 not
  const isSkin = (x, y) => {
    if (!(x >= 0 && y >= 0 && x < W - 1 && y < H - 1)) return false;
    const o = (y >> 1) * w + (x >> 1);
    if (!known[o]) { const c = lab(x & ~1, y & ~1); known[o] = colourFit(c, tables, 0.45) > colourFit(c, skins) ? 1 : -1; }
    return known[o] > 0;
  };
  const light = (x, y) => {                                            // the three channels as light, between the pixels
    x = Math.min(W - 1.001, Math.max(0, x)); y = Math.min(H - 1.001, Math.max(0, y));
    const j = x | 0, i = y | 0, fx = x - j, fy = y - i, o = (i * W + j) * 4, q = o + W * 4;
    return [0, 1, 2].map(c => toLight(img[o + c]) * (1 - fx) * (1 - fy) + toLight(img[o + 4 + c]) * fx * (1 - fy) + toLight(img[q + c]) * (1 - fx) * fy + toLight(img[q + 4 + c]) * fx * fy);
  };
  const edge = (p, d, reach) => {
    const at = t => [p[0] + d[0] * t, p[1] + d[1] * t], on = t => isSkin(...at(t));
    const lit = t => { const q = at(t), v = [-2.5, 0, 2.5].map(k => light(q[0] - d[1] * k, q[1] + d[0] * k)); return [0, 1, 2].map(c => (v[0][c] + v[1][c] + v[2][c]) / 3); };      // a mean along the edge: less grain
    let last = -1, out = 0, start = 0, t = 0;
    for (; t < 8; t++) if (on(t)) start++;
    if (start < 5) return null;
    for (t = 0; t < reach && out < 4; t++) if (on(t)) { last = t; out = 0; } else out++;
    if (out < 4) return null;
    // A finger on a light table has a dark rim of its own and a shadow beside it, both darker than either side, so how light a point
    // is does not say where the finger ends (1.1 mm too wide that way). Each point is taken as so much of the skin's light plus so much
    // of the table's, either of which may be dimmed. A raised finger ends where the two are equal. Beside a finger that lies on the
    // table its shadow is skin-coloured too, from the light it throws back, and that point lies 0.4-0.5 mm too far out on each side:
    // there the edge is where the skin's light alone has fallen to half. (Real flat hands on five light surfaces against the dark mat:
    // 1 mm too wide the first way; the second way 0.3 off on average, 0.8 in the worst scan. Raised fingers on painted tables: 0.1-0.5 too thin the first way,
    // 0.4 more the second. No real side view on a light table yet.)
    const inside = [], outside = [];
    for (let k = 6; k <= 14; k++) if (last - k >= 0) inside.push(lit(last - k));
    for (let k = 5; k <= 13 && !on(last + k); k++) outside.push(lit(last + k));
    if (inside.length < 3 || outside.length < 2) return last + 0.5;
    const mid = v => [0, 1, 2].map(c => median(v.map(x => x[c]))), a = mid(inside), b = mid(outside), aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), det = aa * bb - ab * ab;
    const apart = Math.sqrt(det / (aa * bb));                          // sine of the angle between the two colours
    const wide = dot(sub(b, a), sub(b, a));
    if (apart < SIDE_APART && Math.sqrt(wide) < 0.03) return last + 0.5;
    const share = l => {
      if (apart < SIDE_APART) return 1 - dot(sub(l, a), sub(b, a)) / wide;
      const x = Math.max(0, (dot(l, a) * bb - dot(l, b) * ab) / det); if (lies) return x;
      const y = Math.max(0, (dot(l, b) * aa - dot(l, a) * ab) / det);
      return x + y < 0.1 ? 0 : x / (x + y);
    };
    let before = null;
    for (let k = Math.max(0, last - 9); k <= last + 8; k += 0.5) {
      const f = share(lit(k));
      if (f <= 0.5) return before == null ? k : k - 0.5 + 0.5 * (before - 0.5) / ((before - f) || 1e-9);
      before = f;
    }
    return last + 0.5;
  };
  return {skin: isSkin, edge, gap};
}
const sideDark = (img, W, H) => ({skin: (x, y) => { const o = (y * W + x) * 4; return img[o] > 95 && img[o] - img[o + 2] > 25; }, edge: (p, d, reach) => sideEdge(img, W, H, p, d, reach)});
// From a rough tip, direction u (towards the tip) and half width (px): the finger's axis and tip from its own outline.
function sideOutline(edge, tip, u, half0) {
  u = unit2(u);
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
function sideSkin(look, W, H, box) {
  const xs = box.map(q => q[0]), ys = box.map(q => q[1]), S = 4, w = W / S | 0, h = H / S | 0;
  const skin = (i, j) => look.skin(j * S, i * S);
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
function sideRoughTip(s) {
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
const sideHigh = (q, W, H, depth, K, pl) => { const c = Math.floor(q[0] / W * depth.w), r = Math.floor(q[1] / H * depth.h); return to3d(q, 0, K, pl)[2] - depth.data[r * depth.w + c]; };
function sideFan(tips, W, H, depth, K, pl, span) {
  const bent = tips.filter(t => t.turn > SIDE_BENT && t.turn < 150 && sideHigh(t.at, W, H, depth, K, pl) < 1.15 * (span || SIDE_SPAN)).sort((a, b) => b.turn - a.turn);
  return {...(bent[0] && bent[0].turn > 60 ? {little: bent[0]} : {}), ...(bent[1] && bent[0].turn - bent[1].turn > 25 && bent[1].turn > SIDE_BENT + 4 ? {ring: bent[1]} : {})};
}
// The fingers that point to the left of the screen. The thumb, highest of all, may point there too: it is left out when a lower finger does.
function sideLeftwards(tips, from, W, H, depth, K, pl, span) {
  const left = tips.filter(t => t.turn > from && t.turn < 150), low = left.filter(t => sideHigh(t.at, W, H, depth, K, pl) < 1.15 * (span || SIDE_SPAN)), all = low.length ? low : left;
  return all.filter(t => t.turn > Math.max(...all.map(q => q.turn)) - SIDE_HANGS);
}
function fitLine(x, y) {                                         // y = a + b x, least squares
  const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0; return [my - b * mx, b];
}
// The table: LiDAR points where the picture is dark, or, when a dark surface does not fill at least a quarter of the picture, the
// largest plane LiDAR sees that faces the camera. {plane, dark}, or null.
function sideTable(img, W, H, depth, K) {
  const {w, h, data} = depth, pts = [], all = [];
  for (let i = 1; i < h; i += 3) for (let j = 1; j < w; j += 3) {
    const Z = data[i * w + j], u = (j + 0.5) * W / w, v = (i + 0.5) * H / h;
    if (!(Z > 100 && Z < 900)) continue;
    const p = [(u - K[2]) / K[0] * Z, (v - K[3]) / K[1] * Z, Z];
    all.push(p); if (img[((v | 0) * W + (u | 0)) * 4] < 70) pts.push(p);
  }
  const dark = pts.length > 0.25 * all.length, plane = fitPlane(dark ? pts : all);
  return plane && (dark || Math.abs(plane.n[2]) > 0.82) ? {plane, dark} : null;
}
// The size across (mm) of a tube whose two edges are seen along rays r1 and r2: centre is a point on its axis, axis its
// direction. Exact for a round tube anywhere in the picture: away from the middle the picture is stretched, which made
// a thumb 3-4% too thick when its outline was simply scaled by the distance.
function tubeWidth(r1, r2, centre, axis) {
  const across = v => { const k = dot(v, axis); return sub(v, axis.map(x => x * k)); }, a = across(r1), b = across(r2);
  return 2 * norm(across(centre)) * Math.sin(Math.acos(Math.min(1, dot(a, b) / (norm(a) * norm(b)))) / 2);
}
// How high the fist stands: LiDAR on the skin in the hand's half of the on-screen frame, a surface large enough for it.
function sideFist(look, W, H, depth, K, pl, box) {
  const {w, h, data} = depth, xs = box.map(q => q[0]), ys = box.map(q => q[1]), x1 = Math.max(...xs), x0 = (Math.min(...xs) + x1) / 2, v = [];
  for (let i = Math.max(0, Math.min(...ys) / H * h) | 0; i < Math.min(h, Math.max(...ys) / H * h); i++) for (let j = Math.max(0, x0 / W * w) | 0; j < Math.min(w, x1 / W * w); j++) {
    const q = [(j + 0.5) * W / w, (i + 0.5) * H / h];
    if (look.skin(q[0] | 0, q[1] | 0)) v.push(to3d(q, 0, K, pl)[2] - data[i * w + j]);
  }
  return v.length > 50 ? median(v) : null;
}
// Sizes across a finger seen from the side, followed from its tip along its own middle, so it may be bent. depth(q): how far
// its centre is at a point of the picture. {w: [mm at SIDE_AT, null where not seen], lines}.
function sideAlong(edge, K, tip, u, half, depth, reach = 2.2, jump = SIDE_JUMP) {
  const w = SIDE_AT.map(() => null), lines = [], mids = [[...tip, 0]];
  let p = tip, d = [-u[0], -u[1]], s = 0;
  const cross = (q, d) => { const n = [-d[1], d[0]], a = edge(q, n, reach * half), c = edge(q, [-n[0], -n[1]], reach * half);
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
    if (sideLeft(SIDE_AT[k], mm, w[k - 1], jump)) break;
    w[k] = mm; lines.push(r.e); mids.push([...q, SIDE_AT[k]]); p = q; s = SIDE_AT[k];
  }
  return {w, lines};
}
// One frame: {views: {finger: {w: [mm at SIDE_AT, null where not seen], lines}}, fist, span}. The outline gives an angle; the
// distance turns it into mm. It comes from the table plane and how high the finger's centre lies above it: FH on the flat
// hand, SIDE_HEIGHT times span (mm between the index and little knuckles, from the flat hand) on its edge. Only the thumb,
// on the fist or on the table, has it from LiDAR along its middle: that gives its near side, and the outline lies half a thumb behind it.
// (Version 14 took the thumb of pose 'print' as lying on the table. On the first four takes, 2026-12-25, it was held 7-8 cm above it, and
// came out 10-20% too wide.)
// LiDAR along a thumb: [distance at its tip, change per mm towards its base], or null. tip and u in image pixels.
function thumbLine(tip, u, W, H, depth, perMm) {
  const s = [], z = [];
  for (let mm = 6; mm < 62; mm += 2) {
    const p = [tip[0] - u[0] * mm * perMm, tip[1] - u[1] * mm * perMm], c = Math.floor(p[0] / W * depth.w), r = Math.floor(p[1] / H * depth.h), v = [];
    for (let i = r - 1; i <= r + 1; i++) for (let j = c - 1; j <= c + 1; j++) if (i >= 0 && j >= 0 && i < depth.h && j < depth.w) v.push(depth.data[i * depth.w + j]);
    if (v.length) { s.push(mm); z.push(median(v)); }
  }
  let keep = s.map((_, i) => i), line = null;
  for (let it = 0; it < 4 && keep.length >= 8; it++) { line = fitLine(keep.map(i => s[i]), keep.map(i => z[i])); keep = s.map((_, i) => i).filter(i => Math.abs(line[0] + line[1] * s[i] - z[i]) < 4); }
  return line;
}
function measureSideFrame(img, W, H, depth, K, fr, span) {
  if (fr.pose === 'back') return measureBackFrame(img, W, H, depth, K, fr);
  const table = sideTable(img, W, H, depth, K), flat = fr.pose === 'flat', lm = fr.lmc || [];
  if (!table) return {error: 'หาพื้นโต๊ะไม่เจอ'};
  if (flat && lm.length !== 21) return {error: 'ไม่เห็นมือแบนทั้งมือ'};
  if (flat && lm.some((p, i) => i > 1 && !(p[2] > SIDE_SURE))) return {error: 'เห็นข้อนิ้วไม่ครบ'};
  if (flat && !(unit2(v2(lm[0], lm[9]))[0] < -0.7)) return {error: 'ปลายนิ้วไม่ได้ชี้ไปทางขอบบนจอ'};
  // how many of the fingers this pose is for have sizes enough
  const asked = flat ? ['index', 'middle', 'ring', 'little'] : fr.pose === 'fan' ? ['ring', 'little'] : [fr.pose === 'print' ? 'thumb' : SIDE_LEFT[fr.pose] || fr.pose];
  const found = r => asked.filter(f => r.views[f] && r.views[f].w.filter(x => x != null).length >= (f === 'thumb' ? 6 : 8)).length;
  const first = table.dark ? sideMeasure(sideDark(img, W, H), W, H, depth, K, table.plane, fr, span) : null;
  if (first && found(first) === asked.length) return first;
  // no dark table, or one that is dark only in places (a pattern, a mat's edge)
  const look = sideColours(img, W, H, depth, K, table.plane, fr.box, flat ? lm : null, flat || fr.pose === 'print');
  if (look && look.gap < NEAR_SKIN && (!first || !found(first))) return {error: SIDE_NEAR, gap: look.gap};
  const second = look && sideMeasure(look, W, H, depth, K, table.plane, fr, span);
  if (!first && !second) return {error: 'แยกมือจากโต๊ะไม่ได้'};
  return second && (!first || found(second) > found(first)) ? {...second, colours: true, gap: look.gap} : first;
}
function sideMeasure(look, W, H, depth, K, pl, fr, span) {
  const flat = fr.pose === 'flat', lm = fr.lmc || [], out = {};
  const {edge} = look, skin = sideSkin(look, W, H, fr.box), tips = skin ? sideTips(skin) : [], one = SIDE_LEFT[fr.pose], left = one || fr.pose === 'print' ? sideLeftwards(tips, one ? SIDE_LEFTWARDS : SIDE_THUMB_LEFT, W, H, depth, K, pl, span) : [];
  if (one && left.length === 1) {
    const [start] = left, o = sideOutline(edge, start.tip, start.u, start.half), high = (SIDE_FAN[one] || SIDE_HEIGHT[one]) * (span || SIDE_SPAN);
    if (o) out[one] = sideAlong(edge, K, o.tip, o.u, start.half, q => to3d(q, high, K, pl)[2], SIDE_LEFT_REACH, SIDE_LEFT_JUMP);
  }
  if (fr.pose === 'fan') for (const [f, start] of Object.entries(sideFan(tips, W, H, depth, K, pl, span))) {
    const o = sideOutline(edge, start.tip, start.u, start.half);
    if (o) out[f] = sideAlong(edge, K, o.tip, o.u, start.half, q => to3d(q, SIDE_FAN[f] * (span || SIDE_SPAN), K, pl)[2]);
  }
  for (const f of flat ? Object.keys(SIDE_VIEWS) : fr.pose === 'fan' || one ? [] : [fr.pose === 'print' ? 'thumb' : fr.pose]) {
    const id = FINGERS[f];
    // the flat hand: the fingertip in the skin nearest to the tracked one, which can lie well beside the finger's middle
    const near = flat && tips.reduce((a, b) => !a || len2(v2(b.tip, lm[id[3]])) < len2(v2(a.tip, lm[id[3]])) ? b : a, null);
    const start = !flat ? sideRoughTip(skin) : near && len2(v2(near.tip, lm[id[3]])) < 90 ? near : {tip: lm[id[3]], u: v2(lm[id[2]], lm[id[3]]), half: 0.15 * len2(v2(lm[5], lm[17]))};
    const o = start && sideOutline(edge, start.tip, start.u, start.half), reach = 2.2 * (flat ? 0.15 * len2(v2(lm[5], lm[17])) : start ? start.half : 0);
    if (!o) continue;
    if (fr.pose === 'print') {
      const perMm = K[0] / to3d(o.tip, SIDE_PRINT, K, pl)[2], line = thumbLine(o.tip, o.u, W, H, depth, perMm);
      out[f] = sideAlong(edge, K, o.tip, o.u, start.half, q => line ? line[0] + line[1] * len2(v2(q, o.tip)) / perMm + SIDE_PRINT : to3d(q, SIDE_PRINT, K, pl)[2]);
      continue;
    }
    if (!flat && f !== 'thumb') { out[f] = sideAlong(edge, K, o.tip, o.u, start.half, q => to3d(q, SIDE_HEIGHT[f] * (span || SIDE_SPAN), K, pl)[2]); continue; }
    const {tip, u} = o, n = [-u[1], u[0]], tableZ = q => to3d(q, 0, K, pl)[2], perMm = K[0] / tableZ(tip);
    const at = (s, z) => [tip[0] - u[0] * s * K[0] / z, tip[1] - u[1] * s * K[0] / z];
    let centre = q => to3d(q, flat ? FH[f] : SIDE_HEIGHT[f] * (span || SIDE_SPAN), K, pl)[2];
    if (f === 'thumb') {
      const line = thumbLine(tip, u, W, H, depth, perMm);
      if (!line) continue;
      centre = (q, mm, w) => line[0] + line[1] * mm + (w || 16) / 2;
    }
    const w = SIDE_AT.map(() => null), lines = [];
    for (let k = 0; k < SIDE_AT.length; k++) {
      let z = tableZ(tip), mm = null, e = null;
      const point = s => { const q = at(s, z); return ray(q[0], q[1], K).map(x => x * centre(q, s, mm)); };
      for (let it = 0; it < 4; it++) {
        const p = at(SIDE_AT[k], z), a = edge(p, n, reach), c = edge(p, [-n[0], -n[1]], reach);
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
  return {views: out, ...(flat ? {span: norm(sub(to3d(lm[5], 15, K, pl), to3d(lm[17], 15, K, pl)))} : {fist: sideFist(look, W, H, depth, K, pl, fr.box), seen: tips.length, left: left.length})};
}
// One recorded pose (its frames measured): {ok, why, got: {finger: its profile}, fine: [fingers it gives a size of]}. flatOf(f):
// the finger's profile from the flat hand, which shows its other side. In the fan each finger is judged on its own, so one
// of them can be used when the pose is refused for the other.
function judgeSidePose(pose, frames, flatOf, span) {
  if (pose === 'back') return judgeBack(frames);
  const still = frames.some(fr => fr.colours) ? SIDE_SHAKE_C : SIDE_SHAKE;
  const shows = (f, dim) => SIDE_VIEWS[f][dim].includes(pose), need = Object.keys(SIDE_VIEWS).filter(f => shows(f, 'thickness') || shows(f, 'width')), got = {};
  for (const f of need) {
    const v = frames.map(fr => fr.views && fr.views[f]).filter(Boolean), enough = Math.max(2, frames.length / 2);
    if (v.length < enough) continue;
    const w = SIDE_AT.map((_, k) => { const x = v.map(q => q.w[k]).filter(a => a != null); return x.length >= enough ? x : null; });
    const sd = x => { const m = x.reduce((a, b) => a + b, 0) / x.length; return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length); };
    // The flat hand's thumb lies on its side and its outline is unsteady near the tip (0.7-2 mm between the frames up to 12.5 mm from
    // the tip, under 0.5 from there on; the other fingers 0.06-0.17). Those spots are left out; until version 14 they refused the hand
    const loose = pose === 'flat' && f === 'thumb';
    got[f] = {w: w.map(x => x && (!loose || sd(x) <= still) ? median(x) : null), shake: loose ? 0 : Math.max(0, ...w.slice(1, 14).filter(Boolean).map(sd)),
      spots: v[0].spots && Object.fromEntries(Object.keys(v[0].spots).map(k => [k, median(v.map(q => q.spots[k]))]))};
  }
  const bad = (why, fine = []) => ({ok: false, why, got, fine}), of = key => { const v = frames.map(fr => fr[key]).filter(x => x != null); return v.length ? median(v) : null; };
  if (pose === 'flat') {
    const failed = frames.filter(fr => fr.error);
    if (frames.filter(fr => fr.error === SIDE_NEAR).length > frames.length / 2) return bad(`${SIDE_NEAR} · ${NEAR_SKIN_TIP}`);
    if (failed.length > frames.length / 2) return bad(`${failed[0].error} · ต้องเห็นทั้งมือในกรอบ บนโต๊ะที่สีต่างจากมือชัด ๆ แสงสว่างพอ`);
    // a finger without a size near its tip is no use either: the other poses are compared with it there
    const none = need.filter(f => !got[f] || !SIDE_TIP.some(k => got[f].w[k] != null)), lost = none.filter(f => f !== 'thumb');
    if (lost.length) return bad(`ไม่เห็นขอบ${lost.map(f => TH[f]).join(' ')} · ต้องเห็นทั้งมือในกรอบ นิ้วไม่ติดกัน บนโต๊ะที่สีต่างจากมือชัด ๆ ถ้าภาพดูฟุ้งให้เช็ดเลนส์กล้อง`);
    if (Math.max(...need.filter(f => got[f]).map(f => got[f].shake)) > still) return bad('มือหรือมือถือขยับ · ถือนิ่ง ๆ แล้วถ่ายใหม่');
    return {ok: true, got, fine: need.filter(f => !none.includes(f))};    // without its thumb the hand still serves the other fingers
  }
  if (frames.filter(fr => fr.error === SIDE_NEAR).length > frames.length / 2) return bad(`${SIDE_NEAR} · ${NEAR_SKIN_TIP}`);
  const fan = pose === 'fan', one = SIDE_LEFT[pose], thumbUp = pose === 'thumb' || pose === 'print', fist = fan || one ? null : of('fist') == null ? null : of('fist') / (span || SIDE_SPAN);
  if (one && of('left') > 1) return bad(`เห็นหลายนิ้วชี้ไปทางซ้าย · ให้${TH[one]}ชี้ไปทางซ้ายนิ้วเดียว นิ้วอื่นรวมทั้งนิ้วโป้งชี้ขึ้นขอบบนจอ`);
  if (one && !(of('left') >= 1)) return bad(`ไม่เห็น${TH[one]}ชี้ไปทางซ้าย · พับ${TH[one]}จากโคนนิ้วไปทางซ้ายให้เกือบเป็นมุมฉาก นิ้วอื่นชี้ขึ้นขอบบนจอ`);
  if (pose === 'print' && of('left') >= 1) return bad('นิ้วโป้งหันข้าง ชี้ไปทางซ้าย · กำมือ ยื่นนิ้วโป้งไปทางขอบบนจอ ให้เห็นเล็บเต็ม');
  if (!fan && !one && pose !== 'print' && of('seen') > 1) return bad(`เห็นหลายนิ้ว · เหยียด${TH[pose]}นิ้วเดียว นิ้วอื่นงอเก็บ`);
  if (!thumbUp && fist > SIDE_LIFTED) return bad('มือลอยจากโต๊ะ · วางสันมือลงบนโต๊ะ แล้วถ่ายใหม่');
  const wrong = f => {
    const g = got[f], name = TH[f], n = g ? g.w.filter(x => x != null).length : 0;
    if (fan && !g) return f === 'ring' ? 'ไม่เห็นนิ้วนางแยกจากนิ้วกลาง · พับนิ้วนางลงมาอีก ให้อยู่ระหว่างนิ้วกลางกับนิ้วก้อย' : 'ไม่เห็นนิ้วก้อย · พับนิ้วก้อยจากโคนนิ้วไปทางซ้ายให้เกือบเป็นมุมฉาก อย่าให้นิ้วโป้งบัง';
    const enough = f === 'thumb' ? 6 : 8;                              // the thumb lies on the fist, its outline ends sooner
    if (f === 'thumb' && n >= 4 && n < enough) return 'เห็นนิ้วโป้งแค่ช่วงปลาย · เหยียดนิ้วโป้งไปข้างหน้าให้พ้นกำปั้น';
    if (n >= 4 && n < enough) return `นิ้วอื่นบัง${name} · ${one ? `พับ${name}จากโคนนิ้วไปทางซ้ายอีก ให้พ้นนิ้วอื่น` : fan ? 'กางนิ้วให้ห่างกันอีก และเก็บนิ้วโป้งลงมาทางข้อมือ' : `งอนิ้วอื่นให้ลึกขึ้น หรือเหยียด${name}ออกมาอีก`}`;
    if (n < enough) return `หาขอบ${name}ไม่เจอ · ${one ? 'ให้ทั้งมือ' : 'ให้นิ้วชี้ขึ้นขอบบนจอ '}อยู่ในกรอบ บนโต๊ะที่สีต่างจากมือชัด ๆ`;
    if (g.shake > still) return 'นิ้วหรือมือถือขยับ · ถือนิ่ง ๆ แล้วถ่ายใหม่';
    // without the flat hand nobody can tell which side this is, and a width would pass for a thickness
    const flat = flatOf(f);
    if (!flat) return f === 'thumb' && flatOf('index') ? 'ภาพมือแบนไม่เห็นข้างนิ้วโป้ง จึงไม่มีอะไรให้เทียบ · ข้ามท่านี้ได้' : 'ยังไม่มีภาพมือแบนที่ใช้ได้ · กลับไปถ่ายมือแบนก่อน';
    const side = shows(f, 'thickness'), r = SIDE_TIP.filter(k => g.w[k] != null && flat[k] != null).map(k => side ? g.w[k] / flat[k] : flat[k] / g.w[k]);
    g.ratio = r.length ? median(r) : null;
    if (g.ratio == null) return `เทียบปลาย${name}กับภาพมือแบนไม่ได้ · ถ่ายใหม่ให้เห็นปลายนิ้วชัด`;
    if (f === 'thumb' && !side && g.ratio > SIDE_NAIL.thumb && g.ratio <= SIDE_ROUND) return frames[0].take > 0 ? '' : 'นิ้วโป้งดูกลมหรือหันข้าง · ดูให้แน่ว่าเห็นเล็บเต็ม แล้วกดถ่ายอีกครั้ง ครั้งหน้าแอปจะรับ';
    if (pose === 'print' && !(frames[0].take > 0) && !g.w.some((x, k) => x != null && SIDE_AT[k] >= SIDE_THUMB_SEEN)) return 'เห็นนิ้วโป้งไม่ถึงโคน · ยื่นนิ้วโป้งไปทางขอบบนจอให้พ้นนิ้วอื่นอีก แล้วกดถ่ายอีกครั้ง';
    if (!(g.ratio <= SIDE_NAIL[f]) || (side && f !== 'little' && g.ratio > SIDE_MAYBE && fist != null && fist < SIDE_LYING))
      return side ? `${name}: เห็นเล็บเต็ม ไม่ใช่ด้านข้าง · ตั้งมือบนสันมือ หมุนจนเล็บหันไปทาง${fan || one ? 'ขอบบนจอ' : 'ขวา'}` : `${name}: เห็นด้านข้าง ท่านี้ต้องเห็นเล็บเต็ม · หมุนมือจนเล็บหันเข้าหากล้อง`;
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
// A thumb is widest at its joint and narrower behind it; where its outline gets wider again it has run on into the web or the ball of
// the thumb. The spots from there on are dropped (in place).
function thumbEnd(profile) {
  if (!profile) return;
  let most = 0, least = Infinity;                                     // the joint, and the narrowest since
  for (let k = 0; k < profile.length; k++) {
    const x = profile[k];
    if (x == null || SIDE_AT[k] < 15) continue;
    if (most - least > 0.4) { if (x > least + 0.7) { profile.fill(null, k); return; } least = Math.min(least, x); }
    else if (x > most) { most = x; least = x; } else least = Math.min(least, x);
  }
}
// ------------------------------------------------------------------ the back of the hand
// Pose 'back' (from version 15): the hand flat, palm down, fingers straight. It gives no size of a finger, but it shows where the fingers
// bend: the skin folds lie right over the middle joint, and the knuckles are joints too, while the palm side only shows where the
// fingers part. The folds are looked for in the picture (alongFinger; over the end joint the edge of the nail is taken for them, so that
// joint is worked out from the palm side's middle segment, addSideShape). The tracker's points are not used for them: from either side
// it puts the middle joint 3-5 mm too near the hand, and its fingertip 2-3 mm short. The distance between its middle joint and its
// knuckle holds up (within 3 mm of average bones), so the knuckle is the middle fold plus that.
// On the one hand scanned from both sides (2026-12-19, 36 frames) the knuckles come out 3-5 mm (index, middle) and 9 mm (ring, little)
// deeper in the hand than the finger lengths of the palm side end.
// Three groups of 6 frames agree within 0.7.
// {knuckles: {finger: {side, behind, high}}, joints: {finger: {middle, knuckle}}}, mm: side = to the thumb side of the middle
// knuckle, behind = towards the wrist from it, high = the skin above the table; joints = how far from the end of the finger's outline,
// null where no fold was found.
const BACK_HIGH = [12, 45];                                           // how high the knuckles of a flat hand can lie above the table (mm), with room for thin and thick hands
function measureBackFrame(img, W, H, depth, K, fr) {
  const lm = fr.lmc || [];
  if (lm.length !== 21) return {error: 'ไม่เห็นมือทั้งมือ'};
  if (lm.some((p, i) => i > 4 && !(p[2] > SIDE_SURE))) return {error: 'เห็นข้อนิ้วไม่ครบ'};
  const a = v2(lm[0], lm[5]), b = v2(lm[0], lm[17]);
  if (a[0] * b[1] - a[1] * b[0] < 0) return {error: 'เห็นฝ่ามือ'};       // the sign tells the side of a right hand, as in measureFrame
  if (!(unit2(v2(lm[0], lm[9]))[0] < -0.7)) return {error: 'ปลายนิ้วไม่ได้ชี้ไปทางขอบบนจอ'};
  if (bendDeg(lm) > 30) return {error: 'นิ้วงอ'};
  const seen = measureFrame(img, W, H, depth, null, K, lm.map(p => [p[0], p[1]]), false);
  if (seen.reject) return {error: seen.reject};
  if (seen.gap < NEAR_SKIN) return {error: SIDE_NEAR};
  const pl = seen.plane, marks = lm.filter((_, i) => i > 4 && i % 4 === 1).map(p => [p[0], p[1]]);
  const high = lm.map(p => {
    const c = Math.floor(p[0] / W * depth.w), r = Math.floor(p[1] / H * depth.h), v = [];
    for (let i = r - 1; i <= r + 1; i++) for (let j = c - 1; j <= c + 1; j++) if (i >= 0 && j >= 0 && i < depth.h && j < depth.w && depth.data[i * depth.w + j] > 100) v.push(depth.data[i * depth.w + j]);
    return v.length ? dot(pl.n, ray(p[0], p[1], K)) * median(v) + pl.d : null;
  });
  const at = lm.map((p, i) => to3d(p, Math.min(BACK_HIGH[1], Math.max(4, high[i] == null ? 15 : high[i])), K, pl)), flat = (p, q) => { const d = sub(p, q), k = dot(d, pl.n); return sub(d, pl.n.map(x => x * k)); };
  const z = flat(at[9], at[0]), l = norm(z), front = z.map(x => x / l), across = cross(pl.n, front), sign = dot(flat(at[2], at[0]), across) < 0 ? -1 : 1, out = {knuckles: {}, joints: {}};
  for (const [f, id] of Object.entries(FINGERS)) if (f !== 'thumb') {
    const d = flat(at[id[0]], at[9]);
    out.knuckles[f] = {side: sign * dot(d, across), behind: -dot(d, front), high: high[id[0]]};
    // a fold lies on top of the finger, twice as high as the outline whose end the distance is counted from
    const own = seen.m._along && seen.m._along[f], fold = own && own.folds && own.folds[1], q = fold && lerp2(fold.e1, fold.e2, 0.5);
    if (q) marks.push(q);
    const middle = q ? norm(flat(to3d(q, 2 * FH[f], K, pl), to3d(own.tip, FH[f], K, pl))) : null;
    out.joints[f] = {middle, knuckle: q ? middle + norm(flat(at[id[0]], at[id[1]])) : null};
  }
  return {back: out, marks, seen: {...seen, lm: lm.map(p => [p[0], p[1]]), depthW: depth.w, depthH: depth.h}};
}
function judgeBack(frames) {
  const bad = why => ({ok: false, why, got: {}, fine: []}), good = frames.filter(fr => fr.back), failed = frames.find(fr => fr.error);
  if (good.length < Math.max(2, frames.length / 2)) return bad(`${failed ? failed.error : 'ไม่เห็นมือทั้งมือ'} · คว่ำมือขวาวางราบ นิ้วเหยียดตรง ปลายนิ้วชี้ขึ้น ให้เห็นทั้งมือในกรอบ`);
  const back = {frames: good.length, knuckles: {}, joints: {}}; let shake = 0;
  for (const part of ['knuckles', 'joints']) for (const f of Object.keys(good[0].back[part])) {
    back[part][f] = {};
    for (const k of Object.keys(good[0].back[part][f])) {
      const v = good.map(fr => fr.back[part][f][k]).filter(x => x != null), m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
      back[part][f][k] = v.length >= Math.max(2, frames.length / 2) ? median(v) : null;
      if (part === 'knuckles' && k !== 'high') shake = Math.max(shake, Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1)));
    }
  }
  const high = median(Object.values(back.knuckles).map(q => q.high).filter(x => x != null));
  if (!(high > BACK_HIGH[0] && high < BACK_HIGH[1])) return bad('มือไม่ได้วางราบบนโต๊ะ · วางฝ่ามือให้แนบโต๊ะ');
  if (shake > 2.5) return bad('มือหรือมือถือขยับ · ถือนิ่ง ๆ แล้วถ่ายใหม่');
  return {ok: true, got: {}, fine: [], back};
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
  const worth = t => t.ok ? (t.part ? 8 : 9) + t.fine.length / 10 : t.fine.length;      // a flat hand with its thumb before one without; a refused fan can still give one finger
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
  const withFinger = f => flats.filter(g => g.fine.includes(f)), flatOf = f => merge(withFinger(f).map(g => g.got[f].w));
  const spans = flats.flatMap(g => g.frames.map(fr => fr.span)).filter(Boolean), span = spans.length ? median(spans) : null;
  for (const g of all) if (g.pose !== 'flat') judge(g, flatOf, span);
  const fingers = {};
  for (const [f, view] of Object.entries(SIDE_VIEWS)) {
    const seen = poses => all.filter(g => poses.includes(g.pose) && g.fine.includes(f)).map(g => g.got[f].w), out = {};
    for (const dim of ['width', 'thickness']) out[dim] = merge(seen(view[dim]));
    if (f === 'thumb') { thumbEnd(out.width); if (out.thickness) out.thickness.forEach((_, k) => { if (SIDE_AT[k] > SIDE_WEB) out.thickness[k] = null; }); }
    const got = seen(view.thickness);
    out.sets = got.length;
    out.spread = got.length > 1 ? Math.max(0, ...SIDE_AT.map((_, k) => got.every(p => p[k] != null) ? Math.max(...got.map(p => p[k])) - Math.min(...got.map(p => p[k])) : 0)) : null;
    const both = SIDE_AT.map((_, k) => k).filter(k => SIDE_AT[k] >= 15 && out.width && out.thickness && out.width[k] != null && out.thickness[k] != null).slice(-3);
    out.ratio = both.length === 3 ? mean(both.map(k => out.thickness[k] / out.width[k])) : null;
    const late = SIDE_AT.map((_, k) => k).filter(k => both.length === 3 && SIDE_AT[k] >= SIDE_AT[both[2]] - 20 && k <= both[2] && out.width[k] != null && out.thickness[k] != null);
    const trend = f !== 'thumb' && both.length === 3 && SIDE_AT[both[2]] >= 40 ? fitLine(late.map(k => SIDE_AT[k]), late.map(k => out.thickness[k] / out.width[k])) : null;
    const hidden = SIDE_BASE[f] && all.some(g => SIDE_LEFT[g.pose] === f && g.fine.includes(f)) && !all.some(g => g.pose === f && g.fine.includes(f)) ? SIDE_BASE[f] : 0;
    const ratioAt = s => trend ? Math.max(out.ratio, Math.min(1.1, trend[0] + trend[1] * s)) : out.ratio;
    for (const spot of ['base', 'mid']) {
      const own = withFinger(f), at = own.length && own[0].got[f].spots[spot] != null ? mean(own.map(g => g.got[f].spots[spot])) : null;
      if (at == null) continue;
      const width = sideAt(out.width, at, 8), t = sideAt(out.thickness, at, 2.5), est = t == null && width != null && out.ratio != null;
      out[spot] = {at, width, thickness: est ? width * Math.max(ratioAt(at), spot === 'base' ? hidden : 0) : t, est};
    }
    fingers[f] = out;
  }
  const poses = all.sort((a, b) => a.set - b.set || order(a) - order(b)).map(({pose, set, takes: [t], used}) => ({pose, set, take: t.take, ok: t.ok, why: t.why || '', ...(pose === 'flat' && used.ok && !used.fine.includes('thumb') ? {noThumb: true} : {}),
    ...(used !== t ? {kept: {take: used.take, ok: used.ok}} : {}),
    sizes: pose === 'flat' ? {} : Object.fromEntries(t.fine.map(f => [f, t.got[f].w[4]]).filter(([, x]) => x != null)),
    ratio: pose === 'flat' ? {} : Object.fromEntries(Object.entries(t.got).filter(([, q]) => q.ratio != null).map(([f, q]) => [f, q.ratio]))}));
  const back = all.find(g => g.pose === 'back' && g.ok);
  return {v: 2, app: VERSION, at: SIDE_AT, poses, fingers, measured: Object.keys(fingers).filter(f => fingers[f].thickness), ...(back ? {back: back.used.back} : {})};
}
// Puts the thickness measured from the side into a scan's summary, in place of the one estimated from the width, with the
// circumference of the ellipse the two make. side: summarizeSide's result for the same hand, or null (nothing changes).
function applySide(sum, side, shape) {
  if (!side || !side.fingers) return sum;
  for (const [f, s] of Object.entries(side.fingers)) {
    const put = (key, x, how) => { const d = (s.spread || 0) / 2; sum[key] = {median: x, p25: x - d, p75: x + d, n: s.sets, how}; };
    // a scan's thumb lies on its side, so its width there is really the thickness: only the side recording has both
    if (f === 'thumb' && s.base && s.base.width != null) put('thumb_width', s.base.width, 'วัดจากภาพที่เห็นเล็บนิ้วโป้ง');
    for (const [spot, wide, key] of [['base', '_width', '_thickness'], ['mid', '_width2', '_thickness2']]) {
      const w = sum[f + wide], own = shape && shape[f] && shape[f].middle;
      let at = s[spot];
      // the middle segment at the same place as its width (middleSpots). The outline here ends with the nail, the shape's distances with the flesh
      if (spot === 'mid' && at && own) { const d = own + (shape[f].nail || 0), t = sideAt(s.thickness, d, 2.5); at = {at: d, width: w && w.median, thickness: t, est: t == null}; }
      if (at && at.thickness != null && !at.est) put(f + key, at.thickness, 'วัดจากภาพด้านข้าง');
      else if (at && s.ratio != null && w) put(f + key, (at.est && at.thickness != null ? at.thickness / at.width : s.ratio) * w.median, 'ภาพด้านข้างมองไม่ถึงจุดนี้: คิดจากสัดส่วนหนาต่อกว้างที่วัดได้ของนิ้วนี้');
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
  // where the fingers bend. Seen from the back a long nail is part of the outline; the palm side knows how long it is
  if (side && side.back) {
    shape.back = {from: 'scan', ...JSON.parse(JSON.stringify(side.back))};
    for (const [f, j] of Object.entries(shape.back.joints)) {
      const s = shape[f] || {};
      for (const k of Object.keys(j)) if (j[k] != null && s.nail) j[k] -= s.nail;
      j.end = j.middle != null && s.seg && (s.from || {}).seg === 'scan' ? j.middle - s.seg[1] : null;
    }
  }
  return shape;
}

// ------------------------------------------------------------------ a side recording saved by the app
// Measures the frames not measured yet, so the app can call it again after every pose. Posts the result to Swift
// ('side'). window.sideLive: the page runs out of sight, only for the message.
const backSkin = {};                                               // the last photo of the back: {of: jpg name, skin}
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
  // a flat hand taken from the person's scan has the scan's 21 points (all of them sure, or it would not have been saved) and no frame
  // drawn on the screen: around the hand, from the fingertips to the wrist
  for (const fr of man.frames) if (fr.pose === 'flat' && fr.lm && fr.lm.length === 21) {
    if (!fr.lmc) fr.lmc = fr.lm.map(p => [p[0], p[1], 1]);
    if (!fr.box) { const xs = fr.lm.map(p => p[0]), ys = fr.lm.map(p => p[1]), m = 0.3 * len2(v2(fr.lm[5], fr.lm[17])), [x0, y0, x1, y1] = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs), Math.max(...ys) + m]; fr.box = [[x0, y1], [x0, y0], [x1, y0], [x1, y1]]; }
  }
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
      if (used.ok && !p.noThumb && !g.takes.find(q => q.take === used.take).part) break;
    }
    if (flat(g)) {
      const p = summarizeSide(frames).poses.find(q => q.pose === 'flat' && q.set === g.set), used = p.kept ? p.kept : p;
      if (used.ok) spans.push({set: g.set, mm: frames.filter(fr => fr.pose === 'flat' && fr.set === g.set && fr.take === used.take).map(fr => fr.span).filter(Boolean)});
    }
  }
  const side = summarizeSide(frames);
  // the skin of the back of the hand, for the 3D hand; made once per photo, as the app comes back after every pose
  if (side.back) {
    const p = side.poses.find(q => q.pose === 'back' && (q.kept || q).ok), seen = man.frames.filter(fr => p && fr.pose === 'back' && fr.set === p.set && (fr.take || 0) === (p.kept || p).take).map(fr => ({...(sideSeen.get(fr.jpg) || {}).seen, jpg: fr.jpg})).filter(r => r.mask);
    if (seen.length && backSkin.of !== seen[0].jpg) Object.assign(backSkin, {of: seen[0].jpg, skin: await HandScan.back(seen, async r => { await grab(r); return g.getImageData(0, 0, W, H); })});
    if (seen.length && backSkin.skin) side.back = {...side.back, skin: backSkin.skin};
  }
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
    for (const p of seen.marks || []) { g.beginPath(); g.arc(p[0], p[1], 5 / sc, 0, 7); g.stroke(); }
    for (const v of Object.values(seen.views || {})) for (const [a, b] of v.lines) { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (!used.ok) { g.strokeStyle = '#ff4136'; g.lineWidth = 8; g.strokeRect(i % cols * tw + 4, Math.floor(i / cols) * th + 4, tw - 8, th - 8); }
    g.restore();
  }
}
