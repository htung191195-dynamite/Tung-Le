// =====================================================================
// 01 · Lõi: tiện ích, renderer, camera, ánh sáng, lưới, vòng vẽ
// =====================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const APP_VERSION = '1.0.0';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const D2R = Math.PI / 180;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Số kiểu Việt Nam: dấu phẩy thập phân, bỏ số 0 thừa. */
function fmt(v, d = 3) {
  if (!Number.isFinite(+v)) return '–';
  let s = (+v).toFixed(d);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s.replace('.', ',');
}
function fmtInt(n) { return Math.round(n).toLocaleString('vi-VN'); }
function fmtBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024 * 1024) return fmt(Math.max(1, n / 1024), 0) + ' KB';
  return fmt(n / 1024 / 1024, 1) + ' MB';
}
function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms), now = new Date();
  const hm = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return hm;
  return hm + ' ' + d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
/** Đọc số người dùng gõ: nhận cả "1,5" lẫn "1.5". */
function num(str) {
  if (typeof str === 'number') return str;
  let s = String(str ?? '').trim().replace(/\s/g, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : NaN;
}
function rid(n = 10) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map((b) => (b % 36).toString(36)).join('');
}
function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; }
function debounce(fn, ms) { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.flush = (...a) => { clearTimeout(t); fn(...a); }; f.cancel = () => clearTimeout(t); return f; }
function lsGet(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch { /* bỏ qua */ } }
function b64FromBytes(u8) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}
function bytesFromB64(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
/** Tên file an toàn: giữ chữ Việt, bỏ ký tự đường dẫn. */
function safeName(s, fallback = 'ban-ve') {
  const t = String(s ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return t.replace(/^\.+/, '') || fallback;
}
function asciiName(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase() || 'LOP';
}
function icon(name, cls = 'ic') { return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`; }

// ---------- thông báo nổi ----------
function toast(msg, kind = 'info', ms = 3800, action = null) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'err' ? ' err' : '');
  const span = document.createElement('span');
  span.textContent = msg;
  el.append(span);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = () => { action.run(); el.remove(); };
    el.append(b);
  }
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), ms);
}

// ---------- renderer ----------
const viewportEl = $('#viewport');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
} catch (e) {
  $('#loading').textContent = 'Trình duyệt này chưa bật WebGL nên không vẽ được 3D. Hãy thử Chrome, Edge hoặc Safari bản mới.';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.domElement.setAttribute('tabindex', '0');
viewportEl.prepend(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels-layer';
viewportEl.append(labelRenderer.domElement);

const scene = new THREE.Scene();
/** Mọi đối tượng của bản vẽ nằm trong world; helpers chứa lưới, nền, khung chọn (không xuất ra file). */
const world = new THREE.Group();
world.name = 'world';
scene.add(world);
const helpers = new THREE.Group();
helpers.name = 'helpers';
scene.add(helpers);

const persp = new THREE.PerspectiveCamera(45, 1, 0.05, 4000);
persp.position.set(42, 30, 52);
const ortho = new THREE.OrthographicCamera(-20, 20, 20, -20, -5000, 5000);
ortho.position.copy(persp.position);
persp.layers.enable(1);
ortho.layers.enable(1); // lớp 1: đám mây điểm quét, vẽ ra nhưng không bị tia chọn bắn trúng
let camera = persp;
let orthoHalf = 20;

const orbit = new OrbitControls(persp, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.14;
orbit.screenSpacePanning = true;
orbit.zoomToCursor = true;
orbit.target.set(18, 2, 8);
orbit.update();

// ---------- ánh sáng ----------
const hemi = new THREE.HemisphereLight(0xf2f5ff, 0x5c5446, 1.15);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const ENV_DEFAULT = { sunAz: 135, sunEl: 52, shadows: true, grid: true, labels: true };

// ---------- nền và lưới ----------
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.2 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.002;
ground.receiveShadow = true;
helpers.add(ground);
let gridMinor = null, gridMajor = null;
let gridSpan = 0;

function makeGrid(b) {
  const size = Math.max(60, Math.ceil(((b ? Math.max(b.max.x - b.min.x, b.max.z - b.min.z) : 40) + 30) / 10) * 10);
  const cx = b ? Math.round((b.min.x + b.max.x) / 2) : 0;
  const cz = b ? Math.round((b.min.z + b.max.z) / 2) : 0;
  for (const g of [gridMinor, gridMajor]) if (g) { helpers.remove(g); g.geometry.dispose(); g.material.dispose(); }
  gridMinor = new THREE.GridHelper(size, size, cssVar('--vp-grid'), cssVar('--vp-grid'));
  gridMajor = new THREE.GridHelper(size, size / 5, cssVar('--vp-grid-major'), cssVar('--vp-grid-major'));
  for (const g of [gridMinor, gridMajor]) {
    g.position.set(cx, 0, cz);
    g.material.transparent = true;
    g.material.opacity = g === gridMinor ? 0.55 : 0.8;
    g.material.depthWrite = false;
    g.renderOrder = -1;
    helpers.add(g);
  }
  gridMajor.position.y = 0.001;
  ground.scale.set(size * 2, size * 2, 1);
  ground.position.x = cx;
  ground.position.z = cz;
  gridSpan = size;
  applyEnvVisibility();
}

function applyTheme() {
  renderer.setClearColor(cssVar('--vp-bg'));
  makeGrid(lastBounds);
  if (typeof refreshDimColors === 'function') refreshDimColors();
  requestRender();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ---------- vẽ theo yêu cầu ----------
let needsRender = true;
let lastBounds = null;
const frameHooks = new Set();
function requestRender() { needsRender = true; }
function renderNow() {
  for (const f of frameHooks) f();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
renderer.setAnimationLoop(() => {
  if (orbit.update()) needsRender = true;
  if (!needsRender) return;
  needsRender = false;
  renderNow();
});
orbit.addEventListener('change', requestRender);

function resize() {
  const w = viewportEl.clientWidth, h = viewportEl.clientHeight;
  if (w < 10 || h < 10) return;
  renderer.setSize(w, h, false);
  labelRenderer.setSize(w, h);
  persp.aspect = w / h;
  persp.updateProjectionMatrix();
  updateOrthoFrustum();
  requestRender();
}
function updateOrthoFrustum() {
  const a = Math.max(0.1, viewportEl.clientWidth / Math.max(1, viewportEl.clientHeight));
  ortho.left = -orthoHalf * a; ortho.right = orthoHalf * a; ortho.top = orthoHalf; ortho.bottom = -orthoHalf;
  ortho.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewportEl);

// ---------- giới hạn khung bao ----------
function boundsOf(objs) {
  const b = new THREE.Box3();
  const tmp = new THREE.Box3();
  for (const o of objs) {
    if (!o) continue;
    o.updateWorldMatrix(true, true);
    tmp.setFromObject(o);
    if (!tmp.isEmpty()) b.union(tmp);
  }
  return b;
}
function worldBounds() {
  const visible = world.children.filter((o) => o.visible);
  return boundsOf(visible);
}

function placeSun() {
  const env = project.env;
  const b = lastBounds && !lastBounds.isEmpty() ? lastBounds : new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 5, 10));
  const c = b.getCenter(new THREE.Vector3());
  const r = Math.max(8, b.getSize(new THREE.Vector3()).length() / 2);
  // phương vị đo từ Bắc theo chiều kim đồng hồ; Bắc là -Z, Đông là +X
  const az = env.sunAz * D2R, el = env.sunEl * D2R;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  sun.position.copy(c).addScaledVector(dir, r * 2.2);
  sun.target.position.copy(c);
  const sc = sun.shadow.camera;
  sc.left = -r * 1.15; sc.right = r * 1.15; sc.top = r * 1.15; sc.bottom = -r * 1.15;
  sc.near = 0.5; sc.far = r * 5;
  sc.updateProjectionMatrix();
  sun.castShadow = !!env.shadows;
  requestRender();
}
function applyEnvVisibility() {
  const env = project.env;
  if (gridMinor) gridMinor.visible = gridMajor.visible = env.grid !== false;
  ground.visible = env.shadows !== false;
  requestRender();
}

// ---------- góc nhìn ----------
const VIEW_DIRS = {
  iso: new THREE.Vector3(0.78, 0.62, 1),
  top: new THREE.Vector3(0, 1, 0.0004),
  front: new THREE.Vector3(0, 0.0001, 1),   // nhìn từ phía Nam (+Z) về Bắc
  back: new THREE.Vector3(0, 0.0001, -1),
  right: new THREE.Vector3(1, 0.0001, 0),   // nhìn từ phía Đông
  left: new THREE.Vector3(-1, 0.0001, 0),
};
let currentView = 'iso';

function useCamera(cam) {
  if (camera === cam) return;
  const target = orbit.target.clone();
  const dir = camera.position.clone().sub(target);
  if (cam === ortho) {
    const dist = dir.length();
    orthoHalf = Math.max(1, dist * Math.tan((persp.fov * D2R) / 2));
    ortho.zoom = 1;
    ortho.position.copy(target).addScaledVector(dir.normalize(), Math.max(dist, 200));
    updateOrthoFrustum();
  } else {
    const half = orthoHalf / (ortho.zoom || 1);
    const dist = half / Math.tan((persp.fov * D2R) / 2);
    persp.position.copy(target).addScaledVector(dir.normalize(), dist);
  }
  camera = cam;
  orbit.object = cam;
  gizmo.camera = cam;
  orbit.update();
  requestRender();
}

function setView(name, objs = null) {
  if (name === 'fit') return fitView(objs);
  currentView = name;
  useCamera(name === 'iso' ? persp : ortho);
  fitView(objs, VIEW_DIRS[name]);
  $$('#viewnav [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
}

function fitView(objs = null, dir = null) {
  const list = objs && objs.length ? objs : world.children.filter((o) => o.visible);
  let b = boundsOf(list);
  if (b.isEmpty()) b = new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 3, 5));
  const c = b.getCenter(new THREE.Vector3());
  const r = Math.max(0.5, b.getSize(new THREE.Vector3()).length() / 2);
  const d = (dir ? dir.clone() : camera.position.clone().sub(orbit.target)).normalize();
  orbit.target.copy(c);
  if (camera === persp) {
    const dist = (r / Math.sin((persp.fov * D2R) / 2)) * 1.02;
    persp.position.copy(c).addScaledVector(d, dist);
    persp.near = Math.max(0.02, dist / 800);
    persp.far = dist * 40 + 500;
    persp.updateProjectionMatrix();
  } else {
    orthoHalf = r * 1.08;
    ortho.zoom = 1;
    ortho.position.copy(c).addScaledVector(d, Math.max(400, r * 6));
    updateOrthoFrustum();
  }
  orbit.update();
  requestRender();
}
