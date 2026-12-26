// ------------------------------------------------------------------ main flow (data captured by the iPhone app)
let lastText = '';
const native = m => { try { window.webkit.messageHandlers.hm.postMessage(m); } catch (e) {} };
// tools/test_engine.py --mat (page address with ?mat): find the printed mat in every frame and compare it with LiDAR's
// table plane and with the app's camera pose (where the mat centre lands in the world, which stays put if both are
// right). Only for checking: the measurement does not use the mat yet. Results in window.__mat.
async function checkMat(man, grab, bin, g) {
  const W = man.image.w, H = man.image.h, dw = man.depth.w, dh = man.depth.h, rows = [];
  for (let n = 0; n < man.frames.length; n++) {
    const fr = man.frames[n], K = fr.K, row = {k: n};
    say(`หาแผ่นวัด ${n + 1}/${man.frames.length}`, 0.05 * n / man.frames.length);
    await grab(fr);
    const mp = matPose(g.getImageData(0, 0, W, H).data, W, H, K, MAT);
    rows.push(row);
    if (!mp) continue;
    const ctr = matToCam(mp.R, mp.t, [MAT.paper.w / 2, MAT.paper.h / 2]);
    Object.assign(row, {ids: mp.ids.length, rms: mp.rms, h: mp.plane.d, cam: mp.cam});
    const dm = new Float32Array(await bin(fr.depth)), cf = fr.conf ? new Uint8Array(await bin(fr.conf)) : null, pts = [];
    for (let i = 0; i < dh; i += 2) for (let j = 0; j < dw; j += 2) {
      const Z = dm[i * dw + j] * 1000;
      if (!(Z > 100 && Z < 1500) || (cf && cf[i * dw + j] < 2)) continue;
      const u = (j + 0.5) * W / dw - 0.5, v = (i + 0.5) * H / dh - 0.5;
      pts.push([(u - K[2]) / K[0] * Z, (v - K[3]) / K[1] * Z, Z]);
    }
    const pl = fitPlane(pts);                                  // LiDAR: the main plane of the whole depth map
    if (pl) Object.assign(row, {hl: pl.d, ang: Math.acos(Math.min(1, dot(pl.n, mp.plane.n))) * 180 / Math.PI, dz: dot(pl.n, ctr) + pl.d});
    if (fr.pose) {                                             // ARKit camera: x right, y up, z back, metres
      const p = fr.pose, a = [ctr[0], -ctr[1], -ctr[2]].map(v => v / 1000);
      row.world = [0, 1, 2].map(i => (p[i] * a[0] + p[4 + i] * a[1] + p[8 + i] * a[2] + p[12 + i]) * 1000);
    }
  }
  window.__mat = rows;
}
async function scanFromFolder(base) {
  base = base || './scan/';
  $('out').style.display = 'none';
  say('กำลังอ่านข้อมูลสแกน…', 0.02);
  const man = await (await fetch(base + 'manifest.json')).json();
  return scanFromFrames(man, async name => (await fetch(base + name)).blob());
}
// A scan's frames without depth (a webcam, or an iPhone without LiDAR) are measured against a card pressed on the palm
// (web/card.js): the card gives the plane and the scale. With man.focal 'guess' (a webcam: K from an assumed field of
// view) the focal length is taken from the cards when enough of them are seen at an angle.
async function scanFromFrames(man, file) {
  $('out').style.display = 'none';
  if (man.kind === 'side') return sideFromFrames(man, file);          // finger thickness from the side (web/side.js)
  const up = man.palmUp !== false, W = man.image.w, H = man.image.h, dw = man.depth ? man.depth.w : 0, dh = man.depth ? man.depth.h : 0;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', {willReadFrequently: true});
  const grab = async fr => { const bmp = await createImageBitmap(await file(fr.jpg)); g.drawImage(bmp, 0, 0, W, H); if (bmp.close) bmp.close(); };
  const bin = async name => (await file(name)).arrayBuffer();
  const N = man.frames.length, cands = [], rejects = {};
  const bump = r => { rejects[r] = (rejects[r] || 0) + 1; };
  if (!N) throw new Error('ไม่มีเฟรมในการสแกน');
  if (new URLSearchParams(location.search).has('mat')) await checkMat(man, grab, bin, g);
  // pass 1: sharpness of every captured frame
  for (let n = 0; n < N; n++) {
    const fr = man.frames[n], lm = fr.lm;
    say(`ตรวจเฟรม ${n + 1}/${N}`, 0.05 + 0.4 * n / N);
    await grab(fr);
    const mg = 0.01 * W;
    if (lm.some(p => p[0] < mg || p[0] > W - mg || p[1] < mg || p[1] > H - mg)) { bump('มือออกนอกภาพ'); continue; }
    const bend = bendDeg(lm);
    if (bend > 30) { bump('นิ้วงอ'); continue; }
    let x0 = Math.max(0, Math.min(...lm.map(p => p[0])) | 0), y0 = Math.max(0, Math.min(...lm.map(p => p[1])) | 0);
    const ww = Math.max(4, Math.min(W, Math.max(...lm.map(p => p[0])) | 0) - x0), hh = Math.max(4, Math.min(H, Math.max(...lm.map(p => p[1])) | 0) - y0);
    const d = g.getImageData(x0, y0, ww, hh).data;
    let sum = 0, sum2 = 0, cnt = 0;
    for (let y = 2; y < hh - 2; y += 2) for (let x = 2; x < ww - 2; x += 2) { const o = (y * ww + x) * 4, L = v => d[v] + d[v + 1] + d[v + 2]; const lap = 4 * L(o) - L(o - 8) - L(o + 8) - L(o - ww * 8) - L(o + ww * 8); sum += lap; sum2 += lap * lap; cnt++; }
    const sharp = cnt ? sum2 / cnt - (sum / cnt) ** 2 : 0;
    cands.push({q: sharp / (1 + bend / 10), n, fr, lm, look: fr.look});
  }
  cands.sort((a, b) => b.q - a.q);
  // a scan of several rounds (placements) has only straight frames, 12 a round: measure them all
  const roundOf = n => man.frames[n].round || 1, multi = man.frames.some(f => (f.round || 1) > 1);
  // otherwise spread the measured frames over the viewing angles: at most 3 per angle bin, sharpest first
  let chosen = multi ? cands.slice() : cands.slice(0, 24);
  const lk = cands.map(c => c.look).filter(Boolean);
  if (!multi && lk.length >= cands.length * 0.8 && lk.length) {
    const mean = [0, 1, 2].map(i => lk.reduce((t, v) => t + v[i], 0)), ml = norm(mean), mu = mean.map(x => x / ml);
    const ref = Math.abs(mu[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = cross(mu, ref), e1l = norm(e1), ex = e1.map(x => x / e1l), ey = cross(mu, ex);
    const used = {}; chosen = [];
    for (const c of cands) {
      const v = c.look; if (!v) continue;
      const t = Math.acos(Math.max(-1, Math.min(1, dot(v, mu) / norm(v)))) * 180 / Math.PI, az = Math.atan2(dot(v, ey), dot(v, ex));
      const key = t < 4 ? 'c' : Math.min(6, Math.round(t / 6)) + ':' + Math.round((az + Math.PI) / (Math.PI / 4)) % 8;
      if ((used[key] || 0) >= 3) continue;
      used[key] = (used[key] || 0) + 1; chosen.push(c);
      if (chosen.length >= 24) break;
    }
    for (const c of cands) { if (chosen.length >= 24) break; if (!chosen.includes(c)) chosen.push(c); }
  }
  if (!chosen.length) throw new Error('ไม่มีเฟรมที่ใช้ได้ (' + Object.entries(rejects).map(([a, b]) => a + ' ' + b).join(', ') + ')');
  // frames without depth: find the card first, then the focal length from the cards if it was only guessed
  let focal = null, cardsSeen = 0;
  if (chosen.some(ch => !ch.fr.depth)) {
    for (let c = 0; c < chosen.length; c++) {
      const ch = chosen[c];
      if (ch.fr.depth) continue;
      say(`หาบัตร ${c + 1}/${chosen.length}`, 0.45 + 0.05 * c / chosen.length);
      await grab(ch.fr);
      ch.card = findCard(g.getImageData(0, 0, W, H).data, W, H, ch.lm);
      if (ch.card) cardsSeen++;
    }
    const withCard = chosen.filter(ch => ch.card);
    if (man.focal === 'guess' && withCard.length) focal = focalFromCards(withCard.map(ch => ch.card.corners), withCard[0].fr.K[2], withCard[0].fr.K[3]);
  }
  // pass 2: measure
  const results = [];
  for (let c = 0; c < chosen.length; c++) {
    const ch = chosen[c], fr = ch.fr;
    say(`วัดเฟรม ${c + 1}/${chosen.length}`, 0.5 + 0.47 * c / chosen.length);
    let r;
    if (fr.depth) {
      await grab(fr);
      const dm = new Float32Array(await bin(fr.depth)), data = new Float32Array(dm.length);
      for (let i = 0; i < dm.length; i++) data[i] = dm[i] * 1000;                 // metres -> mm
      const depth = {w: dw, h: dh, data};
      const conf = fr.conf ? {w: dw, h: dh, data: new Uint8Array(await bin(fr.conf))} : null;
      const img = g.getImageData(0, 0, W, H).data;
      r = measureFrame(img, W, H, depth, conf, fr.K, ch.lm, up);
    } else {
      if (!ch.card) { bump('ไม่เจอบัตร'); continue; }
      const K = focal ? [focal.f, focal.f, fr.K[2], fr.K[3]] : fr.K, cp = cardPose(ch.card.corners, K);
      const cc = ch.card.corners, ax = unit2(v2(ch.lm[0], ch.lm[9])), mmpx = CARD.w / ((len2(v2(cc[0], cc[1])) + len2(v2(cc[2], cc[3]))) / 2);
      if (!cp || cp.rms * mmpx > CARD_RMS_MM) { bump('บัตรผิดรูป'); continue; }
      if (cardAxisDeg(cc, ch.lm) > CARD_UPRIGHT_DEG) { bump('บัตรไม่ตั้งตรง'); continue; }   // lying across, it hides the hand's edges
      // the crease search runs 12 mm past the tracker's wrist point toward the fingers: the card must stay beyond it
      if (Math.min(...cc.map(p => dot([...v2(ch.lm[0], p), 0], [...ax, 0]))) * mmpx < 14) { bump('บัตรใกล้ข้อมือเกินไป'); continue; }
      await grab(fr);
      r = measureFrame(g.getImageData(0, 0, W, H).data, W, H, null, null, K, ch.lm, up, {plane: cp.plane, exclude: cc});
      if (!r.reject) r.card = {corners: cc, d: cp.d, tilt: cp.tilt, rms: cp.rms};
    }
    if (r.reject) { bump(r.reject); continue; }
    r.lm = ch.lm; r.k = ch.n; r.depthW = dw; r.depthH = dh;
    if (!results.length) { const keepCv = document.createElement('canvas'); keepCv.width = W; keepCv.height = H; keepCv.getContext('2d').drawImage(canvas, 0, 0); r.canvas = keepCv; }
    results.push(r);
    await new Promise(res => setTimeout(res, 0));
  }
  if (!results.length) throw new Error('วัดไม่ได้ (' + Object.entries(rejects).map(([a, b]) => a + ' ' + b).join(', ') + ')');
  // several rounds: each placement summarized on its own, then averaged (combineRounds). A round cut short by "เสร็จ"
  // (fewer than 6 measured frames) is left out when a fuller one exists.
  const inRound = n => results.filter(r => roundOf(r.k) === n).length;
  let roundNos = [...new Set(results.map(r => roundOf(r.k)))].sort((a, b) => a - b);
  if (roundNos.some(n => inRound(n) >= 6)) roundNos = roundNos.filter(n => inRound(n) >= 6);
  const perRound = roundNos.length > 1 ? roundNos.map(n => ({round: n, sum: summarize(results.filter(r => roundOf(r.k) === n), up)})) : null;
  const usedFrames = results.filter(r => roundNos.includes(roundOf(r.k)));
  const sum = perRound ? combineRounds(perRound.map(p => p.sum)) : summarize(usedFrames, up), shape = fingerShape(usedFrames, sum);
  // the same person's side recording, kept by the app: measured finger thickness instead of the estimate
  const side = window.webkit && window.webkit.messageHandlers ? await fetch('thickness.json').then(r => r.json()).catch(() => null) : null;
  middleSpots(sum, shape);
  applySide(sum, side, shape);
  renderTable(sum);
  renderShape(shape);
  drawBest(results[0], W, H);
  if (up && !results.some(r => r.card)) await HandScan.add(shape, sum, usedFrames, async r => { await grab(man.frames[r.k]); return g.getImageData(0, 0, W, H); });      // for the 3D hand only
  const dist = median(results.map(r => r.dist)), mm = s => s ? s.median.toFixed(1) : '—', byCard = results.some(r => r.card);
  // say how many rounds each value's mean took: combineRounds leaves out a round too far from the others, and a round
  // may have no value at all (Hermes review 2026-12-19: the note said "from 3 rounds" when the mean used 2)
  const took = k => { const s = sum[k]; if (!s || s.used === perRound.length) return ''; const left = (s.dropped || []).map(i => perRound[i].round);
    return ` (เฉลี่ยแค่ ${s.used} รอบ` + (left.length ? `: ไม่นับรอบ ${left.join(', ')} ที่ห่างจากรอบอื่นมากเกินไป` : '') + ')'; };
  const allIn = perRound && ['hand_length', 'hand_width'].every(k => !sum[k] || sum[k].used === perRound.length);
  $('meta').textContent = `เวอร์ชัน ${VERSION} · ใช้ ${results.length} เฟรม จาก ${N} เฟรมที่เก็บ · ระยะกล้องถึง${byCard ? 'หลังมือ' : 'โต๊ะ'} ~${dist.toFixed(0)} มม. · ภาพ ${W}×${H}` +
    (byCard ? ` · สเกลจากบัตร (เจอบัตรใน ${cardsSeen}/${chosen.length} เฟรม, ทางยาวโฟกัส ${focal ? Math.round(focal.f) + ' px จากบัตร ' + focal.n + ' เฟรม' : 'ใช้ค่าประมาณ ' + Math.round(results[0].K[0]) + ' px'})` : '') + (Object.keys(rejects).length ? ' · ตัดทิ้ง: ' + Object.entries(rejects).map(([a, b]) => a + ' ' + b).join(', ') : '') +
    (up ? (sum._crease.used ? ` · ความยาวมือวัดจากรอยพับข้อมือ (เจอใน ${sum._crease.found}/${sum._crease.of} เฟรม${sum._crease.averaged ? ' ไม่ชัดพอ จึงหาจากภาพเฉลี่ยของทุกเฟรม' : ''})${sum.hand_length ? ` ตามผิวมือแบบสายวัด ถ้าวัดแนวราบแบบไม้บรรทัดจะได้ ${sum._hl_flat.toFixed(1)} มม.` : ''}` : ` · หารอยพับข้อมือไม่เจอพอ (${sum._crease.found}/${sum._crease.of} เฟรม) จึงไม่แสดงความยาวมือ`) : '') +
    (perRound ? ` · ${allIn ? 'ค่าเฉลี่ยจาก' : 'ค่าจาก'} ${perRound.length} รอบ: ความยาวมือ ${perRound.map(p => mm(p.sum.hand_length)).join(' / ')} มม.${took('hand_length')}, ความกว้างมือ ${perRound.map(p => mm(p.sum.hand_width)).join(' / ')} มม.${took('hand_width')}` : '');
  if (median(usedFrames.map(r => r.gap)) < NEAR_SKIN) $('meta').textContent = `โต๊ะสีใกล้สีมือ ความกว้างมืออาจเกินจริง 1–2 มม. และจะวัดความอ้วนนิ้วบนโต๊ะนี้ไม่ได้ · ${NEAR_SKIN_TIP} · ` + $('meta').textContent;
  const nails = Object.keys(FINGERS).map(f => [f, median(usedFrames.map(r => r.m._nail && r.m._nail[f]).filter(x => x != null))]).filter(([, x]) => x >= NAIL_MIN);
  if (nails.length) $('meta').textContent += ` · เล็บยาว (${nails.map(([f, x]) => `${TH[f]} ${x.toFixed(0)} มม.`).join(', ')}): วัดถึงปลายเนื้อนิ้ว ไม่นับเล็บ`;
  lastText = METRICS.map(([k, label]) => `${k}\t${label}\t${sum[k] ? sum[k].median.toFixed(1) : ''}`).join('\n') + `\nversion\t${VERSION}`;
  window.__result = {version: VERSION, source: byCard ? 'card' : 'scan', summary: sum, shape, frames: results.length, total: N, dist, rejects, up, focal,
    rounds: perRound && perRound.map(p => ({round: p.round, hand_length: p.sum.hand_length && +p.sum.hand_length.median.toFixed(1), hand_width: p.sum.hand_width && +p.sum.hand_width.median.toFixed(1)})),
    per: results.map(r => ({k: r.k, round: roundOf(r.k), d: +r.dist.toFixed(1), tilt: +r.tilt.toFixed(1), W: r.m.hand_width && +r.m.hand_width.toFixed(1), Wraw: r.m._hw_raw && +r.m._hw_raw.toFixed(1), sp: r.m._spread && +r.m._spread.toFixed(1),
      len: (r.lines.find(l => /^Len/.test(l[2])) || []).slice(0, 2).map(p => p.map(v => +v.toFixed(1))),     // crease (or wrist) point, fingertip (px)
      L: r.m.hand_length && +r.m.hand_length.toFixed(1), C: r.m._hl_crease && +r.m._hl_crease.toFixed(1), off: r.m._crease_off,
      card: r.card && {d: +r.card.d.toFixed(1), tilt: +r.card.tilt.toFixed(1), rms: +r.card.rms.toFixed(2), corners: r.card.corners.map(p => p.map(v => +v.toFixed(2)))}, cands: (r.m._crease_cands || []).map(c => [+c.L.toFixed(1), +c.rel.toFixed(2), c.off]), hp: r.m.palm_thickness && +r.m.palm_thickness.toFixed(1)}))};
  if (side) window.__result.shape = addSideShape(window.__result.shape || {}, side);
  $('out').style.display = 'block';
  say('เสร็จแล้ว ใส่ค่าที่วัดเองในตารางเพื่อดูความคลาด', 1);
  // hand: what the app's 3D hand is built from (hand3d.html), only when it can be built
  const forHand = [...METRICS.map(([k]) => k), '_hl_flat'].filter(k => sum[k] != null).map(k => [k, sum[k]]);
  native({type: 'result', text: lastText, meta: $('meta').textContent,
    hand: sum.hand_length && sum.hand_width ? JSON.stringify({version: VERSION, source: window.__result.source, summary: Object.fromEntries(forHand), shape: window.__result.shape}) : ''});
  await window.loadReal();
}
// The real sizes (tape or caliper) typed into the table's "วัดเอง" boxes. The app keeps them per person: real.json says
// whose hand the scan shows and the sizes known so far ({name, real: {key: mm}}), and every change goes back to it
// ('real'). A size that cannot be right (centimetres, a slip) is not sent. Anywhere else (tools/test_engine.py) there is
// no app to keep them and the boxes only show the difference.
let realFilling = false;
const realBoxes = () => [...$('tb').querySelectorAll('tr[data-v]')].map((tr, i) => ({key: METRICS[i][0], label: METRICS[i][1], box: tr.querySelector('input')}));
const realNote = t => { let p = $('realnote'); if (!p) { p = document.createElement('p'); p.id = 'realnote'; p.className = 'note'; $('tb').closest('table').before(p); } p.textContent = t; };
window.loadReal = async () => {
  if (!window.webkit || !window.webkit.messageHandlers) return;
  let d;
  try { d = await (await fetch('real.json')).json(); } catch (e) { return; }
  window.__person = d.name || '';
  realFilling = true;
  for (const {key, box} of realBoxes()) { box.value = d.real && d.real[key] != null ? d.real[key] : ''; box.disabled = !window.__person; box.dispatchEvent(new Event('input', {bubbles: true})); }
  realFilling = false;
  realNote(window.__person ? `มือของ ${window.__person}: กรอกขนาดที่วัดจริงในช่อง "วัดเอง" ครั้งเดียว แอปเก็บไว้ใช้กับทุกสแกนของคนนี้` : 'ยังไม่ได้ใส่ชื่อเจ้าของมือ: แตะรูปคนมุมขวาบนก่อน แล้วค่อยกรอกขนาดที่วัดจริง');
};
$('tb').addEventListener('input', () => {
  if (realFilling || !window.__person) return;
  const values = {}, bad = [];
  for (const {key, label, box} of realBoxes()) {
    if (box.value.trim() === '') continue;
    const x = Number(box.value), [lo, hi] = MANUAL_LIMITS[key] || [5, 150];
    if (x >= lo && x <= hi) values[key] = x; else bad.push(`${label} ${box.value}`);
  }
  native({type: 'real', values});
  realNote(bad.length ? `ยังไม่เก็บ ${bad.join(', ')}: ค่านี้เป็นไปไม่ได้ กรอกเป็นมิลลิเมตร (18.5 ซม. = 185)` : `เก็บค่าของ ${window.__person} แล้ว`);
});
const fail = err => { say('ผิดพลาด: ' + (err && err.message ? err.message : err), 0); window.__error = String(err && err.stack || err); native({type: 'error', text: String(err && err.message || err)}); };
// (other names than the window's: in a plain page a function declared here is itself window.runScan)
window.runScan = base => scanFromFolder(base).catch(fail);
window.runFrames = (man, file) => scanFromFrames(man, file).catch(fail);
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(lastText); $('copied').textContent = 'คัดลอกแล้ว'; }
  catch (e) { native({type: 'copy', text: lastText}); $('copied').textContent = 'คัดลอกแล้ว'; }
});
if (!window.webkit || !window.webkit.messageHandlers) { const q = new URLSearchParams(location.search).get('scan'); if (q) window.runScan(q); }
