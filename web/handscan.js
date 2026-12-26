// What a scan shows of the hand as a whole, for the 3D hand (web/hand3d.js; backlog E4-01): the outline of palm and wrist, where the
// fingers and the thumb start and how high the palm stands, of this very hand instead of usual proportions. It only reads the frames that
// measure.js has measured (outline, LiDAR heights, table, tracked points) and changes no measured size.
//
//   await HandScan.add(shape, sum, frames, picture);          // shape.palm: outline, finger bases, heights and skin; null when the scan does not show them well
//   side.back.skin = await HandScan.back(frames, picture);     // the skin of the back of the hand, from its photos
//
// The skin is one of the scan's own: like the scan it stays on the device, never in the repository.
//
// All in mm on the table, in the hand's own frame as in hand3d.js: the origin is the middle of the wrist at the first crease, z goes to the
// middle of the middle finger's base, x to the thumb. The tracked points lie up to 6 mm beside the fingers' middles, nearly all to the same
// side, so they only say which finger is where; the middles come from the outline.
const HandScan = (() => {
  const PALM = [0, 5, 9, 13, 17], FOUR = ['index', 'middle', 'ring', 'little'], mean = v => v.reduce((a, b) => a + b, 0) / v.length;
  const unit3 = a => { const l = norm(a) || 1; return a.map(v => v / l); }, sd = v => { const m = mean(v); return Math.sqrt(mean(v.map(x => (x - m) ** 2))); };
  const HALF = 15, FINGER = 8;                               // the outline is where the hand is widest: this high above the table at the palm and at the fingers
  // one frame's own axes on the table, from the tracked wrist to the middle knuckle: to (camera -> [x, z]), at ([x, z], height -> camera)
  function own(r) {
    const {K, plane: pl, lm} = r, n = pl.n, W = 2 * K[2], H = 2 * K[3];
    const hAt = p => { const j = Math.floor(p[0] / W * r.depthW), i = Math.floor(p[1] / H * r.depthH), v = []; for (let b = i - 2; b <= i + 2; b++) for (let a = j - 2; a <= j + 2; a++) if (b >= 0 && a >= 0 && b < r.depthH && a < r.depthW) { const h = r.height[b * r.depthW + a]; if (h > 5 && h < 60) v.push(h); } return v.length > 6 ? median(v) : 25; };
    const level = v => { const k = dot(v, n); return v.map((x, i) => x - k * n[i]); }, P = lm.map((p, i) => to3d(p, i === 0 ? 0.6 * hAt(p) : (i - 1) % 4 === 0 ? HALF : FINGER, K, pl)), O = P[9];
    const z = unit3(level(sub(O, P[0]))); let x = cross(n, z); if (dot(sub(P[5], O), x) < 0) x = x.map(v => -v);
    const foot = level(O).map((v, i) => v - pl.d * n[i]), to = q => { const d = sub(q, O); return [dot(d, x), dot(d, z)]; };
    return {r, to, hAt, at: (p, h) => [0, 1, 2].map(i => foot[i] + p[0] * x[i] + p[1] * z[i] + h * n[i]), pts: P.map(to)};
  }
  // the turn and shift that bring the points a onto the points b (least squares)
  function turn(a, b) {
    const ca = [0, 1].map(i => mean(a.map(p => p[i]))), cb = [0, 1].map(i => mean(b.map(p => p[i])));
    let c = 0, s = 0; a.forEach((p, i) => { const u = [p[0] - ca[0], p[1] - ca[1]], v = [b[i][0] - cb[0], b[i][1] - cb[1]]; c += u[0] * v[0] + u[1] * v[1]; s += u[0] * v[1] - u[1] * v[0]; });
    const l = Math.hypot(c, s) || 1; c /= l; s /= l;
    return {on: p => [cb[0] + c * (p[0] - ca[0]) - s * (p[1] - ca[1]), cb[1] + s * (p[0] - ca[0]) + c * (p[1] - ca[1])], back: p => [ca[0] + c * (p[0] - cb[0]) + s * (p[1] - cb[1]), ca[1] - s * (p[0] - cb[0]) + c * (p[1] - cb[1])]};
  }
  // a frame's outline at a place of the hand: 1 inside, 0 outside, -1 beyond the picture
  const inside = (f, p, h) => { const {K, roi, mask} = f.r, P = f.find(p, h), u = P[0] / P[2] * K[0] + K[2], v = P[1] / P[2] * K[1] + K[3]; if (u < 1 || v < 1 || u > 2 * K[2] - 2 || v > 2 * K[3] - 2) return -1; const a = Math.floor((u - roi.X0) * roi.s), b = Math.floor((v - roi.Y0) * roi.s); return a >= 0 && b >= 0 && a < roi.mw && b < roi.mh ? mask[b * roi.mw + a] : 0; };
  // from p in direction d to the outline (mm); null when p is outside or the picture ends first
  function reach(f, p, d, h, far) {
    if (inside(f, p, h) !== 1) return null;
    for (let t = 0.5; t <= far; t += 0.5) { const q = k => inside(f, [p[0] + d[0] * k, p[1] + d[1] * k], h), v = q(t); if (v < 0) return null; if (!v && !q(t + 0.5) && !q(t + 1)) return t - 0.25; }
    return null;
  }
  // the middle line of a finger in one frame, from the tracked points a (base) and b (tip): {p: a point on it, d: its direction, tip}
  function middleLine(f, a, b, from, to) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], s = [d[1], -d[0]], on = [];
    for (let t = from; t <= to; t += 0.05) for (const o of [0, 4, -4, 7]) {
      const q = [a[0] + d[0] * l * t + s[0] * o, a[1] + d[1] * l * t + s[1] * o], u = reach(f, q, s, FINGER, 20), v = reach(f, q, [-s[0], -s[1]], FINGER, 20);
      if (u == null || v == null) continue;
      on.push([l * t, o + (u - v) / 2]); break;
    }
    if (on.length < 5) return null;
    const mt = mean(on.map(q => q[0])), mo = mean(on.map(q => q[1])), k = on.reduce((t, q) => t + (q[0] - mt) * (q[1] - mo), 0) / on.reduce((t, q) => t + (q[0] - mt) ** 2, 0), off = mo - k * mt, dir = unit2([d[0] + k * s[0], d[1] + k * s[1]]);
    return {base: [a[0] + s[0] * off, a[1] + s[1] * off], d: dir};
  }
  // All frames in one frame of the hand; without sum (the back of the hand) it starts at the tracked wrist. Each gets find (place of the hand, height -> camera) and on (camera -> place of the hand).
  function together(results, sum) {
    const flat = results.filter(r => r.height && r.tilt < 12).slice(0, 36), F = flat.map(own); if (F.length < 3 || sum && !sum._hl_flat) return null;
    const avg = () => F[0].pts.map((_, i) => [0, 1].map(k => median(F.map(f => f.t.on(f.pts[i])[k]))));
    let m = F[0].pts; for (let i = 0; i < 3; i++) { F.forEach(f => { f.t = turn(PALM.map(i => f.pts[i]), PALM.map(i => m[i])); }); m = avg(); }
    const set = (O, z) => { const x = [z[1], -z[0]], to = p => { const q = [p[0] - O[0], p[1] - O[1]]; return [q[0] * x[0] + q[1] * x[1], q[0] * z[0] + q[1] * z[1]]; }, from = p => [O[0] + p[0] * x[0] + p[1] * z[0], O[1] + p[0] * x[1] + p[1] * z[1]];
      for (const f of F) { f.on = P => to(f.t.on(f.to(P))); f.find = (p, h) => f.at(f.t.back(from(p)), h); } return to; };
    // first by the tracked points: the crease that the hand length starts from, in the frames that saw that one
    let to = set([0, 0], [0, 1]);
    if (sum) for (const f of F) f.crease = f.r.m._hl_crease && Math.abs(f.r.m._hl_crease - sum._hl_flat) < 3;
    const near = !sum ? F.map(f => f.on(to3d(f.r.lm[0], 15, f.r.K, f.r.plane))) : F.map(f => { const l = f.r.lines.find(q => /^Len/.test(q[2])); return l && f.crease ? f.on(to3d(l[0], f.hAt(l[0]), f.r.K, f.r.plane)) : null; }).filter(Boolean);
    if (near.length < 3) return null;
    const crease = [0, 1].map(k => median(near.map(p => p[k]))), z0 = unit2(v2(crease, m[9]));
    to = set(crease, z0);
    // then by the outline: the middle of the wrist, and the middle of the middle finger where it starts
    const wrist = [-3, -6, -9, -12].flatMap(z => F.map(f => { const a = reach(f, [0, z], [1, 0], HALF, 70), b = reach(f, [0, z], [-1, 0], HALF, 70); return a == null || b == null ? null : (a - b) / 2; })).filter(v => v != null);
    const base = F.map(f => { const p = i => to(f.t.on(f.pts[i])), l = middleLine(f, p(9), p(12), 0.4, 0.85); return l && l.base; }).filter(Boolean);
    if (wrist.length < 8 || base.length < 3) return null;
    const x0 = [z0[1], -z0[0]], place = q => [crease[0] + q[0] * x0[0] + q[1] * z0[0], crease[1] + q[0] * x0[1] + q[1] * z0[1]], O = place([median(wrist), 0]), B = place([0, 1].map(k => median(base.map(b => b[k]))));
    to = set(O, unit2(v2(O, B)));
    const T = {frames: F, sum, of: (f, i) => to(f.t.on(f.pts[i])), mid: to(B)[1]};
    // where each finger ends and which way it points, in the frame the picture comes from (fingers move between two placements)
    T.tips = f => Object.fromEntries(Object.entries(FINGERS).map(([name, id]) => {
      const th = name === 'thumb', l = middleLine(f, T.of(f, id[th ? 1 : 0]), T.of(f, id[3]), th ? 0.45 : 0.4, 0.85), p = T.of(f, id[3]); if (!l) return null;
      const t = (p[0] - l.base[0]) * l.d[0] + (p[1] - l.base[1]) * l.d[1] - 8, q = [l.base[0] + l.d[0] * t, l.base[1] + l.d[1] * t], far = reach(f, q, l.d, FINGER, 30); if (far == null) return null;
      const nail = sum && f.r.m._nail && f.r.m._nail[name] >= NAIL_MIN ? f.r.m._nail[name] : 0, e = far - nail;
      return [name, [two(q[0] + l.d[0] * e), two(q[1] + l.d[1] * e), two(Math.atan2(l.d[0], l.d[1]) * 180 / Math.PI)]];
    }).filter(Boolean));
    return T;
  }

  const two = v => +v.toFixed(1), STEP = 6;                                            // mm between two heights of the palm
  function palm(T, sum) {
    if (!T || !sum.hand_width) return null;
    const {frames} = T, out = {width: two(sum.hand_width.median), bases: {}}, most = v => v.length >= 0.5 * frames.length ? v : null;
    // where each finger's middle line is at its tracked knuckle, and which way the finger points (degrees, + to the thumb)
    for (const [f, id] of Object.entries(FINGERS)) {
      const th = f === 'thumb', l = most(frames.map(fr => middleLine(fr, T.of(fr, id[th ? 1 : 0]), T.of(fr, id[3]), th ? 0.45 : 0.4, 0.85)).filter(Boolean)); if (!l) continue;
      const at = [0, 1].map(k => l.map(q => q.base[k])), a = l.map(q => Math.atan2(q.d[0], q.d[1]) * 180 / Math.PI);
      if (Math.max(sd(at[0]), sd(at[1])) < 4) out.bases[f] = {x: two(median(at[0])), z: two(median(at[1])), out: two(median(a))};
    }
    if (FOUR.some(f => !out.bases[f])) return null;
    // the outline of palm and wrist: [z, to the little finger's side, to the thumb's side], from the middle to the first gap; how much the frames differ
    const {index, little} = out.bases, off = [];
    out.sides = [];
    for (let z = -28; z <= index.z; z += 4) {
      const x = clampTo(z / index.z, 0, 1) * (index.x + little.x) / 2, [a, b] = [-1, 1].map(s => { const v = most(frames.map(f => reach(f, [x, z], [s, 0], HALF, 110)).filter(v => v != null)); if (!v) return null; off.push(pct(v, 75) - pct(v, 25)); return two(x + s * median(v)); });
      if (a != null || b != null) out.sides.push([z, z <= little.z ? a : null, b]);
    }
    out.steady = two(median(off));                           // mm between the frames' outlines
    if (out.sides.length < 15 || out.steady > 3) return null;
    // the skin between thumb and index finger: the lowest place of the gap
    const gap = []; for (const f of frames) for (let x = index.x; x < index.x + 60; x += 2) { let z = index.z + 10; if (inside(f, [x, z], HALF) !== 0) continue; while (z > 0 && inside(f, [x, z], HALF) === 0) z -= 0.5; if (z > 0) gap.push([f, x, z]); }
    const low = frames.map(f => gap.filter(g => g[0] === f).reduce((a, b) => !a || b[2] < a[2] ? b : a, null)).filter(Boolean);
    if (most(low)) out.web = [two(median(low.map(g => g[1]))), two(median(low.map(g => g[2])))];
    // how high the palm stands above the table: LiDAR's points at least 5 mm inside the outline (it smears the edges)
    const cells = new Map(), top = Math.max(...FOUR.map(f => out.bases[f].z)) + 6;
    for (const f of frames) for (let j = 0; j < f.r.depthH; j++) for (let i = 0; i < f.r.depthW; i++) {
      const h = f.r.height[j * f.r.depthW + i]; if (!(h > 8 && h < 70)) continue;
      const u = (i + 0.5) * 2 * f.r.K[2] / f.r.depthW, v = (j + 0.5) * 2 * f.r.K[3] / f.r.depthH, p = f.on(to3d([u, v], h, f.r.K, f.r.plane));
      if (p[1] < -30 || p[1] > top || Math.abs(p[0]) > 60 || [[5, 0], [-5, 0], [0, 5], [0, -5]].some(d => inside(f, [p[0] + d[0], p[1] + d[1]], HALF) === 0)) continue;
      const a = p[0] / STEP, b = p[1] / STEP;                // shared by the four places of the grid around it
      for (const [q, w] of [[[Math.floor(a), Math.floor(b)], 0], [[Math.floor(a) + 1, Math.floor(b)], 0], [[Math.floor(a), Math.floor(b) + 1], 0], [[Math.floor(a) + 1, Math.floor(b) + 1], 0]]) { const k = q.join(), g = (1 - Math.abs(a - q[0])) * (1 - Math.abs(b - q[1])) + w; if (!cells.has(k)) cells.set(k, [0, 0]); const c = cells.get(k); c[0] += g * h; c[1] += g; }
    }
    out.heights = [...cells].filter(([, c]) => c[1] > 0.4 * frames.length).map(([k, c]) => [...k.split(',').map(v => v * STEP), two(c[0] / c[1])]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    if (out.heights.length < 60) delete out.heights;
    return out;
  }
  const clampTo = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---- the skin, straight from above
  // a frame's outline without its outermost mm: there the picture shows the edge of the table as well
  function without(r, mm) {
    const {mw, mh, s} = r.roi, n = Math.max(1, Math.round(mm * r.K[0] / r.dist * s)), sum = new Int32Array((mw + 1) * (mh + 1)), out = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0, t = 0; x < mw; x++) { t += r.mask[y * mw + x] === 1; sum[(y + 1) * (mw + 1) + x + 1] = sum[y * (mw + 1) + x + 1] + t; }
    for (let y = n; y < mh - n; y++) for (let x = n; x < mw - n; x++) { const at = (a, b) => sum[b * (mw + 1) + a]; out[y * mw + x] = at(x + n + 1, y + n + 1) - at(x - n, y + n + 1) - at(x + n + 1, y - n) + at(x - n, y - n) >= 0.97 * (2 * n + 1) ** 2 ? 1 : 0; }
    return out;
  }
  const PX = 4, ROOM = {x0: -78, x1: 118, z0: -32, z1: 212}; // pixels per mm; the part of the table that is kept (mm)
  const toLinear = Float32Array.from({length: 256}, (_, v) => v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4), toStored = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const LIGHT = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // One picture (the sharpest, taken from straight above) laid flat: every place of the hand looked up where the camera saw it. Its light is evened out, so that
  // only the lamp of the 3D page makes light and shadow; what lies beside the hand gets the colours of the skin next to it.
  // {url, px, x0, z1, w, h, tips: {finger: [x, z, degrees]}, tone: [r, g, b] (0-1, sRGB)}; picture(frame) -> its pixels (RGBA)
  async function skin(T, heights, picture) {
    if (!T) return null;
    const f = T.frames.find(q => q.r.tilt < 8 && (!T.sum || q.crease)) || T.frames[0], {K, roi} = f.r, rim = without(f.r, 1.5), img = await picture(f.r), IW = img.width, IH = img.height, D = img.data;
    const w = (ROOM.x1 - ROOM.x0) * PX, h = (ROOM.z1 - ROOM.z0) * PX, high = new Map((heights || []).map(([x, z, v]) => [x + ',' + z, v])), base = T.mid;
    // height of the skin above the table: LiDAR's at the palm, a finger's thickness further on
    const tall = (x, z) => { const a = x / STEP, b = z / STEP, i = Math.floor(a), j = Math.floor(b); let s = 0, n = 1e-6; for (const [p, q, g] of [[i, j, (1 - a + i) * (1 - b + j)], [i + 1, j, (a - i) * (1 - b + j)], [i, j + 1, (1 - a + i) * (b - j)], [i + 1, j + 1, (a - i) * (b - j)]]) { const v = high.get(p * STEP + ',' + q * STEP); if (v) { s += g * v; n += g; } } const far = Math.min(1, Math.max(0, (z - base) / 25)), v = n > 0.05 ? s / n : 22; return v + (15 - v) * far; };
    const col = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {      // blocks of 1 mm: within one the way to the camera is a straight line
      const X = ROOM.x0 + (x + 0.5) / PX, Z = ROOM.z1 - (y + 0.5) / PX, t = tall(X, Z), at = p => { const q = f.find(p, t); return [q[0] / q[2] * K[0] + K[2], q[1] / q[2] * K[1] + K[3]]; }, o = at([X, Z]), dx = at([X + 1, Z]), dy = at([X, Z - 1]);
      for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
        const u = o[0] + ((dx[0] - o[0]) * a + (dy[0] - o[0]) * b) / PX, v = o[1] + ((dx[1] - o[1]) * a + (dy[1] - o[1]) * b) / PX, i = Math.floor(u - 0.5), j = Math.floor(v - 0.5), fx = u - 0.5 - i, fy = v - 0.5 - j, k = ((y + b) * w + x + a) * 4;
        if (i < 0 || j < 0 || i >= IW - 1 || j >= IH - 1) continue;
        const m = rim[Math.min(roi.mh - 1, Math.max(0, Math.floor((v - roi.Y0) * roi.s))) * roi.mw + Math.min(roi.mw - 1, Math.max(0, Math.floor((u - roi.X0) * roi.s)))]; if (!m) continue;
        const q = (j * IW + i) * 4, r = q + IW * 4;
        for (let c = 0; c < 3; c++) col[k + c] = (toLinear[D[q + c]] * (1 - fx) + toLinear[D[q + 4 + c]] * fx) * (1 - fy) + (toLinear[D[r + c]] * (1 - fx) + toLinear[D[r + 4 + c]] * fx) * fy;
        col[k + 3] = 1;
      }
    }
    // means over squares of 2, 4, 8 ... pixels, only of the skin; going back up they fill what is empty
    const levels = [{w, h, c: col}];
    while (Math.min(levels[levels.length - 1].w, levels[levels.length - 1].h) > 8) { const a = levels[levels.length - 1], b = {w: a.w >> 1, h: a.h >> 1}; b.c = new Float32Array(b.w * b.h * 4); for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) { const k = (y * b.w + x) * 4; let n = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const q = ((2 * y + j) * a.w + 2 * x + i) * 4, g = a.c[q + 3]; n += g; for (let c = 0; c < 3; c++) b.c[k + c] += g * a.c[q + c]; } if (n) for (let c = 0; c < 3; c++) b.c[k + c] /= n; b.c[k + 3] = Math.min(1, n / 2); } levels.push(b); }
    const soft = (l, x, y, c) => { const u = Math.min(l.w - 1.001, Math.max(0, x)), v = Math.min(l.h - 1.001, Math.max(0, y)), i = u | 0, j = v | 0, fx = u - i, fy = v - j, k = (j * l.w + i) * 4 + c; return (l.c[k] * (1 - fx) + l.c[k + 4] * fx) * (1 - fy) + (l.c[k + l.w * 4] * (1 - fx) + l.c[k + l.w * 4 + 4] * fx) * fy; };
    { const c = levels[levels.length - 1].c, sum = [0, 0, 0, 1e-9]; for (let k = 0; k < c.length; k += 4) for (let i = 0; i < 4; i++) sum[i] += (i < 3 ? c[k + 3] : 1) * c[k + i];      // the coarsest one: its empty places get the mean of the others
      for (let k = 0; k < c.length; k += 4) for (let i = 0; i < 3; i++) c[k + i] = c[k + 3] * c[k + i] + (1 - c[k + 3]) * sum[i] / sum[3]; }
    for (let n = levels.length - 2; n >= 0; n--) { const a = levels[n], b = levels[n + 1]; for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const k = (y * a.w + x) * 4, g = a.c[k + 3]; if (g < 1) for (let c = 0; c < 3; c++) a.c[k + c] = g * a.c[k + c] + (1 - g) * soft(b, (x - 0.5) / 2, (y - 0.5) / 2, c); } }
    // the slow changes of light (over 2-3 cm) go, the colours stay
    const wide = levels[Math.min(levels.length - 1, 6)], step = w / wide.w, inHand = []; for (let k = 0; k < w * h; k += 97) if (col[k * 4 + 3] === 1) inHand.push(k * 4);
    if (inHand.length < 500) return null;
    const mid = [0, 1, 2].map(c => median(inHand.map(k => col[k + c]))), usual = LIGHT(...mid), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), out = g.createImageData(w, h), to = GOAL / usual;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4, u = (x + 0.5) / step - 0.5, v = (y + 0.5) / step - 0.5, even = (usual / Math.max(0.02 * usual, LIGHT(soft(wide, u, v, 0), soft(wide, u, v, 1), soft(wide, u, v, 2)))) ** EVEN; for (let c = 0; c < 3; c++) out.data[k + c] = toStored(Math.min(1, col[k + c] * even * to)); out.data[k + 3] = 255; }
    g.putImageData(out, 0, 0);
    return {url: cv.toDataURL('image/jpeg', 0.86), px: PX, x0: ROOM.x0, z1: ROOM.z1, w, h, tone: mid.map(v => +(toStored(Math.min(1, v * to)) / 255).toFixed(3)), light: +usual.toFixed(4), tips: T.tips(f)};
  }
  const EVEN = 0.85, GOAL = 0.42;                            // how much of the slow changes of light is taken out; the skin's mean light in the picture (linear, 0-1)
  // puts palm and skin into the result of a scan (shape.palm). Only the 3D hand uses them, so nothing here may cost the measurement
  async function add(shape, sum, results, picture) {
    try { const T = together(results, sum); shape.palm = palm(T, sum); if (shape.palm) shape.palm.skin = await skin(T, shape.palm.heights, picture); } catch (e) { console.warn('3D hand: usual palm', e); }
  }
  // the skin of the back of the hand, from the photos of it (web/side.js); null when they do not show it well enough
  const back = async (results, picture) => skin(together(results, null), null, picture).catch(e => { console.warn('3D hand: no skin of the back', e); return null; });
  return {add, back, together, palm, skin, inside};
})();
