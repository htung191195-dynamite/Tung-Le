// =====================================================================
// 07 · Ý kiến khách hàng: ghi, ghim lên mô hình, theo dõi xử lý
// =====================================================================
const fbEl = $('#panel-feedback');
const fb = { items: [], unsub: null, pid: undefined, filter: 'open', show: lsGet('xuong3d.fbPins', true) !== false, pins: new Map(), focus: null, lastName: lsGet('xuong3d.fbName', '') };
const FB_KIND = { sua: 'Yêu cầu sửa', gopy: 'Góp ý', hoi: 'Câu hỏi', khen: 'Khen' };
function fbCanWrite() { return !!(cap.db && cap.canEdit); }

/** Theo dõi ý kiến của dự án đang mở (gọi khi đổi dự án hoặc dự án vừa được lưu lần đầu). */
function fbEnsure() {
  if (fb.pid === st.pid && (fb.unsub || !cap.db || !st.pid)) return;
  if (fb.unsub) { fb.unsub(); fb.unsub = null; }
  fb.pid = st.pid;
  fb.items = [];
  fb.focus = null;
  if (cap.db && st.pid && !st.pid.startsWith('l')) {
    fb.unsub = cap.db.collection('feedback').where('pid', '==', st.pid).onSnapshot((s) => {
      fb.items = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.n || 0) - (b.n || 0));
      fbAfterChange();
    }, (e) => console.warn('Ý kiến dừng', e));
  }
  fbAfterChange();
}
function fbAfterChange() {
  fbPinsSync();
  const open = fb.items.filter((x) => x.status !== 'done').length;
  const c = $('#fb-count');
  c.textContent = open ? String(open) : '';
  c.hidden = !open;
  if (fbEl.classList.contains('is-active')) fbRender();
}

// ---------- ghim trên mô hình ----------
function fbPinsSync() {
  for (const o of fb.pins.values()) { o.element.remove(); helpers.remove(o); }
  fb.pins.clear();
  if (fb.show) {
    for (const it of fb.items) {
      if (!Array.isArray(it.p) || it.p.length < 3) continue;
      if (fb.filter === 'open' && it.status === 'done') continue;
      if (fb.filter === 'done' && it.status !== 'done') continue;
      const div = document.createElement('div');
      div.className = 'fbpin' + (it.status === 'done' ? ' done' : '') + (fb.focus === it.id ? ' on' : '');
      div.textContent = String(it.n || '?');
      div.title = (it.khach ? it.khach + ': ' : '') + String(it.text || '').slice(0, 140);
      div.addEventListener('pointerdown', (e) => e.stopPropagation());
      div.addEventListener('click', (e) => { e.stopPropagation(); fbFocus(it.id, false); });
      const o = new CSS2DObject(div);
      o.position.set(+it.p[0] || 0, +it.p[1] || 0, +it.p[2] || 0);
      helpers.add(o);
      fb.pins.set(it.id, o);
    }
  }
  requestRender();
}
frameHooks.add(() => {
  for (const o of fb.pins.values()) o.visible = !(sectionOn && o.position.y > sectionH + 0.05);
});

function fbFocus(id, fly = true) {
  fb.focus = id;
  const it = fb.items.find((x) => x.id === id);
  if (activeTab !== 'feedback') setTab('feedback'); else fbRender();
  for (const [pid, o] of fb.pins) o.element.classList.toggle('on', pid === id);
  const card = fbEl.querySelector(`[data-fid="${CSS.escape(id)}"]`);
  if (card) card.scrollIntoView({ block: 'nearest' });
  if (fly && it && it.cam) flyTo(it.cam);
}
function flyTo(cam) {
  if (!cam || !Array.isArray(cam.pos) || !Array.isArray(cam.target)) return;
  useCamera(cam.ortho ? ortho : persp);
  orbit.target.fromArray(cam.target);
  camera.position.fromArray(cam.pos);
  if (cam.ortho) { orthoHalf = clamp(+cam.orthoH || 20, 0.5, 5000); ortho.zoom = 1; updateOrthoFrustum(); }
  orbit.update();
  requestRender();
}

// ---------- chọn chỗ để ghim ----------
let pinPick = null;
function startPinPick() {
  if (DRAW_TOOLS.includes(tool)) setTool('move');
  cv.style.cursor = 'crosshair';
  hintEl.innerHTML = '<b>Ghim ý kiến</b><span>Bấm vào chỗ trên mô hình mà khách hàng nhắc tới. Esc để huỷ.</span>';
  hintEl.hidden = false;
  pinPick = (e) => {
    const hits = rayHits(e.clientX, e.clientY);
    const p = hits[0] ? hits[0].point.clone() : planePoint(e.clientX, e.clientY, 0);
    const n = hits[0] ? nodeOf(hits[0].object) : null;
    const where = n ? [pathOf(n), n.userData.n].filter(Boolean).join(' › ') : 'Mặt đất';
    cancelPinPick();
    if (p) fbEditDialog(null, { p: p.toArray().map(r4), noi: where.slice(0, 120) });
    return true;
  };
}
function cancelPinPick() {
  pinPick = null;
  cv.style.cursor = '';
  renderHint();
}

// ---------- ghi, sửa, xử lý ----------
async function fbNeedProject() {
  if (!fbCanWrite()) { toast('Chỉ người có quyền sửa artifact mới ghi được ý kiến.', 'err'); return false; }
  if (!st.pid || !st.meta) await saveNow();
  if (!st.pid || !st.meta) { toast('Dự án chưa lưu lên đám mây được nên chưa ghi ý kiến.', 'err'); return false; }
  fbEnsure();
  return true;
}
function fbEditDialog(item, extra = {}) {
  const it = item || { khach: fb.lastName, kind: 'sua', text: '' };
  const place = item ? item.noi : extra.noi;
  openDialog(item ? `Sửa ý kiến số ${item.n}` : 'Ý kiến mới của khách hàng', `
    ${place ? `<p class="note">Ghim tại: <b>${esc(place)}</b>. Góc nhìn hiện tại được lưu kèm để mở lại đúng chỗ.</p>` : (item ? '' : '<p class="note">Ý kiến chung cho cả bản vẽ, không ghim vị trí. Góc nhìn hiện tại được lưu kèm.</p>')}
    <div class="grid2"><label class="fld"><span>Khách hàng</span><input class="inp" id="fb-khach" value="${esc(it.khach || '')}" placeholder="Ví dụ: Anh Hùng, chủ nhà" autocomplete="off"></label>
    <label class="fld"><span>Loại</span><select class="inp" id="fb-kind">${Object.entries(FB_KIND).map(([k, v]) => `<option value="${k}" ${k === it.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <label class="fld"><span>Nội dung ý kiến</span><textarea class="inp" id="fb-text" rows="4" placeholder="Ví dụ: Muốn cửa sổ phòng ngủ tầng 2 rộng hơn, nhìn ra hồ bơi">${esc(it.text || '')}</textarea></label>`,
  [{ label: 'Huỷ' }, { label: item ? 'Lưu thay đổi' : 'Ghi ý kiến', pri: true, run: async () => {
    const text = $('#fb-text').value.trim().slice(0, 2000);
    if (!text) { toast('Hãy nhập nội dung ý kiến.'); return false; }
    const khach = $('#fb-khach').value.trim().slice(0, 80);
    const kind = FB_KIND[$('#fb-kind').value] ? $('#fb-kind').value : 'gopy';
    fb.lastName = khach;
    lsSet('xuong3d.fbName', khach);
    try {
      if (item) {
        await cap.db.doc('feedback/' + item.id).update({ khach, kind, text, updatedAt: Date.now() });
      } else {
        if (!(await fbNeedProject())) return;
        const n = fb.items.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
        const id = 'f' + Date.now().toString(36) + rid(4);
        await cap.db.doc('feedback/' + id).set({
          pid: st.pid, n, khach, kind, text, p: extra.p || null, noi: extra.noi || '', cam: cameraParams(),
          status: 'open', reply: '', at: Date.now(), updatedAt: Date.now(),
        });
        fb.filter = 'open';
        fb.focus = id;
        toast(`Đã ghi ý kiến số ${n}.`);
      }
    } catch (e) { toast('Không ghi được ý kiến (' + (e.code || e.message) + ').', 'err'); return false; }
  } }]);
}
async function fbSetStatus(it, done) {
  try { await cap.db.doc('feedback/' + it.id).update({ status: done ? 'done' : 'open', doneAt: done ? Date.now() : null, updatedAt: Date.now() }); }
  catch (e) { toast('Không cập nhật được (' + (e.code || e.message) + ').', 'err'); }
}
function fbReplyDialog(it) {
  openDialog(`Cách xử lý ý kiến số ${it.n}`, `<p class="note">${esc(it.khach ? it.khach + ': ' : '')}${esc(it.text)}</p>
    <label class="fld"><span>Đã sửa gì, hoặc trả lời khách thế nào</span><textarea class="inp" id="fb-reply" rows="4" placeholder="Ví dụ: Đã nới cửa sổ PN2 từ 1,2 m lên 1,8 m">${esc(it.reply || '')}</textarea></label>
    <label class="chk"><input type="checkbox" id="fb-done" ${it.status === 'done' || !it.reply ? 'checked' : ''}>Đánh dấu đã xong</label>`,
  [{ label: 'Huỷ' }, { label: 'Lưu', pri: true, run: async () => {
    const reply = $('#fb-reply').value.trim().slice(0, 2000);
    const done = $('#fb-done').checked;
    try { await cap.db.doc('feedback/' + it.id).update({ reply, status: done ? 'done' : 'open', doneAt: done ? Date.now() : null, updatedAt: Date.now() }); }
    catch (e) { toast('Không lưu được (' + (e.code || e.message) + ').', 'err'); return false; }
  } }]);
}
function fbDelete(it) {
  openDialog('Xoá ý kiến', `<p>Xoá ý kiến số ${it.n}${it.khach ? ' của ' + esc(it.khach) : ''}? Không khôi phục được.</p>`, [{ label: 'Huỷ' }, { label: 'Xoá', danger: true, run: async () => {
    try { await cap.db.doc('feedback/' + it.id).delete(); } catch (e) { toast('Không xoá được (' + (e.code || e.message) + ').', 'err'); return false; }
  } }]);
}
async function fbDeleteForProject(pid) {
  if (!cap.db) return;
  try {
    const s = await cap.db.collection('feedback').where('pid', '==', pid).get();
    for (const d of s.docs) await cap.db.doc('feedback/' + d.id).delete();
  } catch (e) { console.warn(e); }
}
async function fbSummary() {
  const list = fb.items.filter((x) => x.status !== 'done');
  if (!list.length) { toast('Không còn ý kiến nào chưa xử lý.'); return; }
  if (!cap.sample) { toast('Cần mở artifact trên claude.ai để dùng Claude.', 'err'); return; }
  openDialog('Việc cần làm theo ý kiến khách hàng', '<p class="note" id="fb-sum">Claude đang đọc ý kiến…</p>', [{ label: 'Đóng' }]);
  const data = list.map((x) => `#${x.n} [${FB_KIND[x.kind] || 'Góp ý'}] ${x.khach || 'Khách'} (vị trí: ${x.noi || 'chung'}): ${x.text}`).join('\n');
  try {
    const r = await cap.sample(`Bạn là trợ lý của kiến trúc sư. Dưới đây là các ý kiến CHƯA XỬ LÝ của khách hàng về bản vẽ "${project.name}". Hãy viết bằng tiếng Việt, ngắn gọn: (1) danh sách việc cần sửa, gom theo khu vực (tầng, phòng), mỗi việc nhắc số ý kiến liên quan; (2) các câu hỏi cần trả lời khách; (3) chỗ nào các ý kiến mâu thuẫn nhau. Không thêm việc ngoài các ý kiến này. Chỉ dùng văn bản thường, gạch đầu dòng bằng dấu "-".\n\n${data}`, {
      modelTier: 'default', cache: false,
      onText: ({ text }) => { const el = $('#fb-sum'); if (el) { el.className = ''; el.style.whiteSpace = 'pre-wrap'; el.textContent = text; } },
    });
    const el = $('#fb-sum');
    if (el) el.textContent = r.text;
  } catch (e) {
    const el = $('#fb-sum');
    if (el) el.textContent = (e && e.text) || AI_ERR[e && e.code] || 'Claude chưa trả lời được (' + ((e && e.code) || 'lỗi') + ').';
  }
}
async function fbClientComment(target) {
  if (!cap.comments) { toast('Dùng nút Bình luận của claude.ai ở góc trên để gửi ý kiến.', 'info', 6000); return; }
  try {
    const r = await cap.comments.openComposer({ element: target || fbEl.querySelector('.sec') || fbEl });
    if (!r.opened) toast('Bấm vào trang một lần rồi thử lại.');
  } catch (e) { toast('Chưa mở được khung bình luận (' + (e.code || 'lỗi') + '). Dùng nút Bình luận của claude.ai.', 'err', 6000); }
}

// ---------- giao diện thẻ Ý kiến ----------
function fbRender() {
  const can = fbCanWrite();
  const all = fb.items;
  const open = all.filter((x) => x.status !== 'done');
  const done = all.length - open.length;
  const shown = fb.filter === 'open' ? open : fb.filter === 'done' ? all.filter((x) => x.status === 'done') : all;
  let h = `<div class="sec"><h2>${icon('tag')}<span>Ý kiến khách hàng</span><span class="sp"></span><span class="num">${all.length}</span></h2>`;
  h += `<p class="note">Ý kiến của chủ nhà, khách hàng về <b>${esc(project.name)}</b>. Mỗi ý kiến ghim đúng chỗ trên mô hình và lưu góc nhìn, để sửa xong đánh dấu và ghi lại cách xử lý.</p>`;
  if (!cap.db) h += '<p class="note">Mở artifact trên claude.ai để ghi và xem ý kiến.</p>';
  else if (can) {
    h += `<div class="row"><button class="btn pri" type="button" data-fb="pin">${icon('tag')}Ghim ý kiến lên mô hình</button><button class="btn" type="button" data-fb="general">Ý kiến chung</button>${cap.sample && open.length ? `<button class="btn" type="button" data-fb="summary">${icon('spark')}Tóm tắt việc cần làm</button>` : ''}</div>`;
    h += `<p class="note">Khách hàng chỉ có quyền xem cũng gửi được ý kiến qua khung bình luận của claude.ai; ý kiến đó hiện trong danh sách bình luận của artifact.</p>`;
  } else {
    h += `<p class="note">Bạn đang xem bản vẽ. Muốn góp ý, bấm nút dưới để viết bình luận gửi kiến trúc sư.</p><div class="row"><button class="btn pri" type="button" data-fb="comment">${icon('send')}Gửi ý kiến</button></div>`;
  }
  if (all.length) {
    h += `<div class="chips" role="group" aria-label="Lọc ý kiến"><button class="chipb" type="button" data-fbf="open" aria-pressed="${fb.filter === 'open'}">Chưa xử lý · ${open.length}</button><button class="chipb" type="button" data-fbf="done" aria-pressed="${fb.filter === 'done'}">Đã xong · ${done}</button><button class="chipb" type="button" data-fbf="all" aria-pressed="${fb.filter === 'all'}">Tất cả · ${all.length}</button></div>`;
    h += `<label class="chk"><input type="checkbox" id="fb-show" ${fb.show ? 'checked' : ''}>Hiện ghim số trên mô hình</label>`;
  }
  h += '</div><div class="sec">';
  if (!shown.length) h += `<p class="empty">${all.length ? (fb.filter === 'open' ? 'Mọi ý kiến đã được xử lý.' : 'Chưa có ý kiến nào ở mục này.') : (st.pid ? 'Chưa có ý kiến nào cho dự án này.' : 'Dự án đang là bản nháp. Ghi ý kiến đầu tiên sẽ tự lưu dự án.')}</p>`;
  else h += '<div class="jobs">' + shown.map((it) => fbCardHTML(it, can)).join('') + '</div>';
  h += '</div>';
  fbEl.innerHTML = h;
}
function fbCardHTML(it, can) {
  const isDone = it.status === 'done';
  const d = new Date(it.at || 0), p2 = (x) => String(x).padStart(2, '0');
  const when = it.at ? `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  let h = `<div class="fbcard${fb.focus === it.id ? ' focus' : ''}" data-fid="${esc(it.id)}">`;
  h += `<div class="top"><span class="pin-n${isDone ? ' done' : ''}">${esc(it.n)}</span><b>${esc(it.khach || 'Khách hàng')}</b><span class="st ${isDone ? 'done' : 'queued'}">${isDone ? 'Đã xong' : 'Chưa xử lý'}</span></div>`;
  h += `<div class="meta">${esc(FB_KIND[it.kind] || 'Góp ý')} · ${esc(it.noi || 'Ý kiến chung')} · ${esc(when)}</div>`;
  h += `<p class="txt">${esc(it.text)}</p>`;
  if (it.reply) h += `<p class="reply"><b>Đã xử lý:</b> ${esc(it.reply)}</p>`;
  h += '<div class="row">';
  if (it.cam || it.p) h += `<button class="btn sm" type="button" data-fba="go">${icon('focus')}Xem chỗ này</button>`;
  if (can) {
    h += isDone ? `<button class="btn sm" type="button" data-fba="reopen">Mở lại</button>` : `<button class="btn sm pri" type="button" data-fba="reply">Ghi cách xử lý</button>`;
    h += `<button class="btn sm" type="button" data-fba="edit">Sửa</button><button class="tb" type="button" data-fba="del" aria-label="Xoá ý kiến ${esc(it.n)}" title="Xoá">${icon('trash')}</button>`;
  } else if (cap.comments) h += `<button class="btn sm" type="button" data-fba="comment">Bình luận thêm</button>`;
  h += '</div></div>';
  return h;
}
fbEl.addEventListener('click', (e) => {
  const f = e.target.closest('[data-fbf]');
  if (f) { fb.filter = f.dataset.fbf; fbRender(); fbPinsSync(); return; }
  const b = e.target.closest('[data-fb]');
  if (b) {
    if (b.dataset.fb === 'pin') { if (fbCanWrite()) startPinPick(); return; }
    if (b.dataset.fb === 'general') { fbEditDialog(null, {}); return; }
    if (b.dataset.fb === 'summary') { fbSummary(); return; }
    if (b.dataset.fb === 'comment') { fbClientComment(b); return; }
  }
  const a = e.target.closest('[data-fba]');
  const card = e.target.closest('[data-fid]');
  if (!card) return;
  const it = fb.items.find((x) => x.id === card.dataset.fid);
  if (!it) return;
  if (!a) { if (fb.focus !== it.id) fbFocus(it.id, false); return; }
  switch (a.dataset.fba) {
    case 'go': fbFocus(it.id, true); break;
    case 'reply': fbReplyDialog(it); break;
    case 'reopen': fbSetStatus(it, false); break;
    case 'edit': fbEditDialog(it); break;
    case 'del': fbDelete(it); break;
    case 'comment': fbClientComment(card); break;
  }
});
fbEl.addEventListener('change', (e) => {
  if (e.target.id === 'fb-show') { fb.show = e.target.checked; lsSet('xuong3d.fbPins', fb.show); fbPinsSync(); }
});
