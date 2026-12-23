// The page hand3d.html: shows the hand of web/hand3d.js with three.js, and its sizes next to the values that went in.
// Values come from the measuring page (sessionStorage 'hand', same browser tab only), from a file, or start as a typical hand.
// In the app (tools/make_engine.py builds ios/HandMeasure/Engine/hand3d.html from this page, <body data-app>) they are those of
// the scan that is open: scan/hand.json, written with its result (web/engine_main.js).
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

const TYPICAL = {hand_length: 185, hand_width: 85};            // the examples of the form on index.html, nobody's hand
const inApp = 'app' in document.body.dataset;
let values, hand, typed = null;                                // typed: hand length and width, when that is all we have

// ---- the picture
const canvas = $('view'), renderer = new THREE.WebGLRenderer({canvas, antialias: true}), scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 1, 10, 3000), turning = new OrbitControls(camera, canvas), middle = new THREE.Vector3(8, 0, 78);
const skin = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({color: 0xdba888, roughness: 0.72}));
const lamp = new THREE.DirectionalLight(0xffffff, 2.1), grid = new THREE.GridHelper(300, 30, 0x4c8a74, 0x2c5c4c);
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setClearColor(0x0f3329);
grid.position.z = 80; scene.add(skin, grid, new THREE.HemisphereLight(0xffffff, 0x8a7a70, 1.5), camera); camera.add(lamp); lamp.position.set(-150, 220, 120); lamp.target = skin;
turning.enablePan = false; turning.minDistance = 200; turning.maxDistance = 1200;
const draw = () => { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); grid.visible = camera.position.y > grid.position.y; renderer.render(scene, camera); };
turning.addEventListener('change', draw); new ResizeObserver(draw).observe(canvas);
const VIEWS = {back: [0, 1, -0.001], palm: [0, -1, 0.001], thumb: [1, 0.12, 0], little: [-1, 0.12, 0], start: [0.55, 0.75, -0.6]};
function look(name) { const far = 510 * Math.max(1, 0.95 / camera.aspect); camera.position.set(...VIEWS[name]).normalize().multiplyScalar(far).add(middle); turning.target.copy(middle); turning.update(); draw(); }

// ---- hand and table
const bent = () => { const b = $('bend').value / 100, four = [42 * b, 52 * b, 32 * b]; return {flex: {index: four, middle: four, ring: four, little: four, thumb: [12 * b, 28 * b, 0]}, thumb: {out: 47 - 12 * b, down: 4 + 26 * b, roll: 45 + 20 * b}, spread: {index: 8 - 6 * b, little: -17 + 9 * b, ring: -7 + 3 * b}}; };
function show(step) {
  const m = Hand3D.surface(hand, bent(), step), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3)); g.setIndex(new THREE.BufferAttribute(m.index, 1));
  skin.geometry.dispose(); skin.geometry = g; g.computeBoundingBox(); grid.position.y = g.boundingBox.min.y - 1; draw();
}
const F = f => hand.fingers[f];
const rows = () => [['hand_length', 'ความยาวมือ', hand.length, m => m.length], ['hand_width', 'ความกว้างมือ', hand.width, m => m.width], ['palm_thickness', 'ความหนาฝ่ามือ', hand.palm, m => m.palm, hand.from.palm],
  ...['thumb', 'index', 'middle', 'ring', 'little'].flatMap(f => [[f, TH[f]], [f + '_length', 'ยาว', F(f).len, m => m.fingers[f].length, hand.from[f].length],
    [f + '_width', 'กว้าง', Hand3D.read(F(f).w, F(f).mid), m => m.fingers[f].mid.width, hand.from[f].width], [f + '_thickness', 'หนา', Hand3D.read(F(f).t, F(f).mid), m => m.fingers[f].mid.thickness, hand.from[f].thickness]])];
function table() {
  const sizes = Hand3D.measure(hand, Hand3D.surface(hand)), all = rows();
  $('sizes').innerHTML = all.map(([k, label, v, on, from]) => {
    if (v == null) return `<tr class="grp"><td colspan="4">${label}</td></tr>`;
    const x = on(sizes), d = Math.round((x - v) * 10) / 10;
    return `<tr data-key="${k}"><td>${label}${from === 'estimate' ? ' <span class="est">~</span>' : ''}</td><td><input type="number" inputmode="decimal" step="0.5" value="${v.toFixed(1)}" aria-label="${label}"></td><td class="v">${x.toFixed(1)}</td><td class="v ${Math.abs(d) <= 2 ? 'good' : 'bad'}">${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}</td></tr>`;
  }).join('');
  window.__hand = {values, hand, sizes, rows: all.filter(r => r[2] != null).map(([k, , v, on, from]) => ({k, in: v, on: on(sizes), from}))};
}
function use(v, note) {
  const h = Hand3D.build(v);
  if (!h) { $('handErr').textContent = 'ไม่มีความยาวมือหรือความกว้างมือในค่านี้ จึงสร้างมือไม่ได้'; return false; }
  values = v; hand = h; $('handErr').textContent = '';
  if (note) $('whose').textContent = note;
  show(1.6); table();
  return true;
}
function manual(sizes, note) { const r = manualHand(sizes); if (r.errors) { $('handErr').textContent = Object.values(r.errors)[0]; return false; } typed = sizes; return use(r, note); }

$('sizes').addEventListener('change', e => {
  const key = e.target.closest('tr').dataset.key, mm = parseFloat(e.target.value), old = rows().find(r => r[0] === key)[2];
  if (!(mm > old * 0.5 && mm < old * 1.6)) { $('handErr').textContent = 'ค่านี้ต่างจากเดิมมากเกินไป ใส่เป็นมิลลิเมตร'; e.target.value = old.toFixed(1); return; }
  const ok = typed && key.startsWith('hand_') ? manual({...typed, [key]: mm}) : (typed = null, use(Hand3D.change(values, hand, key, mm)));
  if (ok) { const box = $('sizes').querySelector(`tr[data-key="${key}"] input`); if (box) box.focus(); }
  else e.target.value = old.toFixed(1);
});
$('bend').addEventListener('input', () => show(3));
$('bend').addEventListener('change', () => show(1.6));
$('views').addEventListener('click', e => { const v = e.target.dataset.view; if (v) look(v); });
$('handFile').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try { const v = JSON.parse(await file.text()); typed = null; use(v, `ค่าจากไฟล์ ${file.name}`); } catch (x) { $('handErr').textContent = 'อ่านไฟล์นี้ไม่ได้ ต้องเป็นไฟล์ .json ของค่ามือ'; }
  e.target.value = '';
});

let mine = null;
try { mine = inApp ? await (await fetch('scan/hand.json')).json() : JSON.parse(sessionStorage.getItem('hand')); } catch (x) { /* no values from the measuring page */ }
if (inApp) {
  $('viewNote').textContent = 'ลากเพื่อหมุน ใช้สองนิ้วเพื่อซูม · ตาราง 1 ช่อง = 10 มม.';
  if (!mine || !use(mine, 'ค่าจากสแกนนี้ ลองแก้ตัวเลขในตารางเพื่อดูว่ามือเปลี่ยนอย่างไรได้ ค่าที่แก้ไม่ถูกเก็บ')) $('whose').textContent = 'สแกนนี้ไม่มีความยาวหรือความกว้างมือ จึงปั้นมือ 3D ไม่ได้ ให้สแกนใหม่';
} else if (!mine || !(mine.source === 'manual' ? manual({hand_length: mine.summary.hand_length.median, hand_width: mine.summary.hand_width.median}, 'ความยาวและความกว้างมือที่คุณกรอก ส่วนนิ้วเป็นค่าประมาณ')
  : use(mine, 'ค่าจากการสแกนที่เพิ่งวัด'))) manual(TYPICAL, 'มือตัวอย่าง ไม่ใช่มือของใคร วัดมือหรือกรอกค่าที่หน้าวัดมือก่อน หรือเปิดไฟล์ค่ามือ');
if (hand) look('start');
