// The web page's "type the values in" form (index.html, section #manual): checks the two values with manualHand
// (web/measure.js, which must load first) and, when both are fine, puts the result where a scan's goes
// (window.__result, with source 'manual'), for the 3D hand and the fit score to read once they exist.
(() => {
  const form = $('manualForm'), out = $('manualOut');
  const boxes = {hand_length: $('mLen'), hand_width: $('mWid')};
  const show = (k, msg) => {
    const box = boxes[k], err = $(box.id + 'Err');
    err.textContent = msg || '';
    if (msg) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
  };
  // Once a box is edited, an earlier typed-in result no longer matches the boxes: drop it (a scan's result stays).
  const drop = () => { if (window.__result && window.__result.source === 'manual') { window.__result = null; offer3d(null); } };
  for (const [k, box] of Object.entries(boxes)) box.addEventListener('input', () => { show(k, ''); out.textContent = ''; drop(); });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const r = manualHand({hand_length: boxes.hand_length.value, hand_width: boxes.hand_width.value});
    for (const k of Object.keys(boxes)) show(k, r.errors && r.errors[k]);
    if (r.errors) {
      drop();
      out.textContent = 'ยังไม่ได้ใช้ค่านี้ แก้ช่องที่มีข้อความสีแดงก่อน';
      boxes[Object.keys(boxes).find(k => r.errors[k])].focus();
      return;
    }
    window.__result = {source: 'manual', summary: r.summary, shape: r.shape, up: true};
    offer3d(window.__result);
    const s = r.summary;
    out.textContent = `ใช้ค่านี้แล้ว: ความยาวมือ ${s.hand_length.median.toFixed(1)} มม. · ความกว้างมือ ${s.hand_width.median.toFixed(1)} มม. ` +
      `ความยาวนิ้วเป็นค่าประมาณจากสัดส่วนมือทั่วไป ไม่ได้วัด: ${Object.entries(r.shape).map(([f, x]) => `${TH[f]} ~${x.length.toFixed(0)}`).join(' · ')} มม. ` +
      '(คะแนนเทียบเมาส์ยังไม่เปิดให้ใช้)';
  });
})();
