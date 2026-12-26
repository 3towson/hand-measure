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
  // size of a fingertip so many mm from its end / 20 mm from it (three hands). A side recording counts from the end of a long nail, and the nail is thinner than any
  // fingertip: what is under four fifths of this is taken for nail and gets this size instead
  const TIP = {widths: [[5, 0.8], [10, 0.92], [15, 0.97], [20, 1]], thickness: [[5, 0.7], [10, 0.85], [15, 0.95], [20, 1]]};
  const flesh = (pts, kind) => { const far = pts.find(p => p[0] >= 18 && p[0] <= 25); return !far ? pts : pts.map(([d, v]) => { const u = d < 20 ? along(TIP[kind], d) * far[1] : 0; return [d, v < 0.8 * u ? u : v]; }); };
  // palm thickness / hand width, thumb (knuckle to tip) / hand length as a tape reads it (0.32-0.39 on the three hands scanned:
  // a guessed thumb can be 6 mm off)
  const PALM_T = 0.345, THUMB = 0.35;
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
    // its metacarpal away from the fingers, towards the palm, the nail turned outwards, and how much further out the thumb itself points (degrees)
    thumb: {out: 47, down: 4, roll: 60, turn: 0, by: 0},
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
    const own = ownPalm(shape.palm, W, L);                   // the palm as this scan showed it (web/handscan.js), or null
    const lens = Object.fromEntries(ALL.map(f => [f, (shape[f] || {}).length || num(f + '_length') || (f === 'thumb' ? THUMB * L : 0)])), lay = own && own.thumb(lens.thumb), starts = own && own.bases(lens);
    hand.meta = lay ? lay.meta : THUMB_META * L;
    if (lay) hand.thumbLies = {...FLAT.thumb, ...lay};
    { const r = (hand.thumbLies || FLAT.thumb).roll * RAD; hand.thumbSide = [Math.cos(r), Math.sin(r)]; }
    const back = shape.back || {}, seen = back.knuckles || {}, middleHigh = seen.middle && seen.middle.high;
    // a value from the photo of the back, unless it is missing or more than `off` mm from the usual one (then something else was seen)
    const near = (v, usual, off) => typeof v === 'number' && Math.abs(v - usual) <= off ? v : null;
    for (const f of ALL) {
      const s = shape[f] || {}, th = f === 'thumb';
      const len = s.length || num(f + '_length') || (th ? THUMB * L : null);
      if (!len) return null;
      const seg = th ? [hand.meta, 0.48 * len, 0.52 * len] : s.seg;      // the thumb's first one is the metacarpal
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
      const w = table(wide ? extra(flesh(s.widths, 'widths'), '_width') : WIDTH[f].map(([a, v]) => [a * len, v * W]), len);
      const t = table(thick ? extra(flesh(s.thickness, 'thickness'), '_thickness') : Array.from({length: 12}, (_, i) => { const d = (i + 1) * len / 13; return [d, read(w, d) * along(THICK, d / len)]; }), len);
      const edges = own && own.edges[f];
      // The thumb of a flat hand lies on its side, so the scan's outline shows how thick it is; without a side recording that is all there is to go by
      if (th && edges && !wide && !thick) { const k = edges.filter(r => r[0] <= 0.62 * len).map(([d, a, b]) => [d, 0.98 * (a + b)]); if (k.length > 5) { t.set(table(k, len)); w.set(t.map((v, d) => v / along(THICK, d / len))); hand.thumbSeen = true; } }
      const mid = th ? 0.3 * len : seg[2] + seg[1] / 2;      // where the page shows a finger's width and thickness, from the tip
      hand.fingers[f] = {len, seg: bones, w, t, mid, crease, beyond: th ? 0 : beyond, cap: capOf(w, len), drift: driftOf(edges, len), ends: {w: wide ? s.widths[s.widths.length - 1][0] : 0, t: thick ? s.thickness[s.thickness.length - 1][0] : 0}};
      const from = s.from || {};
      hand.from[f] = {length: from.length || (s.length || num(f + '_length') ? 'scan' : 'estimate'), width: from.width || (wide ? 'scan' : 'estimate'), thickness: from.thickness || (thick ? 'scan' : 'estimate')};
      if (th) continue;
      const k = seen[f] || {}, [kx, kz] = KNUCKLE[f], high = k.high && middleHigh ? near(k.high - middleHigh, 0, 12) : null, b = own && starts[f];
      let side = near(k.side, kx * W, 0.13 * W), behind = near(k.behind, kz * L, 0.07 * L), whence = side != null && behind != null ? k.from || 'scan' : 'estimate';
      // The scan of the palm says where the finger starts (36 frames in three places, one photo of the back): the joint lies `beyond` mm behind that, the way the finger pointed.
      if (b && near(b[0], kx * W, 0.13 * W) != null && near(b[1], kz * L, 0.07 * L) != null) { [side, behind] = b; whence = 'scan'; hand.fingers[f].out = b[2]; }
      hand.knuckles[f] = {side, behind, high: high == null ? 0 : clamp(high, -8, 3)};     // null: usual proportions
      hand.from[f].knuckle = whence;
    }
    // a finger whose knuckle was not seen: as much as the others, or nothing
    const known = FOUR.map(f => hand.fingers[f].beyond).filter(v => v != null), usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
    for (const f of FOUR) { const F = hand.fingers[f]; if (F.beyond == null) F.beyond = usual; F.seg = [F.seg[0] + F.beyond, F.seg[1], F.seg[2]]; }
    const deep = f => { const F = hand.fingers[f], a = F.out * RAD; return [Math.sin(a) * F.beyond, Math.cos(a) * F.beyond]; }, m = hand.fingers.middle.out == null ? [0, hand.fingers.middle.beyond] : deep('middle');
    for (const f of FOUR) if (hand.fingers[f].out != null) { const k = hand.knuckles[f], d = deep(f); k.side -= d[0]; k.behind += d[1] - m[1]; }
    // What cannot be written down directly is set by measuring: the palm's sides (hand width), its depth (palm thickness)
    // and how far the heel of the hand stands out, so that a tape on the skin reads the hand length.
    const flat = S._hl_flat;                                 // the same scan's length along the table, if it is known
    hand.reach = (flat > 0 && Math.abs(L - flat - TAPE_OVER - TAPE_EXTRA) < 5 ? flat + TAPE_EXTRA : L - TAPE_OVER) - hand.fingers.middle.len;
    hand.side = 0; hand.deep = 0; hand.heel = 0; hand.close = 1; hand.full = 0; hand.fill = [0, 0, 0];
    hand.webs = [0.04, 0.04, 0.04].map((q, i) => q * (hand.fingers[FOUR[i]].len + hand.fingers[FOUR[i + 1]].len) / 2); hand.web = 0; hand.root = 0.36; hand.swell = 0; hand.slim = 0; hand.tuck = 0; hand.wrist = 0; hand.palmEnd = 11;
    hand.apart = fingersApart(hand);
    if (own) { hand.sides = own.sides(knuckleLine(pose(hand).base), hand.reach); } hand.from.outline = hand.sides ? 'scan' : 'estimate';
    if (own && own.heights) { const r = ownRelief(hand, own); if (r) hand.relief = r; else delete hand.relief; Object.assign(hand, {deep: 0, heel: 0}); } hand.from.relief = hand.relief ? 'scan' : 'estimate';
    const apart = (hand.knuckles.index.side || 0) - (hand.knuckles.little.side || 0);      // measured, so it does not follow the palm's sides
    for (let i = 0; i < 20; i++) {
      if (own && i > 0 && i < 10) settle(hand, own);
      const p = pose(hand), at = q => distance(p, q), t = tape(profile(hand, p, at)), wide = across(hand, p, at), side = hand.side + (W - wide) / 2, thin = hand.palm + hand.full - palmDepth(p, at);
      if (i > 10 && Math.abs(W - wide) < 0.1 && Math.abs(thin) < 0.1 && Math.abs(L - t) < 0.1) break;
      hand.side = apart ? clamp(side, -0.09 * W, 0.1 * W) : side;
      if (hand.side !== side) hand.close *= 1 + (side - hand.side) * 2 / apart;             // no believable palm fits the measured knuckles: they give way to the hand width
      hand.deep += thin;
      // LiDAR smears the palm's edge towards the table, so next to thick fingers it can come out so thin that the palm would be hollow. Flesh is
      // put under the knuckles of the ring, middle and index finger (at most 3 mm), and the whole palm gets up to 1.8 mm thicker than measured.
      const dips = ['ring', 'middle', 'index'].map(f => hollow(p, at, p.base[f]));
      hand.fill = hand.fill.map((v, k) => clamp(v + 0.7 * (dips[k][0] - 1), 0, 3));
      hand.full = clamp(hand.full + 0.4 * (Math.max(...dips.map(d => d[1])) - 2), 0, 1.8);
      hand.heel += 1; const more = tape(profile(hand, p, at)) - t;
      const heel = hand.heel - 1 + clamp((L - t) / Math.max(more, 0.1), -2, 2);
      hand.heel = clamp(heel, -1.5, 1.5);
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
  // How far a finger's middle lies beside the straight line from its base to its tip, to the thumb's side, per mm from the tip: no finger is quite straight, and
  // the tips of index, ring and little finger lean towards the middle one. From the outline the scan saw, where the finger stands free
  function driftOf(edges, len) {
    const p = (edges || []).filter(r => r[0] <= 0.66 * len).map(([d, a, b]) => [d, clamp((a - b) / 2, -3.5, 3.5)]), n = Math.ceil(len) + 16;
    if (p.length < 5) return null;
    p.push([0.8 * len, 0], [len, 0]);
    return Float32Array.from({length: n}, (_, d) => { let s = 0, w = 0; for (const [x, v] of p) { const g = Math.exp(-(((d - x) / 3.5) ** 2) / 2) + 1e-9; s += g * v; w += g; } return s / w; });
  }
  // The fingertip is half an ellipsoid; its length is the one that gives the measured width 5 mm from the end.
  function capOf(w, len) {
    let best = 6, err = 1e9;
    for (let c = 5.5; c <= Math.min(12, len / 4); c += 0.25) { const e = Math.abs(read(w, c) * Math.sqrt(1 - ((c - 5) / c) ** 2) - read(w, 5)); if (e < err - 0.02) { err = e; best = c; } }
    return best;
  }

  // How far apart the fingers of the flat hand point (degrees, as FLAT.spread): as they lay in the scan, within what is usual, and at least so far that 1.5 mm of air is left between them past the skin at their roots; where they start is measured,
  // and with the usual spread two of them could overlap
  function fingersApart(hand) {
    const F = hand.fingers, at = (f, a, b) => F[f].out == null || F.middle.out == null ? FLAT.spread[f] : clamp(F[f].out - F.middle.out, a, b), out = {index: at('index', 4, 14), middle: 0, ring: at('ring', -17, -4), little: at('little', -30, -12)}, p = pose(hand, {spread: out});
    for (const [f, g, way] of [['index', 'middle', 1], ['ring', 'middle', -1], ['little', 'ring', -1]]) {
      const [a, b] = [p.knuckle[f], p.knuckle[g]];
      const air = () => { let m = 1e9; for (let z = Math.max(p.base[f][2], p.base[g][2]) + 26; z < 200; z += 4) { const e = [[f, a], [g, b]].map(([q, o]) => { const t = out[q] * RAD, d = F[q].len + F[q].beyond - (z - o[2]) / Math.cos(t); return d < 3 ? null : [o[0] + (z - o[2]) * Math.tan(t), read(F[q].w, d) / 2 / Math.cos(t)]; }); if (!e[0] || !e[1]) break; m = Math.min(m, way * (e[0][0] - e[1][0]) - e[0][1] - e[1][1]); } return m; };
      for (let i = 0; i < 14 && air() < 1.5; i++) out[f] += 0.5 * way;
    }
    return out;
  }

  const CLOSED = {index: 2, middle: 0, ring: -4, little: -8};      // side by side, as on a mouse or in a fist
  // ---- the bones in a pose. ps: {spread: {index: deg...} or close: 0-1 (from the flat hand's to fingers side by side), flex: {index: [knuckle, middle, end] deg...}, thumb: {out, down, roll}}
  function pose(hand, ps = {}) {
    const F = hand.fingers, rest = hand.apart || FLAT.spread, spread = {...rest, ...(ps.close ? Object.fromEntries(FOUR.map(f => [f, mix(rest[f], CLOSED[f], ps.close)])) : null), ...ps.spread}, flex = {...FLAT.flex, ...ps.flex}, lies = hand.thumbLies || FLAT.thumb, c = ps.close || 0;
    const tp = {out: lies.out - 12 * c, down: lies.down + 26 * c, roll: lies.roll + 20 * c, turn: lies.turn * (1 - c), ...ps.thumb};
    const top = hand.palm / 2, bones = {}, p = {hand, bones, knuckle: {}, base: {}, joints: {}};
    for (const f of ALL) {
      const th = f === 'thumb', half = read(F[f].t, F[f].len) / 2;
      let o, d, u;
      if (th) {
        const a = tp.out * RAD, e = tp.down * RAD;
        o = [THUMB_ROOT[0] * hand.width + lies.by, -0.14 * hand.palm, THUMB_ROOT[1] * hand.length];
        d = [Math.sin(a) * Math.cos(e), -Math.sin(e), Math.cos(a) * Math.cos(e)];
        u = turn(unit(minus([0, 1, 0], d.map(v => v * d[1]))), d, -tp.roll * RAD);
      } else {
        const [kx, kz] = KNUCKLE[f], a = spread[f] * RAD, k = hand.knuckles[f];
        o = [k.side == null ? kx * (hand.width + 2 * hand.side) - Math.sin(FLAT.spread[f] * RAD) * F[f].beyond : k.side * hand.close, top - half + 0.5 + k.high, hand.reach - F.middle.beyond - (k.behind == null ? kz * hand.length + F[f].beyond - F.middle.beyond : k.behind)];
        d = [Math.sin(a), 0, Math.cos(a)]; u = [0, 1, 0];
      }
      p.knuckle[f] = o;                                      // the joint, and where the finger length ends: the palm, the webs and the hand width go by that
      p.base[f] = th ? o : add(o, d, F[f].beyond);
      let done = 0;
      p.joints[f] = [];
      bones[f] = F[f].seg.map((len, k) => {
        const tip = F[f].len + (th ? F[f].seg[0] : F[f].beyond) - done;
        if (!(th && k === 0)) {                              // bend about the finger's own side axis, towards the palm
          if (th && k === 1 && tp.turn) { d = turn(d, [0, 1, 0], tp.turn * RAD); u = turn(u, [0, 1, 0], tp.turn * RAD); }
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
    // From the crease at its base on, the finger is only bone in the palm: thinner on the palm side, so that the flesh of the palm shows and not the root.
    const all = F.len + (th ? 0 : F.beyond), root = d => th ? 1 : 1 - 0.4 * ease(d, 0.8 * F.len, F.len + 6), slim = d => th ? hand.slim * ease(d, 0.62 * F.len, F.len) : 0, half = Float32Array.from({length: Math.ceil(all) + 2}, (_, d) => read(F.t, d) / 2 * root(d) - slim(d));
    const lift = Float32Array.from({length: half.length}, (_, d) => read(F.t, d) / 2 - half[d] + (th ? 0 : 0.8 * (base - read(F.t, d)) / 2) + rise.reduce((t, [at, high, long]) => t + high * Math.exp(-(((d - at) / long) ** 2) / 2), 0));
    // the knuckle: the round head of the bone in the palm, which stands out when the finger bends
    const j = joints[0], r = j.r, head = th ? null : [0.8 * r, base / 2 + KNUCKLE_UP[0] + KNUCKLE_UP[1] * Math.sin(clamp(j.bent, 0, 1.5)), 1.05 * r];
    // the curve runs beside the finger on the table; the thumb is turned about its length, so for it that is partly up
    const side = th ? hand.thumbSide || [1, 0] : [1, 0], drift = F.drift, bow = d => drift ? read(drift, Math.max(0, d)) : 0;
    return {f, c: b.c, r: b.r + 5, lift, at(p) {
      let m = 1e9;
      for (const q of list) {
        const x = p[0] - q.o[0], y = p[1] - q.o[1], z = p[2] - q.o[2];
        const lx = x * q.s[0] + y * q.s[1] + z * q.s[2], ly = x * q.u[0] + y * q.u[1] + z * q.u[2], lz = x * q.d[0] + y * q.d[1] + z * q.d[2];
        const end = q.last ? q.len - F.cap : q.len, t = clamp(lz, 0, end), d = q.tip - t, w = read(F.w, d) / 2 - slim(d), h = read(half, d);
        const o = bow(q.tip - lz), e = ellipsoid(lx - o * side[0], ly - read(lift, d) - o * side[1], lz - t, w, h, q.last && lz > end ? F.cap : h);
        // skin rounds off the inner side of a bent joint; a straight finger is not made thicker
        const soft = m < 1e8 ? 3.5 * Math.sin(clamp(joints[q.k - (th ? 1 : 0)].bent, 0, 1.5)) : 0;
        m = soft > 0.1 ? smin(m, e, soft) : Math.min(m, e);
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
      const [f, g] = [FOUR[i], FOUR[i + 1]], d = () => hand.webs[i], r = (read(F[f].t, F[f].len) + read(F[g].t, F[g].len)) / 4;
      out.push(web(on(f, F[f].beyond, 0.5), on(f, F[f].beyond + d(f), -0.12 * r), on(g, F[g].beyond, 0.5), on(g, F[g].beyond + d(g), -0.12 * r), 0.55 * r, 0.42 * r, 6));
    }
    const t = bones.thumb, x = kn.index;
    out.push(web(t[0].o, add(t[1].o, t[1].d, 0.18 * t[1].len + hand.web), [0.5 * x[0], -0.05 * hand.palm, 0.3 * x[2]], [0.9 * x[0], 0.02 * hand.palm, 0.88 * x[2] + hand.web], 0.34 * hand.palm, 0.16 * hand.palm, 14));
    return out;
  }
  // the thumb's metacarpal with the muscle on its palm side; it moves with the thumb
  function thenar(hand, bones) {
    const b = bones[0], F = hand.fingers.thumb, r1 = read(F.w, F.len) / 2 - hand.slim, h1 = read(F.t, F.len) / 2 - hand.slim, T = hand.palm, inward = unit([-b.d[2], 0, b.d[0]]);
    const c = add(add(add(b.o, b.d, 0.48 * b.len), [0, -1, 0], 0.2 * T), inward, 0.12 * hand.width), s = unit(times([0, 1, 0], b.d)), up = times(b.d, s);      // the bone lies in the palm, however the thumb is turned
    return {...ball([b.o, boneEnd(b)], 1.2 * T), at(p) {
      const v = minus(p, b.o), z = inner(v, b.d), t = clamp(z, 0, b.len) / b.len, x = inner(v, s), y = inner(v, up);
      const rr = hand.root * T, wide = Math.max(4, mix(rr, r1, t) + hand.swell * Math.exp(-(((t - 0.55) / 0.3) ** 2) / 2)), bone = ellipsoid(x, y, z - t * b.len, wide, mix(0.38 * T, h1, t), wide);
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
  // of the hand width:
  const THUMB_SIDE = [[-0.4, 0.335], [0, 0.35], [0.25, 0.37], [0.6, 0.385], [0.85, 0.41], [1, 0.40]];
  const LITTLE_SIDE = [[-0.4, 0.335], [0, 0.375], [0.2, 0.47], [0.5, 0.535], [0.8, 0.56], [1, 0.575]];
  // How high the palm stands over the table when the hand lies on its back, as parts of the hand width: rows from the forearm to the
  // fingers (v from -0.4, every 0.2), columns from the little finger's side to the thumb's (x / hand width from -0.6, every 0.15). It is the
  // mean of what LiDAR saw on four hands (seven scans), as the weights of a smooth surface (quadratic B-spline), with the
  // muscle of the thumb, which is a part of its own, taken off.
  const RELIEF = [
    [0.462, 0.465, 0.473, 0.494, 0.514, 0.517, 0.525, 0.528, 0.526],
    [0.458, 0.459, 0.460, 0.474, 0.494, 0.510, 0.527, 0.534, 0.522],
    [0.452, 0.453, 0.454, 0.468, 0.488, 0.504, 0.511, 0.507, 0.505],
    [0.445, 0.448, 0.470, 0.496, 0.512, 0.518, 0.516, 0.499, 0.483],
    [0.433, 0.439, 0.466, 0.471, 0.472, 0.470, 0.450, 0.435, 0.449],
    [0.414, 0.420, 0.422, 0.400, 0.396, 0.413, 0.434, 0.441, 0.422],
    [0.381, 0.401, 0.368, 0.324, 0.314, 0.330, 0.394, 0.440, 0.354],
    [0.329, 0.317, 0.299, 0.280, 0.274, 0.268, 0.274, 0.250, 0.195],
    [0.305, 0.293, 0.256, 0.244, 0.238, 0.238, 0.238, 0.220, 0.171],
  ];
  // A person's own palm from a scan (shape.palm): the outline in parts of the hand width, where the fingers start, the thumb's metacarpal and
  // the heights that LiDAR saw. null when something in it cannot be right.
  function ownPalm(q, W, L) {
    if (!q || !q.bases || !q.sides || q.sides.length < 12) return null;
    const k = W / (q.width || W), mid = q.bases.middle, off = (v, usual, by) => v == null || Math.abs(v - usual) > by;
    if (!mid || off(mid.z, 0.48 * L, 0.12 * L)) return null;
    // Where a finger starts, for a finger `len` long: back from its tip, which the outline shows better than the tracker its knuckle
    const start = (f, len) => { const b = q.bases[f], a = b.out * RAD, far = (b.len || len) - len; return [(b.x + Math.sin(a) * far) * k, b.z + Math.cos(a) * far]; };
    const bases = lens => { const m = start('middle', lens.middle)[1]; return Object.fromEntries(FOUR.filter(f => q.bases[f]).map(f => { const [x, z] = start(f, lens[f]); return [f, [x, m - z, clamp(q.bases[f].out, -45, 45)]]; })); };
    // [part of the way to the knuckles, part of the hand width], from the forearm on. The thumb hides the palm's own edge between the wrist and its web: there the usual
    // one leads from the last place seen to the next
    const sides = (line, reach) => {
      const out = [1, 2].map(i => q.sides.filter(r => r[i] != null && (i === 1 || r[0] <= 0 || (q.web && r[0] > q.web[1] + 3))).map(r => { const x = r[i] * k, z = r[0] > 0 ? r[0] * reach / mid.z : r[0]; return [z / line(x), Math.abs(x) / W]; }).filter(([v]) => v < 1.03));
      const usual = [LITTLE_SIDE, THUMB_SIDE], near = (i, v) => { const s = out[i], t = s.filter(p => p[0] < v), h = s.filter(p => p[0] >= v), d = p => p[1] - along(usual[i], p[0]); return along(usual[i], v) + (!t.length ? d(h[0]) : !h.length ? d(t[t.length - 1]) : mix(d(t[t.length - 1]), d(h[0]), (v - t[t.length - 1][0]) / (h[0][0] - t[t.length - 1][0]))); };
      if (out.some((s, i) => s.length < (i ? 5 : 12) || s.some(p => Math.abs(p[1] - along(usual[i], p[0])) > 0.14))) return null;
      return out.map((_, i) => Array.from({length: 30}, (_, j) => { const v = -0.4 + 0.05 * j; return [v, near(i, v)]; }).filter(([v]) => v <= 1.001));
    };
    // the thumb: its metacarpal leads from the usual root to where the thumb starts
    const thumb = (len, by = 0) => { const t = q.bases.thumb; if (!t || off(t.len || len, len, 9)) return null; const [x, z] = start('thumb', len), a = x - THUMB_ROOT[0] * W - by, b = z - THUMB_ROOT[1] * L, meta = Math.hypot(a, b), out = Math.atan2(a, b) / RAD; return off(meta, THUMB_META * L, 0.05 * L) || off(out, 38, 22) ? null : {meta, out, turn: clamp(t.out - out, -40, 25), by}; };
    return {bases, sides, thumb, edges: Object.fromEntries(ALL.map(f => [f, q.bases[f] && q.bases[f].edges])), web: q.web, gaps: q.gaps || [], thumbEdge: z => { const r = q.sides.filter(r => r[2] != null && Math.abs(r[0] - z) < 0.1)[0]; return r ? r[2] * k : null; }, thumbAt: q.bases.thumb && q.bases.thumb.z, heights: q.heights && q.heights.length > 80 ? q.heights.filter((_, i) => i % 2 === 0).map(([x, z, h]) => [x * k, z, h]) : null, deep: mid.z};
  }
  // The gaps between the fingers as deep as the scan saw them, and the thumb's side of the hand as far out: the skin between two fingers, the end of the palm and
  // the thumb's metacarpal are moved until the hand's outline from above has them there
  function settle(hand, own) {
    const p = pose(hand), Y = [-14, -9, -4, 1, 6], open = (x, z) => Y.every(y => distance(p, [x, y, z]) > 0), up = z => z * p.base.middle[2] / own.deep;
    const lowest = (a, b, top) => { let best = null; for (let x = a; x <= b; x += 2) { let z = top; if (!open(x, z)) continue; while (z > 0 && open(x, z)) z -= 1; if (best == null || z < best) best = z; } return best; };
    const by = [0, 1, 2].map(i => { const g = own.gaps[i]; if (!g) return null; const x = g[0], z = lowest(x - 5, x + 5, up(g[1]) + 14); return z == null ? null : clamp(up(g[1]) - z, -6, 6); });
    const seen = by.filter(v => v != null), all = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 0;
    hand.palmEnd = clamp(hand.palmEnd + 0.5 * all, 5, 14);
    hand.webs = hand.webs.map((v, i) => by[i] == null ? v : clamp(v + 0.7 * by[i], -8, 6));       // no higher than skin goes: above that the two fingers only touch
    if (own.web && hand.thumbLies) { const z = [10, 16, 22].reduce((z, more) => z == null ? lowest(own.web[0] - 6, own.web[0] + 10, up(own.web[1]) + more) : z, null); if (z != null) hand.web = clamp(hand.web + 0.7 * (up(own.web[1]) - z), -14, 10); }
    // how much further out the thumb's side is than in the scan: near the wrist, half way along the metacarpal and at the thumb's first joint
    const far = zs => { const v = zs.map(z => { const e = own.thumbEdge(z); if (e == null) return null; let x = e + 14; while (x > e - 12 && Y.every(y => distance(p, [x, y - 6, up(z)]) > 0)) x -= 0.5; return x - e; }).filter(q => q != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
    if (hand.thumbLies) {
      const at = 4 * Math.round(own.thumbAt / 4), [low, mid, joint] = [[0, 4, 8, 12], [20, 24, 28], [at - 4, at, at + 4]].map(far);
      hand.root = clamp(hand.root - 0.4 * low / hand.palm, 0.24, 0.42); hand.swell = clamp(hand.swell - 0.6 * mid, -2.5, 6); hand.slim = clamp(hand.slim + 0.5 * joint, -2, 6);
      // where the metacarpal starts: further in when the wrist's corner stands out. The thumb itself stays where it is
      const root = own.thumb(hand.fingers.thumb.len, clamp(hand.thumbLies.by - 0.5 * low, -0.12 * hand.width, 0.04 * hand.width));
      if (root) { Object.assign(hand.thumbLies, root); hand.meta = hand.fingers.thumb.seg[0] = root.meta; }
      hand.tuck = clamp(hand.tuck + 0.4 * (low + mid) / 2, 0, 9);      // the palm's own edge under the thumb's muscle, which nobody sees: where the two melt together the hand gets wider than either
    }
  }
  // The usual relief changed so that the hand gets the heights of the scan. How the hand lay (higher on one side, the wrist held up) is no
  // shape: a plane through the differences is left out, and the palm's thickness has its own value.
  function ownRelief(hand, own) {
    const W = hand.width, A = RELIEF.map(r => [...r]), look = {};
    Object.assign(hand, {side: 0, deep: 0, heel: 0, full: 0, fill: [0, 0, 0], close: 1, relief: A});
    for (let round = 0; round < 2; round++) {
      const p = pose(hand, look), at = q => distance(p, q), pts = [];
      for (const [x, z0, h] of own.heights) {                 // every second place of the scan's grid is enough
        const z = z0 > 0 ? z0 * p.base.middle[2] / own.deep : z0, v = z / p.line(x), u = x / W;
        if (v > 0.95 || z < -24 || u > (v > 0.6 ? 0.34 : 0.4)) continue;      // the fingers' roots and the thumb are parts of their own
        pts.push([u, v, h - (outward(at, [x, 0, z], [0, -1, 0]) + hand.palm / 2 + REST)]);
      }
      if (pts.length < 40) return null;
      const plane = solve(3, pts.map(([u, v, e]) => [1, u, v, e])), left = pts.map(([u, v, e]) => [u, v, clamp(e - plane[0] - plane[1] * u - plane[2] * v, -7, 7)]);
      A.forEach((r, j) => r.forEach((_, i) => { const u = -0.6 + 0.15 * i, v = -0.4 + 0.2 * j; let s = 0, w = 0.35; for (const [a, b, e] of left) { const g = Math.exp(-(((a - u) / 0.1) ** 2 + ((b - v) / 0.13) ** 2) / 2); s += g * e; w += g; } const most = [7, 7, 7, 7, 7, 4, 2.5, 1.5, 1][j] / W; r[i] = clamp(r[i] + s / w / W, RELIEF[j][i] - most, RELIEF[j][i] + most); }));      // near the fingers LiDAR smears the palm towards the table
    }
    return A;
  }
  // least squares: rows of n factors and the value they should give
  function solve(n, rows) {
    const M = Array.from({length: n}, (_, i) => Array.from({length: n + 1}, (_, j) => rows.reduce((t, r) => t + r[i] * r[j], 0)));
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (b !== a) { const k = M[b][a] / M[a][a]; for (let c = a; c <= n; c++) M[b][c] -= k * M[a][c]; }
    return M.map((r, i) => r[n] / r[i]);
  }
  function relief(A, u, v) {
    const a = (u + 0.6) / 0.15, b = (v + 0.4) / 0.2, i = clamp(Math.round(a), 0, 8), j = clamp(Math.round(b), 0, 8), f = clamp(a - i, -0.5, 0.5), g = clamp(b - j, -0.5, 0.5);
    const wu = [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2], wv = [0.5 * (0.5 - g) ** 2, 0.75 - g * g, 0.5 * (0.5 + g) ** 2];
    let t = 0;
    for (let y = 0; y < 3; y++) { const row = A[clamp(j + y - 1, 0, 8)]; for (let x = 0; x < 3; x++) t += wv[y] * wu[x] * row[clamp(i + x - 1, 0, 8)]; }
    return t;
  }
  const filled = (p, x) => { const [a, b, c] = p.hand.fill, r = Math.max(a, 0.8 * b), m = Math.max(b, 0.8 * a, 0.8 * c), i = Math.max(c, 0.8 * b), at = x => along([[1.5 * p.base.ring[0], 0.6 * r], [p.base.ring[0], r], [0, m], [p.base.index[0], i]], x); return (at(x - 6) + 2 * at(x) + at(x + 6)) / 4; };
  // the three pads between the roots of the fingers (mm; too small for LiDAR, so by eye)
  const pads = (u, v) => { const g = ((v - 0.93) / 0.075) ** 2; return g > 18 ? 0 : 0.9 * Math.exp(-g / 2) * [0.14, -0.115, -0.33].reduce((t, c) => t + Math.exp(-(((u - c) / 0.06) ** 2) / 2), 0); };
  const smooth = (pts, x) => (along(pts, x - 0.08) + 2 * along(pts, x) + along(pts, x + 0.08)) / 4;       // rounds the corners of the lines above
  // the back of the hand follows the measured heights of the knuckles, from the middle of the palm on
  function archLine(hand, kn) {
    const pts = [...FOUR].reverse().map(f => [kn[f][0], hand.knuckles[f].high]);
    return x => (along(pts, x - 6) + 2 * along(pts, x) + along(pts, x + 6)) / 4;
  }
  const archAt = (p, x, v) => p.arch ? p.arch(x) * ease(v, 0.3, 0.9) : 0;
  const KNUCKLE_UP = [1.3, 2.3];                             // how far a knuckle stands out on the back, straight and what a right angle adds (mm, by eye)
  // A hand on its back lies on the backs of the fingers, the hand and the wrist (the knuckles that stand out when it hangs free give way):
  // the table is this much behind the flat back of the hand (mm, by eye)
  const REST = 1;
  // How thick a wrist is against its width at the first crease: 0.694 (SD 0.034) in the 'wrist ratio' of healthy adults (Palve & Palve 2019, PMC6472216, table 3). LiDAR would
  // count in the gap under a wrist that does not touch the table
  const WRIST_DEEP = 0.694, wristWide = h => { const at = (i, u) => along(h.sides ? h.sides[i] : [LITTLE_SIDE, THUMB_SIDE][i], u); return h.wrist || (h.wrist = h.width * Math.min(...[-0.3, -0.2, -0.1].map(u => at(0, u) + at(1, u)))); };
  // What nobody measured but every back of a hand has, by eye (mm): the tendons, four low ridges that run from the wrist to the knuckles, and the round end of the
  // ulna, the bump on the wrist above the little finger's side
  const TENDON = 0.55, ULNA = 2.2;
  function tendons(p, x, z, v) {
    if (v > 1.05 || p.hand.plainBack) return 0;
    let t = 0;
    for (const f of FOUR) { const k = p.knuckle[f], a = (x - k[0] * (0.38 + 0.62 * clamp(z / k[2], 0, 1.1))) / 2.6; t += Math.abs(a) < 4.5 ? Math.exp(-a * a / 2) : 0; }
    const u = (x + 0.21 * p.hand.width) / 8, w = (z + 9) / 9, r = u * u + w * w;
    return TENDON * t * ease(v, 0.12, 0.45) * ease(-v, -1, -0.8) + (r < 20 ? ULNA * Math.exp(-r / 2) : 0);
  }
  const NP = 2.4, WRIST = -44;                               // roundness of a cross-section (2 = ellipse); the forearm is cut off here
  function palmAt(p, q) {
    const h = p.hand, W = h.width, T = h.palm, zk = p.line(q[0]), v = q[2] / zk, vc = clamp(v, -0.5, 1), grow = h.side < 0 ? ease(vc, 0.7, 1) : clamp((vc - 0.3) / 0.7, 0, 1);      // a palm too wide for the fingers gets narrower only where they begin
    const [little, thumb] = h.sides || [LITTLE_SIDE, THUMB_SIDE], R = smooth(thumb, vc) * W + h.side * grow - h.tuck * ease(vc, 0.02, 0.16) * ease(-vc, -0.75, -0.45), L = smooth(little, vc) * W + h.side * grow, hw = (R + L) / 2, x = q[0] - (R - L) / 2;
    // the back: flat to the knuckles, which stand out of it, so it falls a little there; and as low as the knuckles were seen to be
    const arch = archAt(p, q[0], vc), back = (0.5 - 0.08 * ease(vc, 0.72, 1)) * T + arch + tendons(p, q[0], q[2], v);
    // the palm side, from the table under the knuckles; `deep` and `heel` (mm) fit it to the palm thickness and to the tape
    // Past the knuckles it runs out under the fingers.
    const dz = Math.max(0, q[2] - zk), tall = relief(h.relief || RELIEF, q[0] / W, Math.min(v, 1.2)) * W + (v > 0.45 ? ease(v, 0.45, 0.8) * filled(p, q[0]) : 0) + pads(q[0] / W, v) - 0.05 * dz * dz + h.deep * ease(v, 0.25, 0.65) + h.heel * (1 - ease(v, 0.2, 0.6));
    const low = mix(Math.min(0.5 * T + REST - tall + arch, back - 0.3 * T), back - WRIST_DEEP * wristWide(h), ease(-v, -0.22, 0.06)), b = (back - low) / 2, y = q[1] - (back + low) / 2;
    const a = Math.abs(x) / hw, s = Math.abs(y) / b, c = dz / h.palmEnd;
    const m = a ** NP + s ** NP + c ** NP, n = m ** (1 / NP);
    if (n < 1e-3) return -b;
    const g = Math.hypot(a ** (NP - 1) / hw, s ** (NP - 1) / b, c ** (NP - 1) / h.palmEnd) / n ** (NP - 1);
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

  // ---- the folds of the skin at the joints, the lines of the palm and the nails. They are finer than the triangles, so every point of the
  // surface only says where on a joint it lies, and the page draws them from that: [along the finger from the fold's middle (+ to the tip), across it,
  // both in half finger widths, which fold (see FOLD, + 8 for every finger), how much of it (0-1)]. For the palm: [to the thumb side,
  // to the fingers from the wrist crease], both in hand widths, as if every palm were as long as the usual one.
  const FOLD = {knuckle: 0, middle: 1, end: 2, middlePalm: 3, endPalm: 4, basePalm: 5, palm: 6, nail: 7}, PALM_LONG = 1.07;
  const NAIL = 0.8;                                          // half a nail's length / half the finger's width
  function foldAt(p, q, n) {
    let part = null, near = 1e9, next = 1e9;                 // the finger the point lies on, and how far off that finger and the next one are
    for (const f of p.parts) {
      if (Math.hypot(q[0] - f.c[0], q[1] - f.c[1], q[2] - f.c[2]) - f.r > 10) continue;
      const d = f.at(q);
      if (d < near) { next = near; near = d; part = f; } else if (d < next) next = d;
    }
    const v = q[2] / p.line(q[0]), lines = ease(-n[1], 0.25, 0.6) * ease(-v, -1.05, -0.99) * ease(v, -0.3, -0.2), palm = [q[0] / p.hand.width, v * PALM_LONG, 8 * ALL.length + FOLD.palm, lines];
    if (near > 8) return lines > 0 ? palm : [0, 0, 0, 0];
    const f = part.f, F = p.hand.fingers[f], th = f === 'thumb', js = p.joints[f], id = 8 * ALL.indexOf(f), out = [9, 0, id, 0];
    const off = j => Math.abs(inner(minus(q, j.o), j.along)), onPalm = inner(n, js.reduce((a, j) => off(j) < off(a) ? j : a).up) < 0;
    let other = 9;                                           // how far the second nearest fold is
    // the fold over joint j, `behind` mm nearer the hand than the joint; it shows as much as `much`
    const offer = (j, behind, kind, much) => {
      const v = minus(q, j.o), a = (inner(v, j.along) / j.half + behind) / j.r, c = inner(v, j.s) / j.r;
      if (Math.abs(a) >= Math.abs(out[0])) { other = Math.min(other, Math.abs(a)); return; }
      other = Math.abs(out[0]);
      out[0] = a; out[1] = c; out[2] = id + kind;
      out[3] = much * (kind === FOLD.nail ? ease(inner(n, j.up), 0, 0.3) : ease(Math.abs(inner(n, j.up)), 0.1, 0.5)) * ease(-Math.abs(a), -1, -0.8) * ease(-Math.abs(c), -1.4, -1.1);
    };
    if (onPalm) {                                            // where the creases were seen; when the finger closes they end up in the bend
      const [end, middle, base] = F.crease, last = js[js.length - 1], mid = js[js.length - 2], b = p.bones[f][0], seen = (j, d) => (d - j.tip) * (1 - ease(Math.abs(j.bent), 0.2, 1));
      offer(last, seen(last, end), FOLD.endPalm, ease(-near, -5, -2.5));
      offer(mid, seen(mid, middle), th ? FOLD.endPalm : FOLD.middlePalm, ease(-near, -5, -2.5));
      if (!th) offer({o: add(b.o, b.d, b.tip - base), along: b.d, up: b.u, s: b.s, half: 1, r: read(F.w, base) / 2}, 0, FOLD.basePalm, ease(-near, -8, -5.5));
    } else {
      for (const j of js) {                                  // the skin over a bent joint is stretched, so its folds go
        const kind = th ? [0, FOLD.end, FOLD.middle][j.k] : [FOLD.knuckle, FOLD.middle, FOLD.end][j.k];
        offer(j, 0, kind, (1 - 0.7 * ease(Math.abs(j.bent), 0.3, 1.4)) * ease(-near, -5, j.k ? -2 : -4));
      }
      const b = p.bones[f][2], r = 0.9 * read(F.w, 10) / 2;  // the nail ends 1 mm before the fingertip
      offer({o: add(b.o, b.d, b.len - 1 - NAIL * r), along: b.d, up: b.u, s: b.s, half: 1, r}, 0, FOLD.nail, 1);
    }
    // nothing half way between two folds or between two fingers, where neighbouring points belong to different ones
    out[3] *= ease(other - Math.abs(out[0]), 0.25, 0.6) * ease(next - near, 1.5, 4.5);
    if (out[3] > 0 || !lines) return out;
    palm[3] *= ease(Math.abs(out[0]), 1, 1.35);              // nor next to a finger's crease
    return palm;
  }

  // how open the skin lies to the light (0-1): little in the creases between the fingers and under the palm's folds
  const openAt = (at, q, n) => { let s = 0; for (const [r, w] of [[3, 0.45], [7, 0.35], [14, 0.2]]) s += w * clamp(at(q[0] + n[0] * r, q[1] + n[1] * r, q[2] + n[2] * r) / r, 0, 1); return s; };

  // ---- triangles: a grid of cubes, one point in every cube the skin passes through ("surface nets"), each point then
  // moved onto the skin itself. Blocks far from the skin are skipped.
  function surface(hand, ps, step = 2) {
    const p = pose(hand, ps), at = (x, y, z) => distance(p, [x, y, z]), pts = [...ALL.flatMap(f => p.bones[f].flatMap(b => [b.o, boneEnd(b)])), [-0.5 * hand.width, 0, 0], [0.45 * hand.width, 0, WRIST], [0, 12 - 0.4 * hand.width, 0]];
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
    const cell = new Int32Array(nx * ny * nz).fill(-1), pos = [], index = [], nor = [], fold = [], open = [];
    const grad = q => { const e = 0.05; return [at(q[0] + e, q[1], q[2]) - at(q[0] - e, q[1], q[2]), at(q[0], q[1] + e, q[2]) - at(q[0], q[1] - e, q[2]), at(q[0], q[1], q[2] + e) - at(q[0], q[1], q[2] - e)].map(v => v / 2 / e); };
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const v = [0, 1, 2, 3, 4, 5, 6, 7].map(c => val[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]);
      let inside = 0; for (const x of v) if (x < 0) inside++;
      if (inside === 0 || inside === 8) continue;
      let q = [0, 0, 0], m = 0;
      for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) { const b = a | bit; if (b === a || (v[a] < 0) === (v[b] < 0)) continue; const t = v[a] / (v[a] - v[b]); for (let c = 0; c < 3; c++) q[c] += (a >> c & 1) + ((b >> c & 1) - (a >> c & 1)) * t; m++; }
      q = [lo[0] + (i + q[0] / m) * step, lo[1] + (j + q[1] / m) * step, lo[2] + (k + q[2] / m) * step];
      let g;
      for (let r = 0; r < 3; r++) { g = grad(q); const d = at(...q), l = inner(g, g); if (l < 1e-6 || r && Math.abs(d) < 0.02) break; q = add(q, g, -clamp(d / l, -step / 2, step / 2)); }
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
    // in a sharp crease the slope of distance() can point any way (a dark speck): there the triangles around the point give the normal
    const around = new Float64Array(pos.length), P = i => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
    for (let t = 0; t < index.length; t += 3) { const o = P(index[t]), g = times(minus(P(index[t + 1]), o), minus(P(index[t + 2]), o)); for (let c = 0; c < 9; c++) around[3 * index[t + Math.floor(c / 3)] + c % 3] += g[c % 3]; }
    for (let i = 0; i < pos.length; i += 3) { const g = unit([around[i], around[i + 1], around[i + 2]]); if (g[0] * nor[i] + g[1] * nor[i + 1] + g[2] * nor[i + 2] < 0.6) for (let c = 0; c < 3; c++) nor[i + c] = g[c]; }
    for (let i = 0; i < pos.length; i += 3) open.push(openAt(at, P(i / 3), [nor[i], nor[i + 1], nor[i + 2]]));
    return {positions: new Float32Array(pos), normals: new Float32Array(nor), folds: new Float32Array(fold), open: new Float32Array(open), index: new Uint32Array(index), pose: p};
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
  // how far the skin of the palm lies inside a straight line from a finger's root to the heel of the hand: [near the root, further back]
  function hollow(p, at, b) {
    const low = t => { const z = mix(b[2] + 6, 0.3 * b[2], t), x = b[0] * (0.6 + 0.4 * z / b[2]); return -outward(at, [x, 0, z], [0, -1, 0]); }, a = low(0), e = low(1), dip = t => low(t) - mix(a, e, t);
    return [Math.max(dip(0.12), dip(0.2)), Math.max(dip(0.3), dip(0.4), dip(0.5))];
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
  // (measure.js: from the mean of the tracker's wrist and knuckles towards each of them; the tracker's wrist lies a little inside the hand)
  const palmSpots = p => { const five = [[0, 0, 0.07 * p.base.middle[2]], ...FOUR.map(f => p.base[f])], c = [0, 1, 2].map(i => i === 1 ? 0 : five.reduce((t, q) => t + q[i], 0) / 5); return [c, ...five.flatMap(q => [0.2, 0.4, 0.6].map(t => [mix(c[0], q[0], t), 0, mix(c[2], q[2], t)]))]; };
  const high = v => { const s = [...v].sort((a, b) => a - b), i = 0.75 * (s.length - 1); return mix(s[Math.floor(i)], s[Math.ceil(i)], i % 1); };
  // from the table to the palm; there the arch of the knuckles is flat
  const half = p => [0, 0, 0.5 * p.base.middle[2]];          // the back is flat there, the knuckles do not reach that far
  const flatter = (p, q) => archAt(p, q[0], q[2] / p.line(q[0]));
  const palmDepth = (p, at) => high(palmSpots(p).map(q => outward(at, q, [0, -1, 0]) + flatter(p, q))) + outward(at, half(p), [0, 1, 0]) + REST;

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
    // [lowest, highest] skin over a point of the palm
    const P = mesh.positions, over = q => { const l = cut(mesh, q, [0, 0, 1], [1, 0, 0], up).find(l => holds(l, 0, 0)); let lo = 0, hi = 0; l.forEach((r, i) => { const s = l[(i + 1) % l.length]; if (r[0] <= 0 !== s[0] <= 0) { const y = mix(r[1], s[1], -r[0] / (s[0] - r[0])); lo = Math.min(lo, y); hi = Math.max(hi, y); } }); return [q[1] + lo, q[1] + hi]; };
    out.palm = high(palmSpots(p).map(q => flatter(p, q) - over(q)[0])) + over(half(p))[1] + REST;
    for (const f of ALL) {
      const bones = p.bones[f], q = bones[2], first = f === 'thumb' ? 1 : 0;
      let far = 0; for (let i = 0; i < P.length; i += 3) { const v = [P[i] - q.o[0], P[i + 1] - q.o[1], P[i + 2] - q.o[2]], z = inner(v, q.d); if (z > far && Math.hypot(inner(v, q.s), inner(v, q.u)) < 12) far = z; }
      const r = {length: far + bones.slice(first, 2).reduce((t, b) => t + b.len, 0) - (first ? 0 : F[f].beyond), at: []};
      for (let d = 5; d <= 0.72 * F[f].len; d += 5) { const s = slice(hand, mesh, f, d); if (s) r.at.push({d, ...s}); }
      r.mid = slice(hand, mesh, f, F[f].mid);
      out.fingers[f] = r;
    }
    const tops = Object.fromEntries(FOUR.map(f => [f, domeAt(mesh, p.knuckle[f], 0.55 * read(F[f].w, F[f].len) / 2)]));
    for (const f of FOUR) out.fingers[f].knuckle = f === 'middle' ? 0 : Math.hypot(tops[f][0] - tops.middle[0], tops[f][1] - tops.middle[1]);
    return out;
  }
  return {FINGERS: ALL, flesh, build, change, pose, distance, surface, measure, slice, read, knuckleGap};
})();
if (typeof module !== 'undefined') module.exports = Hand3D;
