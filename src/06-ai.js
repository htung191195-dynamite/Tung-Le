// =====================================================================
// 06 · Trợ lý AI: Claude đọc và sửa bản vẽ qua các công cụ của trang
// =====================================================================
const aiUI = { chat: $('#chat'), input: $('#ai-input'), send: $('#ai-send'), stop: $('#ai-stop'), note: $('#ai-note'), sugs: $('#ai-sugs') };
const ai = { turns: [], busy: false, ctl: null, tools: true, off: false };
const AI_RULES = `Bạn là trợ lý dựng hình trong "CPT Sao Vàng", một trình chỉnh sửa bản vẽ kiến trúc 3D trên web. Người dùng nói tiếng Việt.

Quy ước bản vẽ:
- Trục X hướng Đông, trục Y hướng Nam, trục Z hướng lên. Đơn vị mét.
- Loại khối: box (hộp, dùng cho tường, sàn, cột, dầm), cyl (trụ tròn), sphere (cầu), cone (nón), roof (mái hai dốc, sống mái chạy theo chiều dài X), wedge (mái một dốc hoặc ram dốc), label (nhãn chữ), group (nhóm).
- x, y là tâm khối trên mặt bằng; z là cao độ ĐÁY khối. dai theo X, rong theo Y, cao theo Z, đo trước khi xoay. xoay là độ quanh trục đứng, dương là ngược chiều kim đồng hồ khi nhìn từ trên xuống.
- Toạ độ luôn là toạ độ thế giới, kể cả khi đặt khối vào nhóm bằng nhom_id.
- Kích thước thường dùng: tường ngoài dày 0,2 m, vách trong 0,1 m, tầng cao 3,3 m, sàn dày 0,2 m, cửa đi 0,9 × 2,2 m, cửa sổ bệ cao 0,9 m, bậc thang cao 0,17 m sâu 0,27 m, lan can cao 1,1 m.

Cách làm việc:
- Luôn dùng công cụ để xem rồi sửa bản vẽ. Không bịa id: lấy id từ dữ liệu được cung cấp hoặc từ công cụ xem_doi_tuong.
- Gom nhiều khối vào MỘT lần gọi them_doi_tuong. Khi dựng một bộ phận nhiều khối (cầu thang, hàng rào, giàn), tạo nhóm trước bằng tao_nhom rồi thêm khối vào nhóm.
- Chỉ xoá đúng thứ người dùng yêu cầu.
- Dùng vật liệu có sẵn khi hợp; cần màu mới thì tạo bằng vat_lieu.
- Trả lời ngắn gọn bằng tiếng Việt, nêu đã làm gì và các kích thước chính. Nếu yêu cầu chưa rõ, hỏi lại đúng một câu. Mọi thay đổi bạn làm được gộp thành một bước, người dùng bấm Hoàn tác để quay lại.`;
const r2 = (v) => Math.round(v * 100) / 100;

function aiInfo(o, deep = false) {
  const u = o.userData;
  const info = { id: u.id, ten: u.n, loai: u.k };
  if (isPrim(u.k)) {
    const p = uiPos(o);
    Object.assign(info, { vat_lieu: u.m, x: r2(p.x), y: r2(p.y), z: r2(p.z), dai: r2(Math.abs(o.scale.x)), rong: r2(Math.abs(o.scale.z)), cao: r2(Math.abs(o.scale.y)) });
    const rot = r2(o.rotation.y / D2R);
    if (rot) info.xoay = rot;
  } else {
    const b = boundsOf([o]);
    if (!b.isEmpty()) info.khoi_bao = { x: [r2(b.min.x), r2(b.max.x)], y: [r2(b.min.z), r2(b.max.z)], z: [r2(b.min.y), r2(b.max.y)] };
    if (u.k === 'group') info.so_con = o.children.filter(isNode).length;
  }
  if (u.k === 'label') info.chu = u.t;
  if (!o.visible) info.an = true;
  if (u.lock) info.khoa = true;
  if (deep && u.k === 'group') info.con = o.children.filter(isNode).slice(0, 80).map((c) => aiInfo(c));
  return info;
}
function aiSceneSummary() {
  const b = lastBounds && !lastBounds.isEmpty() ? lastBounds : null;
  const s = {
    du_an: project.name,
    so_doi_tuong: nodeCount,
    khu_vuc: b ? { x: [r2(b.min.x), r2(b.max.x)], y: [r2(b.min.z), r2(b.max.z)], z: [r2(b.min.y), r2(b.max.y)] } : null,
    cap_tren_cung: world.children.filter(isNode).slice(0, 40).map((o) => aiInfo(o)),
    vat_lieu: Object.fromEntries(Object.entries(project.materials).map(([id, m]) => [id, `${m.n} ${m.c}${m.o ? ' đục ' + Math.round(m.o * 100) + '%' : ''}`])),
    dang_chon: selected.slice(0, 20).map((o) => aiInfo(o)),
    dang_sua_trong_nhom: context !== world ? { id: context.userData.id, ten: context.userData.n } : null,
  };
  let j = JSON.stringify(s);
  if (j.length > 60000) { s.cap_tren_cung = s.cap_tren_cung.slice(0, 15); j = JSON.stringify(s); }
  return j;
}
function aiNode(id) {
  const o = nodeById.get(String(id || ''));
  if (!o) throw new Error('Không có đối tượng id ' + id);
  return o;
}
function aiPlace(o, it) {
  const n = (v) => (v === undefined || v === null || v === '' ? NaN : num(v));
  if (isPrim(o.userData.k)) {
    const dx = n(it.dai), dy = n(it.rong), dz = n(it.cao);
    if (dx > 0) o.scale.x = dx;
    if (dy > 0) o.scale.z = dy;
    if (dz > 0) o.scale.y = dz;
  }
  if (Number.isFinite(n(it.xoay))) o.rotation.y = n(it.xoay) * D2R;
  o.updateMatrixWorld(true);
  setUiPos(o, n(it.x), n(it.y), n(it.z));
}
function makeAiTools(onChange) {
  const loaiOK = ['box', 'cyl', 'sphere', 'cone', 'roof', 'wedge', 'label'];
  return [
    {
      name: 'xem_doi_tuong',
      description: 'Xem chi tiết một đối tượng (kèm các con nếu là nhóm) theo id, hoặc tìm đối tượng theo tên. Trả về danh sách {id, ten, loai, vat_lieu, x, y, z, dai, rong, cao, xoay, khoi_bao, so_con}.',
      inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'id đối tượng cần xem' }, tim: { type: 'string', description: 'một phần tên cần tìm, ví dụ "Tầng 2" hoặc "kính"' } } },
      execute(input) {
        if (input.id) return aiInfo(aiNode(input.id), true);
        const q = String(input.tim || '').toLowerCase();
        if (!q) return world.children.filter(isNode).map((o) => aiInfo(o));
        const out = [];
        world.traverse((o) => { if (out.length < 60 && o !== world && isNode(o) && String(o.userData.n).toLowerCase().includes(q)) out.push(aiInfo(o)); });
        return out;
      },
    },
    {
      name: 'them_doi_tuong',
      description: 'Thêm một hoặc nhiều khối. Trả về id các khối mới.',
      inputSchema: {
        type: 'object', required: ['items'],
        properties: { items: { type: 'array', items: { type: 'object', required: ['loai'], properties: {
          loai: { type: 'string', enum: loaiOK }, ten: { type: 'string' }, vat_lieu: { type: 'string', description: 'id vật liệu' },
          x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number', description: 'cao độ đáy' },
          dai: { type: 'number' }, rong: { type: 'number' }, cao: { type: 'number' }, xoay: { type: 'number', description: 'độ' },
          nhom_id: { type: 'string', description: 'id nhóm chứa khối (tuỳ chọn)' }, chu: { type: 'string', description: 'chữ cho nhãn' },
        } } } },
      },
      execute(input, ctx) {
        if (ctx.signal.aborted) throw new Error('Đã dừng');
        const items = Array.isArray(input.items) ? input.items.slice(0, 300) : [];
        const ids = [];
        for (const it of items) {
          const k = loaiOK.includes(it.loai) ? it.loai : 'box';
          const parent = it.nhom_id ? aiNode(it.nhom_id) : context;
          if (parent !== world && parent.userData.k !== 'group') throw new Error(it.nhom_id + ' không phải nhóm');
          let m = it.vat_lieu && (project.materials[it.vat_lieu] || MAT_LIB[it.vat_lieu]) ? it.vat_lieu : (k === 'roof' || k === 'wedge' ? 'roof' : 'default');
          ensureMat(m);
          const d = k === 'label' ? { k, n: String(it.ten || it.chu || 'Ghi chú').slice(0, 80), t: String(it.chu || it.ten || 'Ghi chú').slice(0, 120) } : { k, n: String(it.ten || KIND[k].n).slice(0, 80), m, s: [1, 1, 1] };
          const o = buildNode(d);
          parent.add(o);
          aiPlace(o, it);
          ids.push(o.userData.id);
        }
        indexNodes();
        onChange(ids.length);
        requestRender();
        return { da_them: ids.length, ids };
      },
    },
    {
      name: 'tao_nhom',
      description: 'Tạo một nhóm rỗng để chứa các khối liên quan. Trả về id nhóm.',
      inputSchema: { type: 'object', required: ['ten'], properties: { ten: { type: 'string' }, nhom_id: { type: 'string', description: 'id nhóm cha (tuỳ chọn)' } } },
      execute(input) {
        const parent = input.nhom_id ? aiNode(input.nhom_id) : context;
        const g = buildNode({ k: 'group', n: String(input.ten || 'Nhóm').slice(0, 80) });
        parent.add(g);
        parent.updateWorldMatrix(true, false);
        g.position.copy(parent.worldToLocal(new THREE.Vector3(0, 0, 0)));
        indexNodes();
        onChange(1);
        return { id: g.userData.id };
      },
    },
    {
      name: 'sua_doi_tuong',
      description: 'Sửa một đối tượng: tên, vật liệu, vị trí (x, y, z đáy), kích thước (dai, rong, cao), góc xoay, ẩn/hiện, chữ của nhãn. Chỉ truyền trường cần đổi.',
      inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, ten: { type: 'string' }, vat_lieu: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' }, dai: { type: 'number' }, rong: { type: 'number' }, cao: { type: 'number' }, xoay: { type: 'number' }, an: { type: 'boolean' }, chu: { type: 'string' } } },
      execute(input) {
        const o = aiNode(input.id);
        const u = o.userData;
        if (input.ten) { u.n = String(input.ten).slice(0, 80); o.name = u.n; }
        if (input.chu !== undefined && u.k === 'label') { u.t = String(input.chu).slice(0, 120); cssOf.get(o).element.textContent = u.t; }
        if (input.vat_lieu) {
          if (!project.materials[input.vat_lieu] && !MAT_LIB[input.vat_lieu]) throw new Error('Không có vật liệu ' + input.vat_lieu);
          ensureMat(input.vat_lieu);
          for (const p of descendantsPrims(o)) { p.userData.m = input.vat_lieu; p.material = getMat(input.vat_lieu); }
        }
        if (input.an !== undefined) o.visible = !input.an;
        if (u.k !== 'group' && u.k !== 'model' || ['x', 'y', 'z', 'xoay'].some((k) => input[k] !== undefined)) aiPlace(o, input);
        onChange(1);
        requestRender();
        return aiInfo(o);
      },
    },
    {
      name: 'xoa_doi_tuong',
      description: 'Xoá các đối tượng theo id (xoá nhóm là xoá cả con).',
      inputSchema: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string' } } } },
      execute(input) {
        const ids = Array.isArray(input.ids) ? input.ids : [];
        let n = 0;
        for (const id of ids) { const o = nodeById.get(String(id)); if (o) { setSelection(selected.filter((x) => !isDescendant(x, o))); disposeNode(o); n++; } }
        indexNodes();
        onChange(n);
        requestRender();
        return { da_xoa: n };
      },
    },
    {
      name: 'vat_lieu',
      description: 'Tạo vật liệu mới, hoặc sửa vật liệu có sẵn nếu truyền id. mau dạng #RRGGBB, do_duc từ 0,05 đến 1. Trả về id vật liệu.',
      inputSchema: { type: 'object', required: ['ten', 'mau'], properties: { id: { type: 'string' }, ten: { type: 'string' }, mau: { type: 'string' }, do_duc: { type: 'number' } } },
      execute(input) {
        const c = /^#[0-9a-f]{6}$/i.test(String(input.mau)) ? String(input.mau).toUpperCase() : '#C9CDC8';
        const id = input.id && project.materials[input.id] ? input.id : 'm' + rid(6);
        const op = clamp(+input.do_duc || 1, 0.05, 1);
        project.materials[id] = { ...(project.materials[id] || { r: 0.8 }), n: String(input.ten || 'Vật liệu').slice(0, 60), c, ...(op < 1 ? { o: op } : {}) };
        if (op >= 1) delete project.materials[id].o;
        refreshMat(id);
        onChange(1);
        return { id };
      },
    },
    {
      name: 'y_kien_khach_hang',
      description: 'Đọc ý kiến của khách hàng về dự án đang mở: số thứ tự, khách, loại, nội dung, chỗ ghim (toạ độ x, y, z đáy như bản vẽ), trạng thái, cách đã xử lý. Dùng khi người dùng nhắc tới ý kiến, góp ý của khách.',
      inputSchema: { type: 'object', properties: { chi_chua_xu_ly: { type: 'boolean', description: 'true để chỉ lấy ý kiến chưa xử lý' } } },
      execute(input) {
        return fb.items.filter((x) => !input.chi_chua_xu_ly || x.status !== 'done').slice(0, 80).map((x) => ({
          so: x.n, khach: x.khach || '', loai: FB_KIND[x.kind] || 'Góp ý', noi_dung: x.text, noi: x.noi || 'chung',
          diem_ghim: Array.isArray(x.p) ? { x: r2(x.p[0]), y: r2(x.p[2]), z: r2(x.p[1]) } : null,
          trang_thai: x.status === 'done' ? 'đã xong' : 'chưa xử lý', da_xu_ly: x.reply || '',
        }));
      },
    },
    {
      name: 'ghi_xu_ly_y_kien',
      description: 'Sau khi đã sửa bản vẽ theo một ý kiến của khách, ghi lại cách xử lý và đánh dấu đã xong. Chỉ dùng khi người dùng yêu cầu sửa theo ý kiến đó.',
      inputSchema: { type: 'object', required: ['so', 'cach_xu_ly'], properties: { so: { type: 'number' }, cach_xu_ly: { type: 'string' }, xong: { type: 'boolean' } } },
      async execute(input) {
        const it = fb.items.find((x) => x.n === Number(input.so));
        if (!it) throw new Error('Không có ý kiến số ' + input.so);
        if (!fbCanWrite()) throw new Error('Người xem không có quyền ghi');
        const done = input.xong !== false;
        await cap.db.doc('feedback/' + it.id).update({ reply: String(input.cach_xu_ly || '').slice(0, 2000), status: done ? 'done' : 'open', doneAt: done ? Date.now() : null, updatedAt: Date.now() });
        return { da_ghi: it.n };
      },
    },
    {
      name: 'chon_doi_tuong',
      description: 'Chọn và phóng khung nhìn tới các đối tượng để người dùng thấy.',
      inputSchema: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string' } } } },
      execute(input) {
        const list = (input.ids || []).map((id) => nodeById.get(String(id))).filter(Boolean);
        if (!list.length) throw new Error('Không có đối tượng nào khớp id');
        const parent = list[0].parent;
        if (parent !== context) setContext(parent === world ? world : parent, { keepSel: true });
        setSelection(list.filter((o) => o.parent === parent));
        setView('fit', list);
        return { da_chon: list.length };
      },
    },
  ];
}

function aiBubble(cls, text) {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  aiUI.chat.append(el);
  aiUI.chat.scrollTop = aiUI.chat.scrollHeight;
  return el;
}
function aiBusy(on) {
  ai.busy = on;
  aiUI.send.disabled = on || ai.off;
  aiUI.stop.hidden = !on;
}
const AI_ERR = {
  not_granted: 'Bạn chưa cho phép artifact dùng Claude. Tải lại trang rồi chọn Cho phép khi được hỏi.',
  sampling_disabled: 'Tài khoản hoặc tổ chức này chưa bật Claude cho artifact.',
  rate_limited: 'Đang gửi quá nhiều hoặc đã chạm giới hạn dùng Claude. Đợi một lúc rồi thử lại.',
  session_expired: 'Phiên đăng nhập đã hết. Đăng nhập lại claude.ai rồi thử lại.',
  prompt_too_large: 'Bản vẽ quá lớn để gửi một lần. Hãy chọn bớt hoặc hỏi về một nhóm cụ thể.',
  refused: 'Claude không thực hiện yêu cầu này. Thử diễn đạt khác.',
  empty_completion: 'Claude không trả lời được. Thử yêu cầu ngắn hơn.',
  tools_unavailable: 'Chế độ xem này chưa cho Claude sửa bản vẽ, chỉ hỏi đáp được.',
};
async function aiSend(text, opt = {}) {
  text = text.trim();
  if (!text || ai.busy) return;
  if (!cap.sample) { aiBubble('msg-a', 'Trợ lý cần mở artifact trên claude.ai (đã đăng nhập).'); return; }
  aiUI.input.value = '';
  ai.turns.push({ role: 'user', content: text });
  aiBubble('msg-u', opt.display || text);
  const out = aiBubble('msg-a', 'Đang nghĩ…');
  const ctl = new AbortController();
  ai.ctl = ctl;
  aiBusy(true);
  let changes = 0;
  const tools = ai.tools ? makeAiTools((n) => { changes += n; }) : undefined;
  const turns = ai.turns.slice(-12);
  if (turns[0] && turns[0].role !== 'user') turns.shift();
  const last = turns[turns.length - 1];
  const input = [{ role: 'user', content: AI_RULES }, ...turns.slice(0, -1), { role: 'user', content: `${last.content}\n\n---\nTrạng thái bản vẽ lúc này (JSON):\n${aiSceneSummary()}` }];
  try {
    const extra = opt.images && opt.images.length ? { images: opt.images } : {};
    const res = await cap.sample(input, { ...extra, tools, signal: ctl.signal, onText: ({ text: t }) => { out.textContent = t; aiUI.chat.scrollTop = aiUI.chat.scrollHeight; } });
    out.textContent = res.text;
    ai.turns.push({ role: 'assistant', content: res.text.slice(0, 4000) });
    if (res.truncated) aiBubble('msg-t', 'Câu trả lời bị cắt ngắn. Hãy chia yêu cầu nhỏ hơn.');
  } catch (e) {
    out.textContent = e && e.text ? e.text : '';
    if (e && e.code === 'tools_unavailable') ai.tools = false;
    if (e && ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e.code)) { ai.off = true; aiUI.note.textContent = AI_ERR[e.code] || 'Trợ lý không dùng được ở đây.'; }
    if (!e || e.code !== 'cancelled') aiBubble('msg-t', AI_ERR[e && e.code] || 'Có lỗi khi hỏi Claude (' + ((e && e.code) || 'lỗi') + '). Bấm Gửi để thử lại.');
    if (!out.textContent) out.remove();
    ai.turns.pop();
  } finally {
    aiBusy(false);
    if (changes) {
      checkpoint('Trợ lý AI');
      aiBubble('msg-t', `Đã thay đổi ${changes} chỗ trên bản vẽ. Bấm Hoàn tác (Ctrl+Z) để quay lại.`);
      renderProps();
    }
  }
}
const AI_SUGS = ['Thêm 6 cột tròn đường kính 0,3 m dọc hiên phía Nam', 'Đổi màu tường sang xám nhạt', 'Sửa theo các ý kiến khách hàng chưa xử lý', 'Tầng 1 có những phòng nào?'];
function initAI() {
  aiUI.sugs.innerHTML = AI_SUGS.map((s) => `<button class="sug" type="button">${esc(s)}</button>`).join('');
  aiUI.sugs.onclick = (e) => { const b = e.target.closest('.sug'); if (b) { aiUI.input.value = b.textContent; aiUI.input.focus(); } };
  aiUI.send.onclick = () => aiSend(aiUI.input.value);
  aiUI.stop.onclick = () => ai.ctl && ai.ctl.abort();
  aiUI.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(aiUI.input.value); } });
  if (!aiUI.chat.children.length) aiBubble('msg-a', 'Chào bạn. Hãy nói điều muốn sửa trên bản vẽ, ví dụ "thêm cầu thang lên tầng 2 ở góc Tây Bắc" hoặc "đổi kính tầng 3 thành kính xanh". Tôi sẽ sửa trực tiếp, bạn có thể hoàn tác.');
  aiCaps();
}
/** Gọi lại khi năng lực artifact đã sẵn sàng (có thể muộn hơn lúc dựng giao diện). */
function aiCaps() {
  if (!cap.sample) {
    aiUI.note.textContent = cap.ready ? 'Mở artifact trên claude.ai (đã đăng nhập) để dùng trợ lý.' : 'Đang kết nối Claude…';
    aiUI.send.disabled = true;
    return;
  }
  aiUI.send.disabled = ai.busy || ai.off;
  aiUI.note.textContent = 'Trợ lý dùng lượt Claude của bạn.';
  cap.sample.limits().then((l) => { if (!l || !l.tools) { ai.tools = false; aiUI.note.textContent = 'Chế độ xem này chỉ hỏi đáp được, chưa cho Claude sửa bản vẽ.'; } }).catch(() => {});
}
