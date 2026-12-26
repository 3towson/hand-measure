// The user's right hand as a 3D surface, from the measured values (backlog E4-01). No library, no ready-made hand: the
// surface is where one function, distance(), is zero. That function is built from the finger lengths, segments, widths
// and thicknesses, the hand length and the hand width, and the grips (Sprint 2) can ask it how far a mouse is from the skin.
//
// Hand frame, in mm, palm down as on a mouse (models/README.md: +Y up, +Z to the front): the origin is the middle of the
// first wrist crease, z goes to the middle knuckle, y to the back of the hand, x to the thumb side.
//
//   const hand = Hand3D.build({summary, shape});             // window.__result, or manualHand's answer
//   const mesh = Hand3D.surface(hand);                       // {positions, normals, folds, index}
//   const sizes = Hand3D.measure(hand, mesh);                // the sizes read back off the triangles
const Hand3D = (() => {
  const FOUR = ['index', 'middle', 'ring', 'little'], ALL = [...FOUR, 'thumb'], RAD = Math.PI / 180;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], minus = (a, b) => add(a, b, -1);
  const inner = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], size = a => Math.hypot(a[0], a[1], a[2]);
  const times = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = size(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const turn = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), x = times(k, v), d = inner(k, v) * (1 - c); return [0, 1, 2].map(i => v[i] * c + x[i] * s + k[i] * d); };
  const ease = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };       // 0 up to a, 1 from b
  const smin = (a, b, k) => { const h = k - Math.abs(a - b); return h <= 0 ? Math.min(a, b) : Math.min(a, b) - h * h / k / 4; };
  // straight lines between [x, y] points, the ends held
  const along = (pts, x) => { let i = 1; while (i < pts.length - 1 && pts[i][0] < x) i++; const [a, b] = [pts[i - 1], pts[i]]; return mix(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]), 0, 1)); };

  // ---- usual proportions, for what was not measured (rounded, from the four hands scanned so far; PLAN-TH task 3)
  // finger width / hand width at so much of the finger's length from the tip
  const WIDTH = {
    index: [[0.07, 0.15], [0.15, 0.17], [0.35, 0.20], [0.55, 0.225], [0.8, 0.23]],
    middle: [[0.07, 0.165], [0.15, 0.185], [0.35, 0.21], [0.55, 0.235], [0.8, 0.23]],
    ring: [[0.07, 0.155], [0.15, 0.17], [0.35, 0.185], [0.55, 0.21], [0.8, 0.215]],
    little: [[0.07, 0.13], [0.15, 0.15], [0.35, 0.165], [0.55, 0.185], [0.8, 0.195]],
    thumb: [[0.07, 0.185], [0.15, 0.215], [0.35, 0.25], [0.55, 0.255], [0.8, 0.265]],
  };
  // finger thickness / width, from the tip to the base: one hand's side recording (2026-12-23), so a guess for anyone else
  const THICK = [[0.1, 0.82], [0.4, 0.91], [0.75, 1.03]];
  // palm thickness / hand width, thumb (knuckle to tip) / hand length as a tape reads it (0.32-0.39 on the three hands scanned:
  // a guessed thumb can be 6 mm off)
  const PALM_T = 0.32, THUMB = 0.35;
  // Hand length is a tape's, down the skin from the wrist crease (measure.js, alongSkin). In a straight line the hand is
  // about this much shorter (mm; SKIN_EXTRA there), and that line is what places the knuckles.
  const TAPE_OVER = 5.1, TAPE_EXTRA = 1.7;
  // where the knuckles sit, as far as the palm side shows (where the finger length ends): [to the thumb side / hand width, behind the middle knuckle / hand length]. Between the hands
  // scanned they differ by up to about 3 mm; between scans of one hand by about 1.
  const KNUCKLE = {index: [0.278, 0.021], middle: [0, 0], ring: [-0.228, 0.029], little: [-0.455, 0.10]};
  // the finger creases on the palm side: this much nearer the palm than the joints under them (mm, [end joint, middle joint]; JOINT_PAST_CREASE
  // in measure.js), and the crease at the finger's base, from the tip / finger length (by eye, with the skin between the fingers)
  const CREASE_BEHIND = [5, 2.5], BASE_CREASE = 0.83;
  const THUMB_ROOT = [0.33, 0.07], THUMB_META = 0.195;       // the thumb's saddle joint: x / hand width, z / hand length; its metacarpal / hand length
  // the flat hand of the scan: fingers a little apart (hand width is measured for 25° between index and little finger)
  const FLAT = {
    spread: {index: 8, middle: 0, ring: -7, little: -17}, flex: {index: [0, 0, 0], middle: [0, 0, 0], ring: [0, 0, 0], little: [0, 0, 0], thumb: [0, 0, 0]},
    thumb: {out: 47, down: 4, roll: 45},                     // away from the fingers, towards the palm, nail turned outwards (degrees)
  };

  // ---- one number per mm along a finger, from the tip: measured points smoothed a little (a local straight line, 2.5 mm)
  function table(points, length) {
    const p = points.filter(q => q[1] > 0).sort((a, b) => a[0] - b[0]), n = Math.ceil(length) + 2, out = new Float32Array(n);
    for (let d = 0; d < n; d++) {
      const x = clamp(d, p[0][0], p[p.length - 1][0]);
      let s = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const [a, v] of p) { const g = Math.exp(-(((a - x) / 2.5) ** 2) / 2) + 1e-9, u = a - x; s += g; sx += g * u; sy += g * v; sxx += g * u * u; sxy += g * u * v; }
      const det = s * sxx - sx * sx;
      out[d] = det > 1e-3 * s * s ? (sxx * sy - sx * sxy) / det : along(p, x);
    }
    return out;
  }
  const read = (t, d) => { const x = clamp(d, 0, t.length - 1.001), i = Math.floor(x); return t[i] + (t[i + 1] - t[i]) * (x - i); };

  // ---- the measured values -> the hand's build. null without hand length and hand width.
  function build(values) {
    const S = values.summary || {}, shape = values.shape || {};
    const num = k => { const v = S[k], x = v == null ? null : typeof v === 'number' ? v : v.median != null ? v.median : v.mm; return x > 0 ? x : null; };
    const L = num('hand_length'), W = num('hand_width');
    if (!L || !W) return null;
    const hand = {length: L, width: W, palm: num('palm_thickness') || PALM_T * W, fingers: {}, knuckles: {}, from: {palm: num('palm_thickness') ? 'scan' : 'estimate'}};
    const back = shape.back || {}, seen = back.knuckles || {}, middleHigh = seen.middle && seen.middle.high;
    // a value from the photo of the back, unless it is missing or more than `off` mm from the usual one (then something else was seen)
    const near = (v, usual, off) => typeof v === 'number' && Math.abs(v - usual) <= off ? v : null;
    for (const f of ALL) {
      const s = shape[f] || {}, th = f === 'thumb';
      const len = s.length || num(f + '_length') || (th ? THUMB * L : null);
      if (!len) return null;
      const seg = th ? [THUMB_META * L, 0.48 * len, 0.52 * len] : s.seg;      // the thumb's first one is the metacarpal
      // The bones bend at the joints seen from the back, else where the creases on the palm side put them; the creases stay where they were
      // seen. On the one hand seen from both sides the back puts the end and middle joints 5-9 further from the tip than the creases do, and the
      // knuckle 3-10 deeper in the hand than the palm side ends the finger length. So with a photo of the back the bones are longer than the
      // finger length: `beyond`.
      const j = !th && back.joints && back.joints[f] || {}, endAt = near(j.end - seg[2], 4, 11), midAt = near(j.middle - seg[1] - seg[2], 4, 11), beyond = near(j.knuckle - len, 6, 12);
      let bones = seg;
      if (!th && midAt != null) { const mid = j.middle, e = endAt != null && mid - j.end > 0.7 * seg[1] ? j.end : mid - seg[1]; if (e > 0.6 * seg[2]) bones = [len - mid, mid - e, e]; }
      const crease = th ? [seg[2] + 0.1 * len, len] : [seg[2] + CREASE_BEHIND[0], seg[1] + seg[2] + CREASE_BEHIND[1], BASE_CREASE * len];      // from the tip
      const base = th ? 0.75 * len : len - seg[0] / 2;       // where <finger>_width and _thickness were taken, from the tip
      const extra = (pts, k) => { const v = num(f + k), last = pts.length ? pts[pts.length - 1][0] : 0; return v && base > last + 3 ? [...pts, [base, v]] : pts; };
      const wide = s.widths && s.widths.length > 3, thick = s.thickness && s.thickness.length > 3;
      const w = table(wide ? extra(s.widths, '_width') : WIDTH[f].map(([a, v]) => [a * len, v * W]), len);
      const t = table(thick ? extra(s.thickness, '_thickness') : Array.from({length: 12}, (_, i) => { const d = (i + 1) * len / 13; return [d, read(w, d) * along(THICK, d / len)]; }), len);
      const mid = th ? 0.3 * len : seg[2] + seg[1] / 2;      // where the page shows a finger's width and thickness, from the tip
      hand.fingers[f] = {len, seg: bones, w, t, mid, crease, beyond: th ? 0 : beyond, cap: capOf(w, len), ends: {w: wide ? s.widths[s.widths.length - 1][0] : 0, t: thick ? s.thickness[s.thickness.length - 1][0] : 0}};
      const from = s.from || {};
      hand.from[f] = {length: from.length || (s.length || num(f + '_length') ? 'scan' : 'estimate'), width: from.width || (wide ? 'scan' : 'estimate'), thickness: from.thickness || (thick ? 'scan' : 'estimate')};
      if (th) continue;
      const k = seen[f] || {}, [kx, kz] = KNUCKLE[f], side = near(k.side, kx * W, 0.13 * W), behind = near(k.behind, kz * L, 0.07 * L), high = k.high && middleHigh ? near(k.high - middleHigh, 0, 12) : null;
      hand.knuckles[f] = {side, behind, high: high == null ? 0 : clamp(high, -8, 3)};     // null: usual proportions
      hand.from[f].knuckle = side != null && behind != null ? k.from || 'scan' : 'estimate';
    }
    // a finger whose knuckle was not seen: as much as the others, or nothing
    const known = FOUR.map(f => hand.fingers[f].beyond).filter(v => v != null), usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
    for (const f of FOUR) { const F = hand.fingers[f]; if (F.beyond == null) F.beyond = usual; F.seg = [F.seg[0] + F.beyond, F.seg[1], F.seg[2]]; }
    // What cannot be written down directly is set by measuring: the palm's sides (hand width), its depth (palm thickness)
    // and how far the heel of the hand stands out, so that a tape on the skin reads the hand length.
    const flat = S._hl_flat;                                 // the same scan's length along the table, if it is known
    hand.reach = (flat > 0 && Math.abs(L - flat - TAPE_OVER - TAPE_EXTRA) < 5 ? flat + TAPE_EXTRA : L - TAPE_OVER) - hand.fingers.middle.len;
    hand.side = 0; hand.deep = 1; hand.heel = 1; hand.close = 1;
    const apart = (hand.knuckles.index.side || 0) - (hand.knuckles.little.side || 0);      // measured, so it does not follow the palm's sides
    for (let i = 0; i < 20; i++) {
      const p = pose(hand), at = q => distance(p, q), t = tape(profile(hand, p, at)), wide = across(hand, p, at), side = hand.side + (W - wide) / 2;
      if (i > 6 && Math.abs(W - wide) < 0.1) break;          // usually done by then; not when the measured knuckles nearly fill the hand width
      hand.side = apart ? clamp(side, -0.09 * W, 0.1 * W) : side;
      if (hand.side !== side) hand.close *= 1 + (side - hand.side) * 2 / apart;             // no believable palm fits the measured knuckles: they give way to the hand width
      hand.deep *= hand.palm / palmDepth(hand, p, at);
      hand.heel += 0.1; const more = tape(profile(hand, p, at)) - t;
      const heel = hand.heel - 0.1 + clamp(0.1 * (L - t) / Math.max(more, 0.05), -0.3, 0.3);
      hand.heel = clamp(heel, 0.2, 1.7);
      if (hand.heel !== heel) hand.reach += (L - t) / 2;     // no believable heel does it: the knuckles give way
    }
    return hand;
  }
  // The same values with one of them changed: hand_length, hand_width, palm_thickness, or <finger>_length, _width,
  // _thickness (the last two at the finger's mid spot; the whole finger gets wider or thicker in proportion), _knuckle (how far
  // from the middle finger's knuckle).
  function change(values, hand, key, mm) {
    const v = JSON.parse(JSON.stringify({summary: values.summary || {}, shape: values.shape || {}})), S = v.summary, put = (k, x) => { S[k] = {...(typeof S[k] === 'object' ? S[k] : null), median: x, mm: x}; };
    const [f, what] = key.split('_'), F = hand.fingers[f];
    if (!F) { if (key === 'hand_length' && S._hl_flat) S._hl_flat += mm - hand.length; put(key, mm); return v; }
    const s = v.shape[f] = v.shape[f] || {}, every5 = t => Array.from({length: Math.floor(0.8 * F.len / 5)}, (_, i) => [5 * (i + 1), read(t, 5 * (i + 1))]);
    s.from = {...hand.from[f], [what]: 'typed'};
    if (what === 'length') {
      const r = mm / F.len;
      s.length = mm; if (s.seg) s.seg = s.seg.map(x => x * r);
      for (const k of ['widths', 'thickness']) if (s[k]) s[k] = s[k].map(([d, x]) => [d * r, x]);
      const j = v.shape.back && v.shape.back.joints && v.shape.back.joints[f]; if (j) for (const k of ['end', 'middle', 'knuckle']) if (j[k]) j[k] = k === 'knuckle' ? j[k] + mm - F.len : j[k] * r;
      put(key, mm);
    } else if (what === 'knuckle') {                         // its distance from the middle one, in the same direction
      const p = pose(hand), a = p.knuckle[f], b = p.knuckle.middle, r = mm / knuckleGap(hand, f), back = v.shape.back = v.shape.back || {}, k = back.knuckles = back.knuckles || {};
      k[f] = {...k[f], side: (a[0] - b[0]) * r, behind: (b[2] - a[2]) * r, from: 'typed'};
    } else {
      const k = what === 'width' ? 'widths' : 'thickness', t = what === 'width' ? F.w : F.t, r = mm / read(t, F.mid);
      s[k] = (s[k] && s[k].length > 3 ? s[k] : every5(t)).map(([d, x]) => [d, x * r]);
      for (const q of [key, key + '2']) { const old = S[q] && (S[q].median != null ? S[q].median : S[q].mm); if (old) put(q, old * r); }
    }
    return v;
  }
  // how far a finger's knuckle is from the middle finger's
  const knuckleGap = (hand, f) => { const k = pose(hand).knuckle; return Math.hypot(k[f][0] - k.middle[0], k[f][2] - k.middle[2]); };
  // The fingertip is half an ellipsoid; its length is the one that gives the measured width 5 mm from the end.
  function capOf(w, len) {
    let best = 6, err = 1e9;
    for (let c = 5.5; c <= Math.min(12, len / 4); c += 0.25) { const e = Math.abs(read(w, c) * Math.sqrt(1 - ((c - 5) / c) ** 2) - read(w, 5)); if (e < err - 0.02) { err = e; best = c; } }
    return best;
  }

  // ---- the bones in a pose. ps: {spread: {index: deg...}, flex: {index: [knuckle, middle, end] deg...}, thumb: {out, down, roll}}
  function pose(hand, ps = {}) {
    const F = hand.fingers, spread = {...FLAT.spread, ...ps.spread}, flex = {...FLAT.flex, ...ps.flex}, tp = {...FLAT.thumb, ...ps.thumb};
    const top = hand.palm / 2, bones = {}, p = {hand, bones, knuckle: {}, base: {}, joints: {}};
    for (const f of ALL) {
      const th = f === 'thumb', half = read(F[f].t, F[f].len) / 2;
      let o, d, u;
      if (th) {
        const a = tp.out * RAD, e = tp.down * RAD;
        o = [THUMB_ROOT[0] * hand.width, -0.14 * hand.palm, THUMB_ROOT[1] * hand.length];
        d = [Math.sin(a) * Math.cos(e), -Math.sin(e), Math.cos(a) * Math.cos(e)];
        u = turn(unit(minus([0, 1, 0], d.map(v => v * d[1]))), d, -tp.roll * RAD);
      } else {
        const [kx, kz] = KNUCKLE[f], a = spread[f] * RAD, k = hand.knuckles[f];
        o = [k.side == null ? kx * (hand.width + 2 * hand.side) - Math.sin(FLAT.spread[f] * RAD) * F[f].beyond : k.side * hand.close, top - half - 0.5 + k.high, hand.reach - F.middle.beyond - (k.behind == null ? kz * hand.length + F[f].beyond - F.middle.beyond : k.behind)];
        d = [Math.sin(a), 0, Math.cos(a)]; u = [0, 1, 0];
      }
      p.knuckle[f] = o;                                      // the joint, and where the finger length ends: the palm, the webs and the hand width go by that
      p.base[f] = th ? o : add(o, d, F[f].beyond);
      let done = 0;
      p.joints[f] = [];
      bones[f] = F[f].seg.map((len, k) => {
        const tip = F[f].len + (th ? F[f].seg[0] : F[f].beyond) - done;
        if (!(th && k === 0)) {                              // bend about the finger's own side axis, towards the palm
          const s = times(u, d), b = flex[f][th ? k - 1 : k] * RAD, d0 = d, u0 = u;
          d = turn(d, s, b); u = turn(u, s, b);
          p.joints[f].push({k, o, s, along: unit(add(d0, d)), up: unit(add(u0, u)), half: Math.cos(b / 2), bent: b, tip, r: read(F[f].w, tip) / 2});
        }
        const bone = {f, k, o, u, d, s: times(u, d), len, tip, last: k === 2};
        done += len; o = add(o, d, len);
        return bone;
      });
    }
    p.parts = ALL.map(f => fingerPart(hand, bones[f], p.joints[f], f));
    p.webs = webs(hand, bones, p.base);
    p.thenar = thenar(hand, bones.thumb);
    p.line = knuckleLine(p.base);
    p.arch = FOUR.some(f => hand.knuckles[f].high) ? archLine(hand, p.knuckle) : null;
    return p;
  }
  const ball = (pts, r) => { const c = [0, 1, 2].map(i => (Math.min(...pts.map(p => p[i])) + Math.max(...pts.map(p => p[i]))) / 2); return {c, r: r + Math.max(...pts.map(p => size(minus(p, c))))}; };
  const boneEnd = b => add(b.o, b.d, b.len);

  // ---- distance to the skin (mm, negative inside); exact on the skin, good to a few per cent near it
  // An ellipsoid's distance to first order: how far out, over how fast that grows; inside never more than its thinnest half.
  function ellipsoid(x, y, z, a, b, c) {
    const k0 = Math.hypot(x / a, y / b, z / c), k1 = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
    return k1 < 1e-6 ? -Math.min(a, b, c) : Math.max(k0 * (k0 - 1) / k1, -Math.min(a, b, c));
  }
  function fingerPart(hand, bones, joints, f) {
    const F = hand.fingers[f], base = read(F.t, F.len - (f === 'thumb' ? 8 : 0)), th = f === 'thumb', list = th ? bones.slice(1) : bones;
    const b = ball([...list.map(q => q.o), boneEnd(list[list.length - 1])], base);
    // How far the middle of each cross-section lies towards the back, per mm from the tip; the thickness stays what was measured. The back of
    // the finger is straight and the finger gets thinner on the palm side, as on a hand lying on its back. At the middle and the end
    // joint the back stands out a little, more when bent, and the palm side is shallower: that is where its creases are.
    const rise = joints.filter(j => th || j.k > 0).map(j => [j.tip, (j.k === 2 ? 0.065 : 0.085) * (1 + 1.2 * Math.sin(Math.abs(j.bent))) * j.r, 0.5 * j.r]);
    const lift = Float32Array.from({length: F.t.length}, (_, d) => (th ? 0 : 0.8 * (base - F.t[d]) / 2) + rise.reduce((t, [at, high, long]) => t + high * Math.exp(-(((d - at) / long) ** 2) / 2), 0));
    // the knuckle: the round head of the bone in the palm, which stands out when the finger bends
    const j = joints[0], r = j.r, head = th ? null : [0.8 * r, base / 2 + KNUCKLE_UP[0] + KNUCKLE_UP[1] * Math.sin(clamp(j.bent, 0, 1.5)), 1.05 * r];
    return {f, c: b.c, r: b.r + 5, lift, at(p) {
      let m = 1e9;
      for (const q of list) {
        const x = p[0] - q.o[0], y = p[1] - q.o[1], z = p[2] - q.o[2];
        const lx = x * q.s[0] + y * q.s[1] + z * q.s[2], ly = x * q.u[0] + y * q.u[1] + z * q.u[2], lz = x * q.d[0] + y * q.d[1] + z * q.d[2];
        const end = q.last ? q.len - F.cap : q.len, t = clamp(lz, 0, end), d = q.tip - t, w = read(F.w, d) / 2, h = read(F.t, d) / 2;
        const e = ellipsoid(lx, ly - read(lift, d), lz - t, w, h, q.last && lz > end ? F.cap : h);
        if (e < m) m = e;
      }
      if (head) { const v = minus(p, j.o), y = inner(v, j.up); if (y > 0) m = smin(m, ellipsoid(inner(v, j.s), y, inner(v, j.along), ...head), 4 * clamp(y / 6, 0, 1)); }
      return m;
    }};
  }
  // skin between two bones: a sheet between the lines A0-A1 and B0-B1, r0 thick (half) at the start and r1 at the end
  const web = (A0, A1, B0, B1, r0, r1, k) => ({...ball([A0, A1, B0, B1], r0), k, at(p) {
    const a = minus(A1, A0), b = minus(B1, B0), t = clamp((inner(minus(p, A0), a) / inner(a, a) + inner(minus(p, B0), b) / inner(b, b)) / 2, 0, 1);
    const P = add(A0, a, t), Q = add(B0, b, t), s = minus(Q, P), v = clamp(inner(minus(p, P), s) / (inner(s, s) || 1), 0, 1);
    return size(minus(p, add(P, s, v))) - mix(r0, r1, t);
  }});
  function webs(hand, bones, kn) {
    const out = [], F = hand.fingers;
    const on = (f, d, y) => { const b = bones[f][0]; return add(add(b.o, b.d, d), b.u, y); };
    for (let i = 0; i < 3; i++) {
      const [f, g] = [FOUR[i], FOUR[i + 1]], d = q => 0.04 * F[q].len, r = (read(F[f].t, F[f].len) + read(F[g].t, F[g].len)) / 4;
      out.push(web(on(f, F[f].beyond, -1), on(f, F[f].beyond + d(f), -0.12 * r), on(g, F[g].beyond, -1), on(g, F[g].beyond + d(g), -0.12 * r), 0.8 * r, 0.42 * r, 6));
    }
    const t = bones.thumb, x = kn.index;
    out.push(web(t[0].o, add(t[1].o, t[1].d, 0.18 * t[1].len), [0.5 * x[0], -0.05 * hand.palm, 0.3 * x[2]], [0.9 * x[0], 0.02 * hand.palm, 0.88 * x[2]], 0.34 * hand.palm, 0.16 * hand.palm, 14));
    return out;
  }
  // the thumb's metacarpal with the muscle on its palm side; it moves with the thumb
  function thenar(hand, bones) {
    const b = bones[0], F = hand.fingers.thumb, r1 = read(F.w, F.len) / 2, h1 = read(F.t, F.len) / 2, T = hand.palm, inward = unit([-b.d[2], 0, b.d[0]]);
    const c = add(add(add(b.o, b.d, 0.48 * b.len), [0, -1, 0], 0.2 * T), inward, 0.12 * hand.width), s = unit(times([0, 1, 0], b.d));
    return {...ball([b.o, boneEnd(b)], 1.2 * T), at(p) {
      const v = minus(p, b.o), z = inner(v, b.d), t = clamp(z, 0, b.len) / b.len, x = inner(v, b.s), y = inner(v, b.u);
      const bone = ellipsoid(x, y, z - t * b.len, mix(0.36 * T, r1, t), mix(0.38 * T, h1, t), mix(0.36 * T, r1, t));
      const q = minus(p, c), pad = ellipsoid(inner(q, s), q[1], inner(q, b.d), 0.17 * hand.width, 0.5 * T, 0.62 * b.len);
      return smin(bone, pad, 10);
    }};
  }
  // the line through the knuckles, z over x: a parabola through index, middle and little finger, straight on past them
  function knuckleLine(kn) {
    const [a, b, c] = [kn.little, kn.middle, kn.index], k1 = (b[2] - a[2]) / (b[0] - a[0]), k2 = ((c[2] - b[2]) / (c[0] - b[0]) - k1) / (c[0] - a[0]);
    return x => { const q = clamp(x, a[0], c[0]); return a[2] + k1 * (q - a[0]) + k2 * (q - a[0]) * (q - b[0]); };
  }
  // The palm: cross-sections from the forearm (v < 0) over the wrist crease (0) to the knuckles (1). Its sides, as parts
  // of the hand width, and how deep it goes below the middle plane, as parts of the palm's thickness:
  const THUMB_SIDE = [[-0.4, 0.335], [0, 0.35], [0.25, 0.37], [0.6, 0.385], [0.85, 0.41], [1, 0.40]];
  const LITTLE_SIDE = [[-0.4, 0.335], [0, 0.375], [0.2, 0.47], [0.5, 0.535], [0.8, 0.56], [1, 0.575]];
  const DEPTH = [[-0.4, 0.42], [0, 0.42], [0.2, 0.44], [0.5, 0.46], [0.8, 0.44], [1, 0.42]];
  const HEEL = [[-0.4, 0.40], [-0.1, 0.52], [0, 0.55], [0.2, 0.40], [0.5, 0.05], [0.6, 0]];               // and the heel of the hand on top of that
  const smooth = (pts, x) => (along(pts, x - 0.08) + 2 * along(pts, x) + along(pts, x + 0.08)) / 4;       // rounds the corners of the lines above
  // the back of the hand follows the measured heights of the knuckles, from the middle of the palm on
  function archLine(hand, kn) {
    const pts = [...FOUR].reverse().map(f => [kn[f][0], hand.knuckles[f].high]);
    return x => (along(pts, x - 6) + 2 * along(pts, x) + along(pts, x + 6)) / 4;
  }
  const KNUCKLE_UP = [1.3, 2.4];                             // how far a knuckle stands out on the back, straight and what a right angle adds (mm, by eye)
  const NP = 2.4, WRIST = -30;                               // roundness of a cross-section (2 = ellipse); the forearm is cut off here
  function palmAt(p, q) {
    const h = p.hand, W = h.width, T = h.palm, zk = p.line(q[0]), v = q[2] / zk, vc = clamp(v, -0.5, 1), grow = clamp((vc - 0.3) / 0.7, 0, 1);
    const R = smooth(THUMB_SIDE, vc) * W + h.side * grow, L = smooth(LITTLE_SIDE, vc) * W + h.side * grow, hw = (R + L) / 2, x = q[0] - (R - L) / 2;
    const bump = (cx, cz, sx, sz) => Math.exp(-(((q[0] - cx * W) / (sx * W)) ** 2 + ((q[2] - cz * zk) / (sz * zk)) ** 2) / 2);
    const below = (smooth(DEPTH, vc) + 0.12 * bump(-0.27, 0.35, 0.13, 0.2) + 0.06 * bump(-0.1, 0.9, 0.3, 0.1)) * T * h.deep + smooth(HEEL, vc) * T * h.heel;
    // the back: flat to the knuckles, which stand out of it, so it falls a little there; and as low as the knuckles were seen to be
    const above = Math.max((0.5 - 0.08 * ease(vc, 0.72, 1)) * T + (p.arch ? p.arch(q[0]) * ease(vc, 0.3, 0.9) : 0), 0.25 * T);
    const a = Math.abs(x) / hw, mid = 0.05 * T, y = q[1] - mid, b = y > 0 ? above - mid : below + mid, s = Math.abs(y) / b, dz = Math.max(0, q[2] - zk), c = dz / 11;
    const m = a ** NP + s ** NP + c ** NP, n = m ** (1 / NP);
    if (n < 1e-3) return -b;
    const g = Math.hypot(a ** (NP - 1) / hw, s ** (NP - 1) / b, c ** (NP - 1) / 11) / n ** (NP - 1);
    return -smin(Math.min(b, -(n - 1) / Math.max(g, 1 / hw)), q[2] - WRIST, 5);
  }
  function distance(p, q) {
    const near = b => Math.hypot(q[0] - b.c[0], q[1] - b.c[1], q[2] - b.c[2]) - b.r;
    let d = palmAt(p, q);
    if (near(p.thenar) < d + 20) d = smin(d, p.thenar.at(q), 20);
    for (const w of p.webs) if (near(w) < d + w.k) d = smin(d, w.at(q), w.k);
    let m = d;
    for (const f of p.parts) {
      if (near(f) >= d + 12) continue;
      // each finger melts into the palm; two fingers only round off the crease where both already have (never further out)
      const s = smin(d, f.at(q), f.f === 'thumb' ? 12 : 10), k = 4 * clamp((d - Math.max(m, s)) / 2, 0, 1) * clamp(1 - d / 8, 0, 1);
      m = k > 0.01 ? smin(m, s, k) : Math.min(m, s);
    }
    return m;
  }

  // ---- the folds of the skin at the joints. They are finer than the triangles, so every point of the surface only says where
  // on a joint it lies, and the page draws the folds from that: [along the finger from the fold's middle (+ to the tip), across it,
  // both in half finger widths, which fold (see FOLD, + 8 for every finger), how much of it (0-1)].
  const FOLD = {knuckle: 0, middle: 1, end: 2, middlePalm: 3, endPalm: 4, basePalm: 5};
  function foldAt(p, q, n) {
    let part = null, near = 1e9, next = 1e9;                 // the finger the point lies on, and how far off that finger and the next one are
    for (const f of p.parts) {
      if (Math.hypot(q[0] - f.c[0], q[1] - f.c[1], q[2] - f.c[2]) - f.r > 10) continue;
      const d = f.at(q);
      if (d < near) { next = near; near = d; part = f; } else if (d < next) next = d;
    }
    if (near > 8) return [0, 0, 0, 0];
    const f = part.f, F = p.hand.fingers[f], th = f === 'thumb', js = p.joints[f], id = 8 * ALL.indexOf(f), out = [9, 0, id, 0];
    const off = j => Math.abs(inner(minus(q, j.o), j.along)), onPalm = inner(n, js.reduce((a, j) => off(j) < off(a) ? j : a).up) < 0;
    let other = 9;                                           // how far the second nearest fold is
    // the fold over joint j, `behind` mm nearer the hand than the joint; it shows as much as `much`
    const offer = (j, behind, kind, much) => {
      const v = minus(q, j.o), a = (inner(v, j.along) / j.half + behind) / j.r, c = inner(v, j.s) / j.r;
      if (Math.abs(a) >= Math.abs(out[0])) { other = Math.min(other, Math.abs(a)); return; }
      other = Math.abs(out[0]);
      out[0] = a; out[1] = c; out[2] = id + kind;
      out[3] = much * ease(Math.abs(inner(n, j.up)), 0.1, 0.5) * ease(-Math.abs(a), -1, -0.8) * ease(-Math.abs(c), -1.4, -1.1);
    };
    if (onPalm) {                                            // where the creases were seen; when the finger closes they end up in the bend
      const [end, middle, base] = F.crease, last = js[js.length - 1], mid = js[js.length - 2], b = p.bones[f][0], seen = (j, d) => (d - j.tip) * (1 - ease(Math.abs(j.bent), 0.2, 1));
      offer(last, seen(last, end), FOLD.endPalm, ease(-near, -5, -2.5));
      offer(mid, seen(mid, middle), th ? FOLD.endPalm : FOLD.middlePalm, ease(-near, -5, -2.5));
      if (!th) offer({o: add(b.o, b.d, b.tip - base), along: b.d, up: b.u, s: b.s, half: 1, r: read(F.w, base) / 2}, 0, FOLD.basePalm, ease(-near, -8, -5.5));
    } else for (const j of js) {                             // the skin over a bent joint is stretched, so its folds go
      const kind = th ? [0, FOLD.end, FOLD.middle][j.k] : [FOLD.knuckle, FOLD.middle, FOLD.end][j.k];
      offer(j, 0, kind, (1 - 0.7 * ease(Math.abs(j.bent), 0.3, 1.4)) * ease(-near, -5, j.k ? -2 : -4));
    }
    // nothing half way between two folds or between two fingers, where neighbouring points belong to different ones
    out[3] *= ease(other - Math.abs(out[0]), 0.25, 0.6) * ease(next - near, 1.5, 4.5);
    return out;
  }

  // ---- triangles: a grid of cubes, one point in every cube the skin passes through ("surface nets"), each point then
  // moved onto the skin itself. Blocks far from the skin are skipped.
  function surface(hand, ps, step = 2) {
    const p = pose(hand, ps), at = (x, y, z) => distance(p, [x, y, z]), pts = [...ALL.flatMap(f => p.bones[f].flatMap(b => [b.o, boneEnd(b)])), [-0.5 * hand.width, 0, 0], [0.45 * hand.width, 0, WRIST]];
    const lo = [0, 1, 2].map(i => Math.min(...pts.map(q => q[i])) - 26), hi = [0, 1, 2].map(i => Math.max(...pts.map(q => q[i])) + 26);
    lo[2] = WRIST - 2.5 * step;
    const S = 4, n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / step / S) * S + 1), [nx, ny, nz] = n, id = (i, j, k) => i + nx * (j + ny * k);
    const val = new Float32Array(nx * ny * nz).fill(NaN), far = S * step * Math.sqrt(3) / 2 * 1.5 + step;
    for (let K = 0; K < nz - 1; K += S) for (let J = 0; J < ny - 1; J += S) for (let I = 0; I < nx - 1; I += S) {
      const c = at(lo[0] + (I + S / 2) * step, lo[1] + (J + S / 2) * step, lo[2] + (K + S / 2) * step), skip = Math.abs(c) > far;
      for (let k = K; k <= K + S; k++) for (let j = J; j <= J + S; j++) for (let i = I; i <= I + S; i++) {
        const q = id(i, j, k);
        if (skip) { if (isNaN(val[q])) val[q] = c; } else if (isNaN(val[q]) || Math.abs(val[q]) > far) val[q] = at(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
      }
    }
    const cell = new Int32Array(nx * ny * nz).fill(-1), pos = [], index = [], nor = [], fold = [];
    const grad = q => { const e = 0.05; return [at(q[0] + e, q[1], q[2]) - at(q[0] - e, q[1], q[2]), at(q[0], q[1] + e, q[2]) - at(q[0], q[1] - e, q[2]), at(q[0], q[1], q[2] + e) - at(q[0], q[1], q[2] - e)].map(v => v / 2 / e); };
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const v = [0, 1, 2, 3, 4, 5, 6, 7].map(c => val[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]);
      let inside = 0; for (const x of v) if (x < 0) inside++;
      if (inside === 0 || inside === 8) continue;
      let q = [0, 0, 0], m = 0;
      for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) { const b = a | bit; if (b === a || (v[a] < 0) === (v[b] < 0)) continue; const t = v[a] / (v[a] - v[b]); for (let c = 0; c < 3; c++) q[c] += (a >> c & 1) + ((b >> c & 1) - (a >> c & 1)) * t; m++; }
      q = [lo[0] + (i + q[0] / m) * step, lo[1] + (j + q[1] / m) * step, lo[2] + (k + q[2] / m) * step];
      let g;
      for (let r = 0; r < 3; r++) { g = grad(q); const d = at(...q), l = inner(g, g); if (l < 1e-6) break; q = add(q, g, -clamp(d / l, -step / 2, step / 2)); }
      cell[id(i, j, k)] = pos.length / 3; pos.push(...q); g = unit(g); nor.push(...g); fold.push(...foldAt(p, q, g));
    }
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const a = val[id(i, j, k)] < 0;
      for (const [b, x, y] of [[id(i + 1, j, k), nx, nx * ny], [id(i, j + 1, k), nx * ny, 1], [id(i, j, k + 1), 1, nx]]) {
        if (a === val[b] < 0) continue;
        const c = id(i, j, k), q = [cell[c], cell[c - x], cell[c - x - y], cell[c - y]];
        if (a) index.push(q[0], q[1], q[2], q[0], q[2], q[3]); else index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
      }
    }
    return {positions: new Float32Array(pos), normals: new Float32Array(nor), folds: new Float32Array(fold), index: new Uint32Array(index), pose: p};
  }

  // ---- sizes asked of the distance function; only build() uses them, to settle what it cannot write down
  // how far it is from a point inside to the skin, in direction d
  function outward(at, o, d) {
    let a = 0, b = 0;
    while (b < 80 && at(add(o, d, b)) < 0) { a = b; b += 2; }
    for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (at(add(o, d, m)) < 0) a = m; else b = m; }
    return b;
  }
  function across(hand, p, at) {                              // hand width: along the line through the outer knuckles, as in the app
    const a = p.base.index, b = p.base.little, e = unit([a[0] - b[0], 0, a[2] - b[2]]), y = 0.05 * hand.palm;
    const reach = (o, d) => Math.max(...[-15, -12, -9, -6, -3, 0, 3, 6, 9].map(h => outward(at, [o[0], y + h, o[2]], d)));
    return reach(a, e) + reach(b, e.map(v => -v)) + Math.hypot(a[0] - b[0], a[2] - b[2]);
  }
  // the palm side of the hand in the plane from the wrist crease through the middle fingertip: [z, y] from the crease to
  // where the finger's end is reached (its last 0.3 mm run up the nail)
  function profile(hand, p, at) {
    const b = p.bones.middle[2], part = p.parts.find(q => q.f === 'middle'), F = hand.fingers.middle;
    const tip = add(add(b.o, b.d, b.len), b.u, read(part.lift, F.cap)), back = tip[1], out = [];
    for (let i = 0; i <= 90; i++) { const z = (tip[2] - 0.3) * i / 90, x = tip[0] * z / tip[2], y = i < 45 ? 0 : mix(p.base.middle[1], back, (i - 45) / 45); out.push([z, y - outward(at, [x, y, z], [0, -1, 0])]); }
    return out;
  }
  // a tape laid along that line, as measure.js counts it (alongSkin): it follows the skin, evened out over 18 mm
  function tape(line) {
    const h = line.map(([z]) => { const r = Math.min(9, z - line[0][0], line[line.length - 1][0] - z) + 1e-6, v = line.filter(q => Math.abs(q[0] - z) <= r); return [z, v.reduce((t, q) => t + q[1], 0) / v.length]; });
    return h.slice(1).reduce((t, q, i) => t + Math.hypot(q[0] - h[i][0], q[1] - h[i][1]), 0);
  }
  // the spots where the app reads the palm's thickness: between the middle of the palm and the wrist and knuckles
  const palmSpots = p => { const c = [0, 0, 0.55 * p.base.middle[2]]; return [c, ...[[0, 0, 0], ...FOUR.map(f => p.base[f])].flatMap(q => [0.2, 0.4, 0.6].map(t => [mix(c[0], q[0], t), 0, mix(c[2], q[2], t)]))]; };
  const high = v => { const s = [...v].sort((a, b) => a - b), i = 0.75 * (s.length - 1); return mix(s[Math.floor(i)], s[Math.ceil(i)], i % 1); };
  const palmDepth = (hand, p, at) => high(palmSpots(p).map(q => outward(at, q, [0, -1, 0]))) + Math.max(...palmSpots(p).map(q => outward(at, q, [0, 1, 0])));

  // ---- the same sizes read off the triangles, as a caliper and a tape would: this is the check of the finished hand
  // closed outlines where a plane cuts the triangles, as [a, b] along the plane's two directions
  function cut(mesh, o, n, a, b) {
    const {positions: P, index: I} = mesh, side = new Float32Array(P.length / 3), next = new Map(), pt = new Map();
    for (let i = 0; i < side.length; i++) side[i] = (P[3 * i] - o[0]) * n[0] + (P[3 * i + 1] - o[1]) * n[1] + (P[3 * i + 2] - o[2]) * n[2] || 1e-7;
    const cross = (i, j) => { const k = i < j ? i * 1e7 + j : j * 1e7 + i; if (!pt.has(k)) { const t = side[i] / (side[i] - side[j]), q = [0, 1, 2].map(c => mix(P[3 * i + c], P[3 * j + c], t) - o[c]); pt.set(k, [inner(q, a), inner(q, b)]); } return k; };
    for (let t = 0; t < I.length; t += 3) {
      const k = [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t + 2], I[t]]].filter(([i, j]) => side[i] < 0 !== side[j] < 0).map(e => cross(...e));
      if (k.length === 2) for (const [x, y] of [k, [k[1], k[0]]]) next.set(x, [...(next.get(x) || []), y]);
    }
    const loops = [], seen = new Set();
    for (const s of next.keys()) {
      if (seen.has(s)) continue;
      const loop = []; let c = s;
      while (c != null && !seen.has(c)) { seen.add(c); loop.push(pt.get(c)); c = next.get(c).find(x => !seen.has(x)); }
      if (loop.length > 5) loops.push(loop);
    }
    return loops;
  }
  const holds = (loop, x, y) => { let r = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [a, b] = [loop[i], loop[j]]; if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) r = !r; } return r; };
  const span = (loop, i) => [Math.min(...loop.map(q => q[i])), Math.max(...loop.map(q => q[i]))], wide = (loop, i) => { const [a, b] = span(loop, i); return b - a; };
  const round = loop => loop.reduce((t, q, i) => { const r = loop[(i + 1) % loop.length]; return t + Math.hypot(q[0] - r[0], q[1] - r[1]); }, 0);
  // one cut across a finger, d mm from its tip: {width, thickness, around}; null where the finger has grown into the palm
  function slice(hand, mesh, f, d) {
    const b = mesh.pose.bones[f].find(q => d <= q.tip + 1e-6 && d >= q.tip - q.len - 1e-6);
    const o = add(b.o, b.d, b.tip - d), loop = cut(mesh, o, b.d, b.s, b.u).find(l => holds(l, 0, 0.5));
    return loop && wide(loop, 0) < 1.6 * read(hand.fingers[f].w, d) ? {width: wide(loop, 0), thickness: wide(loop, 1), around: round(loop)} : null;
  }
  // the middle of a knuckle, [x, z]: that of the best sphere through the skin around it on the back (its highest point would lean to
  // the middle of the hand, where the back is higher)
  function domeAt(mesh, o, r) {
    const P = mesh.positions, N = mesh.normals, A = Array.from({length: 4}, () => new Float64Array(5));
    for (let i = 0; i < P.length; i += 3) {
      const [x, y, z] = [P[i] - o[0], P[i + 1] - o[1], P[i + 2] - o[2]], v = [x, y, z, 1, (x * x + y * y + z * z) / 2];
      if (N[i + 1] > 0.3 && y > 0 && x * x + z * z < r * r) for (let a = 0; a < 4; a++) for (let b = 0; b < 5; b++) A[a][b] += v[a] * v[b];
    }
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (b !== a) { const k = A[b][a] / A[a][a]; for (let c = a; c < 5; c++) A[b][c] -= k * A[a][c]; }
    return [o[0] + A[0][4] / A[0][0], o[2] + A[2][4] / A[2][2]];
  }
  // needs the flat pose, the one the values were measured in
  function measure(hand, mesh) {
    const p = mesh.pose, up = [0, 1, 0], out = {fingers: {}}, F = hand.fingers;
    const a = p.base.index, b = p.base.little, e = unit([a[0] - b[0], 0, a[2] - b[2]]), o = [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2];
    out.width = wide(cut(mesh, o, times(e, up), e, up).find(l => holds(l, 0, 0)), 0);
    const m = p.bones.middle[2], tip = add(m.o, m.d, m.len), dir = unit([tip[0], 0, tip[2]]), loop = cut(mesh, [0, 0, 0], times(up, dir), dir, up).find(l => holds(l, 20, 0));
    const end = loop.reduce((s, q) => q[0] > s[0] ? q : s), line = [];
    for (let i = 0; i <= 180; i++) { const z = (end[0] - 0.3) * i / 180; let low = null; loop.forEach((q, j) => { const r = loop[(j + 1) % loop.length]; if (q[0] <= z !== r[0] <= z) { const y = mix(q[1], r[1], (z - q[0]) / (r[0] - q[0])); if (low == null || y < low) low = y; } }); if (low != null) line.push([z, low]); }
    out.length = tape(line); out.straight = end[0];
    const P = mesh.positions, ys = palmSpots(p).map(q => { const l = cut(mesh, q, [0, 0, 1], [1, 0, 0], up).find(l => holds(l, 0, 0)); let lo = 0, hi = 0; l.forEach((r, i) => { const s = l[(i + 1) % l.length]; if (r[0] <= 0 !== s[0] <= 0) { const y = mix(r[1], s[1], -r[0] / (s[0] - r[0])); lo = Math.min(lo, y); hi = Math.max(hi, y); } }); return [lo, hi]; });
    out.palm = high(ys.map(y => -y[0])) + Math.max(...ys.map(y => y[1]));
    for (const f of ALL) {
      const bones = p.bones[f], q = bones[2], first = f === 'thumb' ? 1 : 0;
      let far = 0; for (let i = 0; i < P.length; i += 3) { const v = [P[i] - q.o[0], P[i + 1] - q.o[1], P[i + 2] - q.o[2]], z = inner(v, q.d); if (z > far && Math.hypot(inner(v, q.s), inner(v, q.u)) < 12) far = z; }
      const r = {length: far + bones.slice(first, 2).reduce((t, b) => t + b.len, 0) - (first ? 0 : F[f].beyond), at: []};
      for (let d = 5; d <= 0.72 * F[f].len; d += 5) { const s = slice(hand, mesh, f, d); if (s) r.at.push({d, ...s}); }
      r.mid = slice(hand, mesh, f, F[f].mid);
      out.fingers[f] = r;
    }
    const tops = Object.fromEntries(FOUR.map(f => [f, domeAt(mesh, p.knuckle[f], 0.85 * read(F[f].w, F[f].len) / 2)]));
    for (const f of FOUR) out.fingers[f].knuckle = f === 'middle' ? 0 : Math.hypot(tops[f][0] - tops.middle[0], tops[f][1] - tops.middle[1]);
    return out;
  }
  return {FINGERS: ALL, build, change, pose, distance, surface, measure, slice, read, knuckleGap};
})();
if (typeof module !== 'undefined') module.exports = Hand3D;
