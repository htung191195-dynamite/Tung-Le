// =====================================================================
// 05 · Máy nhà: điều khiển từ xa (mọi thiết bị) + trạm chạy trên máy tính ở nhà (ứng dụng desktop)
// =====================================================================
const homeEl = $('#panel-home');
const home = {
  online: false, stationDoc: null, jobs: [], unsubStation: null, unsubJobs: null, unsubQueue: null, unsubPeers: null,
  isApp: false, running: false, queue: [], seen: new Set(), busy: false, info: null, blender: null, files: [], log: [],
  cfg: { folder: '~/Xuong3D', blender: '', presets: [], autostart: false, ...lsGet('xuong3d.station', {}) },
  installState: 'unavailable', folderReal: '', platform: '',
};
const JOB_LABEL = {
  save: 'Lưu bản vẽ về máy nhà', open: 'Mở trên máy nhà', render: 'Render ảnh bằng Blender', convert: 'Chuyển định dạng bằng Blender',
  screenshot: 'Chụp màn hình máy nhà', listFiles: 'Làm mới danh sách file', fetch: 'Lấy file từ máy nhà', preset: 'Chạy lệnh của tôi',
};
const ST_LABEL = { queued: 'Đang chờ', running: 'Đang chạy', done: 'Xong', error: 'Lỗi', expired: 'Hết hạn' };
const JOB_MAX_AGE = 6 * 3600 * 1000;

function homeLog(msg) {
  const line = new Date().toLocaleTimeString('vi-VN') + '  ' + msg;
  home.log.unshift(line);
  home.log.length = Math.min(home.log.length, 40);
  const el = $('#st-log');
  if (el) el.textContent = home.log.join('\n');
}
function setHomeIndicator() {
  const on = home.online || home.running;
  const s = $('#st-home');
  s.classList.toggle('on', on);
  s.querySelector('span').textContent = home.running ? 'Máy nhà: trạm đang chạy trên máy này' : on ? 'Máy nhà: trực tuyến' : (home.stationDoc ? 'Máy nhà: đang tắt' : 'Máy nhà: chưa cài trạm');
  $('#tab-home-dot').classList.toggle('on', on);
}

// ---------- khởi động phía người điều khiển ----------
async function initHome() {
  const d = cap.desktop;
  home.isApp = !!(d && d.fs);
  if (d && d.install && !home.isApp) home.installState = await d.install.state().catch(() => 'unavailable');
  if (cap.room) {
    try {
      home.unsubPeers = cap.room.onPeers(({ peers }) => {
        const on = peers.some((p) => p.presence && p.presence.role === 'station' && !(p.isMe && p.sameTab));
        if (on !== home.online) { home.online = on; setHomeIndicator(); if (homePanelVisible()) renderHome(); }
      });
    } catch (e) { console.warn(e); }
  }
  if (cap.db && cap.isOwner) {
    home.unsubStation = cap.db.doc('station/home').onSnapshot((s) => {
      home.stationDoc = s.exists ? s.data() : null;
      setHomeIndicator();
      if (homePanelVisible()) renderHome();
    }, (e) => console.warn('station', e));
    home.unsubJobs = cap.db.collection('jobs').orderBy('createdAt', 'desc').limit(25).onSnapshot((s) => {
      const prev = new Map(home.jobs.map((j) => [j.id, j.status]));
      home.jobs = s.docs.map((x) => ({ id: x.id, ...x.data() }));
      for (const j of home.jobs) {
        const was = prev.get(j.id);
        if (was && was !== j.status && (j.status === 'done' || j.status === 'error') && !home.running) {
          toast(`${JOB_LABEL[j.type] || 'Việc'}: ${ST_LABEL[j.status]}${j.message ? ' · ' + j.message : ''}`, j.status === 'error' ? 'err' : 'info', 6000);
        }
      }
      if (homePanelVisible()) renderHome();
    }, (e) => console.warn('jobs', e));
  }
  if (home.isApp) await initStationApp();
  setHomeIndicator();
  if (homePanelVisible()) renderHome();
}
function homePanelVisible() { return homeEl.classList.contains('is-active'); }

function cameraParams() {
  return {
    pos: camera.position.toArray().map(r4), target: orbit.target.toArray().map(r4), fov: persp.fov,
    ortho: camera === ortho, orthoH: r4(orthoHalf / (ortho.zoom || 1)),
  };
}
async function createJob(type, params = {}) {
  if (!cap.db) { toast('Cần mở artifact trên claude.ai để điều khiển máy nhà.', 'err'); return; }
  if (!cap.isOwner) { toast('Chỉ chủ artifact mới gửi lệnh cho máy nhà được.', 'err'); return; }
  const needsScene = ['save', 'open', 'render', 'convert'].includes(type);
  if (needsScene) {
    if (st.dirty || !st.pid || !st.meta) await saveNow();
    if (!st.pid || !st.meta?.sceneAsset) { toast('Hãy để dự án lưu lên đám mây xong rồi gửi lại.', 'err'); return; }
  }
  const id = 'j' + Date.now().toString(36) + rid(4);
  const job = { type, status: 'queued', createdAt: Date.now(), from: st.deviceName, params };
  if (needsScene) { job.pid = st.pid; job.name = project.name; job.sun = { az: project.env.sunAz, el: project.env.sunEl }; }
  try {
    await cap.db.doc('jobs/' + id).set(job);
    toast(`Đã gửi: ${JOB_LABEL[type]}.${home.online ? '' : ' Máy nhà đang tắt, việc sẽ chờ tối đa 6 giờ.'}`);
    pruneJobs();
  } catch (e) { toast('Gửi lệnh không được (' + (e.code || e.message) + ').', 'err'); }
}
async function pruneJobs() {
  try {
    const all = (await cap.db.collection('jobs').orderBy('createdAt', 'desc').limit(200).get()).docs;
    for (const d of all.slice(30)) {
      const j = d.data();
      if (j.status === 'running') continue;
      await cap.db.doc('jobs/' + d.id).delete();
      if (j.result && j.result.asset) cap.assets?.delete(j.result.asset).catch(() => {});
    }
  } catch (e) { console.warn('prune', e); }
}

// ---------- giao diện thẻ Máy nhà ----------
function renderHome() {
  const sd = home.stationDoc;
  const on = home.online || home.running;
  let h = home.isApp ? stationAppHTML() : '';
  h += `<div class="sec"><div class="station${on ? ' on' : ''}"><div class="big">${icon('pc')}</div><div><b>${on ? 'Máy nhà đang trực tuyến' : sd ? 'Máy nhà đang tắt' : 'Chưa có trạm máy nhà'}</b><small>${sd ? `${esc(sd.host || 'Máy tính')} · ${esc(sd.platformName || sd.platform || '')}${sd.blender ? ' · Blender ' + esc(sd.blender.version) : ' · chưa thấy Blender'}` : 'Cài ứng dụng trên máy tính ở nhà theo hướng dẫn bên dưới.'}</small>${sd && !on ? `<small>Lần cuối hoạt động ${fmtTime(sd.updatedAt)}</small>` : ''}</div></div></div>`;
  if (!cap.db) {
    h += `<div class="sec"><p class="note">Mở artifact này trên claude.ai (đã đăng nhập) để điều khiển máy nhà. Chế độ hiện tại chỉ vẽ và xuất file trên thiết bị này.</p></div>`;
  } else if (!cap.isOwner) {
    h += `<div class="sec"><p class="note">Chỉ chủ artifact mới gửi lệnh cho máy nhà được.</p></div>`;
  } else {
    const bl = !!(sd && sd.blender);
    h += `<div class="sec"><h2>Gửi lệnh cho máy nhà</h2><p class="note">Lệnh dùng bản đã lưu của dự án <b>${esc(project.name)}</b> và góc nhìn hiện tại.</p><div class="acts">`;
    h += act('save', 'down', 'Lưu bản vẽ về máy', 'GLB, OBJ, DXF, STL hoặc .json vào thư mục Xưởng 3D');
    h += act('openBlender', 'cube', 'Mở bằng Blender', bl ? 'Tạo file .blend có sẵn camera theo góc nhìn này' : 'Cần cài Blender trên máy nhà', !bl);
    h += act('openApp', 'export', 'Mở bằng phần mềm khác', 'DXF cho AutoCAD, OBJ cho SketchUp, 3ds Max');
    h += act('render', 'image', 'Render ảnh', bl ? 'Blender EEVEE hoặc Cycles, gửi ảnh về đây' : 'Cần cài Blender trên máy nhà', !bl);
    h += act('convert', 'refresh', 'Xuất .blend, .fbx', bl ? 'Chuyển định dạng bằng Blender' : 'Cần cài Blender trên máy nhà', !bl);
    h += act('screenshot', 'pc', 'Chụp màn hình máy nhà', 'Xem máy nhà đang hiện gì');
    h += act('fetch', 'import', 'Lấy file từ máy nhà', 'Nhập mô hình trong thư mục Xưởng 3D');
    h += act('presets', 'play', 'Lệnh của tôi', sd && sd.presets && sd.presets.length ? sd.presets.length + ' lệnh đặt sẵn ở máy nhà' : 'Đặt lệnh tại máy nhà', !(sd && sd.presets && sd.presets.length));
    h += '</div></div>';
    h += `<div class="sec"><h2>Việc đã gửi<span class="sp"></span>${home.jobs.length ? `<button class="btn sm" type="button" data-h="clear">Xoá việc đã xong</button>` : ''}</h2>${jobsHTML()}</div>`;
  }
  if (!home.isApp) h += setupHTML();
  homeEl.innerHTML = h;
  const lg = $('#st-log');
  if (lg) lg.textContent = home.log.join('\n');
}
function act(key, ic, title, small, disabled = false) {
  return `<button class="act" type="button" data-h="${key}" ${disabled ? 'disabled' : ''}>${icon(ic)}<b>${esc(title)}</b><small>${esc(small)}</small></button>`;
}
function jobsHTML() {
  if (!home.jobs.length) return '<p class="empty">Chưa gửi việc nào.</p>';
  return '<div class="jobs">' + home.jobs.map((j) => {
    const r = j.result || {};
    let extra = '';
    if (j.status === 'done' && r.asset && r.kind === 'image') extra = `<img src="/_blob/${esc(r.asset)}" alt="${esc(JOB_LABEL[j.type])}" loading="lazy" data-img="${esc(r.asset)}">`;
    if (j.status === 'done' && r.asset && r.kind !== 'image') extra = `<div class="row"><button class="btn sm pri" type="button" data-imp="${esc(j.id)}">${icon('import')}Nhập ${esc(r.name || 'file')} vào bản vẽ</button></div>`;
    if (j.status === 'done' && r.path) extra += `<div class="msg num">${esc(r.path)}</div>`;
    return `<div class="job"><div class="top"><span class="st ${esc(j.status)}">${esc(ST_LABEL[j.status] || j.status)}</span><b>${esc(JOB_LABEL[j.type] || j.type)}${j.params && j.params.format ? ' · ' + esc(String(j.params.format).toUpperCase()) : ''}</b><small class="num">${fmtTime(j.createdAt)}</small></div>${j.message ? `<div class="msg">${esc(j.message)}</div>` : ''}${extra}</div>`;
  }).join('') + '</div>';
}
function setupHTML() {
  let h = `<div class="sec"><h2>Cách bật trạm máy nhà</h2>`;
  if (home.installState === 'available') h += `<p class="note">Máy này đang chạy ứng dụng Claude: có thể cài trạm ngay tại đây.</p><button class="btn pri" type="button" data-h="install">${icon('pc')}Cài làm ứng dụng trên máy này</button>`;
  else if (home.installState === 'installed') h += `<p class="note">Máy này đã cài ứng dụng Xưởng Bản Vẽ 3D. Mở ứng dụng đó rồi vào thẻ Máy nhà để bật trạm.</p>`;
  h += `<ol class="note" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px">
    <li>Trên máy tính ở nhà, mở <b>ứng dụng Claude</b> (bản máy tính) và mở artifact này.</li>
    <li>Bấm <b>Cài làm ứng dụng</b> trong thẻ này, hoặc menu ⋯ của artifact → <b>Install as app</b>.</li>
    <li>Mở ứng dụng <b>Xưởng Bản Vẽ 3D</b> vừa cài → thẻ <b>Máy nhà</b> → <b>Bật trạm</b> → <b>Cho phép</b> truy cập máy.</li>
    <li>Để ứng dụng mở (thu nhỏ cũng được). Lệnh gửi từ điện thoại hay máy cơ quan sẽ chạy ở máy nhà.</li></ol>
    <p class="note">Trạm chỉ chạy các lệnh có sẵn ở trên và lệnh do bạn tự đặt tại máy nhà. Nó làm việc trong thư mục <b>Xuong3D</b> ở thư mục người dùng. Có Blender (miễn phí) thì dùng thêm được render và file .blend.</p>
    <p class="note">Muốn Claude trực tiếp thao tác máy nhà (chạy lệnh, mở phần mềm, sửa file): bật <b>Remote Control</b> trong ứng dụng Claude: Cài đặt → Claude Code → Remote Control.</p></div>`;
  return h;
}
homeEl.addEventListener('click', async (e) => {
  const imgEl = e.target.closest('[data-img]');
  if (imgEl) { showImage(imgEl.dataset.img); return; }
  const imp = e.target.closest('[data-imp]');
  if (imp) { importJobResult(home.jobs.find((j) => j.id === imp.dataset.imp), imp); return; }
  const b = e.target.closest('[data-h]');
  if (!b) return;
  switch (b.dataset.h) {
    case 'save': return pickFormat('Lưu bản vẽ về máy nhà', ['glb', 'obj', 'dxf', 'stl', 'json'], (f) => createJob('save', { format: f }));
    case 'openBlender': return createJob('open', { app: 'blender', camera: cameraParams() });
    case 'openApp': return pickFormat('Mở bằng phần mềm mặc định trên máy nhà', ['dxf', 'obj', 'glb', 'stl'], (f) => createJob('open', { app: 'default', format: f }), 'Máy nhà sẽ mở file bằng phần mềm đang gắn với đuôi file đó (ví dụ .dxf mở bằng AutoCAD).');
    case 'render': return renderDialog();
    case 'convert': return pickFormat('Chuyển định dạng bằng Blender', ['blend', 'fbx', 'obj', 'stl', 'usdz', 'ply'], (f) => createJob('convert', { format: f, camera: cameraParams() }));
    case 'screenshot': return createJob('screenshot');
    case 'fetch': return fetchDialog();
    case 'presets': return presetDialog();
    case 'clear': return clearJobs();
    case 'install': return installApp(b);
    case 'start': return startStation();
    case 'stop': return stopStation();
    case 'openFolder': return openFolder();
    case 'redetect': home.blender = await detectBlender(); await writeStationDoc(); renderHome(); return;
    case 'saveCfg': return saveStationCfg();
    case 'addPreset': home.cfg.presets.push({ id: 'p' + rid(5), label: '', cmd: '' }); renderHome(); return;
    case 'delPreset': home.cfg.presets = home.cfg.presets.filter((p) => p.id !== b.dataset.id); renderHome(); return;
    case 'perms': cap.desktop.permissions.manage().catch(() => toast('Mở quyền trong menu của ứng dụng.')); return;
  }
});
const FMT_NOTE = { glb: 'Blender, web, Windows 3D Viewer', obj: 'SketchUp, 3ds Max, Rhino', dxf: 'AutoCAD, BricsCAD', stl: 'In 3D', json: 'Dự án Xưởng Bản Vẽ 3D', blend: 'Blender, có camera và nắng', fbx: '3ds Max, Maya, Unreal, Unity', usdz: 'Apple, Omniverse', ply: 'Đám mây điểm, MeshLab' };
function pickFormat(title, fmts, done, note = '') {
  openDialog(title, `${note ? `<p class="note">${esc(note)}</p>` : ''}<div class="acts">${fmts.map((f) => `<button class="act" type="button" data-fmt="${f}"><b>.${f}</b><small>${esc(FMT_NOTE[f] || '')}</small></button>`).join('')}</div>`, [{ label: 'Huỷ' }]);
  dlg.querySelector('.acts').onclick = (ev) => { const b = ev.target.closest('[data-fmt]'); if (b) { dlg.close(); done(b.dataset.fmt); } };
}
function renderDialog() {
  const a = viewportEl.clientWidth / Math.max(1, viewportEl.clientHeight);
  openDialog('Render ảnh bằng Blender trên máy nhà', `<p class="note">Dùng góc nhìn hiện tại và hướng nắng của dự án. Ảnh render xong sẽ hiện trong danh sách việc.</p>
    <div class="grid2"><label class="fld"><span>Bộ render</span><select class="inp" id="rd-eng"><option value="eevee">EEVEE (nhanh)</option><option value="cycles">Cycles (đẹp, chậm)</option></select></label>
    <label class="fld"><span>Kích thước</span><select class="inp" id="rd-size"><option value="1280">1280 px</option><option value="1920" selected>1920 px</option><option value="3840">3840 px (4K)</option></select></label>
    <label class="fld"><span>Số mẫu Cycles</span><input class="inp num" id="rd-samp" value="96" inputmode="numeric"></label>
    <label class="chk" style="align-self:end"><input type="checkbox" id="rd-ground" checked>Có mặt nền</label></div>`,
  [{ label: 'Huỷ' }, { label: 'Gửi lệnh render', pri: true, run: () => {
    const w = +$('#rd-size').value;
    createJob('render', { engine: $('#rd-eng').value, width: w, height: Math.round(w / a / 2) * 2, samples: clamp(Math.round(num($('#rd-samp').value) || 96), 8, 4096), ground: $('#rd-ground').checked, camera: cameraParams() });
  } }]);
}
function fetchDialog() {
  const files = (home.stationDoc && home.stationDoc.files) || [];
  const models = files.filter((f) => /\.(glb|gltf|obj|stl|fbx|dae|json)$/i.test(f.path));
  openDialog('Lấy file từ máy nhà', `<p class="note">File trong thư mục ${esc(home.stationDoc?.folder || 'Xuong3D')} trên máy nhà. Chép thêm file .glb, .obj, .stl, .fbx, .dae (ví dụ xuất từ SketchUp) vào đó rồi bấm Làm mới.</p>
    ${models.length ? `<div class="flist">${models.slice(0, 120).map((f, i) => `<div class="fitem"><span>${esc(f.path)}</span><small>${fmtBytes(f.size)}</small><button class="btn sm" type="button" data-fi="${i}">Lấy về</button></div>`).join('')}</div>` : '<p class="empty">Chưa thấy file mô hình nào.</p>'}`,
  [{ label: 'Làm mới danh sách', run: () => { createJob('listFiles'); } }, { label: 'Đóng' }]);
  const list = dlg.querySelector('.flist');
  if (list) list.onclick = (ev) => { const b = ev.target.closest('[data-fi]'); if (b) { dlg.close(); createJob('fetch', { file: models[+b.dataset.fi].path }); } };
}
function presetDialog() {
  const ps = (home.stationDoc && home.stationDoc.presets) || [];
  openDialog('Lệnh của tôi', `<p class="note">Các lệnh này do bạn đặt tại máy nhà. Từ đây chỉ chọn để chạy, không sửa được nội dung lệnh.</p><div class="acts">${ps.map((p) => `<button class="act" type="button" data-pr="${esc(p.id)}">${icon('play')}<b>${esc(p.label)}</b></button>`).join('')}</div>`, [{ label: 'Đóng' }]);
  dlg.querySelector('.acts').onclick = (ev) => { const b = ev.target.closest('[data-pr]'); if (b) { dlg.close(); createJob('preset', { id: b.dataset.pr }); } };
}
async function clearJobs() {
  for (const j of home.jobs.filter((x) => x.status !== 'queued' && x.status !== 'running')) {
    try { await cap.db.doc('jobs/' + j.id).delete(); if (j.result?.asset) cap.assets?.delete(j.result.asset).catch(() => {}); } catch { /* bỏ qua */ }
  }
}
function showImage(id) {
  openDialog('Ảnh từ máy nhà', `<img src="/_blob/${esc(id)}" alt="Ảnh từ máy nhà" style="width:100%;border-radius:8px;border:1px solid var(--line)">`, [{ label: 'Tải ảnh về', run: async () => { try { const r = await fetch('/_blob/' + encodeURIComponent(id)); const b = await r.blob(); await saveFile('anh-may-nha-' + Date.now() + (b.type.includes('png') ? '.png' : '.jpg'), b); } catch (e) { toast('Không tải được ảnh.', 'err'); } return false; } }, { label: 'Đóng' }], { wide: true });
}
async function importJobResult(j, btn) {
  if (!j || !j.result || !j.result.asset) return;
  btn.disabled = true;
  try {
    const bytes = await fetchAssetBytes(j.result.asset);
    const name = j.result.name || 'mo-hinh.glb';
    if (/\.json$/i.test(name)) { const doc = JSON.parse(new TextDecoder().decode(bytes)); if (validDoc(doc)) confirmOpenDoc(doc, name); else toast('File JSON không phải dự án.', 'err'); }
    else await importModelBytes(name, bytes);
  } catch (e) { toast('Không nhập được: ' + e.message, 'err'); }
  btn.disabled = false;
}
async function installApp(btn) {
  btn.disabled = true;
  try {
    const r = await cap.desktop.install.request();
    if (r === 'installed') toast('Đang cài ứng dụng. Mở ứng dụng Xưởng Bản Vẽ 3D rồi vào thẻ Máy nhà để bật trạm.', 'info', 8000);
    else if (r === 'cancelled') toast('Đã huỷ cài đặt.');
    else toast('Chưa cài được ở đây (' + r + ').', 'err');
  } catch (e) { toast('Không cài được: ' + e.message, 'err'); }
  btn.disabled = false;
}

// =====================================================================
// Trạm máy nhà: chỉ chạy trong ứng dụng desktop đã cài, có quyền full-access
// =====================================================================
function stationAppHTML() {
  const c = home.cfg;
  let h = `<div class="sec"><h2>${icon('pc')}<span>Trạm trên máy này</span><span class="sp"></span><span class="chip ${home.running ? 'ok' : ''}"><i></i><span>${home.running ? 'Đang chạy' : 'Đang tắt'}</span></span></h2>`;
  h += home.running
    ? `<p class="note">Máy này đang nhận lệnh từ các thiết bị khác của bạn. Đóng cửa sổ ứng dụng thì trạm dừng.</p><div class="row"><button class="btn" type="button" data-h="stop">Tắt trạm</button><button class="btn" type="button" data-h="openFolder">${icon('folder')}Mở thư mục</button><button class="btn" type="button" data-h="perms">Quyền của ứng dụng</button></div>`
    : `<p class="note">Bật trạm để điện thoại hay máy cơ quan gửi lệnh về máy này. Ứng dụng sẽ hỏi quyền truy cập file và chạy chương trình.</p><button class="btn pri" type="button" data-h="start">${icon('play')}Bật trạm</button>`;
  h += `<label class="fld"><span>Thư mục làm việc</span><input class="inp" id="sc-folder" value="${esc(c.folder)}" spellcheck="false"></label>`;
  h += `<label class="fld"><span>Blender ${home.blender ? '· đã thấy bản ' + esc(home.blender.version) : '· chưa thấy'}</span><input class="inp" id="sc-blender" value="${esc(c.blender || (home.blender ? home.blender.path : ''))}" placeholder="Để trống để tự tìm" spellcheck="false"></label>`;
  h += `<div class="row"><button class="btn sm" type="button" data-h="redetect">${icon('refresh')}Tìm lại Blender</button></div>`;
  h += `<h2 style="margin-top:6px">Lệnh của tôi</h2><p class="note">Lệnh chạy trong thư mục làm việc (Windows: cmd, macOS/Linux: shell). Thiết bị khác chỉ thấy tên lệnh. Ví dụ: <span class="num">"C:\\Program Files\\SketchUp\\SketchUp 2024\\SketchUp.exe"</span></p>`;
  for (const p of c.presets) h += `<div class="preset" data-pid="${esc(p.id)}"><input class="inp" data-pf="label" value="${esc(p.label)}" placeholder="Tên lệnh"><input class="inp num" data-pf="cmd" value="${esc(p.cmd)}" placeholder="Lệnh" spellcheck="false"><button class="tb" type="button" data-h="delPreset" data-id="${esc(p.id)}" aria-label="Xoá lệnh">${icon('trash')}</button></div>`;
  h += `<div class="row"><button class="btn sm" type="button" data-h="addPreset">${icon('plus')}Thêm lệnh</button><button class="btn sm pri" type="button" data-h="saveCfg">Lưu cài đặt trạm</button></div>`;
  h += `<h2 style="margin-top:6px">Nhật ký</h2><pre class="log" id="st-log"></pre></div>`;
  return h;
}
function readCfgInputs() {
  const f = $('#sc-folder'), b = $('#sc-blender');
  if (f) home.cfg.folder = f.value.trim() || '~/Xuong3D';
  if (b) home.cfg.blender = b.value.trim();
  $$('.preset').forEach((row) => {
    const p = home.cfg.presets.find((x) => x.id === row.dataset.pid);
    if (!p) return;
    p.label = row.querySelector('[data-pf="label"]').value.trim().slice(0, 60);
    p.cmd = row.querySelector('[data-pf="cmd"]').value.trim().slice(0, 1000);
  });
  home.cfg.presets = home.cfg.presets.filter((p) => p.label && p.cmd);
}
async function saveStationCfg() {
  readCfgInputs();
  lsSet('xuong3d.station', home.cfg);
  if (home.running) {
    await ensureFolders();
    home.blender = await detectBlender();
    await refreshFiles();
    await writeStationDoc();
  }
  toast('Đã lưu cài đặt trạm.');
  renderHome();
}

function drawAppIcon(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const s = size / 32;
  g.fillStyle = '#0d5661';
  g.beginPath(); g.roundRect(s, s, 30 * s, 30 * s, 7 * s); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 1.8 * s; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(16 * s, 6.5 * s); g.lineTo(7.5 * s, 11 * s); g.lineTo(7.5 * s, 21 * s); g.lineTo(16 * s, 25.5 * s); g.lineTo(24.5 * s, 21 * s); g.lineTo(24.5 * s, 11 * s); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(7.5 * s, 11 * s); g.lineTo(16 * s, 15.5 * s); g.lineTo(24.5 * s, 11 * s); g.moveTo(16 * s, 15.5 * s); g.lineTo(16 * s, 25.5 * s); g.stroke();
  g.strokeStyle = '#d97b12'; g.lineWidth = 2 * s; g.lineCap = 'round';
  g.beginPath(); g.moveTo(4 * s, 28 * s); g.lineTo(13 * s, 28 * s); g.stroke();
  return c.toDataURL('image/png');
}
function drawTrayIcon() {
  const c = document.createElement('canvas');
  c.width = c.height = 36;
  const g = c.getContext('2d');
  g.strokeStyle = '#000'; g.lineWidth = 3; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(18, 4); g.lineTo(5, 11); g.lineTo(5, 25); g.lineTo(18, 32); g.lineTo(31, 25); g.lineTo(31, 11); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(5, 11); g.lineTo(18, 18); g.lineTo(31, 11); g.moveTo(18, 18); g.lineTo(18, 32); g.stroke();
  return c.toDataURL('image/png');
}
async function initStationApp() {
  const d = cap.desktop;
  d.app.dock.setIcon(drawAppIcon()).catch(() => {});
  st.deviceName = 'Máy nhà';
  try {
    const s = await d.permissions.state('full-access');
    if (s === 'granted' && home.cfg.autostart) await startStation(true);
  } catch (e) { console.warn(e); }
}
async function startStation(auto = false) {
  const d = cap.desktop;
  if (!d || !d.fs) return;
  if (!cap.db || !cap.isOwner) { toast('Trạm cần đăng nhập đúng tài khoản chủ artifact.', 'err'); return; }
  readCfgInputs();
  try {
    if (!auto) await d.permissions.request(['full-access', 'menu-bar', 'notifications']);
    const s = await d.permissions.state('full-access');
    if (s !== 'granted') {
      toast(s === 'denied' ? 'Bạn đã từ chối quyền truy cập máy. Mở Quyền của ứng dụng để bật lại.' : 'Chưa có quyền truy cập máy nên chưa bật được trạm.', 'err', 7000);
      renderHome();
      return;
    }
  } catch (e) { toast('Không xin được quyền: ' + e.message, 'err'); return; }
  home.running = true;
  home.cfg.autostart = true;
  lsSet('xuong3d.station', home.cfg);
  try {
    home.platform = await d.os.platform();
    home.info = await d.os.info().catch(() => null);
    await ensureFolders();
    home.blender = await detectBlender();
    await refreshFiles();
    await writeStationDoc();
  } catch (e) { homeLog('Lỗi khởi động: ' + e.message); }
  if (cap.room) cap.room.presence({ role: 'station', since: Date.now() }).catch(() => {});
  home.unsubQueue = cap.db.collection('jobs').where('status', '==', 'queued').onSnapshot((snap) => {
    for (const doc of snap.docs) if (!home.seen.has(doc.id)) { home.seen.add(doc.id); home.queue.push({ id: doc.id, job: doc.data() }); }
    pump();
  }, (e) => homeLog('Mất kết nối hàng đợi: ' + (e.code || e.message)));
  setTray();
  homeLog('Trạm đã bật. Thư mục: ' + home.folderReal + (home.blender ? ' · Blender ' + home.blender.version : ' · chưa thấy Blender'));
  setHomeIndicator();
  renderHome();
}
function stopStation() {
  home.running = false;
  home.cfg.autostart = false;
  lsSet('xuong3d.station', home.cfg);
  if (home.unsubQueue) { home.unsubQueue(); home.unsubQueue = null; }
  if (cap.room) cap.room.presence({ role: null }).catch(() => {});
  cap.desktop?.tray?.remove().catch(() => {});
  homeLog('Trạm đã tắt.');
  setHomeIndicator();
  renderHome();
}
async function setTray() {
  const d = cap.desktop;
  try {
    if ((await d.permissions.state('menu-bar')) !== 'granted') return;
    await d.tray.set({
      icon: drawTrayIcon(), iconIsTemplate: true, toolTip: 'Trạm máy nhà đang nhận lệnh',
      menu: [{ label: 'Mở Xưởng Bản Vẽ 3D', click: () => d.window.show().catch(() => {}) }, { type: 'separator' }, { label: 'Tắt trạm', click: () => stopStation() }],
    });
  } catch (e) { console.warn('tray', e); }
}
async function notify(body) {
  try { if ((await cap.desktop.permissions.state('notifications')) === 'granted') await cap.desktop.notification.show({ body: body.slice(0, 300) }); } catch { /* bỏ qua */ }
}

// ---------- tệp và tiến trình trên máy nhà ----------
const fsx = () => cap.desktop.fs;
function joinP(...parts) { return parts.filter(Boolean).join('/').replace(/\/+/g, '/'); }
async function ensureFolders() {
  const base = home.cfg.folder || '~/Xuong3D';
  for (const sub of ['', 'ban-ve', 'render', 'chup-man-hinh', '.xuong3d']) await fsx().mkdir(joinP(base, sub), { recursive: true }).catch(() => {});
  home.folderReal = await fsx().realpath(base).catch(() => base);
}
function sep() { return home.platform === 'win32' ? '\\' : '/'; }
function realJoin(...parts) { return [home.folderReal, ...parts].join(sep()); }
function run(file, args, { cwd, timeout = 900000 } = {}) {
  return new Promise((resolve, reject) => {
    let out = '', err = '', done = false;
    const keep = (s) => (s.length > 200000 ? s.slice(-200000) : s);
    const cp = cap.desktop.childProcess.spawn(file, args, cwd ? { cwd } : {});
    const t = setTimeout(() => { if (done) return; done = true; cp.kill('SIGKILL').catch(() => {}); reject(new Error('Quá thời gian chờ ' + Math.round(timeout / 60000) + ' phút')); }, timeout);
    cp.stdout.on('data', (c) => { out = keep(out + c); });
    cp.stderr.on('data', (c) => { err = keep(err + c); });
    cp.on('error', (e) => { if (done) return; done = true; clearTimeout(t); reject(e); });
    const fin = (code) => { if (done) return; done = true; clearTimeout(t); resolve({ code, stdout: out, stderr: err }); };
    cp.on('close', fin);
    cp.on('exit', (code) => setTimeout(() => fin(code), 300));
  });
}
function verNum(s) { return (String(s).match(/\d+(\.\d+)*/) || ['0'])[0].split('.').map(Number).reduce((a, n, i) => a + n / Math.pow(100, i), 0); }
async function detectBlender() {
  const fs = fsx();
  const plat = home.platform || await cap.desktop.os.platform();
  const cands = [];
  if (home.cfg.blender) cands.push(home.cfg.blender);
  if (plat === 'win32') {
    for (const base of ['C:/Program Files/Blender Foundation', 'C:/Program Files (x86)/Blender Foundation']) {
      try {
        const dirs = (await fs.readdir(base)).filter((e) => e.isDirectory).map((e) => e.name).sort((a, b) => verNum(b) - verNum(a));
        for (const d of dirs) cands.push(`${base}/${d}/blender.exe`);
      } catch { /* không có */ }
    }
    cands.push('C:/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe');
  } else if (plat === 'darwin') {
    cands.push('/Applications/Blender.app/Contents/MacOS/Blender', '~/Applications/Blender.app/Contents/MacOS/Blender');
  } else {
    cands.push('/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender', '/var/lib/flatpak/exports/bin/org.blender.Blender', '~/blender/blender');
  }
  for (const c of cands) {
    try {
      if (!(await fs.exists(c))) continue;
      const real = await fs.realpath(c);
      const r = await run(real, ['--version'], { timeout: 60000 });
      const m = /Blender\s+([\d.]+)/.exec(r.stdout + r.stderr);
      if (m) return { path: real, version: m[1] };
    } catch (e) { console.warn('blender?', c, e); }
  }
  return null;
}
async function refreshFiles() {
  const fs = fsx();
  const base = home.cfg.folder || '~/Xuong3D';
  const out = [];
  const walk = async (rel, depth) => {
    let ents = [];
    try { ents = await fs.readdir(joinP(base, rel)); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const p = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory && depth < 2) await walk(p, depth + 1);
      else if (e.isFile) {
        try { const s = await fs.stat(joinP(base, p)); out.push({ path: p, size: s.size, mtime: Math.round(s.mtimeMs) }); } catch { /* bỏ qua */ }
      }
    }
  };
  await walk('', 0);
  out.sort((a, b) => b.mtime - a.mtime);
  home.files = out.slice(0, 200);
}
async function writeStationDoc() {
  const info = home.info || {};
  const platName = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[home.platform] || home.platform;
  await cap.db.doc('station/home').set({
    host: String(info.hostname || 'Máy nhà').slice(0, 60), platform: home.platform, platformName: platName,
    folder: home.folderReal, blender: home.blender ? { version: home.blender.version } : null,
    files: home.files, presets: home.cfg.presets.map((p) => ({ id: p.id, label: p.label })),
    updatedAt: Date.now(), appVersion: APP_VERSION,
  }).catch((e) => homeLog('Không ghi được thông tin trạm: ' + (e.code || e.message)));
}

// ---------- hàng đợi việc ----------
async function pump() {
  if (home.busy || !home.running) return;
  const next = home.queue.shift();
  if (!next) return;
  home.busy = true;
  try { await processJob(next.id, next.job); } catch (e) { homeLog('Lỗi: ' + e.message); }
  home.busy = false;
  pump();
}
async function processJob(id, job) {
  const ref = cap.db.doc('jobs/' + id);
  if (!job || typeof job !== 'object' || !JOBS[job.type]) {
    await ref.update({ status: 'error', finishedAt: Date.now(), message: 'Loại việc không hỗ trợ.' }).catch(() => {});
    return;
  }
  if (Date.now() - (+job.createdAt || 0) > JOB_MAX_AGE) {
    await ref.update({ status: 'expired', finishedAt: Date.now(), message: 'Máy nhà bật sau hơn 6 giờ nên bỏ qua việc này.' }).catch(() => {});
    return;
  }
  const lease = await ref.acquire({ holder: 'tram-' + st.device, ttlMs: 900000 }).catch(() => ({ acquired: true }));
  if (!lease.acquired) return;
  const fresh = await ref.get();
  if (!fresh.exists || fresh.data().status !== 'queued') return;
  homeLog('Nhận việc: ' + JOB_LABEL[job.type]);
  await ref.update({ status: 'running', startedAt: Date.now(), message: 'Đang xử lý…' });
  const progress = async (m) => { homeLog('  ' + m); await ref.update({ message: String(m).slice(0, 300) }).catch(() => {}); };
  try {
    const result = (await JOBS[job.type](job, progress)) || {};
    const message = result.message || 'Xong';
    delete result.message;
    await ref.update({ status: 'done', finishedAt: Date.now(), result, message: String(message).slice(0, 500) });
    homeLog('Xong: ' + JOB_LABEL[job.type]);
    notify('Xưởng Bản Vẽ 3D: ' + JOB_LABEL[job.type] + ' · ' + message);
  } catch (e) {
    console.error(e);
    await ref.update({ status: 'error', finishedAt: Date.now(), message: String(e.message || e).slice(0, 500) }).catch(() => {});
    homeLog('Lỗi: ' + (e.message || e));
  }
  try { await refreshFiles(); await writeStationDoc(); } catch { /* bỏ qua */ }
}
function pickOne(v, allowed, dflt) { return allowed.includes(v) ? v : dflt; }
/** Tải bản đã lưu mới nhất của dự án mà việc nhắc tới. */
async function jobDoc(job) {
  for (let i = 0; i < 2; i++) {
    const s = await cap.db.doc('projects/' + String(job.pid || '')).get();
    if (!s.exists) throw new Error('Không tìm thấy dự án trên đám mây.');
    const meta = s.data();
    try {
      const doc = await fetchJSONAsset(meta.sceneAsset);
      if (!validDoc(doc)) throw new Error('Dữ liệu dự án hỏng.');
      return { doc, base: safeName(doc.name, 'ban-ve') };
    } catch (e) { if (i) throw e; await sleep(1500); }
  }
}
async function writeOut(sub, files) {
  const paths = [];
  for (const [name, bytes] of Object.entries(files)) {
    await fsx().writeFile(joinP(home.cfg.folder, sub, name), bytes);
    paths.push(realJoin(sub, name));
  }
  return paths;
}
async function tmpGLB(doc, base) {
  const root = await buildExportRoot({ doc });
  const glb = await gltfBytes(root);
  const p = joinP(home.cfg.folder, '.xuong3d', base + '.glb');
  await fsx().writeFile(p, glb);
  return realJoin('.xuong3d', base + '.glb');
}
async function runBlender(cfgObj, progress) {
  if (!home.blender) throw new Error('Chưa tìm thấy Blender trên máy nhà. Cài Blender hoặc nhập đường dẫn trong thẻ Máy nhà của ứng dụng.');
  await fsx().writeFile(joinP(home.cfg.folder, '.xuong3d', 'xuong3d_blender.py'), BLENDER_PY);
  const cfgName = 'cfg-' + Date.now() + '.json';
  await fsx().writeFile(joinP(home.cfg.folder, '.xuong3d', cfgName), JSON.stringify(cfgObj));
  await progress('Blender đang chạy…');
  const r = await run(home.blender.path, ['-b', '--factory-startup', '-P', realJoin('.xuong3d', 'xuong3d_blender.py'), '--', realJoin('.xuong3d', cfgName)], { cwd: home.folderReal });
  fsx().rm(joinP(home.cfg.folder, '.xuong3d', cfgName), { force: true }).catch(() => {});
  if (!/XUONG3D_OK/.test(r.stdout)) {
    const tail = (r.stderr + '\n' + r.stdout).trim().split('\n').filter((l) => /error|lỗi|traceback|exception/i.test(l)).slice(-4).join(' · ');
    throw new Error('Blender báo lỗi' + (tail ? ': ' + tail.slice(0, 400) : ' (mã ' + r.code + ')'));
  }
}
function stamp() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }
async function shrinkImage(bytes, type, maxW = 1920) {
  const bmp = await createImageBitmap(new Blob([bytes], { type }));
  const s = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.86));
}
function camParams(p) {
  if (!p || !Array.isArray(p.pos) || !Array.isArray(p.target)) return null;
  const n3 = (a) => a.slice(0, 3).map((x) => (Number.isFinite(+x) ? +x : 0));
  return { pos: n3(p.pos), target: n3(p.target), fov: clamp(+p.fov || 45, 5, 120), ortho: !!p.ortho, orthoH: clamp(+p.orthoH || 20, 0.1, 5000) };
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };

const JOBS = {
  async save(job, progress) {
    const fmtKey = pickOne(job.params?.format, ['glb', 'obj', 'dxf', 'stl', 'json'], 'glb');
    const { doc, base } = await jobDoc(job);
    await progress('Đang tạo file ' + fmtKey.toUpperCase() + '…');
    const files = fmtKey === 'json' ? { [base + '.json']: enc.encode(JSON.stringify(doc)) } : await exportFiles(await buildExportRoot({ doc, notes: fmtKey === 'dxf' }), fmtKey, base);
    const paths = await writeOut('ban-ve', files);
    return { path: paths[0], message: 'Đã lưu ' + Object.keys(files).join(', ') };
  },
  async open(job, progress) {
    const app = pickOne(job.params?.app, ['blender', 'default'], 'default');
    const { doc, base } = await jobDoc(job);
    if (app === 'blender') {
      const glb = await tmpGLB(doc, base);
      const out = realJoin('ban-ve', base + '.blend');
      await runBlender({ mode: 'convert', format: 'blend', glb, out, camera: camParams(job.params?.camera), sun: job.sun, ground: true }, progress);
      await cap.desktop.shell.openPath(out);
      return { path: out, message: 'Đã mở ' + base + '.blend trong Blender' };
    }
    const fmtKey = pickOne(job.params?.format, ['dxf', 'obj', 'glb', 'stl'], 'dxf');
    await progress('Đang tạo file ' + fmtKey.toUpperCase() + '…');
    const files = await exportFiles(await buildExportRoot({ doc, notes: fmtKey === 'dxf' }), fmtKey, base);
    const paths = await writeOut('ban-ve', files);
    await cap.desktop.shell.openPath(paths[0]);
    return { path: paths[0], message: 'Đã mở ' + base + '.' + fmtKey + ' bằng phần mềm mặc định' };
  },
  async render(job, progress) {
    const p = job.params || {};
    const { doc, base } = await jobDoc(job);
    const glb = await tmpGLB(doc, base);
    const fname = `${base}-${stamp()}.png`;
    const out = realJoin('render', fname);
    const w = clamp(Math.round(+p.width || 1920), 320, 7680), hgt = clamp(Math.round(+p.height || 1080), 240, 4320);
    await runBlender({ mode: 'render', glb, out, engine: pickOne(p.engine, ['eevee', 'cycles'], 'eevee'), samples: clamp(+p.samples || 96, 8, 4096), width: w, height: hgt, camera: camParams(p.camera), sun: job.sun, ground: p.ground !== false }, progress);
    await progress('Đang gửi ảnh về…');
    const png = await fsx().readFile(joinP(home.cfg.folder, 'render', fname));
    const blob = png.byteLength > 18 * 1024 * 1024 ? await shrinkImage(png, 'image/png', 3840) : new Blob([png], { type: 'image/png' });
    const up = await cap.assets.upload(blob, { type: blob.type || 'image/png' });
    return { asset: up.id, kind: 'image', path: out, message: `Render ${w} × ${hgt} xong` };
  },
  async convert(job, progress) {
    const fmtKey = pickOne(job.params?.format, ['blend', 'fbx', 'obj', 'stl', 'usdz', 'ply'], 'blend');
    const { doc, base } = await jobDoc(job);
    const glb = await tmpGLB(doc, base);
    const out = realJoin('ban-ve', base + '.' + fmtKey);
    await runBlender({ mode: 'convert', format: fmtKey, glb, out, camera: camParams(job.params?.camera), sun: job.sun, ground: fmtKey === 'blend' }, progress);
    return { path: out, message: 'Đã tạo ' + base + '.' + fmtKey };
  },
  async screenshot(job, progress) {
    const fname = 'man-hinh-' + stamp() + '.png';
    const out = realJoin('chup-man-hinh', fname);
    const plat = home.platform;
    await progress('Đang chụp màn hình…');
    if (plat === 'win32') {
      const ps = "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size); $bmp.Save('" + out.replace(/'/g, "''") + "',[System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()";
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { timeout: 60000 });
    } else if (plat === 'darwin') {
      await run('/usr/sbin/screencapture', ['-x', out], { timeout: 60000 });
    } else {
      let ok = false;
      for (const [cmd, args] of [['gnome-screenshot', ['-f', out]], ['spectacle', ['-b', '-n', '-o', out]], ['import', ['-window', 'root', out]], ['scrot', [out]]]) {
        try { const r = await run(cmd, args, { timeout: 60000 }); if (r.code === 0 && await fsx().exists(joinP(home.cfg.folder, 'chup-man-hinh', fname))) { ok = true; break; } } catch { /* thử lệnh khác */ }
      }
      if (!ok) throw new Error('Không có công cụ chụp màn hình (gnome-screenshot, spectacle, import, scrot).');
    }
    const rel = joinP(home.cfg.folder, 'chup-man-hinh', fname);
    if (!(await fsx().exists(rel))) throw new Error(plat === 'darwin' ? 'Chưa chụp được: cho ứng dụng Claude quyền Ghi màn hình trong Cài đặt hệ thống → Quyền riêng tư.' : 'Chưa chụp được màn hình.');
    const bytes = await fsx().readFile(rel);
    const jpg = await shrinkImage(bytes, 'image/png', 1920);
    const up = await cap.assets.upload(jpg, { type: 'image/jpeg' });
    return { asset: up.id, kind: 'image', path: out, message: 'Đã chụp màn hình' };
  },
  async listFiles() {
    await refreshFiles();
    return { message: home.files.length + ' file trong thư mục' };
  },
  async fetch(job, progress) {
    const want = String(job.params?.file || '');
    const f = home.files.find((x) => x.path === want);
    if (!f || want.includes('..')) throw new Error('File không có trong thư mục làm việc.');
    if (f.size > 15 * 1024 * 1024) throw new Error('File lớn hơn 15 MB, chưa gửi qua được.');
    await progress('Đang đọc ' + want + '…');
    const bytes = await fsx().readFile(joinP(home.cfg.folder, want));
    const name = want.split('/').pop();
    const ext = (name.split('.').pop() || '').toLowerCase();
    let id;
    if (MIME[ext]) id = (await cap.assets.upload(new Blob([bytes], { type: MIME[ext] }), { type: MIME[ext] })).id;
    else id = await uploadBlobWrapped(name, 'application/octet-stream', bytes);
    return { asset: id, name, kind: MIME[ext] && MIME[ext].startsWith('image/') ? 'image' : 'file', message: 'Đã gửi ' + name + ' (' + fmtBytes(f.size) + ')' };
  },
  async preset(job, progress) {
    const p = home.cfg.presets.find((x) => x.id === job.params?.id);
    if (!p) throw new Error('Lệnh này không còn ở máy nhà.');
    await progress('Đang chạy: ' + p.label);
    const r = await cap.desktop.childProcess.exec(p.cmd, { cwd: home.folderReal, timeout: 600000 });
    const tail = (r.stdout + '\n' + r.stderr).trim().slice(-600);
    if (r.code && r.code !== 0) throw new Error(`${p.label} kết thúc với mã ${r.code}${tail ? ': ' + tail : ''}`);
    return { message: p.label + ' xong' + (tail ? ': ' + tail : '') };
  },
};

async function openFolder() {
  try { await cap.desktop.shell.openPath(home.folderReal || home.cfg.folder); } catch (e) { toast('Không mở được thư mục: ' + e.message, 'err'); }
}

// ---------- kịch bản Blender (ghi ra thư mục .xuong3d khi cần) ----------
const BLENDER_PY = String.raw`# Xuong Ban Ve 3D - kich ban Blender: nhap GLB, dat camera/nang, render hoac luu dinh dang khac.
import bpy, sys, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
cfg = json.load(open(argv[0], encoding='utf-8'))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=cfg['glb'])
scene = bpy.context.scene

def conv(p):
    # three.js (x, y len, z nam) -> Blender (x, -z, y)
    return Vector((p[0], -p[2], p[1]))

lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
for o in scene.objects:
    if o.type == 'MESH':
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
if lo.x > hi.x:
    lo = Vector((-5, -5, 0)); hi = Vector((5, 5, 3))
center = (lo + hi) / 2
size = max((hi - lo).length, 10.0)

w = int(cfg.get('width', 1920)); h = int(cfg.get('height', 1080))
cam_cfg = cfg.get('camera')
data = bpy.data.cameras.new('Camera')
cam = bpy.data.objects.new('Camera', data)
scene.collection.objects.link(cam)
if cam_cfg:
    cam.location = conv(cam_cfg['pos'])
    target = conv(cam_cfg['target'])
else:
    cam.location = center + Vector((size * 0.7, -size * 0.9, size * 0.55))
    target = center
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
data.clip_start = 0.05
data.clip_end = 20000
if cam_cfg and cam_cfg.get('ortho'):
    data.type = 'ORTHO'
    data.ortho_scale = 2 * cam_cfg.get('orthoH', 20) * max(1.0, w / h)
else:
    data.sensor_fit = 'VERTICAL'
    data.angle_y = math.radians((cam_cfg or {}).get('fov', 45))
scene.camera = cam

sun_cfg = cfg.get('sun') or {'az': 135, 'el': 52}
sd = bpy.data.lights.new('MatTroi', 'SUN')
sd.energy = 4.0
sd.angle = math.radians(1.5)
sun = bpy.data.objects.new('MatTroi', sd)
scene.collection.objects.link(sun)
az = math.radians(float(sun_cfg.get('az', 135))); el = math.radians(float(sun_cfg.get('el', 52)))
to_sun = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
sun.rotation_euler = (-to_sun).to_track_quat('-Z', 'Y').to_euler()

try:
    world = bpy.data.worlds.new('Troi')
    scene.world = world
    try:
        world.use_nodes = True
    except Exception:
        pass
    bg = world.node_tree.nodes.get('Background') if world.node_tree else None
    if bg:
        bg.inputs[0].default_value = (0.70, 0.78, 0.86, 1)
        bg.inputs[1].default_value = 0.9
except Exception as ex:
    print('XUONG3D_WARN world', ex)

if cfg.get('ground', True):
    bpy.ops.mesh.primitive_plane_add(size=size * 6, location=(center.x, center.y, lo.z - 0.003))
    plane = bpy.context.active_object
    plane.name = 'MatNen'
    mat = bpy.data.materials.new('MatNen')
    try:
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (0.55, 0.57, 0.52, 1)
            bsdf.inputs['Roughness'].default_value = 0.9
    except Exception:
        mat.diffuse_color = (0.55, 0.57, 0.52, 1)
    plane.data.materials.append(mat)

r = scene.render
r.resolution_x = w
r.resolution_y = h
r.resolution_percentage = 100
r.image_settings.file_format = 'PNG'
for vt in ('AgX', 'Filmic'):
    try:
        scene.view_settings.view_transform = vt
        break
    except Exception:
        pass

def set_engine(name):
    if name == 'cycles':
        r.engine = 'CYCLES'
        scene.cycles.samples = int(cfg.get('samples', 96))
        try:
            scene.cycles.use_denoising = True
        except Exception:
            pass
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            for t in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
                try:
                    prefs.compute_device_type = t
                    prefs.get_devices()
                    devs = [d for d in prefs.devices if d.type == t]
                    if devs:
                        for d in devs:
                            d.use = True
                        scene.cycles.device = 'GPU'
                        break
                except Exception:
                    pass
        except Exception:
            pass
    else:
        for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
            try:
                r.engine = e
                break
            except Exception:
                pass

mode = cfg.get('mode', 'render')
if mode == 'render':
    set_engine(cfg.get('engine', 'eevee'))
    r.filepath = cfg['out']
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as ex:
        print('XUONG3D_WARN eevee failed, using Cycles CPU', ex)
        set_engine('cycles')
        scene.cycles.device = 'CPU'
        scene.cycles.samples = min(int(cfg.get('samples', 96)), 48)
        bpy.ops.render.render(write_still=True)
    print('XUONG3D_OK')
else:
    fmt = cfg['format']
    out = cfg['out']
    set_engine(cfg.get('engine', 'eevee'))
    if fmt == 'blend':
        bpy.ops.wm.save_as_mainfile(filepath=out)
    elif fmt == 'fbx':
        bpy.ops.export_scene.fbx(filepath=out, apply_unit_scale=True)
    elif fmt == 'obj':
        try:
            bpy.ops.wm.obj_export(filepath=out)
        except Exception:
            bpy.ops.export_scene.obj(filepath=out)
    elif fmt == 'stl':
        try:
            bpy.ops.wm.stl_export(filepath=out)
        except Exception:
            bpy.ops.export_mesh.stl(filepath=out)
    elif fmt == 'ply':
        try:
            bpy.ops.wm.ply_export(filepath=out)
        except Exception:
            bpy.ops.export_mesh.ply(filepath=out)
    elif fmt == 'usdz':
        bpy.ops.wm.usd_export(filepath=out)
    print('XUONG3D_OK')
`;
