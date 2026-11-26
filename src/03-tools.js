// =====================================================================
// 03 · Công cụ: chọn, vẽ tường/sàn, đo, thêm khối, mặt cắt, phím tắt, nhập/xuất
// =====================================================================
const cv = renderer.domElement;
const hintEl = $('#hint');
const DRAW_TOOLS = ['wall', 'slab', 'measure'];
const drawCfg = lsGet('xuong3d.draw', { h: 3.3, t: 0.2, elev: 0, slabT: 0.2 });
const draw = { pts: [], typed: '', cursor: null, preview: null, previewLbl: null };

// điểm bám
const snapMarker = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0x2f7d4f, depthTest: false, transparent: true, opacity: 0.95 }));
snapMarker.renderOrder = 1000;
snapMarker.visible = false;
helpers.add(snapMarker);
frameHooks.add(() => {
  if (!snapMarker.visible) return;
  const d = camera === persp ? camera.position.distanceTo(snapMarker.position) : (orthoHalf / (ortho.zoom || 1)) * 2;
  snapMarker.scale.setScalar(Math.max(0.02, d * 0.006));
});

function setTool(t) {
  if (DRAW_TOOLS.includes(tool) && tool !== t) cancelDraw();
  tool = t;
  $$('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  cv.style.cursor = DRAW_TOOLS.includes(t) ? 'crosshair' : '';
  renderHint();
  attachGizmo();
}
function renderHint() {
  if (!DRAW_TOOLS.includes(tool)) { hintEl.hidden = true; return; }
  let h = '';
  if (tool === 'wall') {
    h = `<b>Vẽ tường</b><span>${draw.pts.length ? 'Bấm điểm tiếp theo, hoặc gõ chiều dài rồi Enter.' : 'Bấm điểm đầu tường.'} Esc để dừng.</span>`
      + `<label>Cao <input class="inp num" id="dw-h" value="${fmt(drawCfg.h)}" inputmode="decimal"> m</label>`
      + `<label>Dày <input class="inp num" id="dw-t" value="${fmt(drawCfg.t)}" inputmode="decimal"> m</label>`
      + `<label>Cao độ đáy <input class="inp num" id="dw-elev" value="${fmt(drawCfg.elev)}" inputmode="decimal"> m</label>`;
  } else if (tool === 'slab') {
    h = `<b>Vẽ sàn</b><span>${draw.pts.length ? 'Bấm góc đối diện.' : 'Bấm góc thứ nhất của sàn.'}</span>`
      + `<label>Dày <input class="inp num" id="dw-st" value="${fmt(drawCfg.slabT)}" inputmode="decimal"> m</label>`
      + `<label>Mặt sàn ở cao độ <input class="inp num" id="dw-elev" value="${fmt(drawCfg.elev)}" inputmode="decimal"> m</label>`;
  } else {
    h = `<b>Đo kích thước</b><span>${draw.pts.length ? 'Bấm điểm thứ hai.' : 'Bấm điểm thứ nhất. Điểm sẽ bám vào góc khối gần con trỏ.'}</span>`;
  }
  if (draw.typed) h += `<span class="livelen">Dài ${esc(draw.typed)} m ↵</span>`;
  hintEl.innerHTML = h;
  hintEl.hidden = false;
}
hintEl.addEventListener('change', (e) => {
  const v = num(e.target.value);
  if (!Number.isFinite(v)) return;
  if (e.target.id === 'dw-h' && v > 0) drawCfg.h = v;
  if (e.target.id === 'dw-t' && v > 0) drawCfg.t = v;
  if (e.target.id === 'dw-st' && v > 0) drawCfg.slabT = v;
  if (e.target.id === 'dw-elev') drawCfg.elev = v;
  lsSet('xuong3d.draw', drawCfg);
  updateDrawPreview();
});
hintEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); e.stopPropagation(); });

const drawPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function planePoint(cx, cy, elev) {
  setRay(cx, cy);
  drawPlane.constant = -elev;
  const p = new THREE.Vector3();
  return raycaster.ray.intersectPlane(drawPlane, p) ? p : null;
}
function toScreen(v) {
  const r = cv.getBoundingClientRect();
  const p = v.clone().project(camera);
  return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, z: p.z };
}
/** Đỉnh hoặc trung điểm cạnh gần con trỏ nhất trên mặt vừa trúng. */
function nearestVertex(hit, cx, cy, px = 14) {
  if (!hit || !hit.face || !hit.object.geometry) return null;
  const g = hit.object.geometry, pos = g.attributes.position;
  if (!pos) return null;
  const vs = [hit.face.a, hit.face.b, hit.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(hit.object.matrixWorld));
  const cands = [...vs, vs[0].clone().lerp(vs[1], 0.5), vs[1].clone().lerp(vs[2], 0.5), vs[2].clone().lerp(vs[0], 0.5)];
  let best = null, bd = px;
  cands.forEach((v, i) => {
    const s = toScreen(v);
    const d = Math.hypot(s.x - cx, s.y - cy);
    if (d < bd) { bd = d; best = { p: v, kind: i < 3 ? 'vertex' : 'mid' }; }
  });
  return best;
}
function snapGrid(v) {
  const s = snapStep();
  if (!s) return v;
  v.x = Math.round(v.x / s) * s;
  v.z = Math.round(v.z / s) * s;
  return v;
}
/** Điểm vẽ: bám đỉnh khối → lưới; khóa góc 0/90° so với điểm trước (giữ Shift để vẽ tự do). */
function drawPoint(e, keep3d = false) {
  const elev = drawCfg.elev;
  let res = null;
  if (snapOn && !e.shiftKey) {
    const hits = rayHits(e.clientX, e.clientY);
    const v = hits.length ? nearestVertex(hits[0], e.clientX, e.clientY) : null;
    if (v) res = { p: keep3d ? v.p.clone() : new THREE.Vector3(v.p.x, elev, v.p.z), kind: v.kind };
    else if (keep3d && hits.length) res = { p: hits[0].point.clone(), kind: 'face' };
  }
  if (!res) {
    const p = planePoint(e.clientX, e.clientY, keep3d ? 0 : elev);
    if (!p) return null;
    res = { p: snapGrid(p), kind: 'grid' };
  }
  const last = draw.pts.at(-1);
  if (last && !e.shiftKey && res.kind === 'grid' && tool !== 'slab') {
    const dx = res.p.x - last.x, dz = res.p.z - last.z;
    const ang = Math.atan2(dz, dx) / D2R;
    const near = Math.round(ang / 90) * 90;
    if (Math.abs(ang - near) < 6) {
      const L = Math.hypot(dx, dz);
      res.p.x = last.x + Math.cos(near * D2R) * L;
      res.p.z = last.z + Math.sin(near * D2R) * L;
      if (snapStep()) { const s = snapStep(); const Ls = Math.round(L / s) * s; res.p.x = last.x + Math.cos(near * D2R) * Ls; res.p.z = last.z + Math.sin(near * D2R) * Ls; }
      res.kind = 'axis';
    }
  }
  return res;
}
const previewMat = new THREE.MeshBasicMaterial({ color: 0x0d5661, transparent: true, opacity: 0.35, depthWrite: false });
function clearPreview() {
  if (draw.preview) { helpers.remove(draw.preview); draw.preview.geometry.dispose(); draw.preview = null; }
  if (draw.previewLbl) { draw.previewLbl.element.remove(); helpers.remove(draw.previewLbl); draw.previewLbl = null; }
}
function previewLabel(text, at) {
  if (!draw.previewLbl) {
    const div = document.createElement('div');
    div.className = 'livelen';
    draw.previewLbl = new CSS2DObject(div);
    helpers.add(draw.previewLbl);
  }
  draw.previewLbl.element.textContent = text;
  draw.previewLbl.position.copy(at);
}
function updateDrawPreview() {
  const a = draw.pts.at(-1), b = draw.cursor;
  if (!a || !b) { clearPreview(); requestRender(); return; }
  previewMat.color.set(cssVar('--accent'));
  if (tool === 'measure') {
    if (draw.preview) { helpers.remove(draw.preview); draw.preview.geometry.dispose(); }
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    draw.preview = new THREE.Line(g, dimMat);
    draw.preview.renderOrder = 998;
    helpers.add(draw.preview);
    previewLabel(fmt(a.distanceTo(b), 2) + ' m', a.clone().lerp(b, 0.5));
  } else {
    if (!draw.preview) { draw.preview = new THREE.Mesh(geo('box').clone(), previewMat); draw.preview.renderOrder = 996; helpers.add(draw.preview); }
    const m = draw.preview;
    if (tool === 'wall') {
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
      m.scale.set(Math.max(0.01, L + drawCfg.t), drawCfg.h, drawCfg.t);
      m.position.set((a.x + b.x) / 2, drawCfg.elev + drawCfg.h / 2, (a.z + b.z) / 2);
      m.rotation.set(0, -Math.atan2(dz, dx), 0);
      previewLabel(fmt(L, 2) + ' m', new THREE.Vector3(m.position.x, drawCfg.elev + drawCfg.h + 0.2, m.position.z));
    } else {
      const sx = Math.abs(b.x - a.x), sz = Math.abs(b.z - a.z);
      m.scale.set(Math.max(0.01, sx), drawCfg.slabT, Math.max(0.01, sz));
      m.position.set((a.x + b.x) / 2, drawCfg.elev - drawCfg.slabT / 2, (a.z + b.z) / 2);
      m.rotation.set(0, 0, 0);
      previewLabel(`${fmt(sx, 2)} × ${fmt(sz, 2)} m`, new THREE.Vector3(m.position.x, drawCfg.elev + 0.2, m.position.z));
    }
  }
  requestRender();
}
function cancelDraw() {
  draw.pts = [];
  draw.typed = '';
  draw.cursor = null;
  clearPreview();
  snapMarker.visible = false;
  renderHint();
  requestRender();
}
/** Thêm nút vào nhóm đang sửa theo vị trí và hướng trong thế giới. */
function addToContext(o, worldPosV, worldYaw = null) {
  context.updateWorldMatrix(true, false);
  context.add(o);
  o.position.copy(context.worldToLocal(worldPosV.clone()));
  if (worldYaw !== null) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, worldYaw, 0));
    const cq = context.getWorldQuaternion(new THREE.Quaternion()).invert();
    o.quaternion.copy(cq.multiply(q));
  }
  return o;
}
function commitPoint(p) {
  if (tool === 'wall') {
    const a = draw.pts.at(-1);
    draw.pts.push(p.clone());
    if (a) {
      const dx = p.x - a.x, dz = p.z - a.z, L = Math.hypot(dx, dz);
      if (L > 0.01) {
        const o = buildNode({ k: 'box', n: 'Tường', m: ensureMat('wall'), s: [L + drawCfg.t, drawCfg.h, drawCfg.t] });
        addToContext(o, new THREE.Vector3((a.x + p.x) / 2, drawCfg.elev + drawCfg.h / 2, (a.z + p.z) / 2), -Math.atan2(dz, dx));
        checkpoint(`Vẽ tường ${fmt(L, 2)} m`);
      } else draw.pts.pop();
    }
  } else if (tool === 'slab') {
    if (!draw.pts.length) { draw.pts.push(p.clone()); }
    else {
      const a = draw.pts[0];
      const sx = Math.abs(p.x - a.x), sz = Math.abs(p.z - a.z);
      if (sx > 0.01 && sz > 0.01) {
        const o = buildNode({ k: 'box', n: 'Sàn', m: ensureMat('floorTile'), s: [sx, drawCfg.slabT, sz] });
        addToContext(o, new THREE.Vector3((a.x + p.x) / 2, drawCfg.elev - drawCfg.slabT / 2, (a.z + p.z) / 2));
        checkpoint(`Vẽ sàn ${fmt(sx, 2)} × ${fmt(sz, 2)} m`);
        setSelection([o]);
      }
      draw.pts = [];
      clearPreview();
    }
  } else if (tool === 'measure') {
    if (!draw.pts.length) draw.pts.push(p.clone());
    else {
      const a = draw.pts[0];
      if (a.distanceTo(p) > 0.001) {
        context.updateWorldMatrix(true, false);
        const la = context.worldToLocal(a.clone()), lb = context.worldToLocal(p.clone());
        const o = buildNode({ k: 'dim', n: 'Kích thước ' + fmt(a.distanceTo(p), 2) + ' m', v: lb.clone().sub(la).toArray().map(r4), p: la.toArray() });
        context.add(o);
        checkpoint('Ghi kích thước');
      }
      draw.pts = [];
      clearPreview();
    }
  }
  renderHint();
  updateDrawPreview();
}

// ---------- con trỏ trên khung 3D ----------
let down = null;
cv.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, b: e.button, gizmo: gizmo.dragging || gizmo.axis !== null };
  if (DRAW_TOOLS.includes(tool) && e.button === 2) { e.preventDefault(); }
});
cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (DRAW_TOOLS.includes(tool) && draw.pts.length) { draw.pts = []; clearPreview(); renderHint(); } });
cv.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6;
  const d = down;
  down = null;
  if (moved || d.b !== 0 || d.gizmo || gizmo.dragging) return;
  if (pinPick && pinPick(e)) return;
  if (DRAW_TOOLS.includes(tool)) {
    const r = drawPoint(e, tool === 'measure');
    if (r) commitPoint(r.p);
    return;
  }
  const { node } = pickNode(e.clientX, e.clientY);
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    if (!node) return;
    setSelection(selected.includes(node) ? selected.filter((x) => x !== node) : [...selected.filter((x) => x.parent === node.parent), node]);
  } else setSelection(node ? [node] : []);
});
cv.addEventListener('dblclick', (e) => {
  if (DRAW_TOOLS.includes(tool)) { if (tool === 'wall') { draw.pts = []; clearPreview(); renderHint(); } return; }
  const { node } = pickNode(e.clientX, e.clientY);
  if (node && node.userData.k === 'group') {
    enterGroup(node);
    const inner = pickNode(e.clientX, e.clientY).node;
    if (inner) setSelection([inner]);
  } else if (!node && context !== world) exitContext();
});
let moveRaf = 0, lastMove = null;
cv.addEventListener('pointermove', (e) => {
  lastMove = e;
  if (moveRaf) return;
  moveRaf = requestAnimationFrame(() => {
    moveRaf = 0;
    const ev = lastMove;
    if (DRAW_TOOLS.includes(tool)) {
      const r = drawPoint(ev, tool === 'measure');
      if (r) {
        draw.cursor = r.p;
        snapMarker.position.copy(r.p);
        snapMarker.visible = true;
        snapMarker.material.color.set(r.kind === 'vertex' ? '#2f7d4f' : r.kind === 'mid' ? '#1f6fb2' : r.kind === 'axis' ? '#c2410c' : cssVar('--accent'));
        updateDrawPreview();
        setCursorStatus(r.p);
      }
      return;
    }
    const hits = rayHits(ev.clientX, ev.clientY);
    const p = hits[0] ? hits[0].point : planePoint(ev.clientX, ev.clientY, 0);
    setCursorStatus(p);
  });
});
cv.addEventListener('pointerleave', () => { if (snapMarker.visible) { snapMarker.visible = false; requestRender(); } });
function setCursorStatus(p) {
  $('#st-cursor').textContent = p ? `X ${fmt(p.x, 2)} · Y ${fmt(p.z, 2)} · Z ${fmt(p.y, 2)}` : 'X – · Y – · Z –';
}

// ---------- thêm khối ----------
function placePoint() {
  const t = orbit.target.clone();
  let base = 0;
  if (context !== world) { const b = boundsOf([context]); if (!b.isEmpty()) base = b.min.y; }
  t.y = base;
  t.x = Math.round(t.x * 2) / 2;
  t.z = Math.round(t.z * 2) / 2;
  return t;
}
function genWindow(w = 1.2, h = 1.4, sill = 0.9, f = 0.06, dpt = 0.08) {
  ensureMat('wood'); ensureMat('glass');
  return { k: 'group', n: 'Cửa sổ', c: [
    { k: 'box', n: 'Khung trên', m: 'wood', p: [0, sill + h - f / 2, 0], s: [w, f, dpt] },
    { k: 'box', n: 'Khung dưới', m: 'wood', p: [0, sill + f / 2, 0], s: [w, f, dpt] },
    { k: 'box', n: 'Khung trái', m: 'wood', p: [-w / 2 + f / 2, sill + h / 2, 0], s: [f, h, dpt] },
    { k: 'box', n: 'Khung phải', m: 'wood', p: [w / 2 - f / 2, sill + h / 2, 0], s: [f, h, dpt] },
    { k: 'box', n: 'Đố giữa', m: 'wood', p: [0, sill + h / 2, 0], s: [f * 0.7, h - 2 * f, dpt * 0.8] },
    { k: 'box', n: 'Kính', m: 'glass', p: [0, sill + h / 2, 0], s: [w - 2 * f, h - 2 * f, 0.012] },
  ] };
}
function genDoor(w = 0.9, h = 2.2) {
  ensureMat('accent'); ensureMat('wood');
  const f = 0.06;
  return { k: 'group', n: 'Cửa đi', c: [
    { k: 'box', n: 'Cánh cửa', m: 'accent', p: [0, h / 2, 0], s: [w - 2 * f, h - f, 0.045] },
    { k: 'box', n: 'Khung trên', m: 'wood', p: [0, h - f / 2, 0], s: [w, f, 0.1] },
    { k: 'box', n: 'Khung trái', m: 'wood', p: [-w / 2 + f / 2, h / 2, 0], s: [f, h, 0.1] },
    { k: 'box', n: 'Khung phải', m: 'wood', p: [w / 2 - f / 2, h / 2, 0], s: [f, h, 0.1] },
  ] };
}
function genStairs(width = 1.2, rise = 3.3, steps = 19, run = 0.27) {
  ensureMat('stair');
  const r = rise / steps;
  const c = [];
  for (let i = 0; i < steps; i++) {
    const hh = (i + 1) * r;
    c.push({ k: 'box', n: 'Bậc ' + (i + 1), m: 'stair', p: [0, hh / 2, -(i * run + run / 2)], s: [width, hh, run] });
  }
  return { k: 'group', n: `Cầu thang ${steps} bậc`, c };
}
function genTree(h = 5, crown = 1.6) {
  ensureMat('trunk'); ensureMat('green');
  return { k: 'group', n: 'Cây', c: [
    { k: 'cyl', n: 'Thân cây', m: 'trunk', p: [0, (h * 0.6) / 2, 0], s: [0.22, h * 0.6, 0.22] },
    { k: 'sphere', n: 'Tán cây', m: 'green', p: [0, h - crown, 0], s: [crown * 2, crown * 1.8, crown * 2] },
  ] };
}
const ADD_ITEMS = [
  { key: 'box', ic: 'cube', n: 'Hộp', d: () => ({ k: 'box', n: 'Hộp', m: ensureMat('default'), s: [1, 1, 1] }) },
  { key: 'wallp', ic: 'wall', n: 'Tường 4 m', small: 'Cao 3,3 m, dày 0,2 m', d: () => ({ k: 'box', n: 'Tường', m: ensureMat('wall'), s: [4, 3.3, 0.2] }) },
  { key: 'slabp', ic: 'slab', n: 'Sàn 5 × 5 m', small: 'Dày 0,2 m', d: () => ({ k: 'box', n: 'Sàn', m: ensureMat('floorTile'), s: [5, 0.2, 5] }) },
  { key: 'column', ic: 'column', n: 'Cột vuông', small: '0,3 × 0,3 × 3,3 m', d: () => ({ k: 'box', n: 'Cột', m: ensureMat('concrete'), s: [0.3, 3.3, 0.3] }) },
  { key: 'cyl', ic: 'cyl', n: 'Cột tròn', small: 'Đường kính 0,4 m', d: () => ({ k: 'cyl', n: 'Cột tròn', m: ensureMat('concrete'), s: [0.4, 3.3, 0.4] }) },
  { key: 'sphere', ic: 'sphere', n: 'Cầu', d: () => ({ k: 'sphere', n: 'Cầu', m: ensureMat('default'), s: [1, 1, 1] }) },
  { key: 'cone', ic: 'cone', n: 'Nón', d: () => ({ k: 'cone', n: 'Nón', m: ensureMat('default'), s: [1, 1.5, 1] }) },
  { key: 'roof', ic: 'roof', n: 'Mái hai dốc', small: 'Dài 8 m, nhịp 6 m', d: () => ({ k: 'roof', n: 'Mái hai dốc', m: ensureMat('roof'), s: [8, 2, 6] }) },
  { key: 'wedge', ic: 'wedge', n: 'Mái một dốc, ram dốc', d: () => ({ k: 'wedge', n: 'Mái một dốc', m: ensureMat('roof'), s: [4, 1, 3] }) },
  { key: 'window', ic: 'window', n: 'Cửa sổ', small: '1,2 × 1,4 m, bệ 0,9 m', d: () => genWindow() },
  { key: 'door', ic: 'door', n: 'Cửa đi', small: '0,9 × 2,2 m', d: () => genDoor() },
  { key: 'stairs', ic: 'stairs', n: 'Cầu thang', small: '19 bậc, cao 3,3 m', d: () => genStairs() },
  { key: 'tree', ic: 'tree', n: 'Cây', small: 'Cao 5 m', d: () => genTree() },
  { key: 'label', ic: 'tag', n: 'Nhãn chữ', small: 'Ghi tên phòng, ghi chú', d: () => ({ k: 'label', n: 'Ghi chú', t: 'Ghi chú', p: [0, 1.5, 0] }) },
];
function addItem(key) {
  const it = ADD_ITEMS.find((x) => x.key === key);
  if (!it) return;
  const d = it.d();
  const o = buildNode(d);
  const p = placePoint();
  if (isPrim(d.k)) p.y += (d.s ? d.s[1] : 1) / 2;
  if (d.k === 'label') p.y += 1.5;
  addToContext(o, p);
  checkpoint('Thêm ' + it.n.toLowerCase());
  setSelection([o]);
  if (tool === 'select' || DRAW_TOOLS.includes(tool)) setTool('move');
}

// ---------- thao tác trên đối tượng đã chọn ----------
function reId(d) { d.id = rid(); for (const c of d.c || []) reId(c); return d; }
function duplicate(list = selected, offset = new THREE.Vector3(1, 0, 0)) {
  const out = [];
  for (const o of list) {
    const d = reId(serNode(o));
    const c = buildNode(d);
    o.parent.add(c);
    const wp = worldPos(o).add(offset);
    c.position.copy(o.parent.worldToLocal(wp));
    out.push(c);
  }
  return out;
}
function dropDown(o) {
  const b = boundsOf([o]);
  if (b.isEmpty()) return;
  const c = b.getCenter(new THREE.Vector3());
  const ray = new THREE.Raycaster(new THREE.Vector3(c.x, b.min.y - 0.001, c.z), new THREE.Vector3(0, -1, 0));
  const hits = ray.intersectObject(world, true).filter((h) => chainVisible(h.object) && !isDescendant(h.object, o));
  const target = hits.length ? hits[0].point.y : 0;
  const p = worldPos(o);
  p.y += target - b.min.y;
  o.position.copy(o.parent.worldToLocal(p));
}
function runAction(a) {
  const list = selected.slice();
  switch (a) {
    case 'dup': {
      if (!list.length) return;
      const out = duplicate(list);
      checkpoint('Nhân bản ' + selLabel());
      setSelection(out);
      if (tool === 'select') setTool('move');
      break;
    }
    case 'array': {
      if (!list.length) return;
      openDialog('Nhân theo dãy', `<p class="note">Tạo thêm các bản sao cách đều nhau. Khoảng cách tính theo trục bản vẽ: X hướng Đông, Y hướng Nam, Z lên cao.</p>
        <div class="grid2"><label class="fld"><span>Số bản sao thêm</span><input class="inp num" id="ar-n" value="4" inputmode="numeric"></label></div>
        <div class="grid3"><label class="fld"><span>Cách X (m)</span><input class="inp num" id="ar-x" value="3" inputmode="decimal"></label><label class="fld"><span>Cách Y (m)</span><input class="inp num" id="ar-y" value="0" inputmode="decimal"></label><label class="fld"><span>Cách Z (m)</span><input class="inp num" id="ar-z" value="0" inputmode="decimal"></label></div>`,
      [{ label: 'Huỷ' }, { label: 'Tạo dãy', pri: true, run: () => {
        const n = clamp(Math.round(num($('#ar-n').value) || 0), 1, 200);
        const off = new THREE.Vector3(num($('#ar-x').value) || 0, num($('#ar-z').value) || 0, num($('#ar-y').value) || 0);
        const made = [];
        for (let i = 1; i <= n; i++) made.push(...duplicate(list, off.clone().multiplyScalar(i)));
        checkpoint(`Nhân ${n} bản theo dãy`);
        setSelection([...list, ...made]);
      } }]);
      break;
    }
    case 'enter': if (list[0]) enterGroup(list[0]); break;
    case 'group': {
      if (list.length < 1) return;
      const parent = list[0].parent;
      if (list.some((o) => o.parent !== parent)) { toast('Chỉ gộp được các đối tượng cùng một nhóm.'); return; }
      const g = buildNode({ k: 'group', n: 'Nhóm mới' });
      const b = boundsOf(list);
      const base = b.getCenter(new THREE.Vector3());
      base.y = b.min.y;
      parent.add(g);
      parent.updateWorldMatrix(true, false);
      g.position.copy(parent.worldToLocal(base));
      g.updateMatrixWorld(true);
      for (const o of list) g.attach(o);
      checkpoint('Gộp nhóm ' + list.length + ' đối tượng');
      setSelection([g]);
      break;
    }
    case 'ungroup': {
      const g = list[0];
      if (!g || g.userData.k !== 'group') return;
      const parent = g.parent;
      const kids = g.children.filter(isNode);
      for (const k of kids) parent.attach(k);
      disposeNode(g);
      checkpoint('Tách nhóm ' + g.userData.n);
      setSelection(kids);
      break;
    }
    case 'drop': for (const o of list) dropDown(o); checkpoint('Đặt xuống ' + selLabel()); renderProps(); break;
    case 'focus': setView('fit', list.length ? list : null); break;
    case 'hide': for (const o of list) o.visible = false; setSelection([]); checkpoint('Ẩn đối tượng'); break;
    case 'showAll': world.traverse((o) => { if (isNode(o)) o.visible = true; }); checkpoint('Hiện tất cả'); break;
    case 'lock': { const v = !list.every((o) => o.userData.lock); for (const o of list) o.userData.lock = v; checkpoint(v ? 'Khoá đối tượng' : 'Mở khoá đối tượng'); attachGizmo(); renderProps(); break; }
    case 'del': {
      if (!list.length) return;
      const lbl = selLabel();
      for (const o of list) disposeNode(o);
      setSelection([]);
      checkpoint('Xoá ' + lbl);
      toast('Đã xoá ' + lbl, 'info', 5000, { label: 'Hoàn tác', run: undo });
      break;
    }
    case 'uniqueMat': {
      const o = list[0];
      if (!o || !isPrim(o.userData.k)) return;
      const src = project.materials[o.userData.m] || MAT_LIB.default;
      const id = 'm' + rid(6);
      project.materials[id] = { ...src, n: (src.n + ' riêng').slice(0, 60) };
      o.userData.m = id;
      o.material = getMat(id);
      checkpoint('Tách vật liệu riêng');
      renderProps();
      break;
    }
    case 'newMat': newMaterialDialog(); break;
    case 'selectAll': setSelection(context.children.filter((o) => isNode(o) && o.visible && !o.userData.lock)); break;
  }
}

// ---------- mặt cắt ngang ----------
let sectionOn = false, sectionH = 1.2;
const sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.2);
function setSection(on) {
  sectionOn = on;
  renderer.clippingPlanes = on ? [sectionPlane] : [];
  $('#section-ov').hidden = !on;
  $('#btn-section').setAttribute('aria-pressed', String(on));
  if (on) { updateSectionRange(); setSectionH(sectionH); }
  requestRender();
}
function setSectionH(h) {
  sectionH = h;
  sectionPlane.constant = h;
  $('#section-h').value = h;
  $('#section-val').textContent = fmt(h, 2) + ' m';
  requestRender();
}
function updateSectionRange() {
  const b = lastBounds && !lastBounds.isEmpty() ? lastBounds : null;
  const s = $('#section-h');
  s.min = b ? Math.floor(b.min.y) : 0;
  s.max = b ? Math.ceil(b.max.y + 0.5) : 10;
  if (!sectionOn) return;
  const levels = world.children.filter((o) => isNode(o) && o.userData.k === 'group' && o.visible && /^(tầng|tang|lầu|level|floor)/i.test(o.userData.n));
  const box = $('#section-levels');
  box.innerHTML = levels.slice(0, 8).map((g) => {
    const lb = boundsOf([g]);
    return `<button class="btn sm" type="button" data-cut="${lb.min.y + 1.2}">${esc(g.userData.n)}</button>`;
  }).join('') + `<button class="btn sm" type="button" data-cutview="1">Nhìn mặt bằng</button>`;
}
$('#section-h').addEventListener('input', (e) => setSectionH(+e.target.value));
$('#section-levels').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.cut) setSectionH(+b.dataset.cut);
  if (b.dataset.cutview) setView('top');
});

// ---------- menu thả ----------
let openMenuEl = null;
function closeMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
function showMenu(anchor, html, onPick) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = html;
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = clamp(r.left, 8, innerWidth - w - 8) + 'px';
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  m.addEventListener('click', (e) => {
    const it = e.target.closest('[data-v]');
    if (!it) return;
    if (it.matches('input')) return;
    onPick(it.dataset.v, m);
    if (!it.dataset.keep) closeMenu();
  });
  openMenuEl = m;
  m.querySelector('.mi')?.focus();
}
document.addEventListener('pointerdown', (e) => { if (openMenuEl && !openMenuEl.contains(e.target) && !e.target.closest('[aria-haspopup]')) closeMenu(); });

$('#btn-add').addEventListener('click', (e) => {
  showMenu(e.currentTarget, `<h3>Thêm vào ${context === world ? 'bản vẽ' : 'nhóm ' + esc(context.userData.n)}</h3>` + ADD_ITEMS.map((it) => `<button class="mi" role="menuitem" type="button" data-v="${it.key}">${icon(it.ic)}<span>${esc(it.n)}${it.small ? `<small>${esc(it.small)}</small>` : ''}</span></button>`).join(''), (v) => addItem(v));
});
$('#btn-view').addEventListener('click', (e) => {
  showMenu(e.currentTarget, `<h3>Góc nhìn</h3>
    <button class="mi" type="button" data-v="iso">Phối cảnh 3D<span class="kbd">0</span></button>
    <button class="mi" type="button" data-v="top">Mặt bằng (nhìn từ trên)<span class="kbd">7</span></button>
    <button class="mi" type="button" data-v="front">Mặt đứng phía Nam<span class="kbd">1</span></button>
    <button class="mi" type="button" data-v="back">Mặt đứng phía Bắc</button>
    <button class="mi" type="button" data-v="right">Mặt đứng phía Đông<span class="kbd">3</span></button>
    <button class="mi" type="button" data-v="left">Mặt đứng phía Tây</button>
    <button class="mi" type="button" data-v="fit">Vừa khung<span class="kbd">F</span></button>
    <button class="mi" type="button" data-v="proj">${camera === ortho ? 'Chuyển sang phối cảnh' : 'Chuyển sang hình chiếu song song'}<span class="kbd">5</span></button>
    <button class="mi" type="button" data-v="showAll">Hiện mọi đối tượng đã ẩn</button>`, (v) => {
    if (v === 'proj') useCamera(camera === ortho ? persp : ortho);
    else if (v === 'showAll') runAction('showAll');
    else setView(v);
  });
});
$('#viewnav').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
$('#btn-section').addEventListener('click', () => setSection(!sectionOn));
$('#btn-snap').addEventListener('click', () => {
  if (!snapOn) { snapOn = true; snapIdx = 1; } else if (snapIdx < SNAP_STEPS.length - 1) snapIdx++; else snapOn = false;
  applySnap();
});
$$('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('#btn-undo').addEventListener('click', undo);
$('#btn-redo').addEventListener('click', redo);
$('#ctx-exit').addEventListener('click', exitContext);
$('#btn-import').addEventListener('click', () => $('#file-in').click());
$('#file-in').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) importFiles(f); e.target.value = ''; });
viewportEl.addEventListener('dragover', (e) => { e.preventDefault(); });
viewportEl.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });
$('#btn-export').addEventListener('click', (e) => {
  const has = selected.length > 0;
  showMenu(e.currentTarget, `<h3>Xuất file</h3>
    ${has ? `<label class="mi chk" data-v="only" data-keep="1"><input type="checkbox" id="ex-only"> Chỉ phần đang chọn (${esc(selLabel())})</label>` : ''}
    <button class="mi" type="button" data-v="glb">${icon('cube')}<span>GLB<small>Blender, web, Windows 3D Viewer</small></span></button>
    <button class="mi" type="button" data-v="obj">${icon('cube')}<span>OBJ + MTL<small>SketchUp, 3ds Max, Rhino</small></span></button>
    <button class="mi" type="button" data-v="dxf">${icon('cube')}<span>DXF 3D<small>AutoCAD, mỗi vật liệu một lớp</small></span></button>
    <button class="mi" type="button" data-v="stl">${icon('cube')}<span>STL<small>In 3D, trục Z hướng lên</small></span></button>
    <button class="mi" type="button" data-v="png">${icon('image')}<span>Ảnh PNG khung nhìn</span></button>
    <button class="mi" type="button" data-v="json">${icon('folder')}<span>File dự án .json<small>Mở lại đầy đủ trong CPT Sao Vàng</small></span></button>
    <p class="note" style="margin:6px 8px">GLB, OBJ, DXF, STL được nén trong file .zip.</p>`, (v, m) => {
    if (v === 'only') return;
    const only = !!m.querySelector('#ex-only')?.checked;
    exportAs(v, { onlySelected: only });
  });
});
$('#btn-keys').addEventListener('click', showKeys);
$('#proj-name').addEventListener('change', (e) => {
  project.name = safeName(e.target.value, 'Dự án');
  e.target.value = project.name;
  checkpoint('Đổi tên dự án');
});
$('#proj-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

function showKeys() {
  const rows = [
    ['V', 'Chọn'], ['G', 'Di chuyển'], ['R', 'Xoay'], ['S', 'Co giãn'], ['T', 'Vẽ tường'], ['B', 'Vẽ sàn'], ['M', 'Đo kích thước'],
    ['Bấm đúp', 'Vào nhóm (sửa bên trong)'], ['Esc', 'Dừng vẽ, bỏ chọn, thoát nhóm'], ['Shift + bấm', 'Chọn thêm'], ['Alt khi kéo', 'Tạm tắt bắt điểm'],
    ['Ctrl+Z / Ctrl+Y', 'Hoàn tác / làm lại'], ['Ctrl+D', 'Nhân bản'], ['Ctrl+G', 'Gộp nhóm'], ['Ctrl+Shift+G', 'Tách nhóm'], ['Ctrl+A', 'Chọn tất cả trong nhóm'],
    ['Delete', 'Xoá'], ['H', 'Ẩn'], ['F', 'Vừa khung'], ['0 · 7 · 1 · 3', 'Phối cảnh · mặt bằng · mặt đứng Nam · Đông'], ['5', 'Đổi phối cảnh / song song'], ['Ctrl+S', 'Lưu ngay'],
    ['Khi vẽ tường', 'Gõ số (ví dụ 4,5) rồi Enter để vẽ đúng chiều dài; giữ Shift để vẽ tự do'],
  ];
  openDialog('Phím tắt', `<dl class="keys">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><p class="note">Chuột: kéo trái để xoay, kéo phải hoặc giữ Shift để dời, lăn để phóng. Điện thoại: một ngón xoay, hai ngón dời và phóng.</p>`);
}

// ---------- bàn phím ----------
window.addEventListener('keydown', (e) => {
  if (dlg.open) return;
  const t = e.target;
  if (t && (t.matches('input, textarea, select') || t.isContentEditable)) return;
  const k = e.key, mod = e.ctrlKey || e.metaKey;
  if (tool === 'wall' && draw.pts.length && !mod) {
    if (/^[0-9]$/.test(k) || ((k === ',' || k === '.') && !draw.typed.includes(','))) { draw.typed += k === '.' ? ',' : k; renderHint(); e.preventDefault(); return; }
    if (k === 'Backspace' && draw.typed) { draw.typed = draw.typed.slice(0, -1); renderHint(); e.preventDefault(); return; }
    if (k === 'Enter' && draw.typed) {
      const L = num(draw.typed);
      draw.typed = '';
      const a = draw.pts.at(-1), c = draw.cursor;
      if (L > 0 && a) {
        const dir = c ? new THREE.Vector3(c.x - a.x, 0, c.z - a.z) : new THREE.Vector3(1, 0, 0);
        if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
        dir.normalize();
        commitPoint(a.clone().addScaledVector(dir, L));
      }
      e.preventDefault();
      return;
    }
  }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k.toLowerCase() === 'd') { e.preventDefault(); runAction('dup'); return; }
  if (mod && k.toLowerCase() === 'g') { e.preventDefault(); runAction(e.shiftKey ? 'ungroup' : 'group'); return; }
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); runAction('selectAll'); return; }
  if (mod && k.toLowerCase() === 's') { e.preventDefault(); saveNow(); return; }
  if (mod) return;
  switch (k) {
    case 'Escape':
      if (openMenuEl) { closeMenu(); break; }
      if (pinPick) { cancelPinPick(); break; }
      if (DRAW_TOOLS.includes(tool)) { if (draw.pts.length) cancelDraw(); else setTool('move'); break; }
      if (selected.length) setSelection([]); else exitContext();
      break;
    case 'Delete': case 'Backspace': runAction('del'); break;
    case 'Enter': if (selected[0]?.userData.k === 'group') enterGroup(selected[0]); break;
    case 'v': case 'V': case 'q': case 'Q': setTool('select'); break;
    case 'g': case 'G': case 'w': case 'W': setTool('move'); break;
    case 'r': case 'R': case 'e': case 'E': setTool('rotate'); break;
    case 's': case 'S': setTool('scale'); break;
    case 't': case 'T': setTool('wall'); break;
    case 'b': case 'B': setTool('slab'); break;
    case 'm': case 'M': setTool('measure'); break;
    case 'f': case 'F': setView('fit', selected.length ? selected : null); break;
    case 'h': case 'H': if (e.shiftKey) runAction('showAll'); else runAction('hide'); break;
    case '0': setView('iso'); break;
    case '7': setView('top'); break;
    case '1': setView('front'); break;
    case '3': setView('right'); break;
    case '5': useCamera(camera === ortho ? persp : ortho); break;
    default: return;
  }
  e.preventDefault();
});

// =====================================================================
// Nhập file
// =====================================================================
const loaders = {};
async function loaderMod(name) {
  if (!loaders[name]) loaders[name] = import(`three/addons/loaders/${name}.js`);
  return loaders[name];
}
async function parseModelBytes(ext, bytes, mtlText) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const text = () => new TextDecoder().decode(bytes);
  if (ext === 'glb' || ext === 'gltf') return (await parseGLB(bytes)).scene;
  if (ext === 'obj') {
    const { OBJLoader } = await loaderMod('OBJLoader');
    const loader = new OBJLoader();
    if (mtlText) {
      const { MTLLoader } = await loaderMod('MTLLoader');
      const mats = new MTLLoader().parse(mtlText, '');
      mats.preload();
      loader.setMaterials(mats);
    }
    const obj = loader.parse(text());
    obj.traverse((m) => { if (m.isMesh && !mtlText) m.material = new THREE.MeshStandardMaterial({ color: 0xc9cdc8, roughness: 0.8 }); });
    return obj;
  }
  if (ext === 'stl') {
    const { STLLoader } = await loaderMod('STLLoader');
    const g = new STLLoader().parse(buf);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9cdc8, roughness: 0.75, vertexColors: !!g.attributes.color });
    const mesh = new THREE.Mesh(g, mat);
    const wrap = new THREE.Group();
    wrap.rotation.x = -Math.PI / 2; // STL thường có trục Z hướng lên
    wrap.add(mesh);
    return wrap;
  }
  if (ext === 'fbx') { const { FBXLoader } = await loaderMod('FBXLoader'); return new FBXLoader().parse(buf, ''); }
  if (ext === 'dae') { const { ColladaLoader } = await loaderMod('ColladaLoader'); return new ColladaLoader().parse(text(), '').scene; }
  throw new Error('Chưa hỗ trợ định dạng .' + ext);
}
/** Đưa mô hình về mét, đặt tâm đáy vào gốc. */
function normalizeModel(obj) {
  const inner = new THREE.Group();
  inner.add(obj);
  const outer = new THREE.Group();
  outer.add(inner);
  outer.updateMatrixWorld(true);
  let b = new THREE.Box3().setFromObject(outer);
  const size = b.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  let unit = 1, note = '';
  if (maxDim > 2000) { unit = 0.001; note = 'Mô hình có vẻ tính bằng mm nên đã đổi sang mét.'; }
  else if (maxDim > 300) { unit = 0.01; note = 'Mô hình có vẻ tính bằng cm nên đã đổi sang mét.'; }
  inner.scale.setScalar(unit);
  outer.updateMatrixWorld(true);
  b = new THREE.Box3().setFromObject(outer);
  const c = b.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -b.min.y, -c.z);
  outer.updateMatrixWorld(true);
  return { root: outer, note };
}
async function importModelBytes(name, bytes, mtlText = null) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const obj = await parseModelBytes(ext, bytes, mtlText);
  const { root, note } = normalizeModel(obj);
  let tris = 0;
  root.traverse((m) => { if (m.isMesh) { const g = m.geometry; tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3; } });
  const glb = await gltfBytes(root);
  const ref = await storeModel(name, glb);
  const id = rid();
  const d = { id, k: 'model', n: name.replace(/\.[^.]+$/, ''), src: name, ...ref };
  const key = d.a ? 'a:' + d.a : 'id:' + id + ':' + (d.b64 ? d.b64.length : 0);
  modelCache.set(key, Promise.resolve(root));
  const o = buildNode(d);
  addToContext(o, placePoint());
  checkpoint('Nhập ' + name);
  setSelection([o]);
  setView('fit', [o]);
  toast(`Đã nhập ${name}: ${fmtInt(tris)} tam giác.${note ? ' ' + note : ''}${ref.b64 && !cap.assets ? ' Mô hình được lưu kèm trong dự án.' : ''}`, 'info', 6000);
  return o;
}
async function importFiles(fileList) {
  const files = [...fileList];
  const json = files.find((f) => /\.json$/i.test(f.name));
  if (json && files.length === 1) {
    try {
      const doc = JSON.parse(await json.text());
      if (!validDoc(doc)) { toast('File JSON này không phải dự án CPT Sao Vàng.', 'err'); return; }
      confirmOpenDoc(doc, json.name);
    } catch { toast('Không đọc được file JSON.', 'err'); }
    return;
  }
  const scans = files.filter((f) => SCAN_RE.test(f.name));
  if (scans.length) { for (const f of scans) await openScanFile(f); if (scans.length === files.length) return; }
  const mtl = files.find((f) => /\.mtl$/i.test(f.name));
  const mtlText = mtl ? await mtl.text() : null;
  const models = files.filter((f) => /\.(glb|gltf|obj|stl|fbx|dae)$/i.test(f.name));
  if (!models.length) { toast('Chọn file .glb, .gltf, .obj, .stl, .fbx, .dae hoặc file dự án .json.', 'err'); return; }
  for (const f of models) {
    toast('Đang đọc ' + f.name + '…');
    try { await importModelBytes(f.name, new Uint8Array(await f.arrayBuffer()), mtlText); }
    catch (e) {
      console.error(e);
      const draco = /draco|meshopt|KHR_/i.test(String(e && e.message));
      toast(draco ? `${f.name} dùng nén Draco/Meshopt. Khi xuất từ Blender, bỏ chọn Compression rồi xuất lại.` : `Không đọc được ${f.name}: ${e.message || 'file hỏng hoặc sai định dạng'}.`, 'err', 7000);
    }
  }
}

// =====================================================================
// Xuất file
// =====================================================================
async function gltfBytes(root) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const ab = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
  return new Uint8Array(ab);
}
/** Dựng bản sao sạch để xuất (không nhãn, không đối tượng ẩn). doc: xuất từ tài liệu khác (dùng ở trạm máy nhà). */
async function buildExportRoot({ doc = null, onlySelected = false, notes = false } = {}) {
  const src = doc || serialize();
  const pending = [];
  const matFn = doc ? matFactory(src.materials || {}) : getMat;
  const root = new THREE.Group();
  root.name = safeName(src.name || 'ban-ve');
  if (!doc && onlySelected && selected.length) {
    for (const o of selected) {
      const b = buildNode(serNode(o), { mat: matFn, pending, forExport: true, notes });
      if (!b) continue;
      o.updateWorldMatrix(true, false);
      o.matrixWorld.decompose(b.position, b.quaternion, b.scale);
      root.add(b);
    }
  } else {
    for (const n of src.nodes) { const o = buildNode(n, { mat: matFn, pending, forExport: true, notes }); if (o) root.add(o); }
  }
  await Promise.all(pending);
  root.updateMatrixWorld(true);
  return root;
}
function meshList(root) {
  const out = [];
  root.updateMatrixWorld(true);
  root.traverse((m) => { if (m.isMesh && m.visible && m.geometry?.attributes?.position) out.push(m); });
  return out;
}
function hexToRgb01(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
function toOBJ(root, base) {
  const out = ['# CPT Sao Vàng · đơn vị mét · trục Y hướng lên', `mtllib ${base}.mtl`];
  const mats = new Map();
  let vo = 1;
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const f6 = (x) => (Math.round(x * 1e5) / 1e5).toString();
  for (const m of meshList(root)) {
    const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const mname = asciiName(mat?.name || 'VAT_LIEU');
    if (!mats.has(mname)) mats.set(mname, mat);
    out.push('o ' + asciiName(m.name || 'KHOI'), 'usemtl ' + mname);
    nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); out.push(`v ${f6(v.x)} ${f6(v.y)} ${f6(v.z)}`); }
    if (nor) for (let i = 0; i < nor.count; i++) { v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); out.push(`vn ${f6(v.x)} ${f6(v.y)} ${f6(v.z)}`); }
    const idx = g.index ? g.index.array : null;
    const n = idx ? idx.length : pos.count;
    const flip = m.matrixWorld.determinant() < 0;
    for (let i = 0; i < n; i += 3) {
      let a = (idx ? idx[i] : i) + vo, b = (idx ? idx[i + 1] : i + 1) + vo, c = (idx ? idx[i + 2] : i + 2) + vo;
      if (flip) [b, c] = [c, b];
      out.push(nor ? `f ${a}//${a} ${b}//${b} ${c}//${c}` : `f ${a} ${b} ${c}`);
    }
    vo += pos.count;
  }
  const mtl = ['# CPT Sao Vàng'];
  for (const [name, mat] of mats) {
    const [r, g, b] = hexToRgb01('#' + (mat?.color ? mat.color.getHexString() : 'cccccc'));
    mtl.push('newmtl ' + name, `Kd ${r.toFixed(4)} ${g.toFixed(4)} ${b.toFixed(4)}`, 'Ka 0 0 0', 'Ks 0.05 0.05 0.05', `d ${(mat?.opacity ?? 1).toFixed(3)}`, 'illum 2', '');
  }
  return { obj: out.join('\n') + '\n', mtl: mtl.join('\n') };
}
const ACI = [[1, 255, 0, 0], [2, 255, 255, 0], [3, 0, 255, 0], [4, 0, 255, 255], [5, 0, 0, 255], [6, 255, 0, 255], [7, 255, 255, 255], [8, 128, 128, 128], [9, 192, 192, 192],
  [30, 255, 127, 0], [40, 255, 191, 0], [34, 153, 76, 0], [32, 165, 82, 0], [42, 165, 124, 0], [52, 165, 165, 0], [94, 0, 127, 0], [96, 0, 76, 0], [84, 38, 76, 0],
  [130, 0, 165, 165], [150, 0, 82, 165], [170, 0, 0, 165], [12, 165, 0, 0], [16, 76, 0, 0], [250, 51, 51, 51], [251, 80, 80, 80], [252, 105, 105, 105], [253, 130, 130, 130], [254, 190, 190, 190], [31, 255, 191, 127], [41, 255, 223, 127], [51, 255, 255, 127]];
function nearestAci(hex) {
  const [r, g, b] = hexToRgb01(hex).map((x) => x * 255);
  let best = 7, bd = Infinity;
  for (const [i, R, G, B] of ACI) { const d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
function dxfText(s) {
  return String(s).normalize('NFC').replace(/[^\x20-\x7e]/g, (c) => '\\U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
}
/** DXF R12: mỗi tam giác một 3DFACE, mỗi vật liệu một lớp; toạ độ CAD (X Đông, Y Bắc, Z cao). */
function toDXF(root) {
  const L = [];
  const p = (code, val) => { L.push(String(code), String(val)); };
  const f = (x) => (Math.round(x * 1e4) / 1e4).toString();
  const layers = new Map();
  const ents = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const m of meshList(root)) {
    const g = m.geometry, pos = g.attributes.position;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const layer = asciiName(mat?.name || 'KHOI').slice(0, 31);
    if (!layers.has(layer)) layers.set(layer, nearestAci('#' + (mat?.color ? mat.color.getHexString() : 'cccccc')));
    const idx = g.index ? g.index.array : null;
    const n = idx ? idx.length : pos.count;
    for (let i = 0; i < n; i += 3) {
      for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(pos, idx ? idx[i + j] : i + j).applyMatrix4(m.matrixWorld);
      ents.push(['3DFACE', layer, v.map((q) => [q.x, -q.z, q.y])]);
    }
  }
  const notes = [];
  {
    const marks = [];
    root.traverse((o) => { if (o.userData && (o.userData.k === 'label' || o.userData.k === 'dim')) marks.push(o); });
    for (const o of marks) {
      const wp = o.getWorldPosition(new THREE.Vector3());
      if (o.userData.k === 'label') notes.push(['TEXT', 'TEN_PHONG', [wp.x, -wp.z, wp.y], o.userData.t || o.userData.n]);
      if (o.userData.k === 'dim') {
        const end = new THREE.Vector3().fromArray(o.userData.v).applyMatrix4(o.matrixWorld);
        notes.push(['LINE', 'KICH_THUOC', [wp.x, -wp.z, wp.y], [end.x, -end.z, end.y]]);
        const mid = wp.clone().lerp(end, 0.5);
        notes.push(['TEXT', 'KICH_THUOC', [mid.x, -mid.z, mid.y], fmt(wp.distanceTo(end), 2) + ' m']);
      }
    }
    if (notes.length) { layers.set('TEN_PHONG', 7); layers.set('KICH_THUOC', 1); }
  }
  p(999, 'CPT Sao Vang - don vi met');
  p(0, 'SECTION'); p(2, 'HEADER'); p(9, '$ACADVER'); p(1, 'AC1009'); p(9, '$INSUNITS'); p(70, 6); p(0, 'ENDSEC');
  p(0, 'SECTION'); p(2, 'TABLES');
  p(0, 'TABLE'); p(2, 'LTYPE'); p(70, 1); p(0, 'LTYPE'); p(2, 'CONTINUOUS'); p(70, 0); p(3, 'Solid line'); p(72, 65); p(73, 0); p(40, 0); p(0, 'ENDTAB');
  p(0, 'TABLE'); p(2, 'LAYER'); p(70, layers.size);
  for (const [name, aci] of layers) { p(0, 'LAYER'); p(2, name); p(70, 0); p(62, aci); p(6, 'CONTINUOUS'); }
  p(0, 'ENDTAB'); p(0, 'ENDSEC');
  p(0, 'SECTION'); p(2, 'ENTITIES');
  for (const [, layer, pts] of ents) {
    p(0, '3DFACE'); p(8, layer);
    const q = [pts[0], pts[1], pts[2], pts[2]];
    q.forEach((pt, i) => { p(10 + i, f(pt[0])); p(20 + i, f(pt[1])); p(30 + i, f(pt[2])); });
  }
  for (const n of notes) {
    if (n[0] === 'TEXT') { p(0, 'TEXT'); p(8, n[1]); p(10, f(n[2][0])); p(20, f(n[2][1])); p(30, f(n[2][2])); p(40, 0.3); p(1, dxfText(n[3])); }
    else { p(0, 'LINE'); p(8, n[1]); p(10, f(n[2][0])); p(20, f(n[2][1])); p(30, f(n[2][2])); p(11, f(n[3][0])); p(21, f(n[3][1])); p(31, f(n[3][2])); }
  }
  p(0, 'ENDSEC'); p(0, 'EOF');
  return L.join('\r\n') + '\r\n';
}
async function toSTL(root) {
  const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
  const wrap = new THREE.Group();
  wrap.rotation.x = Math.PI / 2; // (x, y, z) → (x, −z, y): trục Z lên
  wrap.add(root);
  wrap.updateMatrixWorld(true);
  const dv = new STLExporter().parse(wrap, { binary: true });
  return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
}
const enc = new TextEncoder();
/** Trả về {tên file: Uint8Array} cho một định dạng. */
async function exportFiles(root, fmtKey, base) {
  switch (fmtKey) {
    case 'glb': return { [base + '.glb']: await gltfBytes(root) };
    case 'obj': { const { obj, mtl } = toOBJ(root, base); return { [base + '.obj']: enc.encode(obj), [base + '.mtl']: enc.encode(mtl) }; }
    case 'dxf': return { [base + '.dxf']: enc.encode(toDXF(root)) };
    case 'stl': return { [base + '.stl']: await toSTL(root) };
    default: throw new Error('Định dạng không hỗ trợ: ' + fmtKey);
  }
}
async function zipFiles(files) {
  const { zipSync } = await import('three/addons/libs/fflate.module.js');
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' });
}
function canvasBlob(type = 'image/png', q = 0.92) {
  renderNow();
  return new Promise((res) => cv.toBlob(res, type, q));
}
async function exportAs(fmtKey, { onlySelected = false } = {}) {
  const base = safeName(project.name, 'ban-ve');
  try {
    if (fmtKey === 'json') return saveFile(base + '.json', JSON.stringify(serialize()));
    if (fmtKey === 'png') return saveFile(base + '.png', await canvasBlob());
    toast('Đang xuất ' + fmtKey.toUpperCase() + '…');
    const root = await buildExportRoot({ onlySelected, notes: fmtKey === 'dxf' });
    const files = await exportFiles(root, fmtKey, base);
    const total = Object.values(files).reduce((a, b) => a + b.byteLength, 0);
    await saveFile(`${base}-${fmtKey}.zip`, await zipFiles(files));
    return total;
  } catch (e) {
    console.error(e);
    toast('Xuất file không thành công: ' + (e.message || e), 'err', 6000);
  }
}
async function saveFile(filename, data) {
  if (cap.downloads) {
    try {
      await cap.downloads.save({ filename, data });
      toast('Đã lưu ' + filename);
      return true;
    } catch (e) {
      if (e && e.code === 'declined') return false;
      if (e && e.code === 'host_unavailable') { toast('Ứng dụng này chưa lưu được file. Mở artifact trên trình duyệt máy tính để tải về.', 'err', 7000); return false; }
      toast('Không lưu được file (' + (e?.code || 'lỗi') + ').', 'err');
      return false;
    }
  }
  const blob = data instanceof Blob ? data : new Blob([data]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return true;
}
