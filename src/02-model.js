// =====================================================================
// 02 · Mô hình: vật liệu, nút, lưu/khôi phục, hoàn tác, chọn, cây, thuộc tính
// =====================================================================
const MAT_LIB = {
  default:    { n: 'Mặc định',            c: '#C9CDC8', r: 0.85 },
  wall:       { n: 'Tường trát',          c: '#F6F2EA', r: 0.92 },
  roof:       { n: 'Mái',                 c: '#5B6066', r: 0.8 },
  accent:     { n: 'Cửa chính',           c: '#8A6A42', r: 0.6 },
  wood:       { n: 'Gỗ khung, lam',       c: '#9A6D43', r: 0.6 },
  furWood:    { n: 'Đồ gỗ nội thất',      c: '#8F6A45', r: 0.6 },
  glass:      { n: 'Kính',                c: '#A7C4CC', r: 0.1, o: 0.32, mt: 0.1 },
  glassR:     { n: 'Kính phản quang',     c: '#8FB2BD', r: 0.08, o: 0.4, mt: 0.2 },
  clad:       { n: 'Ốp gỗ ngoài trời',    c: '#7A5638', r: 0.65 },
  ledge:      { n: 'Gờ đá',               c: '#B9AE9B', r: 0.85 },
  metal:      { n: 'Kim loại sơn đen',    c: '#26272A', r: 0.4, mt: 0.6 },
  floorWood:  { n: 'Sàn gỗ',              c: '#B08C66', r: 0.7 },
  floorTile:  { n: 'Sàn gạch',            c: '#CFD0CA', r: 0.6 },
  floorStone: { n: 'Sàn đá',              c: '#B5AFA4', r: 0.75 },
  deck:       { n: 'Sàn gỗ ngoài trời',   c: '#7D6048', r: 0.8 },
  stone:      { n: 'Đá',                  c: '#7F7B73', r: 0.9 },
  concrete:   { n: 'Bê tông',             c: '#8E9590', r: 0.9 },
  fur:        { n: 'Nội thất bọc vải',    c: '#DDD8CC', r: 0.95 },
  green:      { n: 'Cây xanh',            c: '#536B3A', r: 1 },
  hedge:      { n: 'Hàng rào cây',        c: '#3F5A2E', r: 1 },
  trunk:      { n: 'Thân cây',            c: '#6B4F3A', r: 0.9 },
  water:      { n: 'Nước',                c: '#3E7D88', r: 0.05, o: 0.72 },
  lamp:       { n: 'Đèn',                 c: '#FFF4DC', r: 0.5, e: 1 },
  stair:      { n: 'Bậc cầu thang',       c: '#A88B68', r: 0.7 },
};
const KIND = {
  box:    { n: 'Hộp',          ic: 'cube',   prim: true },
  cyl:    { n: 'Trụ tròn',     ic: 'cyl',    prim: true },
  sphere: { n: 'Cầu',          ic: 'sphere', prim: true },
  cone:   { n: 'Nón',          ic: 'cone',   prim: true },
  roof:   { n: 'Mái hai dốc',  ic: 'roof',   prim: true },
  wedge:  { n: 'Mái một dốc',  ic: 'wedge',  prim: true },
  group:  { n: 'Nhóm',         ic: 'group' },
  label:  { n: 'Nhãn',         ic: 'tag' },
  dim:    { n: 'Kích thước',   ic: 'ruler' },
  model:  { n: 'Mô hình nhập', ic: 'model' },
};
const isPrim = (k) => !!(KIND[k] && KIND[k].prim);
const isNode = (o) => !!(o && o.userData && o.userData.k);

const project = { id: null, name: 'Dự án mới', materials: {}, env: { ...ENV_DEFAULT }, source: '' };

// ---------- vật liệu ----------
const matCache = new Map();
function styleMat(m, d) {
  d = d || MAT_LIB.default;
  m.name = d.n || 'Vật liệu';
  m.color.set(d.c || '#cccccc');
  m.roughness = d.r ?? 0.8;
  m.metalness = d.mt ?? 0;
  const o = d.o ?? 1;
  m.transparent = o < 1;
  m.opacity = o;
  m.depthWrite = o >= 0.7;
  m.side = o < 1 ? THREE.DoubleSide : THREE.FrontSide;
  if (d.e) { m.emissive.set(d.c || '#ffffff'); m.emissiveIntensity = 0.85; } else { m.emissive.set(0x000000); m.emissiveIntensity = 1; }
  m.needsUpdate = true;
}
function matFactory(materials) {
  const cache = new Map();
  return (id) => {
    id = id || 'default';
    let m = cache.get(id);
    if (!m) { m = new THREE.MeshStandardMaterial(); styleMat(m, materials[id] || MAT_LIB[id] || MAT_LIB.default); cache.set(id, m); }
    return m;
  };
}
function getMat(id) {
  id = id || 'default';
  let m = matCache.get(id);
  if (!m) { m = new THREE.MeshStandardMaterial(); matCache.set(id, m); styleMat(m, project.materials[id] || MAT_LIB[id] || MAT_LIB.default); }
  return m;
}
function ensureMat(id) {
  if (!project.materials[id]) project.materials[id] = { ...(MAT_LIB[id] || MAT_LIB.default) };
  return id;
}
function refreshMat(id) {
  const m = matCache.get(id);
  if (m) styleMat(m, project.materials[id]);
  updateShadowFlags();
  requestRender();
}
function castsShadow(id) {
  const d = project.materials[id] || MAT_LIB[id];
  return !(d && ((d.o ?? 1) < 0.6 || d.e));
}
function updateShadowFlags() {
  world.traverse((o) => { if (o.isMesh && isPrim(o.userData.k)) o.castShadow = castsShadow(o.userData.m); });
}
function matUsage() {
  const use = {};
  world.traverse((o) => { if (isPrim(o.userData.k)) use[o.userData.m || 'default'] = (use[o.userData.m || 'default'] || 0) + 1; });
  return use;
}

// ---------- hình gốc đơn vị (dùng chung, co giãn theo kích thước) ----------
const GEO = {};
function prismGeo(right) {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.5); s.lineTo(0.5, -0.5); s.lineTo(right ? -0.5 : 0, 0.5); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}
function geo(k) {
  if (GEO[k]) return GEO[k];
  let g;
  switch (k) {
    case 'cyl': g = new THREE.CylinderGeometry(0.5, 0.5, 1, 32); break;
    case 'sphere': g = new THREE.SphereGeometry(0.5, 32, 16); break;
    case 'cone': g = new THREE.ConeGeometry(0.5, 1, 32); break;
    case 'roof': g = prismGeo(false); break;
    case 'wedge': g = prismGeo(true); break;
    default: g = new THREE.BoxGeometry(1, 1, 1);
  }
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return (GEO[k] = g);
}

// ---------- nhãn và kích thước ----------
const cssOf = new WeakMap();      // Object3D -> CSS2DObject
const annotations = new Set();    // nhãn + kích thước đang có trong cảnh
const dimMat = new THREE.LineBasicMaterial({ color: 0xc2410c, depthTest: false, transparent: true });
function refreshDimColors() { dimMat.color.set(cssVar('--dim')); }

function makeLabel(o, text) {
  const div = document.createElement('div');
  div.className = 'lbl3d';
  div.textContent = text || 'Nhãn';
  div.addEventListener('pointerdown', (e) => e.stopPropagation());
  div.addEventListener('click', (e) => { e.stopPropagation(); selectFromUI(o, e.shiftKey); });
  const css = new CSS2DObject(div);
  o.add(css);
  cssOf.set(o, css);
  annotations.add(o);
}
function dimText(v, s = 1) { return fmt(v.length() * s, 2) + ' m'; }
function makeDim(o, v) {
  const vec = new THREE.Vector3().fromArray(v || [1, 0, 0]);
  const L = vec.length() || 1;
  const perp = Math.abs(vec.y) < 0.9 * L ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t = Math.min(0.25, L * 0.06);
  const pts = [0, 0, 0, vec.x, vec.y, vec.z,
    -perp.x * t, -perp.y * t, -perp.z * t, perp.x * t, perp.y * t, perp.z * t,
    vec.x - perp.x * t, vec.y - perp.y * t, vec.z - perp.z * t, vec.x + perp.x * t, vec.y + perp.y * t, vec.z + perp.z * t];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const line = new THREE.LineSegments(g, dimMat);
  line.renderOrder = 998;
  line.raycast = () => {};
  o.add(line);
  const div = document.createElement('div');
  div.className = 'dimtxt';
  div.textContent = dimText(vec);
  div.addEventListener('pointerdown', (e) => e.stopPropagation());
  div.addEventListener('click', (e) => { e.stopPropagation(); selectFromUI(o, e.shiftKey); });
  const css = new CSS2DObject(div);
  css.position.copy(vec).multiplyScalar(0.5);
  o.add(css);
  cssOf.set(o, css);
  annotations.add(o);
}
/** Gỡ nút khỏi cảnh và dọn phần HTML của nhãn (CSS2DRenderer không tự dọn khi gỡ nút cha). */
function disposeNode(o) {
  o.traverse((c) => {
    annotations.delete(c);
    if (c.isCSS2DObject && c.element) c.element.remove();
  });
  if (o.parent) o.parent.remove(o);
}
frameHooks.add(() => {
  const showLabels = project.env.labels !== false;
  for (const o of annotations) {
    const css = cssOf.get(o);
    if (!css) continue;
    let vis = true;
    for (let p = o; p && p !== scene; p = p.parent) if (!p.visible) { vis = false; break; }
    if (vis && o.userData.k === 'label' && !showLabels) vis = false;
    if (vis && sectionOn) { o.getWorldPosition(_v1); if (_v1.y > sectionH + 0.05) vis = false; }
    css.visible = vis;
  }
});
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();

// ---------- mô hình nhập (GLB lưu dạng tài sản hoặc nhúng base64) ----------
const modelCache = new Map();
let gltfLoaderP = null;
function gltfLoader() {
  if (!gltfLoaderP) gltfLoaderP = import('three/addons/loaders/GLTFLoader.js').then((m) => new m.GLTFLoader());
  return gltfLoaderP;
}
async function parseGLB(bytes) {
  const loader = await gltfLoader();
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return loader.parseAsync(buf, '');
}
function loadModelInto(group, d, pending, forExport) {
  const key = d.a ? 'a:' + d.a : 'id:' + (d.id || '') + ':' + (d.b64 ? d.b64.length : 0);
  let p = modelCache.get(key);
  if (!p) {
    p = (async () => {
      let bytes;
      if (d.b64) bytes = bytesFromB64(d.b64);
      else if (d.a) bytes = await fetchAssetBytes(d.a);
      else throw new Error('Mô hình không có dữ liệu');
      const gltf = await parseGLB(bytes);
      return gltf.scene;
    })();
    modelCache.set(key, p);
    p.catch(() => modelCache.delete(key));
  }
  const job = p.then((src) => {
    const inst = src.clone(true);
    inst.traverse((m) => {
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
      if (m.isPoints) { m.layers.set(1); m.material.size = 2.5; m.material.sizeAttenuation = false; m.material.vertexColors = !!m.geometry.attributes.color; m.material.needsUpdate = true; }
    });
    group.add(inst);
    if (!forExport) { requestRender(); updateSelBoxes(); scheduleBoundsRefresh(); }
  }).catch((e) => {
    console.warn('Không nạp được mô hình', e);
    if (forExport) return;
    const ph = new THREE.Mesh(geo('box'), new THREE.MeshBasicMaterial({ color: 0xb3372b, wireframe: true }));
    group.add(ph);
    toast(`Không nạp được mô hình "${d.n || ''}". Dữ liệu có thể đã bị xoá.`, 'err');
    requestRender();
  });
  if (pending) pending.push(job);
}

// ---------- dựng nút từ dữ liệu ----------
/**
 * d: {id,k,n,m,p,r,s,c,t,v,a,b64,h,l}
 * opt.mat: hàm lấy vật liệu (mặc định của dự án) · opt.pending: mảng promise mô hình · opt.forExport: bỏ nhãn
 */
function buildNode(d, opt = {}) {
  if (!d || !KIND[d.k]) return null;
  const k = d.k;
  if (opt.forExport && (k === 'label' || k === 'dim') && !opt.notes) return null;
  if (opt.forExport && d.h) return null;
  const matFn = opt.mat || getMat;
  let o;
  if (isPrim(k)) {
    o = new THREE.Mesh(geo(k), matFn(d.m || 'default'));
    o.castShadow = opt.forExport ? true : castsShadow(d.m || 'default');
    o.receiveShadow = true;
  } else if (k === 'group') {
    o = new THREE.Group();
    for (const c of d.c || []) { const co = buildNode(c, opt); if (co) o.add(co); }
  } else if (k === 'label') {
    o = new THREE.Object3D();
  } else if (k === 'dim') {
    o = new THREE.Object3D();
  } else if (k === 'model') {
    o = new THREE.Group();
  }
  const u = o.userData;
  u.id = d.id || rid();
  u.k = k;
  u.n = d.n || KIND[k].n;
  if (isPrim(k)) u.m = d.m || 'default';
  if (d.l) u.lock = true;
  if (k === 'label') u.t = d.t ?? d.n ?? '';
  if (k === 'dim') u.v = (d.v || [1, 0, 0]).slice(0, 3);
  if (k === 'model') { if (d.a) u.a = d.a; if (d.b64) u.b64 = d.b64; if (d.src) u.src = d.src; }
  o.name = u.n;
  if (d.p) o.position.fromArray(d.p);
  if (d.r) o.rotation.set(d.r[0] || 0, d.r[1] || 0, d.r[2] || 0);
  if (d.s) o.scale.fromArray(d.s);
  if (d.h) o.visible = false;
  if (!opt.forExport) {
    if (k === 'label') makeLabel(o, u.t);
    if (k === 'dim') makeDim(o, u.v);
  }
  if (k === 'model') loadModelInto(o, { ...d, id: u.id }, opt.pending, opt.forExport);
  return o;
}

const r4 = (v) => { const x = Math.round(v * 10000) / 10000; return x === 0 ? 0 : x; };
const r6 = (v) => { const x = Math.round(v * 1e6) / 1e6; return x === 0 ? 0 : x; };
function serNode(o) {
  const u = o.userData;
  const d = { id: u.id, k: u.k };
  if (u.n) d.n = u.n;
  if (u.m) d.m = u.m;
  d.p = [r4(o.position.x), r4(o.position.y), r4(o.position.z)];
  if (o.rotation.x || o.rotation.y || o.rotation.z) d.r = [r6(o.rotation.x), r6(o.rotation.y), r6(o.rotation.z)];
  if (o.scale.x !== 1 || o.scale.y !== 1 || o.scale.z !== 1) d.s = [r4(o.scale.x), r4(o.scale.y), r4(o.scale.z)];
  if (!o.visible) d.h = 1;
  if (u.lock) d.l = 1;
  if (u.k === 'group') d.c = o.children.filter(isNode).map(serNode);
  if (u.k === 'label') d.t = u.t;
  if (u.k === 'dim') d.v = u.v.map(r4);
  if (u.k === 'model') { if (u.a) d.a = u.a; if (u.b64) d.b64 = u.b64; if (u.src) d.src = u.src; }
  return d;
}
function serialize() {
  return {
    format: 'xuong3d', version: 1, app: APP_VERSION, name: project.name, units: 'm',
    source: project.source || undefined,
    materials: project.materials, env: project.env,
    nodes: world.children.filter(isNode).map(serNode),
  };
}
function validDoc(doc) { return doc && typeof doc === 'object' && doc.format === 'xuong3d' && Array.isArray(doc.nodes); }

/** Thay toàn bộ cảnh bằng tài liệu doc. */
function loadDoc(doc, { keepView = false } = {}) {
  if (!validDoc(doc)) throw new Error('File không phải dự án CPT Sao Vàng');
  gizmo.detach();
  setSelection([], { silent: true });
  context = world;
  for (const ch of [...world.children]) disposeNode(ch);
  project.name = doc.name || 'Dự án';
  project.source = doc.source || '';
  project.materials = {};
  for (const [id, m] of Object.entries(doc.materials || {})) {
    if (m && typeof m === 'object') project.materials[id] = { n: String(m.n || id).slice(0, 60), c: /^#[0-9a-f]{6}$/i.test(m.c) ? m.c : '#cccccc', r: +m.r || 0.8, ...(m.o != null ? { o: clamp(+m.o, 0.05, 1) } : {}), ...(m.mt ? { mt: +m.mt } : {}), ...(m.e ? { e: 1 } : {}) };
  }
  ensureMat('default');
  for (const [id, m] of matCache) styleMat(m, project.materials[id] || MAT_LIB[id] || MAT_LIB.default);
  project.env = { ...ENV_DEFAULT, ...(doc.env || {}) };
  for (const n of doc.nodes) { const o = buildNode(n); if (o) world.add(o); }
  indexNodes();
  $('#proj-name').value = project.name;
  refreshBounds();
  if (!keepView) setView('iso');
  updateCtxUI();
  scheduleTree();
  renderProps();
  updateStats();
  requestRender();
}

// ---------- chỉ mục nút ----------
const nodeById = new Map();
let nodeCount = 0;
function indexNodes() {
  nodeById.clear();
  nodeCount = 0;
  world.traverse((o) => { if (o !== world && isNode(o)) { nodeById.set(o.userData.id, o); nodeCount++; } });
}
function isDescendant(o, anc) { for (let p = o; p; p = p.parent) if (p === anc) return true; return false; }
function pathOf(o) {
  const names = [];
  for (let p = o.parent; p && p !== world; p = p.parent) names.unshift(p.userData.n);
  return names.join(' › ');
}
function chainVisible(o) { for (let p = o; p && p !== scene; p = p.parent) if (!p.visible) return false; return true; }

let boundsTimer = 0;
function refreshBounds() {
  lastBounds = worldBounds();
  makeGrid(lastBounds.isEmpty() ? null : lastBounds);
  placeSun();
  updateSectionRange();
}
function scheduleBoundsRefresh() { clearTimeout(boundsTimer); boundsTimer = setTimeout(refreshBounds, 400); }

// ---------- lịch sử hoàn tác ----------
const history = { undo: [], redo: [], cur: null, limit: 60 };
function snapshot() { return JSON.stringify(serialize()); }
function resetHistory() { history.undo = []; history.redo = []; history.cur = snapshot(); updateUndoUI(); }
/** Gọi SAU mỗi thay đổi: ghi một bước hoàn tác và đánh dấu cần lưu. */
function checkpoint(label) {
  const s = snapshot();
  if (s === history.cur) return false;
  history.undo.push({ s: history.cur, label });
  if (history.undo.length > history.limit) history.undo.shift();
  history.redo = [];
  history.cur = s;
  afterChange();
  return true;
}
function restoreSnap(s) {
  const ids = selected.map((o) => o.userData.id);
  const ctxId = context !== world ? context.userData.id : null;
  loadDoc(JSON.parse(s), { keepView: true });
  const c = ctxId && nodeById.get(ctxId);
  if (c) context = c;
  setSelection(ids.map((id) => nodeById.get(id)).filter((o) => o && o.parent === context));
  updateCtxUI();
}
function undo() {
  const e = history.undo.pop();
  if (!e) return;
  history.redo.push({ s: history.cur, label: e.label });
  history.cur = e.s;
  restoreSnap(e.s);
  afterChange(false);
  toast('Đã hoàn tác: ' + e.label);
}
function redo() {
  const e = history.redo.pop();
  if (!e) return;
  history.undo.push({ s: history.cur, label: e.label });
  history.cur = e.s;
  restoreSnap(e.s);
  afterChange(false);
  toast('Đã làm lại: ' + e.label);
}
function updateUndoUI() {
  const u = $('#btn-undo'), r = $('#btn-redo');
  u.disabled = !history.undo.length;
  r.disabled = !history.redo.length;
  u.title = history.undo.length ? `Hoàn tác: ${history.undo.at(-1).label} (Ctrl+Z)` : 'Hoàn tác (Ctrl+Z)';
  r.title = history.redo.length ? `Làm lại: ${history.redo.at(-1).label} (Ctrl+Y)` : 'Làm lại (Ctrl+Y)';
}
function afterChange(dirty = true) {
  indexNodes();
  updateUndoUI();
  scheduleTree();
  updateStats();
  scheduleBoundsRefresh();
  updateSelBoxes();
  requestRender();
  if (dirty) markDirty();
}

// ---------- chọn đối tượng ----------
let selected = [];
let context = world;
const selHelpers = [];
let ctxHelper = null;
const pivot = new THREE.Object3D();
scene.add(pivot);

function setSelection(list, { silent = false } = {}) {
  selected = [...new Set(list.filter((o) => isNode(o)))];
  for (const h of selHelpers) { helpers.remove(h); h.geometry.dispose(); }
  selHelpers.length = 0;
  for (const o of annotations) { const c = cssOf.get(o); if (c) c.element.classList.toggle('on', selected.includes(o)); }
  const color = cssVar('--sel');
  for (const o of selected.slice(0, 150)) {
    if (o.userData.k === 'label' || o.userData.k === 'dim') continue;
    const h = new THREE.BoxHelper(o, color);
    h.material.depthTest = false;
    h.material.transparent = true;
    h.renderOrder = 999;
    helpers.add(h);
    h.userData.target = o;
    selHelpers.push(h);
  }
  attachGizmo();
  if (silent) return;
  for (const o of selected) for (let p = o.parent; p && p !== world; p = p.parent) expanded.add(p.userData.id);
  scheduleTree(true);
  renderProps();
  updateStatusSel();
  requestRender();
}
function updateSelBoxes() {
  for (const h of selHelpers) h.update();
  if (ctxHelper) ctxHelper.update();
}
function selectFromUI(o, add = false) {
  if (!o) return;
  const parent = o.parent || world;
  if (parent !== context) setContext(parent, { keepSel: true });
  if (add) {
    const has = selected.includes(o);
    setSelection(has ? selected.filter((x) => x !== o) : [...selected.filter((x) => x.parent === o.parent), o]);
  } else setSelection([o]);
}
function setContext(g, { keepSel = false } = {}) {
  context = g && g !== scene ? g : world;
  if (!keepSel) setSelection([]);
  updateCtxUI();
}
function updateCtxUI() {
  if (ctxHelper) { helpers.remove(ctxHelper); ctxHelper.geometry.dispose(); ctxHelper = null; }
  const bar = $('#ctx-bar');
  if (context === world) { bar.hidden = true; requestRender(); return; }
  const path = [];
  for (let p = context; p && p !== world; p = p.parent) path.unshift(p.userData.n);
  $('#ctx-text').textContent = 'Đang sửa trong: ' + path.join(' › ');
  bar.hidden = false;
  ctxHelper = new THREE.BoxHelper(context, cssVar('--accent'));
  ctxHelper.material.depthTest = false;
  ctxHelper.material.transparent = true;
  ctxHelper.material.opacity = 0.7;
  ctxHelper.renderOrder = 997;
  helpers.add(ctxHelper);
  requestRender();
}
function exitContext() {
  if (context === world) return;
  const g = context;
  context = g.parent && g.parent !== scene ? g.parent : world;
  setSelection([g]);
  updateCtxUI();
}
function enterGroup(g) {
  if (!g || g.userData.k !== 'group') return;
  expanded.add(g.userData.id);
  setContext(g);
  scheduleTree();
}

// ---------- tay nắm biến đổi ----------
const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.setSize(0.85);
const gizmoHelper = gizmo.getHelper ? gizmo.getHelper() : gizmo;
scene.add(gizmoHelper);
let tool = 'move';
let snapOn = true;
const SNAP_STEPS = [0.01, 0.05, 0.1, 0.5, 1];
const SNAP_LABEL = ['1cm', '5cm', '10cm', '50cm', '1m'];
let snapIdx = 1;
function snapStep() { return snapOn ? SNAP_STEPS[snapIdx] : 0; }
function applySnap() {
  const s = snapOn ? SNAP_STEPS[snapIdx] : null;
  gizmo.setTranslationSnap(s);
  gizmo.setRotationSnap(snapOn ? 15 * D2R : null);
  gizmo.setScaleSnap(snapOn ? s : null);
  const b = $('#btn-snap');
  b.setAttribute('aria-pressed', String(snapOn));
  b.querySelector('.num').textContent = snapOn ? SNAP_LABEL[snapIdx] : 'Tắt';
  b.title = snapOn ? `Bắt điểm: bước ${SNAP_LABEL[snapIdx]}, góc 15°. Bấm để đổi bước, giữ Alt khi kéo để tạm tắt.` : 'Bắt điểm đang tắt. Bấm để bật.';
}
function attachGizmo() {
  gizmo.detach();
  if (!['move', 'rotate', 'scale'].includes(tool)) { requestRender(); return; }
  const list = selected.filter((o) => !o.userData.lock);
  if (!list.length || list.length !== selected.length) { requestRender(); return; }
  gizmo.setMode(tool === 'move' ? 'translate' : tool);
  gizmo.setSpace(tool === 'move' ? 'world' : 'local');
  if (list.length === 1) gizmo.attach(list[0]);
  else {
    const b = boundsOf(list);
    b.getCenter(pivot.position);
    pivot.position.y = b.min.y;
    pivot.rotation.set(0, 0, 0);
    pivot.scale.set(1, 1, 1);
    pivot.updateMatrixWorld(true);
    gizmo.attach(pivot);
  }
  requestRender();
}
let dragStart = null;
gizmo.addEventListener('dragging-changed', (e) => {
  orbit.enabled = !e.value;
  if (e.value) {
    pivot.updateMatrixWorld(true);
    dragStart = { pivotInv: pivot.matrixWorld.clone().invert(), mats: selected.map((o) => { o.updateWorldMatrix(true, false); return o.matrixWorld.clone(); }) };
  } else {
    dragStart = null;
    for (const o of selected) {
      for (const ax of ['x', 'y', 'z']) if (Math.abs(o.scale[ax]) < 0.001) o.scale[ax] = 0.001 * Math.sign(o.scale[ax] || 1);
    }
    const lbl = { translate: 'Di chuyển', rotate: 'Xoay', scale: 'Co giãn' }[gizmo.mode] || 'Biến đổi';
    checkpoint(lbl + ' ' + selLabel());
    if (gizmo.object === pivot) attachGizmo();
    renderProps();
  }
});
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();
gizmo.addEventListener('objectChange', () => {
  if (gizmo.object === pivot && dragStart) {
    pivot.updateMatrixWorld(true);
    _m1.multiplyMatrices(pivot.matrixWorld, dragStart.pivotInv);
    selected.forEach((o, i) => {
      _m2.multiplyMatrices(_m1, dragStart.mats[i]);
      o.parent.updateWorldMatrix(true, false);
      _m3.copy(o.parent.matrixWorld).invert();
      _m2.premultiply(_m3);
      _m2.decompose(o.position, o.quaternion, o.scale);
    });
  }
  updateSelBoxes();
  livePropsUpdate();
  requestRender();
});
gizmo.addEventListener('change', requestRender);
window.addEventListener('keydown', (e) => { if (e.key === 'Alt' && gizmo.dragging) { gizmo.setTranslationSnap(null); gizmo.setRotationSnap(null); gizmo.setScaleSnap(null); } });
window.addEventListener('keyup', (e) => { if (e.key === 'Alt') applySnap(); });

function selLabel() {
  if (!selected.length) return '';
  if (selected.length === 1) return selected[0].userData.n;
  return selected.length + ' đối tượng';
}

// ---------- chọn bằng tia ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function setRay(clientX, clientY) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
}
/** Trúng mặt đầu tiên nhìn thấy được (bỏ đối tượng ẩn và phần trên mặt cắt). */
function rayHits(clientX, clientY) {
  setRay(clientX, clientY);
  const hits = raycaster.intersectObject(world, true);
  return hits.filter((h) => chainVisible(h.object) && !(sectionOn && h.point.y > sectionH + 1e-4));
}
function nodeOf(obj) { let o = obj; while (o && !isNode(o)) o = o.parent; return o; }
function resolveSelectable(obj) {
  let o = nodeOf(obj);
  if (!o) return null;
  if (!isDescendant(o, context)) return null;
  while (o.parent && o.parent !== context) o = o.parent;
  return o.parent === context ? o : null;
}
function pickNode(clientX, clientY) {
  const hits = rayHits(clientX, clientY);
  for (const pass of [0, 1]) {
    for (const h of hits) {
      const n = resolveSelectable(h.object);
      if (n && !n.userData.lock) return { node: n, hit: h };
    }
    if (pass === 0 && context !== world && hits.length) { setContext(world, { keepSel: true }); continue; }
    break;
  }
  return { node: null, hit: hits[0] || null };
}

// ---------- cây đối tượng ----------
const expanded = new Set();
let treeQuery = '';
let treeRaf = 0, treeScroll = false;
const treeEl = $('#tree');
function scheduleTree(scrollToSel = false) {
  treeScroll = treeScroll || scrollToSel;
  if (treeRaf) return;
  treeRaf = requestAnimationFrame(() => { treeRaf = 0; renderTree(); });
}
function rowHTML(o, depth, path) {
  const u = o.userData;
  const isG = u.k === 'group';
  const n = isG ? o.children.reduce((a, c) => a + (isNode(c) ? 1 : 0), 0) : 0;
  const sel = selected.includes(o);
  const exp = expanded.has(u.id);
  return `<div class="trow${sel ? ' sel' : ''}${o === context ? ' ctx' : ''}${o.visible ? '' : ' hid'}" role="treeitem" data-id="${esc(u.id)}" aria-level="${depth + 1}"${isG ? ` aria-expanded="${exp}"` : ''} aria-selected="${sel}" style="--d:${depth}">`
    + `<button class="caret${isG ? '' : ' none'}" data-act="toggle" type="button" tabindex="-1" aria-label="${exp ? 'Đóng' : 'Mở'} nhóm">${icon('chev')}</button>`
    + icon((KIND[u.k] || KIND.box).ic, 'ic tkind')
    + `<span class="tname">${esc(u.n)}</span>`
    + (path ? `<span class="tpath">${esc(path)}</span>` : '')
    + (isG ? `<span class="tcount">${n}</span>` : '')
    + `<button class="tbtn${o.visible ? '' : ' on'}" data-act="vis" type="button" tabindex="-1" aria-label="${o.visible ? 'Ẩn' : 'Hiện'} ${esc(u.n)}">${icon(o.visible ? 'eye' : 'eyeoff')}</button>`
    + `<button class="tbtn${u.lock ? ' on' : ''}" data-act="lock" type="button" tabindex="-1" aria-label="${u.lock ? 'Mở khoá' : 'Khoá'} ${esc(u.n)}">${icon(u.lock ? 'lock' : 'unlock')}</button></div>`;
}
function renderTree() {
  const parts = [];
  if (treeQuery) {
    const q = treeQuery.toLowerCase().normalize('NFC');
    let shown = 0, total = 0;
    world.traverse((o) => {
      if (o === world || !isNode(o)) return;
      if (!String(o.userData.n).toLowerCase().includes(q)) return;
      total++;
      if (shown < 300) { parts.push(rowHTML(o, 0, pathOf(o))); shown++; }
    });
    if (total > shown) parts.push(`<div class="empty">Còn ${fmtInt(total - shown)} kết quả. Gõ cụ thể hơn để thu hẹp.</div>`);
    if (!total) parts.push('<div class="empty">Không có đối tượng nào khớp.</div>');
  } else {
    const walk = (p, depth) => {
      for (const ch of p.children) {
        if (!isNode(ch)) continue;
        parts.push(rowHTML(ch, depth));
        if (ch.userData.k === 'group' && expanded.has(ch.userData.id)) walk(ch, depth + 1);
      }
    };
    walk(world, 0);
    if (!parts.length) parts.push('<div class="empty">Chưa có đối tượng. Bấm Thêm, vẽ tường, hoặc mở một mẫu nhà trong thẻ Dự án.</div>');
  }
  treeEl.innerHTML = parts.join('');
  $('#tree-count').textContent = fmtInt(nodeCount);
  if (treeScroll) {
    treeScroll = false;
    const first = selected[0] && treeEl.querySelector(`[data-id="${CSS.escape(selected[0].userData.id)}"]`);
    if (first) first.scrollIntoView({ block: 'nearest' });
  }
}
treeEl.addEventListener('click', (e) => {
  const row = e.target.closest('.trow');
  if (!row) return;
  const o = nodeById.get(row.dataset.id);
  if (!o) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'toggle') {
    expanded.has(o.userData.id) ? expanded.delete(o.userData.id) : expanded.add(o.userData.id);
    scheduleTree();
    return;
  }
  if (act === 'vis') {
    o.visible = !o.visible;
    if (!o.visible && selected.includes(o)) setSelection(selected.filter((x) => x !== o));
    checkpoint((o.visible ? 'Hiện ' : 'Ẩn ') + o.userData.n);
    return;
  }
  if (act === 'lock') {
    o.userData.lock = !o.userData.lock;
    checkpoint((o.userData.lock ? 'Khoá ' : 'Mở khoá ') + o.userData.n);
    attachGizmo();
    renderProps();
    return;
  }
  selectFromUI(o, e.shiftKey || e.metaKey || e.ctrlKey);
});
treeEl.addEventListener('dblclick', (e) => {
  const row = e.target.closest('.trow');
  const o = row && nodeById.get(row.dataset.id);
  if (!o) return;
  if (o.userData.k === 'group') enterGroup(o);
  else setView('fit', [o]);
});
$('#tree-search').addEventListener('input', debounce((e) => { treeQuery = e.target.value.trim(); scheduleTree(); }, 160));

// ---------- giá trị hiển thị (toạ độ thế giới: X Đông, Y Nam, Z cao) ----------
function worldPos(o) { o.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); }
function uiPos(o) {
  const p = worldPos(o);
  let z = p.y;
  if (isPrim(o.userData.k)) { const b = boundsOf([o]); if (!b.isEmpty()) z = b.min.y; }
  return { x: p.x, y: p.z, z };
}
function setUiPos(o, x, y, z) {
  const cur = uiPos(o);
  const p = worldPos(o);
  p.x += (Number.isFinite(x) ? x : cur.x) - cur.x;
  p.z += (Number.isFinite(y) ? y : cur.y) - cur.y;
  p.y += (Number.isFinite(z) ? z : cur.z) - cur.z;
  o.parent.updateWorldMatrix(true, false);
  o.position.copy(o.parent.worldToLocal(p));
}
function setDims(o, dx, dy, dz) {
  const bottom = uiPos(o).z;
  if (Number.isFinite(dx) && dx > 0) o.scale.x = dx;
  if (Number.isFinite(dy) && dy > 0) o.scale.z = dy;
  if (Number.isFinite(dz) && dz > 0) o.scale.y = dz;
  o.updateMatrixWorld(true);
  setUiPos(o, NaN, NaN, bottom);
}

// ---------- bảng thuộc tính ----------
const propsEl = $('#panel-props');
function field(label, f, value, { unit = '', type = 'num', attrs = '' } = {}) {
  const v = type === 'num' ? fmt(value, 3) : esc(value);
  return `<label class="fld"><span>${label}${unit ? ' (' + unit + ')' : ''}</span><input class="inp${type === 'num' ? ' num' : ''}" data-f="${f}" id="pf-${f}" type="text" ${type === 'num' ? 'inputmode="decimal"' : ''} value="${v}" ${attrs} autocomplete="off"></label>`;
}
function matOptions(cur, withMixed = false) {
  const ids = Object.keys(project.materials).sort((a, b) => project.materials[a].n.localeCompare(project.materials[b].n, 'vi'));
  let h = withMixed ? `<option value="" ${cur ? '' : 'selected'}>Giữ nguyên (nhiều vật liệu)</option>` : '';
  for (const id of ids) h += `<option value="${esc(id)}" ${id === cur ? 'selected' : ''}>${esc(project.materials[id].n)}</option>`;
  h += '<option value="__new">＋ Vật liệu mới…</option>';
  return h;
}
function descendantsPrims(o) { const out = []; o.traverse((c) => { if (isPrim(c.userData.k)) out.push(c); }); return out; }
function sharedMat(list) {
  const ids = new Set();
  for (const o of list) for (const p of descendantsPrims(o)) ids.add(p.userData.m);
  return ids.size === 1 ? [...ids][0] : '';
}

function renderProps() {
  if (!propsEl) return;
  if (!selected.length) { propsEl.innerHTML = sceneOverviewHTML(); return; }
  if (selected.length > 1) { propsEl.innerHTML = multiHTML(); return; }
  propsEl.innerHTML = singleHTML(selected[0]);
}
function singleHTML(o) {
  const u = o.userData, k = u.k, prim = isPrim(k);
  const pos = uiPos(o);
  const b = boundsOf([o]);
  const size = b.isEmpty() ? new THREE.Vector3() : b.getSize(new THREE.Vector3());
  const path = pathOf(o);
  let h = `<div class="sec"><h2>${icon(KIND[k].ic)}<span>${esc(KIND[k].n)}</span><span class="sp"></span>${u.lock ? '<span class="chip warn">Đã khoá</span>' : ''}</h2>`;
  h += field('Tên', 'name', u.n, { type: 'text' });
  if (path) h += `<p class="note">Nằm trong: ${esc(path)}</p>`;
  if (k === 'label') h += field('Chữ hiển thị', 'text', u.t, { type: 'text' });
  h += '</div>';
  h += `<div class="sec"><h2>Vị trí</h2><div class="grid3">${field('X', 'x', pos.x, { unit: 'm' })}${field('Y', 'y', pos.y, { unit: 'm' })}${field(prim ? 'Z đáy' : 'Z gốc', 'z', pos.z, { unit: 'm' })}</div>`;
  if (k === 'dim') h += `<p class="note">Chiều dài đo: <b class="num">${dimText(new THREE.Vector3().fromArray(u.v), o.scale.x)}</b></p>`;
  h += '</div>';
  if (prim) {
    h += `<div class="sec"><h2>Kích thước</h2><div class="grid3">${field('Dài X', 'dx', Math.abs(o.scale.x), { unit: 'm' })}${field('Rộng Y', 'dy', Math.abs(o.scale.z), { unit: 'm' })}${field('Cao Z', 'dz', Math.abs(o.scale.y), { unit: 'm' })}</div>`;
  } else if (k === 'group' || k === 'model') {
    h += `<div class="sec"><h2>Kích thước</h2><dl class="kv"><dt>Khối bao</dt><dd>${fmt(size.x, 2)} × ${fmt(size.z, 2)} × ${fmt(size.y, 2)} m</dd>${k === 'group' ? `<dt>Số đối tượng con</dt><dd>${fmtInt(o.children.filter(isNode).length)}</dd>` : ''}</dl>`;
    h += `<div class="grid2">${field('Tỉ lệ', 'scale', o.scale.x * 100, { unit: '%' })}</div>`;
  } else h += '<div class="sec">';
  if (k !== 'label' && k !== 'dim') {
    h += `<div class="grid3">${field('Xoay ngang', 'rot', o.rotation.y / D2R, { unit: '°' })}</div>`;
    h += `<details class="adv"><summary>Nghiêng</summary><div class="grid3" style="margin-top:6px">${field('Quanh X', 'tx', o.rotation.x / D2R, { unit: '°' })}${field('Quanh Y', 'tz', o.rotation.z / D2R, { unit: '°' })}</div></details>`;
  }
  h += '</div>';
  if (prim || k === 'group') {
    const cur = prim ? u.m : sharedMat([o]);
    h += `<div class="sec"><h2>Vật liệu</h2><label class="fld"><span>${k === 'group' ? 'Áp cho mọi khối trong nhóm' : 'Vật liệu'}</span><select class="inp" data-f="mat" id="pf-mat">${matOptions(cur, k === 'group')}</select></label>`;
    if (cur && project.materials[cur]) {
      const m = project.materials[cur];
      const cnt = matUsage()[cur] || 0;
      h += `<div class="row"><input type="color" class="sw" data-f="color" id="pf-color" value="${esc(m.c.toLowerCase())}" aria-label="Màu vật liệu"><label class="fld" style="flex:1"><span>Độ trong suốt</span><input type="range" data-f="op" id="pf-op" min="0.05" max="1" step="0.05" value="${m.o ?? 1}"></label></div>`;
      h += `<p class="note">Đổi màu sẽ đổi cho cả ${fmtInt(cnt)} khối dùng "${esc(m.n)}".${prim && cnt > 1 ? ' <button class="btn sm" type="button" data-a="uniqueMat">Tách vật liệu riêng</button>' : ''}</p>`;
    }
    h += '</div>';
  }
  h += `<div class="sec"><h2>Thao tác</h2><div class="row">`;
  h += `<button class="btn sm" type="button" data-a="dup">${icon('copy')}Nhân bản</button>`;
  h += `<button class="btn sm" type="button" data-a="array">Nhân theo dãy…</button>`;
  if (k === 'group') h += `<button class="btn sm" type="button" data-a="enter">Vào nhóm</button><button class="btn sm" type="button" data-a="ungroup">Tách nhóm</button>`;
  h += `<button class="btn sm" type="button" data-a="drop">${icon('down')}Đặt xuống nền</button>`;
  h += `<button class="btn sm" type="button" data-a="focus">${icon('focus')}Phóng tới</button>`;
  h += `<button class="btn sm" type="button" data-a="hide">${icon('eyeoff')}Ẩn</button>`;
  h += `<button class="btn sm" type="button" data-a="lock">${icon(u.lock ? 'unlock' : 'lock')}${u.lock ? 'Mở khoá' : 'Khoá'}</button>`;
  h += `<button class="btn sm danger" type="button" data-a="del">${icon('trash')}Xoá</button>`;
  h += '</div></div>';
  return h;
}
function multiHTML() {
  const b = boundsOf(selected);
  const size = b.getSize(new THREE.Vector3());
  const cur = sharedMat(selected);
  let h = `<div class="sec"><h2>${icon('layers')}<span>Đã chọn ${selected.length} đối tượng</span></h2><dl class="kv"><dt>Khối bao</dt><dd>${fmt(size.x, 2)} × ${fmt(size.z, 2)} × ${fmt(size.y, 2)} m</dd><dt>Đáy thấp nhất</dt><dd>${fmt(b.min.y, 2)} m</dd></dl><p class="note">Giữ Shift khi bấm để thêm hoặc bớt đối tượng.</p></div>`;
  h += `<div class="sec"><h2>Vật liệu</h2><label class="fld"><span>Áp cho tất cả</span><select class="inp" data-f="mat" id="pf-mat">${matOptions(cur, true)}</select></label></div>`;
  h += `<div class="sec"><h2>Thao tác</h2><div class="row"><button class="btn sm pri" type="button" data-a="group">${icon('group')}Gộp thành nhóm</button><button class="btn sm" type="button" data-a="dup">${icon('copy')}Nhân bản</button><button class="btn sm" type="button" data-a="drop">${icon('down')}Đặt xuống nền</button><button class="btn sm" type="button" data-a="focus">${icon('focus')}Phóng tới</button><button class="btn sm" type="button" data-a="hide">${icon('eyeoff')}Ẩn</button><button class="btn sm danger" type="button" data-a="del">${icon('trash')}Xoá</button></div></div>`;
  return h;
}
function sceneOverviewHTML() {
  const b = lastBounds && !lastBounds.isEmpty() ? lastBounds : null;
  const size = b ? b.getSize(new THREE.Vector3()) : null;
  const use = matUsage();
  const env = project.env;
  let h = `<div class="sec"><h2>${icon('cube')}<span>${esc(project.name)}</span></h2><dl class="kv"><dt>Đối tượng</dt><dd>${fmtInt(nodeCount)}</dd>`;
  if (size) h += `<dt>Khu đất (Đông × Nam)</dt><dd>${fmt(size.x, 1)} × ${fmt(size.z, 1)} m</dd><dt>Cao độ</dt><dd>${fmt(b.min.y, 2)} → ${fmt(b.max.y, 2)} m</dd>`;
  h += `</dl>${project.source ? `<p class="note">${esc(project.source)}</p>` : ''}<p class="note">Bấm một đối tượng để sửa. Bấm đúp vào nhóm (ví dụ "Tầng 2") để sửa bên trong nhóm.</p></div>`;
  h += `<div class="sec"><h2>${icon('sun')}<span>Hiển thị</span></h2>`;
  h += `<label class="chk"><input type="checkbox" data-f="env.shadows" id="pf-env-shadows" ${env.shadows !== false ? 'checked' : ''}>Bóng đổ</label>`;
  h += `<label class="chk"><input type="checkbox" data-f="env.grid" id="pf-env-grid" ${env.grid !== false ? 'checked' : ''}>Lưới nền 1 m</label>`;
  h += `<label class="chk"><input type="checkbox" data-f="env.labels" id="pf-env-labels" ${env.labels !== false ? 'checked' : ''}>Tên phòng và nhãn</label>`;
  h += `<label class="fld"><span>Hướng nắng: <b class="num" id="pv-az">${Math.round(env.sunAz)}°</b> tính từ hướng Bắc</span><input type="range" data-f="env.sunAz" id="pf-env-az" min="0" max="360" step="5" value="${env.sunAz}"></label>`;
  h += `<label class="fld"><span>Độ cao mặt trời: <b class="num" id="pv-el">${Math.round(env.sunEl)}°</b></span><input type="range" data-f="env.sunEl" id="pf-env-el" min="5" max="88" step="1" value="${env.sunEl}"></label></div>`;
  h += `<div class="sec"><h2>Vật liệu<span class="sp"></span><button class="btn sm" type="button" data-a="newMat">${icon('plus')}Thêm</button></h2>`;
  const ids = Object.keys(project.materials).sort((a, b2) => (use[b2] || 0) - (use[a] || 0));
  for (const id of ids) {
    const m = project.materials[id];
    h += `<div class="mat-row" data-mat="${esc(id)}"><input type="color" class="sw" data-f="mcolor" value="${esc(m.c.toLowerCase())}" aria-label="Màu ${esc(m.n)}"><input class="inp" data-f="mname" value="${esc(m.n)}" aria-label="Tên vật liệu"><input class="inp num" data-f="mop" value="${fmt((m.o ?? 1) * 100, 0)}" inputmode="numeric" aria-label="Độ đục phần trăm" title="Độ đục (%)"><span class="cnt" title="Số khối dùng">${fmtInt(use[id] || 0)}</span></div>`;
  }
  h += '<p class="note">Cột thứ ba là độ đục (%): 100 là đặc, càng nhỏ càng trong.</p></div>';
  return h;
}
function livePropsUpdate() {
  if (selected.length !== 1) return;
  const o = selected[0];
  const pos = uiPos(o);
  const setv = (f, v) => { const el = $('#pf-' + f); if (el && document.activeElement !== el) el.value = fmt(v, 3); };
  setv('x', pos.x); setv('y', pos.y); setv('z', pos.z);
  if (isPrim(o.userData.k)) { setv('dx', Math.abs(o.scale.x)); setv('dy', Math.abs(o.scale.z)); setv('dz', Math.abs(o.scale.y)); }
  if (o.userData.k === 'group' || o.userData.k === 'model') setv('scale', o.scale.x * 100);
  setv('rot', o.rotation.y / D2R);
}

propsEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input.inp')) { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape' && e.target.matches('input.inp')) { e.target.blur(); renderProps(); }
});
propsEl.addEventListener('input', (e) => {
  const f = e.target.dataset.f;
  if (!f) return;
  const env = project.env;
  if (f === 'env.sunAz') { env.sunAz = +e.target.value; $('#pv-az').textContent = Math.round(env.sunAz) + '°'; placeSun(); }
  if (f === 'env.sunEl') { env.sunEl = +e.target.value; $('#pv-el').textContent = Math.round(env.sunEl) + '°'; placeSun(); }
  if (f === 'color' || f === 'op') {
    const id = $('#pf-mat')?.value || (selected[0] && selected[0].userData.m);
    const m = project.materials[id];
    if (!m) return;
    if (f === 'color') m.c = e.target.value.toUpperCase();
    else { const v = +e.target.value; if (v >= 0.999) delete m.o; else m.o = v; }
    refreshMat(id);
  }
  if (f === 'mcolor') {
    const id = e.target.closest('[data-mat]').dataset.mat;
    project.materials[id].c = e.target.value.toUpperCase();
    refreshMat(id);
  }
});
propsEl.addEventListener('change', (e) => {
  const f = e.target.dataset.f;
  if (!f) return;
  const o = selected[0];
  const v = num(e.target.value);
  const env = project.env;
  if (f.startsWith('env.')) {
    const key = f.slice(4);
    if (e.target.type === 'checkbox') env[key] = e.target.checked;
    if (key === 'shadows') { placeSun(); applyEnvVisibility(); }
    if (key === 'grid') applyEnvVisibility();
    checkpoint('Đổi cách hiển thị');
    requestRender();
    return;
  }
  if (f === 'mcolor' || f === 'mname' || f === 'mop') {
    const id = e.target.closest('[data-mat]').dataset.mat;
    const m = project.materials[id];
    if (f === 'mname') m.n = e.target.value.trim().slice(0, 60) || m.n;
    if (f === 'mop') { const p = clamp(Number.isFinite(v) ? v : 100, 5, 100) / 100; if (p >= 0.999) delete m.o; else m.o = p; }
    refreshMat(id);
    checkpoint('Sửa vật liệu ' + m.n);
    renderProps();
    return;
  }
  if (f === 'color' || f === 'op') {
    const id = $('#pf-mat')?.value;
    checkpoint('Sửa vật liệu ' + (project.materials[id]?.n || ''));
    return;
  }
  if (f === 'mat') {
    let id = e.target.value;
    if (!id) return;
    if (id === '__new') { newMaterialDialog((nid) => { applyMaterial(selected, nid); }); renderProps(); return; }
    applyMaterial(selected, id);
    return;
  }
  if (!o) return;
  const u = o.userData;
  switch (f) {
    case 'name': u.n = e.target.value.trim().slice(0, 80) || KIND[u.k].n; o.name = u.n; if (u.k === 'label' && !u.t) cssOf.get(o).element.textContent = u.n; break;
    case 'text': u.t = e.target.value.slice(0, 120); cssOf.get(o).element.textContent = u.t; break;
    case 'x': setUiPos(o, v, NaN, NaN); break;
    case 'y': setUiPos(o, NaN, v, NaN); break;
    case 'z': setUiPos(o, NaN, NaN, v); break;
    case 'dx': setDims(o, v, NaN, NaN); break;
    case 'dy': setDims(o, NaN, v, NaN); break;
    case 'dz': setDims(o, NaN, NaN, v); break;
    case 'scale': if (v > 0) { const s = v / 100; const z0 = uiPos(o).z; o.scale.set(s, s, s); o.updateMatrixWorld(true); setUiPos(o, NaN, NaN, z0); } break;
    case 'rot': if (Number.isFinite(v)) o.rotation.y = v * D2R; break;
    case 'tx': if (Number.isFinite(v)) o.rotation.x = v * D2R; break;
    case 'tz': if (Number.isFinite(v)) o.rotation.z = v * D2R; break;
    default: return;
  }
  checkpoint('Sửa ' + u.n);
  updateSelBoxes();
  renderProps();
  requestRender();
});
propsEl.addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  runAction(a);
});
function applyMaterial(list, id) {
  ensureMat(id);
  let n = 0;
  for (const o of list) for (const p of descendantsPrims(o)) { p.userData.m = id; p.material = getMat(id); n++; }
  updateShadowFlags();
  checkpoint(`Áp vật liệu ${project.materials[id].n} cho ${n} khối`);
  renderProps();
}
function newMaterialDialog(onDone) {
  openDialog('Vật liệu mới', `
    <label class="fld"><span>Tên vật liệu</span><input class="inp" id="nm-name" value="Vật liệu mới" autocomplete="off"></label>
    <div class="row"><input type="color" class="sw" id="nm-color" value="#b7a58a" aria-label="Màu"><label class="fld" style="flex:1"><span>Độ đục (%)</span><input class="inp num" id="nm-op" value="100" inputmode="numeric"></label></div>`,
  [{ label: 'Huỷ' }, { label: 'Tạo vật liệu', pri: true, run: () => {
    const id = 'm' + rid(6);
    const op = clamp(num($('#nm-op').value) || 100, 5, 100) / 100;
    project.materials[id] = { n: $('#nm-name').value.trim().slice(0, 60) || 'Vật liệu mới', c: $('#nm-color').value.toUpperCase(), r: 0.8, ...(op < 1 ? { o: op } : {}) };
    if (onDone) onDone(id); else { checkpoint('Thêm vật liệu'); renderProps(); }
  } }]);
}

function updateStatusSel() {
  const el = $('#st-sel');
  if (!selected.length) { el.textContent = context === world ? 'Chưa chọn' : 'Trong nhóm ' + context.userData.n; return; }
  if (selected.length === 1) { const o = selected[0]; const p = pathOf(o); el.textContent = 'Đã chọn: ' + o.userData.n + (p ? ' (' + p + ')' : ''); return; }
  el.textContent = 'Đã chọn ' + selected.length + ' đối tượng';
}
let statsTimer = 0;
function updateStats() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    let tris = 0;
    world.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry;
      tris += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
    });
    $('#st-stats').textContent = `${fmtInt(nodeCount)} đối tượng · ${fmtInt(tris)} tam giác`;
  }, 200);
}

// ---------- hộp thoại dùng chung ----------
const dlg = $('#dlg');
function openDialog(title, bodyHTML, buttons = [{ label: 'Đóng' }], { wide = false } = {}) {
  dlg.style.width = wide ? 'min(860px, calc(100vw - 32px))' : '';
  dlg.innerHTML = `<div class="dlg-h"><h2>${esc(title)}</h2><button class="tb" type="button" data-close aria-label="Đóng">${icon('close')}</button></div><div class="dlg-b">${bodyHTML}</div>${buttons.length ? `<div class="dlg-f">${buttons.map((b, i) => `<button class="btn${b.pri ? ' pri' : ''}${b.danger ? ' danger' : ''}" type="button" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>` : ''}`;
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.querySelectorAll('[data-i]').forEach((btn) => {
    btn.onclick = async () => {
      const b = buttons[+btn.dataset.i];
      if (b.run) { const keep = await b.run(); if (keep === false) return; }
      dlg.close();
    };
  });
  if (!dlg.open) dlg.showModal();
  const first = dlg.querySelector('.dlg-b input, .dlg-b select, .dlg-b textarea');
  if (first) first.focus();
  return dlg;
}
