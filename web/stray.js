// The web page's own flow (index.html): read a Stray Scanner zip (rgb.mp4, depth/ and confidence/ PNGs, camera files),
// track the hand with MediaPipe in each frame, then measure with web/measure.js, which must load first.
const MP_FILES = {'hands.binarypb': 'mp_hands_graph.wasm', 'hand_landmark_full.tflite': 'mp_hand_landmark_full.wasm', 'hands_solution_packed_assets.data': 'mp_hands_assets.wasm'};

// ------------------------------------------------------------------ zip (central directory, entries read on demand)
async function openZip(file) {
  const tailLen = Math.min(file.size, 70000);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let e = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('ไม่ใช่ไฟล์ zip');
  let cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
  if (cdOff === 0xffffffff || cdSize === 0xffffffff) {           // zip64
    const loc = e - 20;
    if (loc >= 0 && tail.getUint32(loc, true) === 0x07064b50) {
      const recOff = Number(tail.getBigUint64(loc + 8, true));
      const rec = new DataView(await file.slice(recOff, recOff + 56).arrayBuffer());
      cdSize = Number(rec.getBigUint64(40, true)); cdOff = Number(rec.getBigUint64(48, true));
    }
  }
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const entries = new Map();
  for (let p = 0; p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50;) {
    const method = cd.getUint16(p + 10, true);
    let csize = cd.getUint32(p + 20, true), usize = cd.getUint32(p + 24, true), off = cd.getUint32(p + 42, true);
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    const name = dec.decode(new Uint8Array(cd.buffer, p + 46, nl));
    let x = p + 46 + nl;
    const xe = x + xl;
    while (x + 4 <= xe) {                                           // zip64 extra field
      const id = cd.getUint16(x, true), sz = cd.getUint16(x + 2, true);
      if (id === 1) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (csize === 0xffffffff) { csize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (off === 0xffffffff) { off = Number(cd.getBigUint64(q, true)); }
      }
      x += 4 + sz;
    }
    if (!name.startsWith('__MACOSX/')) entries.set(name, {method, csize, usize, off});
    p = xe + cl;
  }
  async function blob(name, type) {
    const en = entries.get(name);
    if (!en) return null;
    const lh = new DataView(await file.slice(en.off, en.off + 30).arrayBuffer());
    const start = en.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const raw = file.slice(start, start + en.csize);
    if (en.method === 0) return new Blob([raw], {type: type || ''});
    if (en.method !== 8) throw new Error('zip ใช้การบีบอัดแบบที่ไม่รองรับ');
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw')), {headers: {'Content-Type': type || ''}}).blob();
  }
  return {entries, blob, bytes: async n => new Uint8Array(await (await blob(n)).arrayBuffer()), text: async n => (await blob(n)).text()};
}

// ------------------------------------------------------------------ PNG (8/16-bit grayscale)
async function decodePNG(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 8, w = 0, h = 0, bd = 8, ct = 0;
  const parts = [];
  while (p < u8.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); bd = u8[p + 16]; ct = u8[p + 17]; }
    else if (type === 'IDAT') parts.push(u8.subarray(p + 8, p + 8 + len));
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (ct !== 0) throw new Error('PNG ไม่ใช่ภาพขาวดำ');
  const z = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const bpp = bd === 16 ? 2 : 1, stride = w * bpp;
  const out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = z[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, prev = row - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[row + i - bpp] : 0, b = y ? out[prev + i] : 0, c = (y && i >= bpp) ? out[prev + i - bpp] : 0;
      let v = z[src + i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      out[row + i] = v & 255;
    }
  }
  const data = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = bd === 16 ? (out[2 * i] << 8) | out[2 * i + 1] : out[i];
  return {w, h, data};
}

// ------------------------------------------------------------------ dataset
async function loadDataset(file) {
  const zip = await openZip(file);
  const rgbName = [...zip.entries.keys()].find(n => n.endsWith('rgb.mp4'));
  if (!rgbName) throw new Error('ใน zip ไม่มี rgb.mp4 — ต้องเป็นชุดข้อมูลจาก Stray Scanner');
  const root = rgbName.slice(0, -'rgb.mp4'.length);
  const depthNames = [...zip.entries.keys()].filter(n => n.startsWith(root + 'depth/') && n.endsWith('.png')).sort();
  if (!depthNames.length) throw new Error('ใน zip ไม่มีโฟลเดอร์ depth');
  const intr = {}, look = {};
  let fallbackK = null;
  if (zip.entries.has(root + 'odometry.csv')) {
    const rows = (await zip.text(root + 'odometry.csv')).trim().split(/\r?\n/).map(r => r.split(',').map(s => s.trim()));
    const hd = rows[0].map(s => s.toLowerCase()), ix = k => hd.indexOf(k);
    if (ix('fx') >= 0) rows.slice(1).forEach((r, n) => { const fr = ix('frame') >= 0 ? parseInt(r[ix('frame')], 10) : n; intr[fr] = ['fx', 'fy', 'cx', 'cy'].map(k => parseFloat(r[ix(k)])); });
    if (ix('qw') >= 0) rows.slice(1).forEach((r, n) => {            // camera viewing direction in the world, used to pick frames from many angles
      const fr = ix('frame') >= 0 ? parseInt(r[ix('frame')], 10) : n, [x, y, z, w] = ['qx', 'qy', 'qz', 'qw'].map(k => parseFloat(r[ix(k)]));
      if ([x, y, z, w].every(isFinite)) look[fr] = [-(2 * (x * z + y * w)), -(2 * (y * z - x * w)), -(1 - 2 * (x * x + y * y))];
    });
  }
  if (zip.entries.has(root + 'camera_matrix.csv')) {
    const m = (await zip.text(root + 'camera_matrix.csv')).trim().split(/\r?\n/).map(r => r.split(',').map(Number));
    fallbackK = [m[0][0], m[1][1], m[0][2], m[1][2]];
  }
  if (!Object.keys(intr).length && !fallbackK) throw new Error('ไม่พบค่ากล้อง (odometry.csv / camera_matrix.csv)');
  let debugLm = null;
  if (zip.entries.has(root + 'landmarks.json')) debugLm = JSON.parse(await zip.text(root + 'landmarks.json'));
  const frames = depthNames.map(n => parseInt(n.slice(n.lastIndexOf('/') + 1), 10));
  return {zip, root, rgbName, frames, intr, look, fallbackK, debugLm};
}

function makeVideo(blob) {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onloadeddata = () => res(v);
    v.onerror = () => rej(new Error('เปิดวิดีโอ rgb.mp4 ไม่ได้ในเบราว์เซอร์นี้ (ต้องรองรับ HEVC เช่น Safari บน iPhone)'));
    v.src = URL.createObjectURL(blob);
    v.load();
  });
}
function seek(v, t) {
  return new Promise(res => {
    let done = false;
    const fin = () => { if (!done) { done = true; res(); } };
    v.addEventListener('seeked', fin, {once: true});
    setTimeout(fin, 3000);
    v.currentTime = Math.min(Math.max(t, 0), Math.max(0, v.duration - 0.001));
  });
}

// ------------------------------------------------------------------ hand tracking
let hands = null, pending = null;
async function initHands() {
  if (hands) return;
  if (typeof Hands === 'undefined') throw new Error('โหลดตัวติดตามมือไม่ได้');
  hands = new Hands({locateFile: f => 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/' + f});
  hands.setOptions({maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false});
  hands.onResults(r => { if (pending) { const p = pending; pending = null; p(r); } });
  await hands.initialize();
}
async function detect(canvas) {
  const r = await new Promise(res => { pending = res; hands.send({image: canvas}); });
  if (!r.multiHandLandmarks || !r.multiHandLandmarks.length) return null;
  const score = r.multiHandedness && r.multiHandedness[0] ? r.multiHandedness[0].score : 1;
  return {lm: r.multiHandLandmarks[0].map(p => [p.x * canvas.width, p.y * canvas.height]), score};
}

// ------------------------------------------------------------------ main flow
let lastText = '';
async function run(file) {
  $('out').style.display = 'none';
  say('กำลังอ่านไฟล์…', 0.02);
  if (typeof DecompressionStream === 'undefined') throw new Error('เบราว์เซอร์นี้แตก zip ไม่ได้ ให้อัปเดต iOS หรือใช้ Safari/Chrome รุ่นใหม่');
  const up = (document.querySelector('input[name=pose]:checked') || {}).value !== 'down';
  const ds = await loadDataset(file);
  say('กำลังเปิดวิดีโอ…', 0.05);
  const video = await makeVideo(await ds.zip.blob(ds.rgbName, 'video/mp4'));
  const N = ds.frames.length, dur = video.duration, rot = video.videoHeight > video.videoWidth;
  const W = rot ? video.videoHeight : video.videoWidth, H = rot ? video.videoWidth : video.videoHeight;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', {willReadFrequently: true});
  let rotDir = 1;
  const grab = async k => {
    await seek(video, (k + 0.5) * dur / N);
    if (!rot) g.drawImage(video, 0, 0, W, H);
    else { g.save(); g.translate(W / 2, H / 2); g.rotate(rotDir * Math.PI / 2); g.drawImage(video, -H / 2, -W / 2, H, W); g.restore(); }
  };
  if (!ds.debugLm) { say('กำลังโหลดตัวติดตามมือ (ครั้งแรกราว 20 MB)…', 0.08); await initHands(); }
  const depthOf = async k => decodePNG(await ds.zip.bytes(ds.root + 'depth/' + String(k).padStart(6, '0') + '.png'));
  const confOf = async k => { const n = ds.root + 'confidence/' + String(k).padStart(6, '0') + '.png'; return ds.zip.entries.has(n) ? decodePNG(await ds.zip.bytes(n)) : null; };

  // pass 1: track the hand in up to 72 frames, keep the sharpest with straight fingers
  const step = Math.max(1, Math.floor(N / 72)), cands = [], rejects = {};
  const bump = r => { rejects[r] = (rejects[r] || 0) + 1; };
  let checked = 0, rotChecked = !rot;
  for (let n = 0; n < N; n += step) {
    const k = ds.frames[n];
    await grab(n);
    let det = ds.debugLm ? (ds.debugLm[k] ? {lm: ds.debugLm[k], score: 1} : null) : await detect(canvas);
    checked++;
    say(`ติดตามมือ เฟรม ${checked}/${Math.ceil(N / step)}`, 0.1 + 0.5 * n / N);
    if (det && !rotChecked) {                                 // portrait video: pick the rotation whose hand sits on raised LiDAR pixels
      const dpt = await depthOf(k), tryRot = async dir => { rotDir = dir; await grab(n); const d = await detect(canvas); if (!d) return [-1, null]; const pts = d.lm.map(p => dpt.data[Math.min(dpt.h - 1, (p[1] / H * dpt.h) | 0) * dpt.w + Math.min(dpt.w - 1, (p[0] / W * dpt.w) | 0)]); return [-median(pts), d]; };
      const a = await tryRot(1), b = await tryRot(-1);
      rotDir = a[0] >= b[0] ? 1 : -1; det = a[0] >= b[0] ? a[1] : b[1]; rotChecked = true;
    }
    if (!det) { bump('ไม่เจอมือ'); continue; }
    const lm = det.lm, mg = 0.02 * W;
    if (lm.some(p => p[0] < mg || p[0] > W - mg || p[1] < mg || p[1] > H - mg)) { bump('มือออกนอกภาพ'); continue; }
    const bend = bendDeg(lm);
    if (bend > 30) { bump('นิ้วงอ'); continue; }
    let x0 = Math.max(0, Math.min(...lm.map(p => p[0])) | 0), y0 = Math.max(0, Math.min(...lm.map(p => p[1])) | 0);
    const ww = Math.max(4, (Math.max(...lm.map(p => p[0])) | 0) - x0), hh = Math.max(4, (Math.max(...lm.map(p => p[1])) | 0) - y0);
    const d = g.getImageData(x0, y0, ww, hh).data;
    let sum = 0, sum2 = 0, cnt = 0;
    for (let y = 2; y < hh - 2; y += 2) for (let x = 2; x < ww - 2; x += 2) { const o = (y * ww + x) * 4, L = v => d[v] + d[v + 1] + d[v + 2]; const lap = 4 * L(o) - L(o - 8) - L(o + 8) - L(o - ww * 8) - L(o + ww * 8); sum += lap; sum2 += lap * lap; cnt++; }
    const sharp = cnt ? sum2 / cnt - (sum / cnt) ** 2 : 0;
    cands.push({q: sharp * det.score / (1 + bend / 10), n, k, lm, score: det.score});
  }
  cands.sort((a, b) => b.q - a.q);
  // spread the measured frames over the viewing angles: at most 3 per angle bin, sharpest first
  const lk = cands.map(c => ds.look[c.k]).filter(Boolean);
  let chosen = cands.slice(0, 12);
  if (lk.length >= cands.length * 0.8) {
    const mean = [0, 1, 2].map(i => lk.reduce((t, v) => t + v[i], 0)), ml = norm(mean), mu = mean.map(x => x / ml);
    const ref = Math.abs(mu[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = cross(mu, ref), e1l = norm(e1), ex = e1.map(x => x / e1l), ey = cross(mu, ex);
    const used = {}; chosen = [];
    for (const c of cands) {
      const v = ds.look[c.k]; if (!v) continue;
      const t = Math.acos(Math.max(-1, Math.min(1, dot(v, mu) / norm(v)))) * 180 / Math.PI, az = Math.atan2(dot(v, ey), dot(v, ex));
      const key = t < 4 ? 'c' : Math.min(6, Math.round(t / 6)) + ':' + Math.round((az + Math.PI) / (Math.PI / 4)) % 8;
      if ((used[key] || 0) >= 3) continue;
      used[key] = (used[key] || 0) + 1; chosen.push(c);
      if (chosen.length >= 24) break;
    }
    for (const c of cands) { if (chosen.length >= 24) break; if (!chosen.includes(c)) chosen.push(c); }   // little camera motion: fill with the sharpest
  }
  if (!chosen.length) throw new Error('ไม่เจอมือที่ใช้ได้ (' + Object.entries(rejects).map(([a, b]) => a + ' ' + b).join(', ') + ')');

  // pass 2: measure
  const results = [];
  for (let c = 0; c < chosen.length; c++) {
    const ch = chosen[c];
    say(`วัดเฟรมที่ดีที่สุด ${c + 1}/${chosen.length}`, 0.62 + 0.35 * c / chosen.length);
    await grab(ch.n);
    const depth = await depthOf(ch.k), conf = await confOf(ch.k);
    const K = scaledK(ds.intr[ch.k] || ds.fallbackK || Object.values(ds.intr)[0], W);
    const img = g.getImageData(0, 0, W, H).data;
    const r = measureFrame(img, W, H, depth, conf, K, ch.lm, up);
    if (r.reject) { bump(r.reject); continue; }
    r.lm = ch.lm; r.k = ch.k; r.n = ch.n; r.depthW = depth.w; r.depthH = depth.h;
    if (!results.length) { const keepCv = document.createElement('canvas'); keepCv.width = W; keepCv.height = H; keepCv.getContext('2d').drawImage(canvas, 0, 0); r.canvas = keepCv; }
    results.push(r);
    await new Promise(res => setTimeout(res, 0));
  }
  if (!results.length) throw new Error('วัดไม่ได้ (' + Object.entries(rejects).map(([a, b]) => a + ' ' + b).join(', ') + ')');
  const sum = summarize(results, up), shape = fingerShape(results, sum);
  middleSpots(sum, shape);
  renderTable(sum);
  renderShape(shape);
  drawBest(results[0], W, H);
  if (up) await HandScan.add(shape, sum, results, async r => { await grab(r.n); return g.getImageData(0, 0, W, H); });      // for the 3D hand only
  const dist = median(results.map(r => r.dist));
  $('meta').textContent = `เวอร์ชัน ${VERSION} · ใช้ ${results.length} เฟรม จากที่ติดตาม ${checked} เฟรม · ระยะกล้องถึงโต๊ะ ~${dist.toFixed(0)} มม. · ภาพ ${W}×${H}` + (Object.keys(rejects).length ? ' · ตัดทิ้ง: ' + Object.entries(rejects).map(([a, b]) => a + ' ' + b).join(', ') : '') +
    (up ? (sum._crease.used ? ` · ความยาวมือวัดจากรอยพับข้อมือ (เจอใน ${sum._crease.found}/${sum._crease.of} เฟรม${sum._crease.averaged ? ' ไม่ชัดพอ จึงหาจากภาพเฉลี่ยของทุกเฟรม' : ''})${sum.hand_length ? ` ตามผิวมือแบบสายวัด ถ้าวัดแนวราบแบบไม้บรรทัดจะได้ ${sum._hl_flat.toFixed(1)} มม.` : ''}` : ` · หารอยพับข้อมือไม่เจอพอ (${sum._crease.found}/${sum._crease.of} เฟรม) จึงไม่แสดงความยาวมือ`) : '');
  lastText = METRICS.map(([k, label]) => `${k}\t${label}\t${sum[k] ? sum[k].median.toFixed(1) : ''}`).join('\n') + `\nversion\t${VERSION}`;
  window.__result = {version: VERSION, source: 'scan', summary: sum, shape, frames: results.length, checked, dist, rejects, up,
    per: results.map(r => ({k: r.k, d: +r.dist.toFixed(1), tilt: +r.tilt.toFixed(1), L: r.m.hand_length && +r.m.hand_length.toFixed(1), M: r.m.middle_length && +r.m.middle_length.toFixed(1), hp: r.m.palm_thickness && +r.m.palm_thickness.toFixed(1), w: r.m.middle_width && +r.m.middle_width.toFixed(2)}))};
  offer3d(window.__result);
  $('out').style.display = 'block';
  say('เสร็จแล้ว ใส่ค่าที่วัดเองในตารางเพื่อดูความคลาด', 1);
  URL.revokeObjectURL(video.src);
}

// Hands the values to hand3d.html through this tab's own storage, and shows the way there. No values: hides it again.
function offer3d(r) {
  try { if (r) sessionStorage.setItem('hand', JSON.stringify({version: r.version, source: r.source, summary: r.summary, shape: r.shape})); else sessionStorage.removeItem('hand'); }
  catch (e) { r = null; }                                    // storage switched off in this browser
  $('to3d').hidden = !r;
}

$('file').addEventListener('change', e => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  $('fname').textContent = f.name;
  run(f).catch(err => { say('ผิดพลาด: ' + (err && err.message ? err.message : err), 0); window.__error = String(err && err.stack || err); });
});
$('pickBtn').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } });
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(lastText); $('copied').textContent = 'คัดลอกแล้ว'; }
  catch (e) { $('copied').textContent = 'คัดลอกไม่ได้ในหน้านี้'; }
});
