// =====================================================================
// 07 · Khởi động: thẻ bảng, nạp dự án đầu tiên, bật các năng lực
// =====================================================================
const TABS = ['tree', 'props', 'project', 'home', 'ai', 'feedback'];
let activeTab = 'props';
const wideMQ = matchMedia('(min-width: 1101px)');
function setTab(name) {
  if (!TABS.includes(name)) name = 'props';
  if (name === 'tree' && wideMQ.matches) name = 'props';
  activeTab = name;
  $$('.tab[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  for (const p of TABS) $('#panel-' + p).classList.toggle('is-active', p === name);
  if (name === 'project') renderProjectPanel();
  if (name === 'home') renderHome();
  if (name === 'props') renderProps();
  if (name === 'tree') scheduleTree(true);
  if (name === 'feedback') fbRender();
  $('#work').classList.remove('collapsed');
  $('#sheet-toggle').setAttribute('aria-expanded', 'true');
  lsSet('xuong3d.tab', name);
}
$('.tabbar').addEventListener('click', (e) => { const t = e.target.closest('.tab[data-tab]'); if (t) setTab(t.dataset.tab); });
wideMQ.addEventListener('change', () => { if (activeTab === 'tree' && wideMQ.matches) setTab('props'); });
$('#sheet-toggle').addEventListener('click', () => {
  const w = $('#work');
  const c = w.classList.toggle('collapsed');
  $('#sheet-toggle').setAttribute('aria-expanded', String(!c));
  $('#sheet-toggle').setAttribute('aria-label', c ? 'Mở bảng' : 'Thu gọn bảng');
});
function onProjectOpened() {
  fbEnsure();
  if (homePanelVisible()) renderHome();
  setSection(sectionOn);
}

let litUp = false;
function lightUp() {
  if (litUp) return;
  litUp = true;
  startProjectList();
  initHome();
  aiCaps();
  fb.pid = undefined;
  fbEnsure();
  if (projectPanelVisible()) renderProjectPanel();
}

async function boot(hot = {}) {
  applySnap();
  setTool('move');
  applyTheme();
  resize();
  initAI();
  setTab(lsGet('xuong3d.tab', 'props'));
  $('#loading').textContent = 'Đang mở dự án…';
  await Promise.race([capsReady, sleep(5000)]);
  let opened = false;
  try {
    if (hot && hot.doc && validDoc(hot.doc)) {
      loadDoc(hot.doc);
      st.pid = hot.pid || null; st.meta = hot.meta || null; st.knownRev = (hot.meta && hot.meta.rev) || 0;
      resetHistory();
      if (hot.dirty) markDirty(); else if (st.pid) setChip('ok', 'Đã lưu ' + fmtTime(st.meta && st.meta.updatedAt));
      if (st.pid) subscribeProject(st.pid);
      opened = true;
    }
    const hashPid = (location.hash.match(/^#p-([a-z0-9]+)$/) || [])[1];
    const last = (hot && hot.pid) || hashPid || lsGet('xuong3d.lastProject');
    if (!opened && last) opened = await openProject(last, { quiet: !hashPid });
    if (!opened && isCloud()) {
      try {
        const s = await cap.db.collection('projects').orderBy('updatedAt', 'desc').limit(1).get();
        if (s.docs[0]) opened = await openProject(s.docs[0].id, { quiet: true });
      } catch { /* chưa có dự án */ }
    }
    if (!opened) {
      try { await newFromTemplate('nha-vuon-nha-trang'); }
      catch (e) { console.warn(e); await newFromTemplate('empty'); }
    }
  } catch (e) {
    console.error(e);
    toast('Không mở được dự án: ' + e.message, 'err');
    loadDoc(emptyDoc());
    resetHistory();
  }
  $('#loading')?.remove();
  if (cap.ready) lightUp(); else capsReady.then(lightUp);
  window.addEventListener('hashchange', async () => {
    const pid = (location.hash.match(/^#p-([a-z0-9]+)$/) || [])[1];
    if (pid && pid !== st.pid) { if (st.dirty) await saveNow(); openProject(pid); }
  });
}

if (/[?&]debug\b/.test(location.search)) {
  window.__x3d = { THREE, world, scene, project, st, cap, home, serialize, loadDoc, buildExportRoot, exportFiles, toDXF, toOBJ, gltfBytes, setTool, addItem, runAction, setSelection, nodeById, undo, redo, checkpoint, setView, setSection, importModelBytes, createJob, startStation, fb, fbEnsure, fbFocus, openScanBytes, analyzeScan, readScanBytes, scanState, scanAskClaude, scanPlanImage, aiSend, get selected() { return selected; }, get nodeCount() { return nodeCount; }, get history() { return history; } };
}
const hot = window.claude && window.claude.hot;
if (hot && typeof hot.snapshot === 'function') {
  hot.snapshot(() => ({ doc: st.dirty || !st.pid ? serialize() : null, pid: st.pid, meta: st.meta, dirty: st.dirty }));
}
if (hot && typeof hot.ready === 'function') hot.ready(boot);
else boot((hot && hot.data) || {});
