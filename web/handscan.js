// What a scan shows of the hand as a whole, for the 3D hand (web/hand3d.js; backlog E4-01): the outline of palm and wrist, where the
// fingers and the thumb start and how high the palm stands, of this very hand instead of usual proportions. It only reads the frames that
// measure.js has measured (outline, LiDAR heights, table, tracked points) and changes no measured size.
//
//   HandScan.add(shape, sum, frames);                       // shape.palm; null when the scan does not show the hand well enough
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
  // A finger's own outline in one frame: from the end of its flesh back along its middle line l, every 5 mm how far it reaches to the thumb's side and to the other
  function sidesOf(f, name, l, tip) {
    const s = [l.d[1], -l.d[0]], t = (tip[0] - l.base[0]) * l.d[0] + (tip[1] - l.base[1]) * l.d[1] - 8, at = k => [l.base[0] + l.d[0] * k, l.base[1] + l.d[1] * k], far = reach(f, at(t), l.d, FINGER, 30); if (far == null) return null;
    const nail = f.r.m._nail && f.r.m._nail[name] >= NAIL_MIN ? f.r.m._nail[name] : 0, len = t + far - nail, rows = [];
    for (let d = 5; d < len + 8; d += 5) { const a = reach(f, at(len - d), s, FINGER, 24), b = reach(f, at(len - d), [-s[0], -s[1]], FINGER, 24); rows.push([d, a, b]); }
    return {len, rows};
  }
  // All frames in one frame of the hand. Each gets find (place of the hand, height -> camera) and on (camera -> place of the hand).
  function together(results, sum) {
    const flat = results.filter(r => r.height && r.tilt < 12).slice(0, 36), F = flat.map(own); if (F.length < 5 || !sum._hl_flat) return null;
    const avg = () => F[0].pts.map((_, i) => [0, 1].map(k => median(F.map(f => f.t.on(f.pts[i])[k]))));
    let m = F[0].pts; for (let i = 0; i < 3; i++) { F.forEach(f => { f.t = turn(PALM.map(i => f.pts[i]), PALM.map(i => m[i])); }); m = avg(); }
    const set = (O, z) => { const x = [z[1], -z[0]], to = p => { const q = [p[0] - O[0], p[1] - O[1]]; return [q[0] * x[0] + q[1] * x[1], q[0] * z[0] + q[1] * z[1]]; }, from = p => [O[0] + p[0] * x[0] + p[1] * z[0], O[1] + p[0] * x[1] + p[1] * z[1]];
      for (const f of F) { f.on = P => to(f.t.on(f.to(P))); f.find = (p, h) => f.at(f.t.back(from(p)), h); } return to; };
    // first by the tracked points: the crease that the hand length starts from, in the frames that saw that one
    let to = set([0, 0], [0, 1]);
    for (const f of F) f.crease = f.r.m._hl_crease && Math.abs(f.r.m._hl_crease - sum._hl_flat) < 3;
    const near = F.map(f => { const l = f.r.lines.find(q => /^Len/.test(q[2])); return l && f.crease ? f.on(to3d(l[0], f.hAt(l[0]), f.r.K, f.r.plane)) : null; }).filter(Boolean);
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
      // its outline: [mm from the tip, to the thumb's side, to the other side of the middle line]
      const own = most(frames.map((fr, i) => { const q = middleLine(fr, T.of(fr, id[th ? 1 : 0]), T.of(fr, id[3]), th ? 0.45 : 0.4, 0.85); return q && sidesOf(fr, f, q, T.of(fr, id[3])); }).filter(Boolean)); if (!own || !out.bases[f]) continue;
      const rows = []; for (let i = 0; i < 24; i++) { const v = [1, 2].map(k => own.map(o => o.rows[i] && o.rows[i][k]).filter(x => x != null)); if (v.some(q => q.length < 0.5 * frames.length)) continue; rows.push([5 * (i + 1), ...v.map(q => two(median(q)))]); }
      Object.assign(out.bases[f], {len: two(median(own.map(o => o.len))), edges: rows});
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
    // how far down the gaps between the fingers go: the lowest place that is still outside, [x, z]
    const {middle, ring} = out.bases, gap = (from, to, z0) => { const v = most(frames.map(f => { let best = null; for (let x = from; x <= to; x += 1.5) { let z = z0; if (inside(f, [x, z], FINGER) !== 0) continue; while (z > 0 && inside(f, [x, z], FINGER) === 0) z -= 0.5; if (z > 0 && (!best || z < best[1])) best = [x, z]; } return best; }).filter(Boolean)); return v && [0, 1].map(k => two(median(v.map(p => p[k])))); };
    out.web = gap(index.x, index.x + 60, index.z + 10);
    out.gaps = [[middle, index], [ring, middle], [little, ring]].map(([a, b]) => { const z = Math.max(a.z, b.z) + 28, at = q => q.x + Math.tan(q.out * Math.PI / 180) * (z - q.z); return gap(Math.min(a.x, at(a)), Math.max(b.x, at(b)), z); });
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

  // puts it into the result of a scan. Only the 3D hand uses it, so nothing here may cost the measurement
  function add(shape, sum, results) { try { shape.palm = palm(together(results, sum), sum); } catch (e) { console.warn('3D hand: usual palm', e); } }
  return {add, together, palm, inside};
})();
