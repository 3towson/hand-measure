// A simulated right hand, palm up on a table, whose true sizes are known: for checking measureFrame (web/measure.js)
// without anyone's scan. The hand is a union of round cones (bones with flesh) in mm; the camera is an iPhone's wide
// camera held above it; the depth map is blurred and noisy like LiDAR's. tools/test_sim.py runs it.
// World: x to the thumb side, y to the fingertips, z up, the table at z = 0, the middle of the wrist crease at (0, 0).
const SIM = (() => {
  const W = 1920, H = 1440, DW = 256, DH = 192;
  const rng = seed => { let a = seed | 0; const u = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    return {u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), r: (lo, hi) => lo + (hi - lo) * u()}; };
  // Hand p: s length scale, w width scale, t thickness scale, curl how far the fingertips rise off the table (mm),
  // spread index-little angle (deg), skin / table colours, crease darkness, crease2 a second crease 9 mm down the arm.
  function build(p) {
    const {s, w, t} = p, cones = [], J = [];
    const cone = (a, ra, b, rb) => cones.push({a, ra, b, rb});
    const mcp = {index: [26 * w, 90 * s, 12.6 * t], middle: [6 * w, 93 * s, 13.4 * t], ring: [-13.5 * w, 88 * s, 12.8 * t], little: [-30 * w, 79 * s, 11.6 * t]};
    const lift = {index: 1.5, middle: 0, ring: 0.5, little: 2.5}, len = {index: 88 * s, middle: 97 * s, ring: 90 * s, little: 71 * s};
    const rad = {index: [9.6, 8.6, 7.6, 6.9], middle: [9.8, 8.9, 7.8, 7.1], ring: [9.2, 8.2, 7.3, 6.7], little: [8.1, 7.1, 6.4, 5.9]};
    const ang = {index: -0.5, middle: -0.12, ring: 0.2, little: 0.5}, seg = [0.47, 0.30, 0.23], carp = {index: 13, middle: 5, ring: -5, little: -13};
    J[0] = [0, 0, 20 * t];
    for (const [a, r] of [[-13, 18.5], [0, 19.5], [13, 18.5]]) cone([a * w, -170, (r + 1) * t], r * t * 1.08, [a * w, 4, r * t], r * t);
    let id = 5; const truth = {}, tips = {};
    for (const f of ['index', 'middle', 'ring', 'little']) {
      const [x, y, r] = mcp[f], z = r + lift[f], a = ang[f] * p.spread * Math.PI / 180, R = rad[f].map(v => v * t);
      cone([carp[f] * w, 12 * s, 18.5 * t], 18 * t, [x, y, z], r);
      const l = len[f] - R[3];                                          // the last cone ends in a ball of radius R[3]
      // bend so that the tip's centre ends `curl` above where it lies on the table (the outer joints bend more)
      const flat = [z, R[1] + 0.5, R[2] + 0.4, R[3] + 0.3];
      let lo = 0, hi = 0.5; const rise = th => seg.reduce((q, g, k) => q + g * l * Math.sin(th * (k * 1.2 + 0.4)), 0);
      for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (rise(m) < p.curl * (p.curlBy ? p.curlBy[f] : 1)) lo = m; else hi = m; }
      const pts = [[x, y, z]]; let up = 0, along = 0;
      seg.forEach((g, k) => {
        const th = lo * (k * 1.2 + 0.4), dz = flat[k + 1] - flat[k] + g * l * Math.sin(th); up += dz;
        along += Math.sqrt(Math.max(0, (g * l) ** 2 - dz * dz)); pts.push([x + Math.sin(a) * -along, y + Math.cos(a) * along, z + up]);
      });
      cone(pts[0], R[0] * 1.02, pts[1], R[1]); cone(pts[1], R[1], pts[2], R[2]); cone(pts[2], R[2], pts[3], R[3]);
      for (let k = 0; k < 4; k++) J[id++] = pts[k];
      tips[f] = {u: [-Math.sin(a), Math.cos(a)], pts, R};
      truth[f + '_length'] = len[f];                                     // stretched: knuckle centre to the end of the finger
    }
    // Vision's tip point sits on the pad, about 0.35 radius short of the last ball's centre plus its radius
    for (const [f, k] of [['index', 8], ['middle', 12], ['ring', 16], ['little', 20]]) { const q = tips[f]; J[k] = [q.pts[3][0] + q.u[0] * 0.2 * q.R[3], q.pts[3][1] + q.u[1] * 0.2 * q.R[3], q.pts[3][2]]; }
    const T = [[18 * w, 14 * s, 21 * t], [38 * w, 48 * s, 20 * t], [56 * w, 76 * s, 17 * t], [67 * w, 101 * s, 15 * t]];
    cone(T[0], 16 * t, T[1], 12.5 * t); cone(T[1], 11 * t, T[2], 9.6 * t); cone(T[2], 9.6 * t, T[3], 8 * t);
    cone([-17 * w, 12 * s, 18 * t], 17 * t, [-29 * w, 58 * s, 14 * t], 13 * t);        // little-finger side of the palm
    T.forEach((q, k) => { J[1 + k] = q; });
    const hand = {cones, J, p, tips};
    // true sizes: the outline seen from straight above at infinite distance
    const inside = (x, y) => cones.some(c => { const dx = c.b[0] - c.a[0], dy = c.b[1] - c.a[1], q = Math.max(0, Math.min(1, ((x - c.a[0]) * dx + (y - c.a[1]) * dy) / (dx * dx + dy * dy))); let best = 1e9;
      for (let e = -0.25; e <= 0.25; e += 0.025) { const k = Math.max(0, Math.min(1, q + e)); best = Math.min(best, Math.hypot(x - c.a[0] - dx * k, y - c.a[1] - dy * k) - c.ra - (c.rb - c.ra) * k); } return best <= 0; });
    const reach = (x, y, ux, uy) => { let d = 0; while (inside(x + ux * d, y + uy * d)) d += 0.02; return d; };
    const m = tips.middle, e = [m.pts[3][0] + m.u[0] * m.R[3], m.pts[3][1] + m.u[1] * m.R[3]];
    truth.hand_length = Math.hypot(e[0], e[1]);                          // as it lies: crease to fingertip along the table
    { let along = 0; const q = m.pts, a = Math.atan2(-m.u[0], m.u[1]); for (let k = 0; k < 3; k++) along += Math.hypot(...[0, 1, 2].map(i => q[k + 1][i] - q[k][i]));
      truth.hand_length_flat = Math.hypot(q[0][0] - Math.sin(a) * (along + m.R[3]), q[0][1] + Math.cos(a) * (along + m.R[3])); } // finger straightened
    const A = J[5], B = J[17], ab = Math.hypot(A[0] - B[0], A[1] - B[1]), u = [(A[0] - B[0]) / ab, (A[1] - B[1]) / ab];
    truth.hand_width = ab + reach(A[0], A[1], ...u) + reach(B[0], B[1], -u[0], -u[1]);
    for (const [f, k] of [['index', 5], ['middle', 9], ['ring', 13], ['little', 17]]) for (const [tag, a, b, fr] of [['_width', k, k + 1, 0.55], ['_width2', k + 1, k + 2, 0.5]]) {
      const P = J[a], Q = J[b], l = Math.hypot(Q[0] - P[0], Q[1] - P[1]), n = [-(Q[1] - P[1]) / l, (Q[0] - P[0]) / l], c = [P[0] + (Q[0] - P[0]) * fr, P[1] + (Q[1] - P[1]) * fr];
      truth[f + tag] = reach(c[0], c[1], ...n) + reach(c[0], c[1], -n[0], -n[1]);
    }
    hand.truth = truth;
    return hand;
  }
  const sd = (c, x, y, z) => { const {a, b, ba, l2, rr} = c, px = x - a[0], py = y - a[1], pz = z - a[2]; let q = (px * ba[0] + py * ba[1] + pz * ba[2]) / l2;
    // distance to a round cone: slide along the axis by the slope of its radius
    const dx0 = px - ba[0] * q, dy0 = py - ba[1] * q, dz0 = pz - ba[2] * q, rad = Math.sqrt(dx0 * dx0 + dy0 * dy0 + dz0 * dz0);
    q += rad * c.slide; q = q < 0 ? 0 : q > 1 ? 1 : q;
    const dx = px - ba[0] * q, dy = py - ba[1] * q, dz = pz - ba[2] * q; return Math.sqrt(dx * dx + dy * dy + dz * dz) - c.ra - rr * q; };
  // One frame: cam {x, y, h, tilt (deg), dir (deg), roll (deg)} -> image, depth, landmarks as the app saves them
  function render(hand, cam, R) {
    const p = hand.p, f = 1450, K = [f, f, 959.5, 719.5];
    for (const c of hand.cones) { c.ba = [0, 1, 2].map(i => c.b[i] - c.a[i]); c.l2 = c.ba.reduce((q, v) => q + v * v, 0); c.rr = c.rb - c.ra; const l = Math.sqrt(c.l2), g = c.rr / l; c.slide = g / Math.sqrt(Math.max(1e-6, 1 - g * g)) / l; }
    const th = cam.tilt * Math.PI / 180, ph = cam.dir * Math.PI / 180, ro = cam.roll * Math.PI / 180, C = [cam.x, cam.y, cam.h];
    const zc = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), -Math.cos(th)];
    let xc = [Math.sin(ro), -Math.cos(ro), 0]; const k = dot(xc, zc); xc = xc.map((v, i) => v - k * zc[i]); { const l = norm(xc); xc = xc.map(v => v / l); }
    const yc = cross(zc, xc), dir = (u, v) => { const a = (u - K[2]) / f, b = (v - K[3]) / f; return [0, 1, 2].map(i => xc[i] * a + yc[i] * b + zc[i]); };
    const proj = q => { const d = sub(q, C), Z = dot(d, zc); return [K[2] + f * dot(d, xc) / Z, K[3] + f * dot(d, yc) / Z]; };
    const rgb = new Float32Array(W * H * 3), zmap = new Float32Array(W * H), TS = 16;
    const [sr, sg, sb] = p.skin, [tr, tg, tb] = p.table;
    for (let ty = 0; ty < H; ty += TS) for (let tx = 0; tx < W; tx += TS) {
      // the cones this tile can see: distance from the tile's middle ray to the cone's axis
      const dm = dir(tx + TS / 2, ty + TS / 2), dl = norm(dm), near = [], margin = 6 + TS * 0.8 * cam.h / f;
      for (const c of hand.cones) { let best = 1e9; for (let q = 0; q <= 1.0001; q += 0.05) { const P = [c.a[0] + c.ba[0] * q - C[0], c.a[1] + c.ba[1] * q - C[1], c.a[2] + c.ba[2] * q - C[2]], s0 = dot(P, dm) / (dl * dl); best = Math.min(best, Math.hypot(P[0] - dm[0] * s0, P[1] - dm[1] * s0, P[2] - dm[2] * s0) - c.ra - c.rr * q); } if (best < margin + Math.sqrt(c.l2) * 0.025) near.push(c); }
      for (let v = ty; v < Math.min(H, ty + TS); v++) for (let u = tx; u < tx + TS; u++) {
        const a = (u - K[2]) / f, b = (v - K[3]) / f, dx = xc[0] * a + yc[0] * b + zc[0], dy = xc[1] * a + yc[1] * b + zc[1], dz = xc[2] * a + yc[2] * b + zc[2], l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const o = v * W + u, s0 = -C[2] / dz; let r, g, bl, Z = s0, hit = false, clear = 1e9;
        if (near.length) {
          let s = (62 - C[2]) / dz;
          for (let it = 0; it < 60 && s < s0; it++) {
            const x = C[0] + dx * s, y = C[1] + dy * s, z = C[2] + dz * s; let m = 1e9; for (const c of near) { const q = sd(c, x, y, z); if (q < m) m = q; }
            if (m < 0.02) { hit = true; Z = s; break; }
            s += m / l;
          }
          if (!hit) { const x = C[0] + dx * s0, y = C[1] + dy * s0; for (const c of near) clear = Math.min(clear, sd(c, x, y, 3)); }
        }
        if (hit) {
          const x = C[0] + dx * Z, y = C[1] + dy * Z, z = C[2] + dz * Z, e = 0.4, F = (X, Y, ZZ) => { let m = 1e9; for (const c of near) { const q = sd(c, X, Y, ZZ); if (q < m) m = q; } return m; };
          const n0 = F(x, y, z), nx = F(x + e, y, z) - n0, ny = F(x, y + e, z) - n0, nz = F(x, y, z + e) - n0, nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          const face = Math.max(0, -(nx * dx + ny * dy + nz * dz) / (nl * l));          // light close to the camera (the torch) + room light
          let sh = 0.62 + 0.38 * face;
          for (const [y0, d, wd] of [[0, p.crease, 0.7], [-9, p.crease2, 0.7]]) if (d && Math.abs(x) < 26 * p.w) sh *= 1 - d * Math.exp(-(((y - y0) / wd) ** 2) / 2);
          const mot = 1 + 0.02 * Math.sin(x * 0.7 + 1.3 * Math.sin(y * 0.31)) * Math.sin(y * 0.53);
          r = sr * sh * mot; g = sg * sh * mot; bl = sb * sh * mot;
        } else {
          const shade = clear < 40 ? 1 - p.shadow * Math.exp(-Math.max(0, clear) / 5) : 1, gr = 1 + 0.05 * Math.sin((C[0] + dx * s0) * 2.1) * Math.sin((C[1] + dy * s0) * 1.9);
          r = tr * shade * gr; g = tg * shade * gr; bl = tb * shade * gr;
        }
        rgb[o * 3] = r; rgb[o * 3 + 1] = g; rgb[o * 3 + 2] = bl; zmap[o] = Z;
      }
    }
    // lens blur (sigma ~0.9 px), sensor noise
    const NT = 1 << 20, noise = new Float32Array(NT); for (let i = 0; i < NT; i++) noise[i] = R.n();
    let ni = R.u() * NT | 0; const nz1 = () => noise[ni = (ni + 7919) & (NT - 1)];
    const kr = [0.05, 0.245, 0.41, 0.245, 0.05], tmp = new Float32Array(rgb.length), img = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 2; x < W - 2; x++) for (let c = 0; c < 3; c++) { let q = 0; for (let i = -2; i <= 2; i++) q += kr[i + 2] * rgb[(y * W + x + i) * 3 + c]; tmp[(y * W + x) * 3 + c] = q; }
    for (let y = 2; y < H - 2; y++) for (let x = 0; x < W; x++) { const e = nz1() * 2; for (let c = 0; c < 3; c++) { let q = 0; for (let i = -2; i <= 2; i++) q += kr[i + 2] * tmp[((y + i) * W + x) * 3 + c]; img[(y * W + x) * 4 + c] = q + e + nz1() * 1.2; } img[(y * W + x) * 4 + 3] = 255; }
    // depth: block means, blurred over p.dblur depth pixels, slow waves and pixel noise, a scale error for the scan
    const blur = (a, sg2) => { const n = Math.ceil(sg2 * 3), kk = []; let q = 0; for (let i = -n; i <= n; i++) { const e = Math.exp(-i * i / (2 * sg2 * sg2)); kk.push(e); q += e; }
      const pass = (src, step, lim) => { const out = new Float32Array(src.length); for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) { let v = 0; const pos = step === 1 ? x : y; for (let i = -n; i <= n; i++) { const j = Math.min(lim - 1, Math.max(0, pos + i)) - pos; v += kk[i + n] * src[y * DW + x + j * step]; } out[y * DW + x] = v / q; } return out; }; return pass(pass(a, 1, DW), DW, DH); };
    let d = new Float32Array(DW * DH); const bx = W / DW, by = H / DH;
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) { let q = 0, n = 0; for (let v = y * by | 0; v < (y + 1) * by; v += 2) for (let u = x * bx | 0; u < (x + 1) * bx; u += 2) { q += zmap[v * W + u]; n++; } d[y * DW + x] = q / n; }
    d = blur(d, p.dblur);
    const wav = blur(Float32Array.from(d, () => R.n()), 6); let ws = 0; for (const v of wav) ws += v * v; ws = Math.sqrt(ws / wav.length);
    for (let i = 0; i < d.length; i++) d[i] = (d[i] + wav[i] / ws * p.dwave + R.n() * 0.5) * (1 + (p.dscale || 0));
    // hand points: a bias that stays for the whole placement (p.lmBias) and some jitter per frame, in mm
    const px = f / (cam.h - 12), lm = hand.J.map((q, i) => { const c = proj(q), bi = p.lmBias[i]; return [c[0] + (bi[0] + R.n() * 0.6) * px, c[1] + (bi[1] + R.n() * 0.6) * px]; });
    return {img, W, H, depth: {w: DW, h: DH, data: d}, K, lm};
  }
  // n different hands and postures (from: the first one's number), none of them anyone's
  function cases(n, opt = {}, from = 0) {
    const out = [], skins = [[205, 160, 135], [225, 185, 165], [170, 122, 95], [130, 90, 68], [215, 170, 140]], tables = [[45, 47, 52], [30, 30, 32], [150, 110, 75], [225, 225, 222], [70, 80, 100]];
    for (let i = from; i < from + n; i++) {
      const R = rng(1000 + i * 77), s = R.r(0.86, 1.1), lmBias = [];
      for (let k = 0; k < 21; k++) lmBias.push([R.n() * (k === 0 ? 3 : 1.3), R.n() * (k === 0 ? 2.5 : 1.3)]);
      let ti = i % 5; const si = (i * 2 + (i / 5 | 0)) % 5; if (si === 0 && ti === 2) ti = 0;
      out.push(Object.assign({i, s, w: s * R.r(0.92, 1.08), t: s * R.r(0.88, 1.12), curl: R.r(0, 20), spread: R.r(15, 50), skin: skins[si], table: tables[ti], crease: R.r(0.12, 0.25), crease2: R.r(0, 0.2),
        shadow: R.r(0.1, 0.35), dblur: R.r(1.6, 3.2), dwave: R.r(0.6, 1.6), lmBias, seed: 5000 + i * 13}, opt));
    }
    return out;
  }
  const camera = R => ({x: R.r(-25, 25), y: 85 + R.r(-25, 25), h: R.r(320, 430), tilt: R.r(0, 7), dir: R.r(0, 360), roll: R.r(-12, 12)});
  return {build, render, cases, camera, rng};
})();
