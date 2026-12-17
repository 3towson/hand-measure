// The printed measuring mat (mat/hm-mat-a4.json, made by tools/make_mat.py): find its ArUco markers in a frame and
// work out from the image alone where the table is and where the camera is, which is what LiDAR gives today.
// Needs js-aruco2 (web/vendor/js-aruco2: globals CV and AR) and the small maths of web/measure.js.
// Units are mm. Camera coordinates as in measure.js (x right, y down, z forward from the camera); mat coordinates as
// in the JSON (x right, y down the page toward the wrist, z into the table).
let matDetector = null;
function solveLin(A, b) {                                      // A x = b by Gaussian elimination, partial pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}
// R (3 rows) and t take a mat point [X, Y] (on the paper, z = 0) to camera coordinates: R [X, Y, 0] + t
const matToCam = (R, t, P) => [0, 1, 2].map(i => R[i][0] * P[0] + R[i][1] * P[1] + t[i]);
const camToPx = (c, K) => [K[0] * c[0] / c[2] + K[2], K[1] * c[1] / c[2] + K[3]];
function turn(R, w) {                                          // rotate R by the small rotation vector w (Rodrigues)
  const th = norm(w); if (th < 1e-15) return R;
  const k = w.map(x => x / th), c = Math.cos(th), s = Math.sin(th), S = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]];
  const Q = [0, 1, 2].map(i => [0, 1, 2].map(j => (i === j ? c : 0) + (1 - c) * k[i] * k[j] + s * S[i][j]));
  return Q.map(q => [0, 1, 2].map(j => q[0] * R[0][j] + q[1] * R[1][j] + q[2] * R[2][j]));
}

// Camera pose from mat points obj ([X, Y] mm) seen at image points px: a homography first, then least squares on
// the pixel error. Returns {R, t} or null.
function poseFromMat(obj, px, K) {
  const n = obj.length, mx = obj.reduce((s, p) => s + p[0], 0) / n, my = obj.reduce((s, p) => s + p[1], 0) / n;
  const sc = Math.SQRT2 / (obj.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / n);
  const A = [...Array(8)].map(() => new Array(8).fill(0)), b = new Array(8).fill(0);
  for (let i = 0; i < n; i++) {
    const X = (obj[i][0] - mx) * sc, Y = (obj[i][1] - my) * sc, x = (px[i][0] - K[2]) / K[0], y = (px[i][1] - K[3]) / K[1];
    for (const [row, rhs] of [[[X, Y, 1, 0, 0, 0, -x * X, -x * Y], x], [[0, 0, 0, X, Y, 1, -y * X, -y * Y], y]])
      for (let a = 0; a < 8; a++) { b[a] += row[a] * rhs; for (let c = 0; c < 8; c++) A[a][c] += row[a] * row[c]; }
  }
  const h = solveLin(A, b);
  if (!h) return null;
  // undo the centring and scaling of the mat points: Hn = H' T, T = [[sc, 0, -sc mx], [0, sc, -sc my], [0, 0, 1]]
  const Hp = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  const col = j => Hp.map(r => j < 2 ? r[j] * sc : r[2] - sc * (r[0] * mx + r[1] * my));
  // Hn ~ [r1 r2 t]: scale so r1, r2 are unit length, with the mat in front of the camera
  let s = 2 / (norm(col(0)) + norm(col(1)));
  if (col(2)[2] * s < 0) s = -s;
  let C = [col(0).map(v => v * s), col(1).map(v => v * s)], t = col(2).map(v => v * s);
  C.push(cross(C[0], C[1]));
  for (let it = 0; it < 10; it++) {                            // nearest rotation: average with the inverse transpose
    const det = dot(C[0], cross(C[1], C[2])), inv = [cross(C[1], C[2]), cross(C[2], C[0]), cross(C[0], C[1])];
    C = C.map((c, k) => c.map((x, i) => (x + inv[k][i] / det) / 2));
  }
  let R = [0, 1, 2].map(i => [C[0][i], C[1][i], C[2][i]]);
  const resid = (R, t) => { const e = []; for (let i = 0; i < n; i++) { const q = camToPx(matToCam(R, t, obj[i]), K); e.push(q[0] - px[i][0], q[1] - px[i][1]); } return e; };
  for (let it = 0; it < 15; it++) {                            // Gauss-Newton: small rotation, then translation
    const e0 = resid(R, t), J = [];
    for (let p = 0; p < 6; p++) {
      const st = p < 3 ? 1e-6 : 1e-3, w = [0, 0, 0], dt = [0, 0, 0];
      if (p < 3) w[p] = st; else dt[p - 3] = st;
      const e1 = resid(turn(R, w), t.map((v, i) => v + dt[i]));
      J.push(e1.map((v, i) => (v - e0[i]) / st));
    }
    const N = J.map(a => J.map(c => a.reduce((s, v, i) => s + v * c[i], 0))), g = J.map(a => -a.reduce((s, v, i) => s + v * e0[i], 0));
    const d = solveLin(N, g);
    if (!d) break;
    R = turn(R, d.slice(0, 3)); t = t.map((v, i) => v + d[3 + i]);
    if (norm(d.slice(3)) < 1e-4) break;
  }
  return {R, t};
}

// Find the mat in an RGBA image. Returns null when fewer than 4 markers are read; otherwise
// {R, t, ids, rms (px), plane: {n, d} as in measure.js (height = n·p + d, d = camera height), cam: camera on the mat}.
function matPose(img, W, H, K, mat) {
  if (!matDetector) matDetector = new AR.Detector({dictionaryName: mat.dictionary, maxHammingDistance: 5});
  const seen = matDetector.detect({width: W, height: H, data: img}), byId = {}, count = {};
  for (const mk of mat.markers) byId[mk.id] = mk.corners;
  for (const m of seen) count[m.id] = (count[m.id] || 0) + 1;
  let use = seen.filter(m => byId[m.id] && count[m.id] === 1), pose = null, err = [];
  for (let pass = 0; ; pass++) {
    if (use.length < 4) return null;
    const obj = [], px = [];
    for (const m of use) for (let c = 0; c < 4; c++) { obj.push(byId[m.id][c]); px.push([m.corners[c].x, m.corners[c].y]); }
    pose = poseFromMat(obj, px, K);
    if (!pose) return null;
    err = use.map(m => Math.sqrt(byId[m.id].reduce((s, P, c) => { const q = camToPx(matToCam(pose.R, pose.t, P), K); return s + (q[0] - m.corners[c].x) ** 2 + (q[1] - m.corners[c].y) ** 2; }, 0) / 4));
    if (pass === 1) break;
    // a misread marker or one cut by the hand's edge sits far off the others: drop it and fit once more
    const lim = Math.max(2, 3 * median(err)), keep = use.filter((m, k) => err[k] <= lim);
    if (keep.length === use.length) break;
    use = keep;
  }
  const {R, t} = pose, r3 = [R[0][2], R[1][2], R[2][2]];
  return {R, t, ids: use.map(m => m.id), rms: Math.sqrt(err.reduce((s, e) => s + e * e, 0) / err.length),
    plane: {n: r3.map(x => -x), d: dot(r3, t)}, cam: [0, 1, 2].map(j => -(R[0][j] * t[0] + R[1][j] * t[1] + R[2][j] * t[2]))};
}
