// Web page only (webcam.html): the webcam, MediaPipe hand tracking and the card on the palm (web/card.js), live, with
// guidance; then 12 steady frames measured like an app scan by runFrames (web/engine_main.js, card mode). The page
// keeps the frames; "บันทึกไฟล์สแกน" saves them as a zip in the app's scan format (manifest.json + JPEG, no depth) for
// tools/test_engine.py. Nothing leaves the browser otherwise.
(() => {
  const Q = new URLSearchParams(location.search), HFOV = 70;   // assumed horizontal field of view (degrees) until the cards give the focal length
  const N_SHOTS = +Q.get('shots') || 12, MIN_D = +Q.get('mind') || 330;   // frames kept; nearest card distance, mm (both settable for tests)
  const vid = $('vid'), ov = $('ov'), og = ov.getContext('2d');
  const cv = document.createElement('canvas'), g = cv.getContext('2d', {willReadFrequently: true});
  let stream = null, hands = null, pending = null, W = 0, H = 0, K0 = null;
  let collecting = false, shots = [], prevLm = null, still = 0, lastShot = 0, busy = false, man = null, files = {};
  // for fixing the page on real cameras: the last 24 frames with a tracked right hand, one every 1.5 s, with what the
  // checks said; "บันทึกภาพไว้ให้ตรวจ" saves them as a zip in the scan layout (stays on this computer like the rest)
  let dbg = [], lastDbg = 0;
  const hint = t => { $('hint').textContent = t; };

  async function initHands() {
    hands = new Hands({locateFile: f => 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/' + f});
    hands.setOptions({maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false});
    hands.onResults(r => { if (pending) { const p = pending; pending = null; p(r); } });
    await hands.initialize();
  }
  const track = () => new Promise(res => { pending = res; hands.send({image: cv}); });

  // the right hand with its palm toward the camera (the side measureFrame checks), the largest if there are two.
  // The side test alone cannot tell a right palm from the back of a LEFT hand (the hand pressing the card), so
  // MediaPipe's handedness must say right too. Its labels assume a mirrored (selfie) image; these frames are not
  // mirrored, so the person's right hand comes labelled 'Left' (checked on the owner's iPhone frames: right palm and
  // back of right hand 'Left' 16/16, the same frames flipped, a left hand, 'Right' 16/16).
  function pickHand(res) {
    let best = null;
    (res.multiHandLandmarks || []).forEach((h, i) => {
      const hd = (res.multiHandedness || [])[i];
      if (hd && hd.label !== 'Left') return;
      const lm = h.map(p => [p.x * W, p.y * H]);
      const side = (lm[5][0] - lm[0][0]) * (lm[17][1] - lm[0][1]) - (lm[5][1] - lm[0][1]) * (lm[17][0] - lm[0][0]);
      const sp = len2(v2(lm[5], lm[17]));
      if (side < 0 && (!best || sp > best.sp)) best = {lm, sp};
    });
    return best && best.lm;
  }

  // what is wrong with this frame, in the order the user should fix it; {ok: true, card} when it can be kept
  function check(lm, img) {
    const mg = 0.01 * W;
    if (lm.some(p => p[0] < mg || p[0] > W - mg || p[1] < mg || p[1] > H - mg)) return {msg: 'ให้เห็นทั้งมือและข้อมืออยู่ในภาพ'};
    // the wrist crease lies at or below the tracker's wrist point (the search runs 40 mm back from it): the forearm just
    // below the wrist must be in the picture too; 0.35 of wrist-to-middle-knuckle is about 30 mm
    const below = [lm[0][0] - 0.35 * (lm[9][0] - lm[0][0]), lm[0][1] - 0.35 * (lm[9][1] - lm[0][1])];
    if (below[0] < mg || below[0] > W - mg || below[1] < mg || below[1] > H - mg) return {msg: 'ให้เห็นข้อมือและแขนใต้ข้อมือด้วย (ก้มกล้องลง หรือยกมือให้สูงขึ้น)'};
    if (bendDeg(lm) > 30) return {msg: 'เหยียดนิ้วให้ตรง'};
    if (spreadDeg(lm) > 60) return {msg: 'หุบนิ้วลงหน่อย ให้ห่างกันนิดเดียว'};
    const card = findCard(img, W, H, lm);
    if (!card) return {msg: 'กดบัตรแนบกลางฝ่ามือ หันด้านหลังบัตรเข้ากล้อง'};
    if (cardAxisDeg(card.corners, lm) > CARD_UPRIGHT_DEG) return {msg: 'วางบัตรแนวตั้ง ด้านยาวไปตามแนวนิ้ว อย่าวางขวางโคนนิ้ว', card};
    const cp = cardPose(card.corners, K0), cc = card.corners;
    const ax = unit2(v2(lm[0], lm[9])), mmpx = CARD.w / ((len2(v2(cc[0], cc[1])) + len2(v2(cc[2], cc[3]))) / 2);
    if (!cp || cp.rms * mmpx > CARD_RMS_MM) return {msg: 'กดบัตรให้แนบฝ่ามือ ให้เห็นขอบบัตรทั้งสี่ด้าน', card};
    if (Math.min(...cc.map(p => (p[0] - lm[0][0]) * ax[0] + (p[1] - lm[0][1]) * ax[1])) * mmpx < 16) return {msg: 'เลื่อนบัตรขึ้นไปทางนิ้ว อย่าให้บังรอยพับข้อมือ', card};
    if (cp.tilt > 20) return {msg: 'หันฝ่ามือตรงเข้ากล้อง', card};
    if (cp.d < MIN_D) return {msg: 'ถอยมือออกห่างกล้องอีกหน่อย', card};
    if (cp.d > 750) return {msg: 'ขยับมือเข้าใกล้กล้องอีกหน่อย', card};
    return {ok: true, card};
  }
  // palm-side wrist brightness (0-255): the crease needs light
  function wristLight(lm, img) {
    let s = 0, n = 0;
    for (let f = 0; f <= 0.25; f += 0.025) {
      const p = lerp2(lm[0], lm[9], f), x = p[0] | 0, y = p[1] | 0;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const o = (y * W + x) * 4; s += 0.299 * img[o] + 0.587 * img[o + 1] + 0.114 * img[o + 2]; n++;
    }
    return n ? s / n : 255;
  }

  function draw(lm, st) {
    og.clearRect(0, 0, W, H);
    if (!lm) return;
    const lw = Math.max(2, W / 400);
    og.lineWidth = lw; og.strokeStyle = 'rgba(255,255,255,.85)';
    for (const id of Object.values(FINGERS)) { og.beginPath(); [0, ...id].forEach((i, k) => k ? og.lineTo(...lm[i]) : og.moveTo(...lm[i])); og.stroke(); }
    og.fillStyle = '#ff4136'; for (const p of lm) { og.beginPath(); og.arc(p[0], p[1], 1.6 * lw, 0, 7); og.fill(); }
    if (st.card) {
      og.lineWidth = 1.5 * lw; og.strokeStyle = st.ok ? '#2ecc40' : '#f5c400';
      og.beginPath(); st.card.corners.forEach((p, k) => k ? og.lineTo(...p) : og.moveTo(...p)); og.closePath(); og.stroke();
    }
  }

  async function loop() {
    while (stream) {
      if (!busy && vid.readyState >= 2) {
        g.drawImage(vid, 0, 0, W, H);
        const lm = pickHand(await track()), img = lm ? g.getImageData(0, 0, W, H).data : null;
        const st = lm ? check(lm, img) : {msg: 'ยกมือขวาขึ้น หันฝ่ามือเข้ากล้อง'};
        draw(lm, st);
        // still: no point moved more than 1.5% of the knuckle span since the last frame, two frames running
        const moved = lm && prevLm ? Math.max(...lm.map((p, i) => len2(v2(p, prevLm[i])))) / len2(v2(lm[5], lm[17])) : 1;
        still = moved < 0.015 ? still + 1 : 0; prevLm = lm;
        const light = lm ? wristLight(lm, img) : 0, dark = lm && light < 90 ? ' · แสงน้อย เปิดไฟให้สว่างขึ้น (ต้องเห็นรอยพับข้อมือ)' : '';
        const why = st.ok ? (still >= 2 ? 'พร้อม' : 'ถือนิ่ง ๆ') : st.msg;
        hint(why + dark);
        if (lm && performance.now() - lastDbg > 1500) {
          lastDbg = performance.now();
          const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
          dbg.push({blob, lm, why, light: Math.round(light), moved: +moved.toFixed(4), card: st.card ? st.card.corners.map(p => p.map(v => +v.toFixed(1))) : null});
          if (dbg.length > 24) dbg.shift();
          $('dbgBtn').disabled = false; $('dbgBtn').textContent = `บันทึกภาพไว้ให้ตรวจ (${dbg.length} ภาพ)`;
        }
        if (collecting && st.ok && still >= 2 && performance.now() - lastShot > 350) {
          const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
          shots.push({blob, lm}); lastShot = performance.now();
          say(`เก็บภาพ ${shots.length}/${N_SHOTS}`, shots.length / N_SHOTS);
          if (shots.length >= N_SHOTS) await finish();
        }
      }
      await new Promise(res => requestAnimationFrame(res));
    }
  }

  async function finish() {
    collecting = false; busy = true;
    $('shotBtn').disabled = false; $('shotBtn').textContent = `เก็บภาพใหม่ ${N_SHOTS} ภาพ`;
    const track0 = stream.getVideoTracks()[0];
    man = {source: 'webcam', palmUp: true, focal: 'guess', image: {w: W, h: H}, camera: {label: track0 ? track0.label : '', hfov: HFOV},
      frames: shots.map((s, k) => ({jpg: `frame_${String(k).padStart(2, '0')}.jpg`, lm: s.lm.map(p => p.map(v => +v.toFixed(2))), K: K0}))};
    files = {};
    man.frames.forEach((f, k) => { files[f.jpg] = shots[k].blob; });
    window.__webcam = {man, files};
    await window.runFrames(man, async name => files[name]);
    $('saveBtn').disabled = false;
    busy = false;
  }

  // a zip without compression (the JPEGs are compressed already), in the app's scan layout
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zipStore(list) {
    const parts = [], cd = [], enc = new TextEncoder();
    let off = 0;
    for (const f of list) {
      const name = enc.encode(f.name), crc = crc32(f.data), n = f.data.length, lh = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      for (const [o, v] of [[0, 0x04034b50], [14, crc], [18, n], [22, n]]) lh.setUint32(o, v, true);
      for (const [o, v] of [[4, 20], [12, 0x21], [26, name.length]]) lh.setUint16(o, v, true);
      for (const [o, v] of [[0, 0x02014b50], [16, crc], [20, n], [24, n], [42, off]]) c.setUint32(o, v, true);
      for (const [o, v] of [[4, 20], [6, 20], [14, 0x21], [28, name.length]]) c.setUint16(o, v, true);
      parts.push(lh, name, f.data); cd.push(c, name);
      off += 30 + name.length + n;
    }
    const e = new DataView(new ArrayBuffer(22)), size = cd.reduce((s, p) => s + p.byteLength, 0);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cd, e], {type: 'application/zip'});
  }

  $('camBtn').addEventListener('click', async () => {
    if (stream) return;
    say('กำลังเปิดกล้อง…', 0.02);
    try {
      stream = await navigator.mediaDevices.getUserMedia({video: {width: {ideal: 1920}, height: {ideal: 1080}, facingMode: 'user'}, audio: false});
    } catch (e) {
      say('เปิดกล้องไม่ได้: ' + (e.name === 'NotAllowedError' ? 'ไม่ได้อนุญาตให้ใช้กล้อง' : e.name === 'NotFoundError' ? 'ไม่พบกล้อง' : e.message), 0);
      return;
    }
    vid.srcObject = stream;
    await vid.play();
    W = vid.videoWidth; H = vid.videoHeight; cv.width = ov.width = W; cv.height = ov.height = H;
    const f0 = W / 2 / Math.tan(HFOV / 2 * Math.PI / 180);
    K0 = [f0, f0, (W - 1) / 2, (H - 1) / 2];
    $('camBox').hidden = false; $('camBtn').disabled = true;
    say('กำลังโหลดตัวติดตามมือ (ครั้งแรกราว 20 MB)…', 0.05);
    if (!hands) await initHands();
    $('shotBtn').disabled = false;
    say(`กล้อง ${W}×${H} พร้อมแล้ว จัดมือกับบัตรตามคำแนะนำใต้ภาพ แล้วกด เริ่มเก็บภาพ` + (W < 1280 ? ' (กล้องละเอียดต่ำ ค่าอาจคลาดมากขึ้น)' : ''), 0);
    loop();
  });
  $('shotBtn').addEventListener('click', () => {
    shots = []; collecting = true; busy = false;
    $('out').style.display = 'none'; $('saveBtn').disabled = true; $('shotBtn').disabled = true;
    say(`เก็บภาพ 0/${N_SHOTS}: ถือมือกับบัตรนิ่ง ๆ ตามคำแนะนำใต้ภาพ`, 0);
  });
  async function download(prefix, mf, blobs) {
    const enc = new TextEncoder(), list = [{name: 'manifest.json', data: enc.encode(JSON.stringify(mf))}];
    for (const f of mf.frames) list.push({name: f.jpg, data: new Uint8Array(await blobs[f.jpg].arrayBuffer())});
    const a = document.createElement('a'), d = new Date(), z = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(zipStore(list));
    a.download = `${prefix}_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}.zip`;
    a.click();
  }
  $('saveBtn').addEventListener('click', () => download('webcam', man, files));
  $('dbgBtn').addEventListener('click', () => {
    const track0 = stream && stream.getVideoTracks()[0], blobs = {};
    const mf = {source: 'webcam-debug', palmUp: true, focal: 'guess', image: {w: W, h: H}, camera: {label: track0 ? track0.label : '', hfov: HFOV},
      frames: dbg.map((s, k) => ({jpg: `dbg_${String(k).padStart(2, '0')}.jpg`, lm: s.lm.map(p => p.map(v => +v.toFixed(2))), K: K0, why: s.why, light: s.light, moved: s.moved, card: s.card}))};
    mf.frames.forEach((f, k) => { blobs[f.jpg] = dbg[k].blob; });
    return download('webcam-debug', mf, blobs);
  });
})();
