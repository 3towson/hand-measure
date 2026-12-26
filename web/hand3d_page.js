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
const skin = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({color: 0xdba888, roughness: 0.66, envMapIntensity: 0.6, transparent: true}));
// The folds of the skin at the joints, the lines of the palm and the nails: finer than the triangles, so they are drawn here, for every pixel, from where Hand3D.surface says
// the pixel lies on a joint (folds: along, across, which fold, how much). Lengths along and across are half finger widths, depths mm; placed and shaped by eye.
const FOLDS = `
varying vec4 vFold;
float crease(float x, float at, float deep, float wide, float blur) { float w = sqrt(wide * wide + blur * blur); x = (x - at) / w; return deep * wide / w * exp(-x * x); }
// one fold: its place along the finger, how it curves, where it starts and ends across the finger, how deep; no two alike
float fold(vec2 q, float at, float bow, float from, float to, float deep, float n, float blur) {
  float c = q.y, x = q.x - at * (1.0 - bow * c * c) + 0.028 * sin(4.3 * c + 2.9 * n) + 0.014 * sin(11.0 * c + 5.1 * n);
  return crease(x, 0.0, deep * (0.8 + 0.2 * sin(6.0 * c + 3.7 * n)), 0.058, blur) * smoothstep(from - 0.18, from + 0.18, c) * (1.0 - smoothstep(to - 0.18, to + 0.18, c));
}
// The lines of a palm: q is [to the thumb side, to the fingers from the wrist crease] in hand widths; where they usually run, by eye, not measured
float line(float off, float slope, float along, float from, float to, float deep, float blur) {
  return crease(off / sqrt(1.0 + slope * slope) + 0.003 * sin(38.0 * along) + 0.0015 * sin(95.0 * along), 0.0, deep, 0.0075, blur) * smoothstep(from, from + 0.07, along) * (1.0 - smoothstep(to - 0.09, to, along));
}
float palmLines(vec2 q, float blur) {
  float u = q.x, v = q.y, s, t, d;
  s = clamp((u + 0.52) / 0.66, 0.0, 1.0); d = line(v - 0.86 + 0.03 * s - 0.20 * s * s * s, (0.60 * s * s - 0.03) / 0.66, u, -0.52, 0.15, 0.30, blur);               // under the fingers, up between index and middle
  s = clamp((0.41 - u) / 0.77, 0.0, 1.0); d += line(v - 0.865 + 0.05 * s + 0.22 * s * s, (0.05 + 0.44 * s) / 0.77, -u, -0.43, 0.38, 0.27, blur);                    // across the middle
  t = clamp((0.865 - v) / 0.77, 0.0, 1.0); d += line(u - 0.41 + 0.36 * (1.0 - exp(-4.5 * t)), 2.1 * exp(-4.5 * t), -v, -0.87, -0.10, 0.32, blur);                      // round the thumb's muscle
  d += line(v - 0.02 * u * u, 0.0, u, -0.36, 0.36, 0.24, blur) + line(v + 0.055 - 0.03 * u, 0.0, u, -0.30, 0.27, 0.14, blur);                                       // the wrist: the first one is where the hand length starts
  return d;
}
float nail(vec2 q) { return pow(abs(q.x / 0.8), 3.0) + pow(abs(q.y / 0.74), 2.6); }                                                                                // 1 at the nail's edge
float foldDepth(vec4 f, float blur) {
  float id = floor(f.z + 0.5), kind = mod(id, 8.0), s = 0.13 * sin(2.6 * id), d = 0.0; vec2 q = f.xy;
  if (kind < 0.5)                                              // back: knuckle, faint
    d = fold(q, -0.30, 0.3, -0.60, 0.45 + s, 0.07, id, blur) + fold(q, 0.0, 0.2, -0.70 + s, 0.70, 0.09, id + 1.0, blur) + fold(q, 0.33, 0.3, -0.45 + s, 0.65, 0.07, id + 2.0, blur);
  else if (kind < 1.5)                                         // back: middle joint, an oval of folds
    d = fold(q, -0.60, 0.55, -0.45, 0.50 + s, 0.11, id, blur) + fold(q, -0.36, 0.45, -0.70 + s, 0.72, 0.20, id + 1.0, blur) + fold(q, -0.13, 0.2, -0.78, 0.35 + s, 0.27, id + 2.0, blur)
      + fold(q, 0.03, 0.0, -0.30 + s, 0.80, 0.27, id + 3.0, blur) + fold(q, 0.25, 0.4, -0.74, 0.70 - s, 0.22, id + 4.0, blur) + fold(q, 0.52, 0.55, -0.50 - s, 0.52, 0.12, id + 5.0, blur);
  else if (kind < 2.5)                                         // back: end joint
    d = fold(q, -0.24, 0.35, -0.62, 0.50 + s, 0.11, id, blur) + fold(q, 0.0, 0.1, -0.72, 0.72, 0.18, id + 1.0, blur) + fold(q, 0.21, 0.35, -0.40 + s, 0.62, 0.10, id + 2.0, blur);
  else if (kind < 3.5)                                         // palm side: right across the finger, two close together at the middle joint
    d = fold(q, -0.10, 0.6, -2.0, 2.0, 0.30, id, blur) + fold(q, 0.15 + 0.3 * s, -0.3, -0.75 + s, 2.0, 0.20, id + 1.0, blur);
  else if (kind < 4.5) d = fold(q, 0.0, 0.0, -2.0, 2.0, 0.28, id, blur);
  else if (kind < 5.5) d = fold(q, -0.10, 0.4, -2.0, 0.7 + s, 0.17, id, blur) + fold(q, 0.12, -0.4, -2.0, 2.0, 0.24, id + 1.0, blur);
  else if (kind < 6.5) d = palmLines(q, blur);
  else { float e = nail(q); d = 0.16 * exp(-pow((e - 1.0) / 0.22, 2.0)) * (1.0 - smoothstep(0.35, 0.62, q.x)); }    // the skin round a nail, not at its free end
  return d * f.w * (1.0 - step(0.01, fwidth(vFold.z)));        // a triangle between two different folds has neither
}`;
skin.material.onBeforeCompile = m => {
  m.vertexShader = m.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 folds; attribute float open; varying vec4 vFold; varying float vOpen, vAlong;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFold = folds; vOpen = open; vAlong = position.z;');
  m.fragmentShader = m.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpen, vAlong;' + FOLDS)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float blur = 0.7 * (mod(floor(vFold.z + 0.5), 8.0) > 5.5 ? max(fwidth(vFold.x), fwidth(vFold.y)) : fwidth(vFold.x)), deep = foldDepth(vFold, blur), kind = mod(floor(vFold.z + 0.5), 8.0), back = 1.0 - step(2.5, kind), plate = step(6.5, kind) * (1.0 - smoothstep(0.8, 1.0, nail(vFold.xy))) * vFold.w;
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.93, 0.80, 0.76), 0.5 * back * vFold.w * exp(-2.5 * dot(vFold.xy, vFold.xy)));    // a joint is a little redder
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.40, 0.34), min(1.0, 2.2 * deep));
      diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.05, 1.02, 1.06), vec3(1.14, 1.28, 1.42), smoothstep(0.56, 0.64, vFold.x + 0.12 * vFold.y * vFold.y)), plate);
      diffuseColor.rgb *= mix(vec3(0.50, 0.32, 0.26), vec3(1.0), smoothstep(0.05, 0.85, vOpen));      // little light gets between the fingers`)
    // the arm fades out instead of ending in a cut
    .replace('#include <alphatest_fragment>', `diffuseColor.a *= smoothstep(-42.0, -20.0, vAlong);
      if (diffuseColor.a < 0.01) discard;`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.32, plate);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { // the slope of the folds, as in three.js's bump maps
        vec3 at = -vViewPosition, sx = dFdx(at), sy = dFdy(at), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection;
        vec2 dh = vec2(foldDepth(vFold + dFdx(vFold), blur), foldDepth(vFold + dFdy(vFold), blur)) - deep;
        normal = normalize(abs(det) * normal + sign(det) * (dh.x * r1 + dh.y * r2)); }`);
};
const lamp = new THREE.DirectionalLight(0xfffaf5, 1.9), grid = new THREE.GridHelper(300, 30, 0x4c8a74, 0x2c5c4c), about = new THREE.Object3D();
const floor = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.ShadowMaterial({opacity: 0.38}));      // only the hand's shadow on the table
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setClearColor(0x0f3329);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NeutralToneMapping;
about.position.copy(middle); floor.rotation.x = -Math.PI / 2; floor.position.z = grid.position.z = 80; floor.receiveShadow = skin.castShadow = skin.receiveShadow = lamp.castShadow = true;
lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.radius = 7; lamp.shadow.intensity = 0.65; lamp.shadow.normalBias = 0.9; lamp.shadow.bias = -0.0004; Object.assign(lamp.shadow.camera, {left: -150, right: 150, top: 150, bottom: -150, near: 10, far: 1700});
scene.add(skin, grid, floor, about, new THREE.HemisphereLight(0xffffff, 0xb0a49c, 0.35), camera); camera.add(lamp); lamp.position.set(-150, 220, 120); lamp.target = about;
{ // a room to reflect: a pale ceiling with two lights, a darker floor; it turns with the camera, as the lamp does, so that palm and back are lit alike
  const room = new THREE.Scene(), box = (c, k, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({color: new THREE.Color(c).multiplyScalar(k), side: THREE.BackSide})); m.position.set(x, y, z); room.add(m); return m; };
  box(0xa8acb0, 0.62, 20, 14, 20, 0, 0, 0); for (const [x, z, k] of [[-5, 4, 8], [6, -3, 4]]) box(0xffffff, k, 5, 0.4, 7, x, 6, z).material.side = THREE.DoubleSide; box(0x8a8078, 0.45, 19, 0.4, 19, 0, -6.5, 0).material.side = THREE.DoubleSide;
  const make = new THREE.PMREMGenerator(renderer); scene.environment = make.fromScene(room, 0.03).texture; make.dispose();
}
turning.enablePan = false; turning.minDistance = 120; turning.maxDistance = 1200;
const draw = () => { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); floor.visible = grid.visible = camera.position.y > grid.position.y; scene.environmentRotation.copy(camera.rotation); renderer.render(scene, camera); };
turning.addEventListener('change', draw); new ResizeObserver(draw).observe(canvas);
const VIEWS = {back: [0, 1, -0.001], palm: [0, -1, 0.001], thumb: [1, 0.12, 0], little: [-1, 0.12, 0], start: [0.55, 0.75, -0.6]};
function look(name, far = 510 * Math.max(1, 0.95 / camera.aspect), at = middle) { turning.target.set(...at); camera.position.set(...(VIEWS[name] || name)).normalize().multiplyScalar(far).add(turning.target); turning.update(); draw(); }

// ---- hand and table
const bent = () => { const b = $('bend').value / 100, four = [42 * b, 52 * b, 32 * b]; return {flex: {index: four, middle: four, ring: four, little: four, thumb: [12 * b, 28 * b, 0]}, close: b}; };
function show(step) {
  const m = Hand3D.surface(hand, bent(), step), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3)); g.setAttribute('folds', new THREE.BufferAttribute(m.folds, 4)); g.setAttribute('open', new THREE.BufferAttribute(m.open, 1)); g.setIndex(new THREE.BufferAttribute(m.index, 1));
  skin.geometry.dispose(); skin.geometry = g; g.computeBoundingBox(); grid.position.y = g.boundingBox.min.y - 1; floor.position.y = grid.position.y - 0.2; draw();
}
const F = f => hand.fingers[f];
const rows = () => [['hand_length', 'ความยาวมือ', hand.length, m => m.length], ['hand_width', 'ความกว้างมือ', hand.width, m => m.width], ['palm_thickness', 'ความหนาฝ่ามือ', hand.palm, m => m.palm, hand.from.palm],
  ...['thumb', 'index', 'middle', 'ring', 'little'].flatMap(f => [[f, TH[f]], [f + '_length', 'ยาว', F(f).len, m => m.fingers[f].length, hand.from[f].length],
    [f + '_width', 'กว้าง', Hand3D.read(F(f).w, F(f).mid), m => m.fingers[f].mid.width, hand.from[f].width], [f + '_thickness', 'หนา', Hand3D.read(F(f).t, F(f).mid), m => m.fingers[f].mid.thickness, hand.from[f].thickness],
    ...(hand.knuckles[f] && f !== 'middle' ? [[f + '_knuckle', 'โคนนิ้ว ห่างจากโคนนิ้วกลาง', Hand3D.knuckleGap(hand, f), m => m.fingers[f].knuckle, hand.from[f].knuckle]] : [])])];
function table() {
  const sizes = Hand3D.measure(hand, Hand3D.surface(hand)), all = rows();
  $('sizes').innerHTML = all.map(([k, label, v, on, from]) => {
    if (v == null) return `<tr class="grp"><td colspan="4">${label}</td></tr>`;
    const x = on(sizes), d = Math.round((x - v) * 10) / 10;
    return `<tr data-key="${k}"><td>${label}${from === 'estimate' ? ' <span class="est">~</span>' : ''}</td><td><input type="number" inputmode="decimal" step="0.5" value="${v.toFixed(1)}" aria-label="${label}"></td><td class="v">${x.toFixed(1)}</td><td class="v ${Math.abs(d) <= 2 ? 'good' : 'bad'}">${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}</td></tr>`;
  }).join('');
  const guessed = ['index', 'middle', 'ring', 'little'].filter(f => hand.from[f].knuckle === 'estimate');
  const palmSeen = hand.from.outline === 'scan', where = !guessed.length ? (F('index').out == null ? 'โคนนิ้วอยู่ตามที่วัดจากภาพหลังมือ' : 'โคนนิ้วอยู่ตามที่เห็นในสแกนฝ่ามือ') : guessed.length < 4 ? `โคน${guessed.map(f => TH[f]).join(' ')}ไม่ได้วัด จึงวางตามสัดส่วนมือทั่วไป (~)`
    : 'โคนนิ้ววางตามสัดส่วนมือทั่วไป (~) เพราะค่านี้ไม่มีภาพหลังมือ';
  $('joints').textContent = `${where} · ${palmSeen ? 'ขอบฝ่ามือ ข้อมือ และความสูงของฝ่ามือมาจากสแกนนี้' : 'ขอบฝ่ามือและความสูงของฝ่ามือเป็นสัดส่วนมือทั่วไป (~)'} · ความหนาข้อมือ เส้นเอ็น และปุ่มกระดูกหลังมือเป็นค่าทั่วไป ไม่ได้วัด`;
  window.__hand = {values, hand, sizes, look, skin, rows: all.filter(r => r[2] != null).map(([k, , v, on, from]) => ({k, in: v, on: on(sizes), from}))};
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
