// =====================================================================
// 04 · Lưu trữ: năng lực artifact, dự án trên đám mây / máy này, mẫu, Google Drive
// =====================================================================
const cap = { db: null, assets: null, user: null, downloads: null, sample: null, mcp: null, room: null, desktop: null, comments: null, perms: null, isOwner: false, canEdit: false, ready: false };
const capsReady = (async () => {
  if (!window.claude || typeof window.claude.use !== 'function') { cap.ready = true; return cap; }
  const names = { db: 'db', assets: 'assets', user: 'user', downloads: 'downloads', sample: 'sample', mcp: 'mcp', room: 'room', desktop: 'desktop', comments: 'comments', perms: 'permissions' };
  await Promise.all(Object.entries(names).map(async ([k, n]) => { try { cap[k] = await window.claude.use(n); } catch { cap[k] = null; } }));
  if (cap.user) {
    cap.isOwner = !!(await cap.user.isOwner().catch(() => false));
    cap.canEdit = !!(await cap.user.canEdit().catch(() => false));
  }
  cap.ready = true;
  return cap;
})();

const TEMPLATES = [
  { key: 'empty', n: 'Bản vẽ trống', small: 'Lưới 1 m, chưa có khối' },
  { key: 'nha-vuon-nha-trang', n: 'Nhà vườn Nha Trang', small: '2 tầng, nhà bên hồ, 646 khối' },
  { key: 'nha-5-tang-nha-trang', n: 'Nhà 5 tầng Nha Trang', small: 'Giếng trời, vườn mái, 1.839 khối' },
];
const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
const st = {
  pid: null, meta: null, knownRev: 0, dirty: false, saving: false, saveErr: null,
  device: rid(5), deviceName: isMobile ? 'Điện thoại' : 'Trình duyệt', lastThumbAt: 0,
  projects: [], unsubProj: null, unsubList: null, cloud: false, conflict: null,
};
const chip = $('#save-chip');
function setChip(kind, text, title = '') {
  chip.className = 'chip ' + kind;
  chip.querySelector('span').textContent = text;
  chip.title = title;
}
function isCloud() { return !!(cap.db && cap.assets && cap.canEdit); }

function markDirty() {
  st.dirty = true;
  st.changeSeq = (st.changeSeq || 0) + 1;
  setChip('warn', 'Chưa lưu');
  saveDraftSoon();
  if (isCloud()) cloudSaveSoon(); else localSaveSoon();
}
const saveDraftSoon = debounce(() => {
  if (!isCloud()) return;
  lsSet('xuong3d.draft', { pid: st.pid, at: Date.now(), doc: serialize() });
}, 1500);
const cloudSaveSoon = debounce(() => cloudSave(), 5000);
const localSaveSoon = debounce(() => localSave(), 1200);
async function saveNow() {
  cloudSaveSoon.cancel(); localSaveSoon.cancel();
  if (isCloud()) return cloudSave(true);
  return localSave(true);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && st.dirty) { saveDraftSoon.flush(); if (isCloud()) cloudSave(); else localSave(); }
});
chip.addEventListener('click', () => { if (st.dirty || st.saveErr) saveNow(); });
chip.style.cursor = 'pointer';

// ---------- tài sản ----------
async function fetchAssetBytes(id) {
  const r = await fetch('/_blob/' + encodeURIComponent(id));
  if (!r.ok) throw new Error('Tài sản ' + id + ' không còn (' + r.status + ')');
  const type = r.headers.get('content-type') || '';
  if (type.includes('json')) {
    const j = await r.json();
    if (j && j.format === 'xuong3d-blob' && typeof j.b64 === 'string') return bytesFromB64(j.b64);
    return enc.encode(JSON.stringify(j));
  }
  return new Uint8Array(await r.arrayBuffer());
}
async function fetchJSONAsset(id) {
  const r = await fetch('/_blob/' + encodeURIComponent(id));
  if (!r.ok) throw new Error('Không tải được dữ liệu dự án (' + r.status + ')');
  return r.json();
}
/** Gói dữ liệu nhị phân trong JSON vì kho tài sản chỉ nhận ảnh, PDF, văn bản và JSON. */
async function uploadBlobWrapped(name, type, bytes) {
  const body = JSON.stringify({ format: 'xuong3d-blob', type, name, b64: b64FromBytes(bytes) });
  const up = await cap.assets.upload(new Blob([body], { type: 'application/json' }), { type: 'application/json' });
  return up.id;
}
async function storeModel(name, glb) {
  if (cap.assets && glb.byteLength < 14.5 * 1024 * 1024) {
    try { return { a: await uploadBlobWrapped(name, 'model/gltf-binary', glb) }; }
    catch (e) { console.warn(e); toast('Không đưa được mô hình lên kho (' + (e.code || 'lỗi') + '), sẽ lưu kèm trong dự án.', 'err'); }
  } else if (cap.assets) toast('Mô hình lớn hơn 14 MB nên được lưu kèm trong dự án.', 'info', 5000);
  return { b64: b64FromBytes(glb) };
}
async function makeThumb() {
  renderNow();
  const w = 320, h = 200;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const sw = cv.width, sh = cv.height;
  const s = Math.max(w / sw, h / sh);
  ctx.drawImage(cv, (w - sw * s) / 2, (h - sh * s) / 2, sw * s, sh * s);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
}

// ---------- lưu lên đám mây ----------
async function cloudSave(force = false) {
  if (!isCloud()) return localSave(force);
  if (st.saving) { cloudSaveSoon(); return; }
  if (!st.dirty && !force) return;
  st.saving = true;
  const seq = st.changeSeq;
  setChip('busy', 'Đang lưu…');
  try {
    if (!st.pid) st.pid = rid(10);
    const doc = serialize();
    const json = JSON.stringify(doc);
    const up = await cap.assets.upload(new Blob([json], { type: 'application/json' }), { type: 'application/json' });
    let thumbId = st.meta?.thumbAsset || null;
    let oldThumb = null;
    if (!thumbId || Date.now() - st.lastThumbAt > 90000) {
      try {
        const tb = await makeThumb();
        if (tb) { const tu = await cap.assets.upload(tb, { type: 'image/jpeg' }); oldThumb = thumbId; thumbId = tu.id; st.lastThumbAt = Date.now(); }
      } catch (e) { console.warn('Không tạo được ảnh thu nhỏ', e); }
    }
    const prev = st.meta || {};
    const meta = {
      name: project.name, sceneAsset: up.id, thumbAsset: thumbId, updatedAt: Date.now(),
      createdAt: prev.createdAt || Date.now(), objects: nodeCount, bytes: json.length,
      savedBy: st.deviceName + '·' + st.device, rev: (prev.rev || 0) + 1, source: project.source || '',
    };
    await cap.db.doc('projects/' + st.pid).set(meta);
    st.meta = meta;
    st.knownRev = meta.rev;
    fbEnsure();
    if (prev.sceneAsset && prev.sceneAsset !== up.id) cap.assets.delete(prev.sceneAsset).catch(() => {});
    if (oldThumb && oldThumb !== thumbId) cap.assets.delete(oldThumb).catch(() => {});
    if (st.changeSeq === seq) { st.dirty = false; lsDel('xuong3d.draft'); }
    st.saveErr = null;
    setChip(st.dirty ? 'warn' : 'ok', st.dirty ? 'Chưa lưu' : 'Đã lưu ' + fmtTime(meta.updatedAt), 'Đã đồng bộ lên đám mây của artifact. Mở trên máy khác sẽ thấy bản này.');
    lsSet('xuong3d.lastProject', st.pid);
    if (location.hash !== '#p-' + st.pid) history_replaceHash('p-' + st.pid);
    if (!st.unsubProj) subscribeProject(st.pid);
    if (st.dirty) cloudSaveSoon();
  } catch (e) {
    console.error('Lưu lỗi', e);
    st.saveErr = e;
    const code = e && e.code;
    const msg = code === 'quota_or_state' || code === 'quota_exceeded' ? 'Kho lưu trữ đã đầy' : code === 'too_large' ? 'Dự án quá lớn' : 'Lưu lỗi';
    setChip('err', msg + ' · bấm để thử lại', 'Thay đổi vẫn được giữ tạm trong trình duyệt này.');
    saveDraftSoon.flush();
  } finally {
    st.saving = false;
  }
}
function history_replaceHash(h) { try { window.history.replaceState(null, '', '#' + h); } catch { location.hash = h; } }

// ---------- lưu trên máy này (khi không có đám mây) ----------
function localIndex() { return lsGet('xuong3d.localIndex', []); }
function localSave(force = false) {
  if (!st.dirty && !force) return;
  if (!st.pid) st.pid = 'l' + rid(9);
  const doc = serialize();
  const ok = lsSet('xuong3d.local.' + st.pid, doc);
  if (!ok) { setChip('err', 'Trình duyệt hết chỗ', 'Xuất file dự án .json để giữ lại.'); return; }
  const idx = localIndex().filter((p) => p.pid !== st.pid);
  idx.unshift({ pid: st.pid, name: project.name, updatedAt: Date.now(), objects: nodeCount });
  lsSet('xuong3d.localIndex', idx.slice(0, 30));
  lsSet('xuong3d.lastProject', st.pid);
  st.dirty = false;
  setChip('ok', 'Lưu trên máy này ' + fmtTime(Date.now()), 'Chưa đồng bộ đám mây: mở artifact trên claude.ai khi đã đăng nhập để lưu lên đám mây.');
  if (projectPanelVisible()) renderProjectPanel();
}

// ---------- mở / tạo dự án ----------
function subscribeProject(pid) {
  if (st.unsubProj) { st.unsubProj(); st.unsubProj = null; }
  if (!cap.db || !pid || pid.startsWith('l')) return;
  st.unsubProj = cap.db.doc('projects/' + pid).onSnapshot((snap) => {
    if (snap.metadata.hasPendingWrites) return;
    if (!snap.exists) return;
    const d = snap.data();
    if (!d || !(d.rev > st.knownRev)) return;
    const by = String(d.savedBy || '').split('·');
    if (by[1] === st.device) { st.knownRev = d.rev; return; }
    if (!st.dirty) { applyRemote(d, by[0]); }
    else {
      st.conflict = d;
      toast(`${by[0] || 'Thiết bị khác'} vừa lưu bản mới của dự án này.`, 'info', 12000, { label: 'Tải bản đó', run: () => applyRemote(d, by[0]) });
    }
  }, (err) => console.warn('Theo dõi dự án dừng', err));
}
async function applyRemote(meta, by) {
  try {
    const doc = await fetchJSONAsset(meta.sceneAsset);
    loadDoc(doc, { keepView: true });
    st.meta = meta; st.knownRev = meta.rev; st.dirty = false; st.conflict = null;
    resetHistory();
    setChip('ok', 'Đã lưu ' + fmtTime(meta.updatedAt));
    toast('Đã tải bản mới từ ' + (by || 'thiết bị khác') + '.');
  } catch (e) { toast('Không tải được bản mới: ' + e.message, 'err'); }
}
async function openProject(pid, { quiet = false } = {}) {
  try {
    if (pid.startsWith('l')) {
      const doc = lsGet('xuong3d.local.' + pid);
      if (!doc) throw new Error('Không còn bản lưu trên máy này');
      loadDoc(doc);
      st.pid = pid; st.meta = null; st.knownRev = 0;
      setChip('ok', 'Lưu trên máy này');
    } else {
      if (!cap.db) throw new Error('Chưa kết nối đám mây');
      const snap = await cap.db.doc('projects/' + pid).get();
      if (!snap.exists) throw new Error('Dự án không còn');
      const meta = snap.data();
      const doc = await fetchJSONAsset(meta.sceneAsset);
      loadDoc(doc);
      st.pid = pid; st.meta = meta; st.knownRev = meta.rev || 0;
      setChip('ok', 'Đã lưu ' + fmtTime(meta.updatedAt));
      subscribeProject(pid);
      const draft = lsGet('xuong3d.draft');
      if (draft && draft.pid === pid && draft.at > (meta.updatedAt || 0) && validDoc(draft.doc)) {
        loadDoc(draft.doc, { keepView: true });
        resetHistory();
        st.dirty = true;
        setChip('warn', 'Chưa lưu');
        toast('Đã khôi phục thay đổi chưa kịp lưu lúc ' + fmtTime(draft.at) + '.', 'info', 7000);
        cloudSaveSoon();
        finishOpen(pid);
        return true;
      }
    }
    st.dirty = false;
    resetHistory();
    finishOpen(pid);
    return true;
  } catch (e) {
    if (!quiet) toast('Không mở được dự án: ' + e.message, 'err');
    return false;
  }
}
function finishOpen(pid) {
  lsSet('xuong3d.lastProject', pid);
  if (!pid.startsWith('l')) history_replaceHash('p-' + pid);
  if (projectPanelVisible()) renderProjectPanel();
  if (typeof onProjectOpened === 'function') onProjectOpened();
}
function emptyDoc(name = 'Dự án mới') {
  return { format: 'xuong3d', version: 1, name, units: 'm', materials: { default: MAT_LIB.default, wall: MAT_LIB.wall, floorTile: MAT_LIB.floorTile, glass: MAT_LIB.glass, wood: MAT_LIB.wood, roof: MAT_LIB.roof }, nodes: [] };
}
async function newFromTemplate(key) {
  let doc;
  if (key === 'empty') doc = emptyDoc();
  else {
    const r = await fetch('templates/' + key + '.json');
    if (!r.ok) throw new Error('Không tải được mẫu (' + r.status + ')');
    doc = await r.json();
  }
  if (st.unsubProj) { st.unsubProj(); st.unsubProj = null; }
  loadDoc(doc);
  st.pid = null; st.meta = null; st.knownRev = 0; st.dirty = false; st.lastThumbAt = 0;
  resetHistory();
  setChip('', 'Bản nháp', 'Sửa bất kỳ chỗ nào để tự lưu thành dự án mới.');
  history_replaceHash('');
  if (projectPanelVisible()) renderProjectPanel();
  if (typeof onProjectOpened === 'function') onProjectOpened();
}
function confirmOpenDoc(doc, fname = '') {
  openDialog('Mở dự án từ file', `<p>Mở <b>${esc(doc.name || fname)}</b> (${fmtInt(countNodes(doc.nodes))} đối tượng) thành một dự án mới?</p><p class="note">Dự án đang mở vẫn được giữ trong danh sách dự án.</p>`,
    [{ label: 'Huỷ' }, { label: 'Mở thành dự án mới', pri: true, run: async () => {
      if (st.dirty) await saveNow();
      if (st.unsubProj) { st.unsubProj(); st.unsubProj = null; }
      loadDoc(doc);
      st.pid = null; st.meta = null; st.knownRev = 0;
      resetHistory();
      markDirty();
    } }]);
}
function countNodes(nodes) { let n = 0; const w = (a) => { for (const x of a || []) { n++; w(x.c); } }; w(nodes); return n; }
async function deleteProject(p) {
  openDialog('Xoá dự án', `<p>Xoá vĩnh viễn <b>${esc(p.name)}</b>? Không khôi phục được.</p>`, [{ label: 'Huỷ' }, { label: 'Xoá dự án', danger: true, run: async () => {
    try {
      if (p.pid.startsWith('l')) {
        lsDel('xuong3d.local.' + p.pid);
        lsSet('xuong3d.localIndex', localIndex().filter((x) => x.pid !== p.pid));
      } else {
        await cap.db.doc('projects/' + p.pid).delete();
        fbDeleteForProject(p.pid);
        for (const a of [p.sceneAsset, p.thumbAsset]) if (a) cap.assets?.delete(a).catch(() => {});
      }
      toast('Đã xoá ' + p.name);
      if (p.pid === st.pid) await newFromTemplate('empty');
      renderProjectPanel();
    } catch (e) { toast('Xoá không được: ' + (e.code || e.message), 'err'); }
  } }]);
}
async function duplicateProject() {
  if (st.dirty) await saveNow();
  project.name = (project.name + ' (bản sao)').slice(0, 80);
  $('#proj-name').value = project.name;
  if (st.unsubProj) { st.unsubProj(); st.unsubProj = null; }
  st.pid = null; st.meta = null; st.knownRev = 0;
  markDirty();
  await saveNow();
  toast('Đã tạo bản sao: ' + project.name);
}

function startProjectList() {
  if (!cap.db || st.unsubList) return;
  st.unsubList = cap.db.collection('projects').orderBy('updatedAt', 'desc').limit(100).onSnapshot((snap) => {
    st.projects = snap.docs.map((d) => ({ pid: d.id, ...d.data() }));
    if (projectPanelVisible()) renderProjectPanel();
  }, (e) => console.warn('Danh sách dự án dừng', e));
}

// ---------- thẻ Dự án ----------
const projEl = $('#panel-project');
function projectPanelVisible() { return projEl.classList.contains('is-active'); }
function renderProjectPanel() {
  const cloud = isCloud();
  const list = cloud ? st.projects : localIndex();
  let h = `<div class="sec"><h2>${icon('folder')}<span>Đang mở</span></h2><b>${esc(project.name)}</b>`;
  h += `<p class="note">${st.pid ? (cloud ? 'Lưu trên đám mây của artifact, tự đồng bộ giữa điện thoại, máy cơ quan và máy nhà.' : 'Lưu trong trình duyệt này.') : 'Bản nháp từ mẫu. Sửa bất kỳ chỗ nào để tự lưu thành dự án.'}${st.meta ? ` Lần lưu cuối ${fmtTime(st.meta.updatedAt)} từ ${esc(String(st.meta.savedBy || '').split('·')[0])}.` : ''}</p>`;
  h += `<div class="row"><button class="btn sm pri" type="button" data-p="save">${icon('cloud')}Lưu ngay</button><button class="btn sm" type="button" data-p="dupProj">${icon('copy')}Nhân bản dự án</button><button class="btn sm" type="button" data-p="json">${icon('down')}Tải file .json</button><button class="btn sm" type="button" data-p="openFile">${icon('import')}Mở file…</button></div></div>`;
  h += scanSectionHTML();
  h += `<div class="sec"><h2>Tạo dự án mới</h2><div class="tpl">${TEMPLATES.map((t) => `<button class="tplb" type="button" data-tpl="${t.key}"><b>${esc(t.n)}</b><small>${esc(t.small)}</small></button>`).join('')}</div><p class="note">Hai mẫu nhà Nha Trang được chuyển từ artifact 3D của bạn: mỗi tường, kính, sàn là một khối sửa được, xếp theo tầng.</p></div>`;
  h += `<div class="sec"><h2>${cloud ? 'Dự án trên đám mây' : 'Dự án trên máy này'}<span class="sp"></span><span class="num">${list.length}</span></h2>`;
  if (!cloud) h += `<p class="note">${cap.db && !cap.canEdit ? 'Bạn đang xem với quyền chỉ đọc nên chưa lưu lên đám mây được.' : 'Chưa có đám mây ở chế độ xem này. Mở artifact trên claude.ai khi đã đăng nhập để lưu và đồng bộ.'}</p>`;
  if (!list.length) h += '<p class="empty">Chưa có dự án nào. Chọn một mẫu ở trên để bắt đầu.</p>';
  h += '<div class="plist">';
  for (const p of list) {
    const thumb = p.thumbAsset ? `<img class="pthumb" src="/_blob/${esc(p.thumbAsset)}" alt="" loading="lazy">` : `<span class="pthumb"></span>`;
    h += `<div class="pcard${p.pid === st.pid ? ' cur' : ''}">${thumb}<div class="pmeta"><b>${esc(p.name)}</b><small>${fmtTime(p.updatedAt)} · ${fmtInt(p.objects || 0)} đối tượng${p.savedBy ? ' · ' + esc(String(p.savedBy).split('·')[0]) : ''}</small></div><div class="row">${p.pid === st.pid ? '<span class="chip ok">Đang mở</span>' : `<button class="btn sm" type="button" data-open="${esc(p.pid)}">Mở</button>`}<button class="tb" type="button" data-del="${esc(p.pid)}" aria-label="Xoá ${esc(p.name)}" title="Xoá">${icon('trash')}</button></div></div>`;
  }
  h += '</div></div>';
  h += `<div class="sec"><h2>${icon('cloud')}<span>Google Drive</span></h2>`;
  if (cap.mcp) {
    h += `<p class="note">Dùng kết nối Google Drive của bạn trên Claude (MCP). Nếu máy nhà cài Google Drive cho máy tính, file lưu ở đây sẽ tự về máy nhà.</p><div class="row"><button class="btn sm" type="button" data-p="driveSave">${icon('export')}Lưu GLB lên Drive</button><button class="btn sm" type="button" data-p="driveOpen">${icon('import')}Mở file 3D từ Drive</button></div><p class="note" id="drive-note"></p>`;
  } else h += '<p class="note">Mở artifact trên claude.ai để dùng kết nối Google Drive.</p>';
  h += '</div>';
  if (cloud) h += `<div class="sec"><h2>Dung lượng kho</h2><div id="usage"><button class="btn sm" type="button" data-p="usage">Xem dung lượng</button></div></div>`;
  projEl.innerHTML = h;
}
projEl.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tpl) {
    if (st.dirty) await saveNow();
    try { await newFromTemplate(t.dataset.tpl); toast('Đã mở mẫu ' + (TEMPLATES.find((x) => x.key === t.dataset.tpl)?.n || '')); }
    catch (err) { toast(err.message, 'err'); }
    return;
  }
  if (t.dataset.open) { if (st.dirty) await saveNow(); await openProject(t.dataset.open); return; }
  if (t.dataset.del) {
    const list = isCloud() ? st.projects : localIndex();
    const p = list.find((x) => x.pid === t.dataset.del);
    if (p) deleteProject(p);
    return;
  }
  switch (t.dataset.p) {
    case 'save': await saveNow(); break;
    case 'dupProj': await duplicateProject(); break;
    case 'json': exportAs('json'); break;
    case 'openFile': $('#file-in').click(); break;
    case 'driveSave': driveSaveGLB(); break;
    case 'driveOpen': driveOpenDialog(); break;
    case 'usage': showUsage(); break;
    case 'scan': $('#scan-in').click(); break;
    case 'scanClaude': scanAskClaude(); break;
    case 'cleanup': cleanupAssets(); break;
  }
});
async function showUsage() {
  const box = $('#usage');
  try {
    const { assets, usage } = await cap.assets.list();
    const pct = usage.maxBytes ? Math.min(100, (usage.bytes / usage.maxBytes) * 100) : 0;
    box.innerHTML = `<div class="meter"><i style="width:${pct.toFixed(1)}%"></i></div><p class="note">${fmtBytes(usage.bytes)} / ${fmtBytes(usage.maxBytes)} · ${fmtInt(usage.files)} / ${fmtInt(usage.maxFiles)} tệp.</p><button class="btn sm" type="button" data-p="cleanup">Dọn tệp không còn dùng</button>`;
    box.dataset.count = assets.length;
  } catch (e) { box.innerHTML = `<p class="note">Không đọc được dung lượng (${esc(e.code || e.message)}).</p>`; }
}
/** Xoá tài sản mà không dự án hay việc máy nhà nào trỏ tới (bỏ qua tệp tạo trong 2 giờ gần đây). */
async function cleanupAssets() {
  const box = $('#usage');
  try {
    box.innerHTML = '<p class="note">Đang kiểm tra các dự án…</p>';
    const keep = new Set();
    const ps = (await cap.db.collection('projects').limit(500).get()).docs.map((d) => d.data());
    for (const p of ps) {
      if (p.sceneAsset) keep.add(p.sceneAsset);
      if (p.thumbAsset) keep.add(p.thumbAsset);
      try {
        const doc = await fetchJSONAsset(p.sceneAsset);
        const walk = (a) => { for (const n of a || []) { if (n.a) keep.add(n.a); walk(n.c); } };
        walk(doc.nodes);
      } catch { /* dự án lỗi: giữ nguyên */ }
    }
    for (const n of serialize().nodes) { const walk = (x) => { if (x.a) keep.add(x.a); for (const c of x.c || []) walk(c); }; walk(n); }
    if (cap.isOwner) {
      const js = (await cap.db.collection('jobs').limit(500).get()).docs.map((d) => d.data());
      for (const j of js) { if (j.result?.asset) keep.add(j.result.asset); if (j.sceneAsset) keep.add(j.sceneAsset); }
    }
    const { assets } = await cap.assets.list();
    const cutoff = Date.now() - 2 * 3600 * 1000;
    const drop = assets.filter((a) => !keep.has(a.id) && Date.parse(a.createdAt) < cutoff);
    let freed = 0;
    for (const a of drop) { try { const r = await cap.assets.delete(a.id); if (r.deleted) freed += a.sizeBytes; } catch { /* bỏ qua */ } }
    toast(`Đã dọn ${drop.length} tệp, giải phóng ${fmtBytes(freed)}.`);
    showUsage();
  } catch (e) { box.innerHTML = `<p class="note">Dọn không được (${esc(e.code || e.message)}).</p>`; }
}

// ---------- Google Drive qua kết nối MCP của người xem ----------
const DRIVE = 'Google Drive';
function driveErrText(e) {
  switch (e && e.code) {
    case 'needs_reauth': return 'Kết nối Google Drive đã hết hạn. Vào claude.ai → Cài đặt → Kết nối để kết nối lại.';
    case 'server_not_connected': case 'server_not_found': return 'Bạn chưa kết nối Google Drive với Claude. Vào claude.ai → Cài đặt → Kết nối để thêm Google Drive.';
    case 'approval_required': case 'not_granted': case 'consent_required': return 'Cần cho phép artifact này dùng Google Drive. Bấm lại và chọn Cho phép.';
    case 'blocked_by_policy': return 'Tổ chức của bạn chặn Google Drive cho artifact.';
    case 'tool_error': return 'Google Drive báo lỗi: ' + String(e.message || '').slice(0, 200);
    case 'server_unavailable': case 'upstream_error': return 'Google Drive đang không phản hồi. Thử lại sau ít phút.';
    case 'cancelled': return 'Đã huỷ.';
    default: return 'Không dùng được Google Drive (' + ((e && (e.code || e.message)) || 'lỗi') + ').';
  }
}
async function driveSaveGLB() {
  const note = $('#drive-note');
  const say = (t) => { if (note) note.textContent = t; };
  try {
    say('Đang dựng file GLB…');
    const root = await buildExportRoot();
    const glb = await gltfBytes(root);
    const name = safeName(project.name) + '.glb';
    const input = { title: name, contentMimeType: 'model/gltf-binary', disableConversionToGoogleType: true };
    let fileArgs = false;
    try { fileArgs = !!(await cap.mcp.listTools()).fileArgs; } catch { /* không có */ }
    say('Đang gửi lên Google Drive (' + fmtBytes(glb.byteLength) + ')…');
    let res;
    const inline = () => {
      if (glb.byteLength > 700 * 1024) throw { code: 'too_big_inline' };
      return cap.mcp.callTool(DRIVE, 'create_file', { ...input, base64Content: b64FromBytes(glb) });
    };
    if (fileArgs) {
      try { res = await cap.mcp.callTool(DRIVE, 'create_file', { ...input, base64Content: { $file: { data: new Blob([glb], { type: 'model/gltf-binary' }), name, type: 'model/gltf-binary' } } }); }
      catch (e) { if (e.code === 'bad_request' || e.code === 'capability_disabled') res = await inline(); else throw e; }
    } else res = await inline();
    const p = res.payload || {};
    const link = typeof p.viewUrl === 'string' && p.viewUrl.startsWith('https://') ? p.viewUrl : null;
    say('');
    if (note && link) { note.innerHTML = `Đã lưu <b>${esc(name)}</b> lên Drive. <a href="${esc(link)}" target="_blank" rel="noopener">Mở trên Drive</a>`; }
    toast('Đã lưu ' + name + ' lên Google Drive.');
  } catch (e) {
    console.warn(e);
    say(e.code === 'too_big_inline' ? 'Mô hình lớn hơn 700 KB nên ứng dụng Claude đang dùng chưa gửi thẳng được. Xuất GLB rồi tải lên Drive bằng tay, hoặc mở artifact trên claude.ai bản mới.' : driveErrText(e));
  }
}
async function driveOpenDialog() {
  openDialog('Mở file 3D từ Google Drive', '<p class="note" id="dr-st">Đang tìm file .glb, .obj, .stl, .fbx, .dae và dự án .json…</p><div class="flist" id="dr-list" hidden></div>', [{ label: 'Đóng' }]);
  try {
    const q = "(title contains '.glb' or title contains '.gltf' or title contains '.obj' or title contains '.stl' or title contains '.fbx' or title contains '.dae' or title contains '.json' or title contains '.ply' or title contains '.las' or title contains '.usdz' or title contains '.xyz') and trashed = false and mimeType != 'application/vnd.google-apps.folder'";
    const res = await cap.mcp.callTool(DRIVE, 'search_files', { query: q, pageSize: 30, orderBy: 'modifiedTime desc', excludeContentSnippets: true });
    const files = (res.payload && Array.isArray(res.payload.files) ? res.payload.files : []).filter((f) => /\.(glb|gltf|obj|stl|fbx|dae|json|ply|las|usdz|xyz)$/i.test(f.title || ''));
    const stEl = $('#dr-st'), listEl = $('#dr-list');
    if (!stEl) return;
    if (!files.length) { stEl.textContent = 'Không thấy file 3D nào trên Drive của bạn.'; return; }
    stEl.textContent = 'Chọn một file để nhập vào bản vẽ (file .json mở thành dự án).';
    listEl.hidden = false;
    listEl.innerHTML = files.map((f, i) => `<div class="fitem"><span>${esc(f.title)}</span><small>${esc(fmtTime(Date.parse(f.modifiedTime)))}</small><button class="btn sm" type="button" data-dr="${i}">Nhập</button></div>`).join('');
    listEl.onclick = async (ev) => {
      const b = ev.target.closest('[data-dr]');
      if (!b) return;
      const f = files[+b.dataset.dr];
      b.disabled = true;
      b.textContent = 'Đang tải…';
      try {
        const r = await cap.mcp.callTool(DRIVE, 'download_file_content', { fileId: f.id });
        const b64 = extractB64(r);
        if (!b64) throw new Error('Drive không trả về nội dung file');
        const bytes = bytesFromB64(b64.replace(/\s+/g, ''));
        dlg.close();
        if (/\.json$/i.test(f.title)) {
          const doc = JSON.parse(new TextDecoder().decode(bytes));
          if (validDoc(doc)) confirmOpenDoc(doc, f.title); else toast('File JSON này không phải dự án.', 'err');
        } else if (SCAN_RE.test(f.title)) await openScanBytes(f.title, bytes);
        else await importModelBytes(f.title, bytes);
      } catch (err) { b.disabled = false; b.textContent = 'Thử lại'; toast(err.code ? driveErrText(err) : 'Không nhập được: ' + err.message, 'err', 6000); }
    };
  } catch (e) { const s = $('#dr-st'); if (s) s.textContent = driveErrText(e); }
}
/** Lấy base64 từ kết quả download_file_content (chưa quan sát được dạng chính xác, nên dò vài kiểu). */
function extractB64(res) {
  const looks = (s) => typeof s === 'string' && s.length > 8 && /^[A-Za-z0-9+/=\s_-]+$/.test(s.slice(0, 400));
  const p = res && res.payload;
  if (looks(p)) return p;
  if (p && typeof p === 'object') {
    for (const k of ['content', 'base64Content', 'data', 'contentBase64', 'base64', 'bytes']) if (looks(p[k])) return p[k];
    if (p.file && typeof p.file === 'object') for (const k of ['content', 'data', 'base64Content']) if (looks(p.file[k])) return p.file[k];
  }
  for (const c of (res && res.content) || []) {
    if (c.type === 'text' && looks(c.text)) return c.text;
    if (c.type === 'resource' && c.resource && looks(c.resource.blob)) return c.resource.blob;
    if (looks(c.blob)) return c.blob;
    if (looks(c.data)) return c.data;
  }
  return null;
}
