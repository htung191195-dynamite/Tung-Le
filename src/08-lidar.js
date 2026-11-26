// =====================================================================
// 08 · Bản quét LiDAR → bản vẽ: đọc file quét, dựng tường, cửa, sàn, kích thước; Claude hoàn thiện
// =====================================================================
const SCAN_RE = /\.(ply|las|laz|xyz|pts|usdz|usda|usdc|usd|e57)$/i;
const SCAN_PICK_RE = /\.(ply|las|laz|xyz|pts|txt|csv|usdz|usda|usdc|usd|e57|obj|glb|gltf|fbx|dae|stl)$/i;
const SCAN_MAX = 1500000;
const SCAN_KEEP = 300000;
const scanCfg = { elev: 0, t: 0.2, keep: true, claude: true, up: 'auto', ask: '', ...lsGet('xuong3d.scan', {}) };
const scanState = { last: null };
const latin1 = new TextDecoder('latin1');

// ---------- đọc file quét ----------
const PLY_SIZE = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
function readPLY(bytes) {
  const head = latin1.decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const endIdx = head.indexOf('end_header');
  if (!head.startsWith('ply') || endIdx < 0) throw new Error('File PLY không hợp lệ.');
  let body = endIdx + 10;
  if (head[body] === '\r') body++;
  if (head[body] === '\n') body++;
  let format = 'ascii';
  const els = [];
  for (const ln of head.slice(0, endIdx).split(/\r?\n/)) {
    const p = ln.trim().split(/\s+/);
    if (p[0] === 'format') format = p[1];
    else if (p[0] === 'element') els.push({ name: p[1], count: parseInt(p[2], 10), props: [] });
    else if (p[0] === 'property' && els.length) els.at(-1).props.push(p[1] === 'list' ? { list: true, name: p[4] } : { type: p[1], name: p[2] });
  }
  const v = els.find((e) => e.name === 'vertex');
  if (!v || !v.count) throw new Error('File PLY không có điểm.');
  if (els[0] !== v || v.props.some((p) => p.list)) throw new Error('File PLY có cấu trúc lạ, hãy xuất lại dạng PLY điểm (point cloud).');
  const at = (...names) => { for (const n of names) { const i = v.props.findIndex((p) => p.name === n); if (i >= 0) return i; } return -1; };
  const ix = at('x'), iy = at('y'), iz = at('z');
  const ir = at('red', 'r', 'diffuse_red'), ig = at('green', 'g', 'diffuse_green'), ib = at('blue', 'b', 'diffuse_blue');
  if (ix < 0 || iy < 0 || iz < 0) throw new Error('File PLY thiếu toạ độ x, y, z.');
  const step = Math.max(1, Math.ceil(v.count / SCAN_MAX));
  const n = Math.ceil(v.count / step);
  const pos = new Float32Array(n * 3);
  const hasCol = ir >= 0 && ig >= 0 && ib >= 0;
  const col = hasCol ? new Uint8Array(n * 3) : null;
  let k = 0;
  if (format === 'ascii') {
    const txt = latin1.decode(bytes.subarray(body));
    let start = 0, line = 0;
    const cs = hasCol && /float|double/.test(v.props[ir].type) ? 255 : 1;
    while (line < v.count && start < txt.length) {
      let end = txt.indexOf('\n', start);
      if (end < 0) end = txt.length;
      if (line % step === 0) {
        const p = txt.slice(start, end).trim().split(/\s+/);
        pos[k * 3] = +p[ix]; pos[k * 3 + 1] = +p[iy]; pos[k * 3 + 2] = +p[iz];
        if (col) { col[k * 3] = clamp(+p[ir] * cs, 0, 255); col[k * 3 + 1] = clamp(+p[ig] * cs, 0, 255); col[k * 3 + 2] = clamp(+p[ib] * cs, 0, 255); }
        k++;
      }
      line++;
      start = end + 1;
    }
  } else {
    const le = format === 'binary_little_endian';
    let stride = 0;
    const offs = v.props.map((p) => { const o = stride; stride += PLY_SIZE[p.type] || 0; return o; });
    const dv = new DataView(bytes.buffer, bytes.byteOffset + body);
    const rd = (i, base) => {
      const p = v.props[i], o = base + offs[i];
      switch (p.type) {
        case 'float': case 'float32': return dv.getFloat32(o, le);
        case 'double': case 'float64': return dv.getFloat64(o, le);
        case 'uchar': case 'uint8': return dv.getUint8(o);
        case 'char': case 'int8': return dv.getInt8(o);
        case 'ushort': case 'uint16': return dv.getUint16(o, le) / 257;
        case 'short': case 'int16': return dv.getInt16(o, le);
        case 'uint': case 'uint32': return dv.getUint32(o, le);
        default: return dv.getInt32(o, le);
      }
    };
    const cf = hasCol && /float|double/.test(v.props[ir].type) ? 255 : 1;
    const avail = Math.min(v.count, Math.floor((bytes.length - body) / stride));
    for (let i = 0; i < avail; i += step) {
      const base = i * stride;
      pos[k * 3] = rd(ix, base); pos[k * 3 + 1] = rd(iy, base); pos[k * 3 + 2] = rd(iz, base);
      if (col) { col[k * 3] = clamp(rd(ir, base) * cf, 0, 255); col[k * 3 + 1] = clamp(rd(ig, base) * cf, 0, 255); col[k * 3 + 2] = clamp(rd(ib, base) * cf, 0, 255); }
      k++;
    }
  }
  return { pos: pos.subarray(0, k * 3), col: col ? col.subarray(0, k * 3) : null, up: null, total: v.count };
}
function readLAS(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (latin1.decode(bytes.subarray(0, 4)) !== 'LASF') throw new Error('File LAS không hợp lệ.');
  const minor = dv.getUint8(25);
  const offset = dv.getUint32(96, true);
  const fmtRaw = dv.getUint8(104);
  if (fmtRaw & 0x80) throw new Error('File LAZ (LAS nén) chưa đọc được. Hãy xuất lại dạng LAS hoặc PLY.');
  const fmt = fmtRaw & 0x3f;
  const rec = dv.getUint16(105, true);
  let count = dv.getUint32(107, true);
  if (!count && minor >= 4) count = Number(dv.getBigUint64(247, true));
  const sx = dv.getFloat64(131, true), sy = dv.getFloat64(139, true), sz = dv.getFloat64(147, true);
  const ox = dv.getFloat64(155, true), oy = dv.getFloat64(163, true), oz = dv.getFloat64(171, true);
  const rgbOff = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 }[fmt];
  count = Math.min(count, Math.floor((bytes.length - offset) / rec));
  const step = Math.max(1, Math.ceil(count / SCAN_MAX));
  const n = Math.ceil(count / step);
  const pos = new Float32Array(n * 3);
  const col = rgbOff !== undefined ? new Uint8Array(n * 3) : null;
  // trừ góc khối bao để toạ độ địa lý lớn không mất chính xác khi đổi sang float32
  const mx = dv.getFloat64(187, true), my = dv.getFloat64(203, true), mz = dv.getFloat64(219, true);
  let k = 0, maxC = 0;
  for (let i = 0; i < count; i += step) {
    const b = offset + i * rec;
    pos[k * 3] = dv.getInt32(b, true) * sx + ox - mx;
    pos[k * 3 + 1] = dv.getInt32(b + 4, true) * sy + oy - my;
    pos[k * 3 + 2] = dv.getInt32(b + 8, true) * sz + oz - mz;
    if (col) for (let c = 0; c < 3; c++) { const val = dv.getUint16(b + rgbOff + c * 2, true); col[k * 3 + c] = val > 255 ? val >> 8 : val; maxC = Math.max(maxC, val); }
    k++;
  }
  return { pos: pos.subarray(0, k * 3), col: col && maxC ? col.subarray(0, k * 3) : null, up: 'z', total: count };
}
function readXYZ(bytes) {
  const txt = latin1.decode(bytes);
  const lines = txt.split(/\r?\n/);
  const step = Math.max(1, Math.ceil(lines.length / SCAN_MAX));
  const pos = new Float32Array(Math.ceil(lines.length / step) * 3);
  const col = new Uint8Array(pos.length);
  let k = 0, colored = false;
  for (let i = 0; i < lines.length; i += step) {
    const p = lines[i].trim().split(/[\s,;]+/).map(Number);
    if (p.length < 3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
    pos[k * 3] = p[0]; pos[k * 3 + 1] = p[1]; pos[k * 3 + 2] = p[2];
    if (p.length >= 6) { const c = p.slice(-3); if (c.every((x) => x >= 0 && x <= 255)) { col.set(c, k * 3); colored = true; } }
    k++;
  }
  if (!k) throw new Error('Không đọc được điểm nào. Mỗi dòng cần dạng: x y z [r g b].');
  return { pos: pos.subarray(0, k * 3), col: colored ? col.subarray(0, k * 3) : null, up: 'z', total: k * step };
}
/** Lấy điểm từ lưới tam giác (OBJ, GLB, USDZ…): đỉnh đã biến đổi sang toạ độ thế giới. */
function pointsFromObject(root) {
  root.updateMatrixWorld(true);
  let total = 0;
  root.traverse((m) => { if ((m.isMesh || m.isPoints) && m.geometry?.attributes?.position) total += m.geometry.attributes.position.count; });
  if (!total) throw new Error('File không có hình nào để đọc.');
  const step = Math.max(1, Math.ceil(total / SCAN_MAX));
  const pos = new Float32Array(Math.ceil(total / step) * 3 + 3);
  const col = new Uint8Array(pos.length);
  let k = 0, colored = false, gi = 0;
  const v = new THREE.Vector3();
  root.traverse((m) => {
    if (!(m.isMesh || m.isPoints) || !m.geometry?.attributes?.position) return;
    const pa = m.geometry.attributes.position, ca = m.geometry.attributes.color;
    const mc = m.material && !Array.isArray(m.material) && m.material.color ? m.material.color : null;
    for (let i = 0; i < pa.count; i++, gi++) {
      if (gi % step) continue;
      v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld);
      pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      if (ca) { col[k * 3] = clamp(ca.getX(i) * 255, 0, 255); col[k * 3 + 1] = clamp(ca.getY(i) * 255, 0, 255); col[k * 3 + 2] = clamp(ca.getZ(i) * 255, 0, 255); colored = true; }
      else if (mc) { col[k * 3] = mc.r * 255; col[k * 3 + 1] = mc.g * 255; col[k * 3 + 2] = mc.b * 255; colored = true; }
      k++;
    }
  });
  return { pos: pos.subarray(0, k * 3), col: colored ? col.subarray(0, k * 3) : null, up: 'y', total };
}
async function readScanBytes(name, bytes) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'e57') throw new Error('File E57 chưa đọc được. Trong app quét, hãy xuất PLY, LAS hoặc USDZ.');
  if (ext === 'laz') throw new Error('File LAZ (LAS nén) chưa đọc được. Hãy xuất LAS hoặc PLY.');
  if (ext === 'ply') return readPLY(bytes);
  if (ext === 'las') return readLAS(bytes);
  if (['xyz', 'pts', 'txt', 'csv'].includes(ext)) return readXYZ(bytes);
  let root;
  if (['usdz', 'usda', 'usdc', 'usd'].includes(ext)) {
    const { USDLoader } = await loaderMod('USDLoader');
    root = new USDLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  } else root = await parseModelBytes(ext, bytes);
  const out = pointsFromObject(root);
  out.object = root;
  out.roomplan = roomPlanParts(root);
  return out;
}

// ---------- bản quét phòng dạng tham số (RoomPlan: Wall0, Door0, Window0…) ----------
const RP_KIND = [
  [/^wall/i, 'wall', 'Tường', 'wall'], [/^door/i, 'door', 'Cửa đi', 'accent'], [/^window/i, 'window', 'Cửa sổ', 'glass'],
  [/^opening/i, 'opening', 'Ô trống', null], [/^floor/i, 'floor', 'Sàn', 'floorTile'],
  [/^(table|desk)/i, 'obj', 'Bàn', 'furWood'], [/^chair/i, 'obj', 'Ghế', 'fur'], [/^(storage|cabinet|shelf)/i, 'obj', 'Tủ', 'furWood'],
  [/^sofa/i, 'obj', 'Sofa', 'fur'], [/^bed/i, 'obj', 'Giường', 'fur'], [/^(refrigerator|fridge)/i, 'obj', 'Tủ lạnh', 'fur'],
  [/^(stove|oven)/i, 'obj', 'Bếp', 'metal'], [/^(sink|bathtub|toilet|washer|dishwasher)/i, 'obj', 'Thiết bị vệ sinh', 'fur'],
  [/^(television|tv)/i, 'obj', 'Tivi', 'metal'], [/^(stairs|staircase)/i, 'obj', 'Cầu thang', 'stair'], [/^fireplace/i, 'obj', 'Lò sưởi', 'stone'],
];
function roomPlanParts(root) {
  const parts = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const nm = String(o.name || '').replace(/^.*[/:]/, '');
    const kind = RP_KIND.find(([re]) => re.test(nm));
    if (!kind || !(o.isMesh || o.children.some((c) => c.isMesh))) return;
    const mesh = o.isMesh ? o : o.children.find((c) => c.isMesh);
    if (parts.some((p) => p.obj === mesh)) return;
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    mesh.matrixWorld.decompose(pos, q, sc);
    const size = bb.getSize(new THREE.Vector3()).multiply(sc);
    const center = bb.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
    parts.push({ obj: mesh, kind: kind[1], name: kind[2], mat: kind[3], center, size, q });
  });
  return parts.filter((p) => p.kind === 'wall').length >= 2 ? parts : null;
}

// ---------- phân tích đám mây điểm ----------
function chooseUp(scan) {
  if (scanCfg.up === 'y' || scanCfg.up === 'z') return scanCfg.up;
  if (scan.up) return scan.up;
  const p = scan.pos, n = p.length / 3;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i += 7) for (let a = 0; a < 3; a++) { const x = p[i * 3 + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
  const ey = hi[1] - lo[1], ez = hi[2] - lo[2];
  return ey > 6 && ez >= 1.8 && ez <= 4.5 ? 'z' : 'y';
}
function analyzeScan(scan, upAxis) {
  const src = scan.pos, n = src.length / 3;
  const P = new Float32Array(src.length);
  for (let i = 0; i < n; i++) {
    const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
    if (upAxis === 'z') { P[i * 3] = x; P[i * 3 + 1] = z; P[i * 3 + 2] = -y; }
    else { P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; }
  }
  // 1) sàn và trần: đỉnh tần suất theo chiều cao
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < P.length; i += 3) { if (P[i] < minY) minY = P[i]; if (P[i] > maxY) maxY = P[i]; }
  const bw = 0.02, nb = Math.min(5000, Math.ceil((maxY - minY) / bw) + 1);
  const hist = new Float64Array(nb);
  for (let i = 1; i < P.length; i += 3) hist[Math.min(nb - 1, Math.floor((P[i] - minY) / bw))]++;
  const sm = (i) => (hist[i - 1] || 0) + hist[i] + (hist[i + 1] || 0);
  let fb = 0, fv = -1;
  const lowLim = Math.max(2, Math.floor(nb * 0.45));
  for (let i = 0; i < lowLim; i++) if (sm(i) > fv) { fv = sm(i); fb = i; }
  const floorY = minY + (fb + 0.5) * bw;
  let cb = -1, cv2 = -1;
  for (let i = nb - 1; i >= 0; i--) { const y = minY + (i + 0.5) * bw; if (y < floorY + 1.9) break; if (sm(i) > cv2) { cv2 = sm(i); cb = i; } }
  let ceilY = cb >= 0 && cv2 > fv * 0.08 ? minY + (cb + 0.5) * bw : Math.min(maxY, floorY + 3);
  const H = clamp(ceilY - floorY, 2.1, 8);
  ceilY = floorY + H;
  // 2) tâm mặt bằng
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { const y = P[i * 3 + 1]; if (y < floorY - 0.15 || y > ceilY + 0.15) continue; const x = P[i * 3], z = P[i * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // 3) dải tường: điểm cao hơn đồ đạc, thấp hơn trần
  const b0 = floorY + Math.min(1.0, H * 0.35), b1 = ceilY - 0.12;
  const nSl = clamp(Math.round((b1 - b0) / 0.1), 4, 30);
  const bandA = new Float32Array(n * 3), lowA = new Float32Array(n * 2), floA = new Float32Array(n * 2);
  let nbd = 0, nlo = 0, nfl = 0;
  for (let i = 0; i < n; i++) {
    const y = P[i * 3 + 1], x = P[i * 3] - cx, z = P[i * 3 + 2] - cz;
    if (y >= b0 && y <= b1) { bandA[nbd++] = x; bandA[nbd++] = z; bandA[nbd++] = Math.min(nSl - 1, Math.floor(((y - b0) / (b1 - b0)) * nSl)); }
    else if (y > floorY + 0.12 && y < floorY + 0.8) { lowA[nlo++] = x; lowA[nlo++] = z; }
    else if (Math.abs(y - floorY) < 0.06) { floA[nfl++] = x; floA[nfl++] = z; }
  }
  const band = bandA.subarray(0, nbd), low = lowA.subarray(0, nlo), flo = floA.subarray(0, nfl);
  const half = Math.max(x1 - x0, z1 - z0) / 2 + 0.6;
  const cell = clamp(half / 900, 0.05, 0.2);
  // 4) hướng chính của tường
  const wallCellsXZ = (cos, sin) => {
    const N = Math.ceil((2 * half) / cell);
    const mask = new Uint32Array(N * N), cnt = new Uint16Array(N * N);
    for (let i = 0; i < band.length; i += 3) {
      const u = band[i] * cos + band[i + 1] * sin, v = -band[i] * sin + band[i + 1] * cos;
      const iu = Math.floor((u + half) / cell), iv = Math.floor((v + half) / cell);
      if (iu < 0 || iv < 0 || iu >= N || iv >= N) continue;
      const c = iv * N + iu;
      mask[c] |= 1 << band[i + 2];
      if (cnt[c] < 65535) cnt[c]++;
    }
    const need = Math.ceil(nSl * 0.65);
    const wall = new Uint8Array(N * N);
    for (let c = 0; c < wall.length; c++) {
      let m = mask[c], bits = 0;
      while (m) { m &= m - 1; bits++; }
      if (bits >= need && cnt[c] >= 3) wall[c] = 1;
    }
    return { N, wall };
  };
  const base = wallCellsXZ(1, 0);
  const pts = [];
  for (let iv = 0; iv < base.N; iv++) for (let iu = 0; iu < base.N; iu++) if (base.wall[iv * base.N + iu]) pts.push((iu + 0.5) * cell - half, (iv + 0.5) * cell - half);
  if (pts.length < 20) throw new Error('Không thấy mặt tường nào trong bản quét. Kiểm tra lại trục đứng (Y hay Z) hoặc quét kỹ hơn các bức tường.');
  const sample = pts.length > 40000 ? pts.filter((_, i) => (i >> 1) % Math.ceil(pts.length / 40000) === 0) : pts;
  const score = (deg) => {
    const a = deg * D2R, c = Math.cos(a), s = Math.sin(a);
    const NB = Math.ceil((2 * half * 1.5) / 0.05);
    const hu = new Uint32Array(NB), hv = new Uint32Array(NB);
    for (let i = 0; i < sample.length; i += 2) {
      const u = sample[i] * c + sample[i + 1] * s, v = -sample[i] * s + sample[i + 1] * c;
      hu[clamp(Math.floor((u + half * 1.5) / 0.05), 0, NB - 1)]++;
      hv[clamp(Math.floor((v + half * 1.5) / 0.05), 0, NB - 1)]++;
    }
    let sc = 0;
    for (let i = 0; i < NB; i++) sc += hu[i] * hu[i] + hv[i] * hv[i];
    return sc;
  };
  let best = 0, bs = -1;
  for (let d = 0; d < 90; d++) { const s2 = score(d); if (s2 > bs) { bs = s2; best = d; } }
  for (let d = best - 1; d <= best + 1; d += 0.1) { const s2 = score(d); if (s2 > bs) { bs = s2; best = d; } }
  if (best > 45) best -= 90;
  const theta = best * D2R, ct = Math.cos(theta), st2 = Math.sin(theta);
  // 5) lưới đã xoay thẳng hướng
  const G = wallCellsXZ(ct, st2);
  const N = G.N, W = G.wall;
  const lowG = new Uint16Array(N * N), floG = new Uint8Array(N * N);
  const put = (arr, list, sat) => {
    for (let i = 0; i < list.length; i += 2) {
      const u = list[i] * ct + list[i + 1] * st2, v = -list[i] * st2 + list[i + 1] * ct;
      const iu = Math.floor((u + half) / cell), iv = Math.floor((v + half) / cell);
      if (iu < 0 || iv < 0 || iu >= N || iv >= N) continue;
      const c = iv * N + iu;
      if (arr[c] < sat) arr[c]++;
    }
  };
  put(lowG, low, 65535);
  put(floG, flo, 255);
  // 6) tìm đường tường theo hai phương
  const segs = [];
  const minRun = Math.ceil(0.4 / cell), mergeGap = Math.ceil(0.22 / cell);
  for (const ori of ['v', 'h']) {
    // ori 'v': tường chạy dọc trục v (u không đổi); 'h': chạy dọc trục u (v không đổi)
    const at = (a, b) => (ori === 'v' ? W[b * N + a] : W[a * N + b]);
    const prof = new Uint32Array(N);
    for (let a = 0; a < N; a++) { let s = 0; for (let b = 0; b < N; b++) s += at(a, b); prof[a] = s; }
    for (let a = 1; a < N - 1; a++) {
      if (prof[a] < minRun) continue;
      let peak = true;
      for (let d = -2; d <= 2; d++) if (d && prof[a + d] > prof[a] || (d < 0 && prof[a + d] === prof[a])) { peak = false; break; }
      if (!peak) continue;
      const occ = new Uint8Array(N);
      let wsum = 0, wpos = 0;
      for (let d = -1; d <= 1; d++) { const aa = a + d; if (aa < 0 || aa >= N) continue; wsum += prof[aa]; wpos += prof[aa] * aa; for (let b = 0; b < N; b++) if (at(aa, b)) occ[b] = 1; }
      const coord = ((wpos / wsum) + 0.5) * cell - half;
      const runs = [];
      let s = -1;
      for (let b = 0; b <= N; b++) {
        const on = b < N && occ[b];
        if (on && s < 0) s = b;
        if (!on && s >= 0) { runs.push([s, b]); s = -1; }
      }
      const merged = [];
      for (const r of runs) { if (merged.length && r[0] - merged.at(-1)[1] <= mergeGap) merged.at(-1)[1] = r[1]; else merged.push(r.slice()); }
      // khe 0,55–3 m giữa hai đoạn là cửa đi hoặc cửa sổ
      const groups = [];
      for (const r of merged) {
        const last = groups.at(-1);
        const gap = last ? (r[0] - last.runs.at(-1)[1]) * cell : Infinity;
        if (last && gap >= 0.55 && gap <= 3.0) last.runs.push(r); else groups.push({ runs: [r] });
      }
      for (const g of groups) {
        const s0 = g.runs[0][0], s1 = g.runs.at(-1)[1];
        if ((s1 - s0) < minRun) continue;
        const openings = [];
        for (let i = 1; i < g.runs.length; i++) {
          const o0 = g.runs[i - 1][1], o1 = g.runs[i][0];
          let lowHits = 0;
          for (let b = o0; b < o1; b++) for (let d = -2; d <= 2; d++) { const aa = a + d; if (aa < 0 || aa >= N) continue; const c = ori === 'v' ? b * N + aa : aa * N + b; lowHits += lowG[c] > 1 ? 1 : 0; }
          const type = lowHits / Math.max(1, o1 - o0) > 1.2 ? 'window' : 'door';
          openings.push({ s0: o0 * cell - half, s1: o1 * cell - half, type });
        }
        segs.push({ ori, c: coord, a0: s0 * cell - half, a1: s1 * cell - half, t: null, openings, single: true });
      }
    }
  }
  // 7) ghép hai mặt của cùng một bức tường thành tường có độ dày đo được
  const floorAt = (u, v) => {
    const iu = Math.floor((u + half) / cell), iv = Math.floor((v + half) / cell);
    let s = 0;
    for (let dv = -2; dv <= 2; dv++) for (let du = -2; du <= 2; du++) { const a = iu + du, b = iv + dv; if (a >= 0 && b >= 0 && a < N && b < N) s += floG[b * N + a]; }
    return s;
  };
  const walls = [];
  for (const ori of ['v', 'h']) {
    const list = segs.filter((s) => s.ori === ori).sort((p, q) => p.c - q.c);
    const used = new Set();
    for (let i = 0; i < list.length; i++) {
      if (used.has(i)) continue;
      const A = list[i];
      let pair = -1;
      for (let j = i + 1; j < list.length; j++) {
        const B = list[j];
        if (B.c - A.c > 0.42) break;
        if (used.has(j) || B.c - A.c < 0.05) continue;
        const ov = Math.min(A.a1, B.a1) - Math.max(A.a0, B.a0);
        if (ov > 0.5 * Math.min(A.a1 - A.a0, B.a1 - B.a0)) { pair = j; break; }
      }
      if (pair >= 0) {
        const B = list[pair];
        used.add(pair);
        walls.push({ ori, c: (A.c + B.c) / 2, t: Math.max(0.08, B.c - A.c), a0: Math.min(A.a0, B.a0), a1: Math.max(A.a1, B.a1), openings: (A.openings.length >= B.openings.length ? A : B).openings, faces: 2 });
      } else {
        // một mặt: tường nằm về phía không có sàn
        const mid = (A.a0 + A.a1) / 2, len = A.a1 - A.a0;
        let plus = 0, minus = 0;
        for (let k = 0.1; k < 1; k += 0.2) {
          const m = A.a0 + len * k;
          plus += ori === 'v' ? floorAt(A.c + 0.35, m) : floorAt(m, A.c + 0.35);
          minus += ori === 'v' ? floorAt(A.c - 0.35, m) : floorAt(m, A.c - 0.35);
        }
        let t = scanCfg.t, c = A.c;
        if (plus > 3 * Math.max(1, minus)) c = A.c - t / 2;
        else if (minus > 3 * Math.max(1, plus)) c = A.c + t / 2;
        else t = Math.min(t, 0.12);
        walls.push({ ori, c, t, a0: A.a0, a1: A.a1, openings: A.openings, faces: 1, mid });
      }
    }
  }
  // 8) nối góc: kéo đầu tường chạm tường vuông góc
  for (const w of walls) {
    for (const o of walls) {
      if (o.ori === w.ori) continue;
      if (w.c < o.a0 - 0.45 || w.c > o.a1 + 0.45) continue;
      if (Math.abs(w.a0 - o.c) < 0.5) w.a0 = Math.min(w.a0, o.c - o.t / 2);
      if (Math.abs(w.a1 - o.c) < 0.5) w.a1 = Math.max(w.a1, o.c + o.t / 2);
    }
  }
  // 9) sàn: lấp lỗ do đồ đạc che, rồi phủ bằng các hình chữ nhật
  const F = new Uint8Array(N * N);
  for (let c = 0; c < F.length; c++) F[c] = floG[c] > 0 ? 1 : 0;
  // giãn rồi co (đóng hình thái) bằng bảng tổng tích luỹ: O(N²) dù bán kính lớn
  const morph = (src2, grow) => {
    const M = N + 1, S = new Int32Array(M * M);
    for (let v = 0; v < N; v++) { let row = 0; for (let u = 0; u < N; u++) { row += src2[v * N + u]; S[(v + 1) * M + u + 1] = S[v * M + u + 1] + row; } }
    const r = Math.max(1, Math.round(0.3 / cell));
    const out = new Uint8Array(N * N);
    for (let v = 0; v < N; v++) {
      const va = Math.max(0, v - r), vb = Math.min(N, v + r + 1);
      for (let u = 0; u < N; u++) {
        const ua = Math.max(0, u - r), ub = Math.min(N, u + r + 1);
        const sum = S[vb * M + ub] - S[va * M + ub] - S[vb * M + ua] + S[va * M + ua];
        out[v * N + u] = grow ? (sum > 0 ? 1 : 0) : (sum === (2 * r + 1) * (2 * r + 1) ? 1 : 0);
      }
    }
    return out;
  };
  const FC = morph(morph(F, true), false);
  let area = 0;
  for (let c = 0; c < FC.length; c++) area += FC[c];
  area *= cell * cell;
  const rects = [];
  const done = new Uint8Array(N * N);
  for (let v = 0; v < N; v++) {
    for (let u = 0; u < N; u++) {
      if (!FC[v * N + u] || done[v * N + u]) continue;
      let u2 = u;
      while (u2 < N && FC[v * N + u2] && !done[v * N + u2]) u2++;
      let v2 = v + 1;
      while (v2 < N) { let ok = true; for (let a = u; a < u2; a++) if (!FC[v2 * N + a] || done[v2 * N + a]) { ok = false; break; } if (!ok) break; v2++; }
      for (let b = v; b < v2; b++) for (let a = u; a < u2; a++) done[b * N + a] = 1;
      const ra = (u2 - u) * (v2 - v) * cell * cell;
      if (ra >= 0.4) rects.push({ u0: u * cell - half, u1: u2 * cell - half, v0: v * cell - half, v1: v2 * cell - half });
    }
  }
  return { P, n, floorY, ceilY, H, cx, cz, theta, half, cell, walls, rects, area, band, upAxis };
}

// ---------- dựng các khối bản vẽ ----------
function wallPieces(w, H, idx) {
  const out = { walls: [], doors: [], wins: [] };
  const mk = (s0, s1, y0, y1, mat, name, t = w.t) => {
    const len = s1 - s0, h = y1 - y0;
    if (len < 0.02 || h < 0.02) return null;
    const mid = (s0 + s1) / 2, ym = (y0 + y1) / 2;
    return w.ori === 'v'
      ? { k: 'box', n: name, m: mat, p: [r4(w.c), r4(ym), r4(mid)], s: [r4(t), r4(h), r4(len)] }
      : { k: 'box', n: name, m: mat, p: [r4(mid), r4(ym), r4(w.c)], s: [r4(len), r4(h), r4(t)] };
  };
  const ops = w.openings.slice().sort((a, b) => a.s0 - b.s0);
  let cur = w.a0, part = 1;
  const top = Math.min(2.1, H - 0.1);
  for (const o of ops) {
    const p1 = mk(cur, o.s0, 0, H, 'wall', `Tường ${idx}.${part++}`);
    if (p1) out.walls.push(p1);
    if (H > top + 0.05) { const l = mk(o.s0, o.s1, top, H, 'wall', `Lanh tô tường ${idx}`); if (l) out.walls.push(l); }
    if (o.type === 'window') {
      const sill = Math.min(0.9, top - 0.3);
      const s = mk(o.s0, o.s1, 0, sill, 'wall', `Bậu cửa sổ tường ${idx}`); if (s) out.walls.push(s);
      const g = mk(o.s0, o.s1, sill, top, 'glass', `Cửa sổ ${(o.s1 - o.s0).toFixed(2).replace('.', ',')} m`, 0.03); if (g) out.wins.push(g);
    } else {
      const d = mk(o.s0 + 0.04, o.s1 - 0.04, 0, top, 'accent', `Cửa đi ${(o.s1 - o.s0).toFixed(2).replace('.', ',')} m`, 0.045); if (d) out.doors.push(d);
    }
    cur = o.s1;
  }
  const last = mk(cur, w.a1, 0, H, 'wall', ops.length ? `Tường ${idx}.${part}` : `Tường ${idx}`);
  if (last) out.walls.push(last);
  return out;
}
function scanDrawingDoc(A, name) {
  for (const m of ['wall', 'glass', 'accent', 'floorTile', 'default']) ensureMat(m);
  const walls = [], doors = [], wins = [], floors = [];
  A.walls.sort((a, b) => (a.ori === b.ori ? a.c - b.c : a.ori < b.ori ? -1 : 1));
  A.walls.forEach((w, i) => { const r = wallPieces(w, A.H, i + 1); walls.push(...r.walls); doors.push(...r.doors); wins.push(...r.wins); w.no = i + 1; });
  A.rects.forEach((r, i) => floors.push({ k: 'box', n: A.rects.length > 1 ? `Sàn ${i + 1}` : 'Sàn', m: 'floorTile', p: [r4((r.u0 + r.u1) / 2), -0.06, r4((r.v0 + r.v1) / 2)], s: [r4(r.u1 - r.u0), 0.12, r4(r.v1 - r.v0)] }));
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const w of A.walls) {
    const e = w.ori === 'v' ? [w.c - w.t / 2, w.c + w.t / 2, w.a0, w.a1] : [w.a0, w.a1, w.c - w.t / 2, w.c + w.t / 2];
    u0 = Math.min(u0, e[0]); u1 = Math.max(u1, e[1]); v0 = Math.min(v0, e[2]); v1 = Math.max(v1, e[3]);
  }
  const children = [{ k: 'group', n: 'Tường', c: walls }];
  if (doors.length) children.push({ k: 'group', n: 'Cửa đi', c: doors });
  if (wins.length) children.push({ k: 'group', n: 'Cửa sổ', c: wins });
  if (floors.length) children.push({ k: 'group', n: 'Sàn', c: floors });
  if (Number.isFinite(u0)) {
    children.push({ k: 'group', n: 'Kích thước', c: [
      { k: 'dim', n: 'Chiều dài ' + fmt(u1 - u0, 2) + ' m', p: [r4(u0), 0.05, r4(v1 + 0.7)], v: [r4(u1 - u0), 0, 0] },
      { k: 'dim', n: 'Chiều rộng ' + fmt(v1 - v0, 2) + ' m', p: [r4(u1 + 0.7), 0.05, r4(v0)], v: [0, 0, r4(v1 - v0)] },
      { k: 'label', n: 'Thông số bản quét', t: `Sàn ~${fmt(A.area, 1)} m² · cao ${fmt(A.H, 2)} m`, p: [r4((u0 + u1) / 2), 0.3, r4((v0 + v1) / 2)] },
    ] });
  }
  return { k: 'group', n: 'Bản vẽ từ quét · ' + name, c: children, stats: { walls: A.walls.length, doors: doors.length, wins: wins.length, area: A.area, H: A.H, theta: A.theta } };
}
function roomPlanDoc(parts, name, floorY) {
  for (const m of ['wall', 'glass', 'accent', 'floorTile', 'fur', 'furWood']) ensureMat(m);
  const groups = { wall: [], door: [], window: [], floor: [], obj: [] };
  const cnt = {};
  for (const p of parts) {
    if (!p.mat) continue;
    const sz = p.size.clone();
    const thin = p.kind === 'wall' ? 0.15 : p.kind === 'floor' ? 0.12 : 0.05;
    for (const ax of ['x', 'y', 'z']) if (sz[ax] < 0.01) sz[ax] = thin;
    const e = new THREE.Euler().setFromQuaternion(p.q);
    cnt[p.name] = (cnt[p.name] || 0) + 1;
    groups[p.kind === 'opening' ? 'door' : p.kind].push({
      k: 'box', n: `${p.name} ${cnt[p.name]}`, m: p.mat,
      p: [r4(p.center.x), r4(p.center.y - floorY), r4(p.center.z)], r: [r6(e.x), r6(e.y), r6(e.z)], s: [r4(sz.x), r4(sz.y), r4(sz.z)],
    });
  }
  const c = [];
  if (groups.wall.length) c.push({ k: 'group', n: 'Tường', c: groups.wall });
  if (groups.door.length) c.push({ k: 'group', n: 'Cửa đi', c: groups.door });
  if (groups.window.length) c.push({ k: 'group', n: 'Cửa sổ', c: groups.window });
  if (groups.floor.length) c.push({ k: 'group', n: 'Sàn', c: groups.floor });
  if (groups.obj.length) c.push({ k: 'group', n: 'Đồ đạc', c: groups.obj });
  return { k: 'group', n: 'Bản vẽ từ quét · ' + name, c, stats: { walls: groups.wall.length, doors: groups.door.length, wins: groups.window.length, objs: groups.obj.length, roomplan: true } };
}
function scanPointsObject(A, scan) {
  const step = Math.max(1, Math.ceil(A.n / SCAN_KEEP));
  const m = Math.ceil(A.n / step);
  const pos = new Float32Array(m * 3), col = new Uint8Array(m * 3);
  let k = 0;
  for (let i = 0; i < A.n; i += step, k++) {
    pos[k * 3] = A.P[i * 3] - A.cx; pos[k * 3 + 1] = A.P[i * 3 + 1] - A.floorY; pos[k * 3 + 2] = A.P[i * 3 + 2] - A.cz;
    if (scan.col) { col[k * 3] = scan.col[i * 3]; col[k * 3 + 1] = scan.col[i * 3 + 1]; col[k * 3 + 2] = scan.col[i * 3 + 2]; }
    else { const t = clamp((pos[k * 3 + 1]) / Math.max(1, A.H), 0, 1); col[k * 3] = 90 + 120 * t; col[k * 3 + 1] = 110 + 90 * t; col[k * 3 + 2] = 130 + 60 * t; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, k * 3), 3, true));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.5, sizeAttenuation: false, vertexColors: true }));
  pts.name = 'Điểm quét';
  const root = new THREE.Group();
  root.add(pts);
  return { root, count: k };
}
/** Ảnh mặt bằng của bản quét để Claude nhìn: điểm tường xám, tường đã dựng đỏ có số. */
function scanPlanImage(A) {
  const pad = 40, W = 1100;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  const ct = Math.cos(A.theta), st2 = Math.sin(A.theta);
  const bandUV = [];
  const stepB = Math.max(1, Math.ceil(A.band.length / 3 / 150000));
  for (let i = 0; i < A.band.length; i += 3 * stepB) {
    const u = A.band[i] * ct + A.band[i + 1] * st2, v = -A.band[i] * st2 + A.band[i + 1] * ct;
    bandUV.push(u, v);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const s = (W - 2 * pad) / Math.max(1, u1 - u0, v1 - v0);
  const cw = Math.round((u1 - u0) * s + 2 * pad), ch = Math.round((v1 - v0) * s + 2 * pad);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, cw, ch);
  const X = (u) => pad + (u - u0) * s, Y = (v) => pad + (v - v0) * s;
  g.fillStyle = '#eef0ea';
  for (const r of A.rects) g.fillRect(X(r.u0), Y(r.v0), (r.u1 - r.u0) * s, (r.v1 - r.v0) * s);
  g.fillStyle = 'rgba(40,40,40,0.35)';
  for (let i = 0; i < bandUV.length; i += 2) g.fillRect(X(bandUV[i]), Y(bandUV[i + 1]), 1.4, 1.4);
  g.font = 'bold 15px sans-serif';
  for (const w of A.walls) {
    const [ua, ub, va, vb] = w.ori === 'v' ? [w.c - w.t / 2, w.c + w.t / 2, w.a0, w.a1] : [w.a0, w.a1, w.c - w.t / 2, w.c + w.t / 2];
    g.strokeStyle = '#c0261b'; g.lineWidth = 2;
    g.strokeRect(X(ua), Y(va), Math.max(2, (ub - ua) * s), Math.max(2, (vb - va) * s));
    for (const o of w.openings) {
      g.strokeStyle = o.type === 'door' ? '#1f5fbf' : '#14a3a3'; g.lineWidth = 4;
      g.beginPath();
      if (w.ori === 'v') { g.moveTo(X(w.c), Y(o.s0)); g.lineTo(X(w.c), Y(o.s1)); } else { g.moveTo(X(o.s0), Y(w.c)); g.lineTo(X(o.s1), Y(w.c)); }
      g.stroke();
    }
    const mx = w.ori === 'v' ? X(w.c) + 6 : X((w.a0 + w.a1) / 2) - 8, my = w.ori === 'v' ? Y((w.a0 + w.a1) / 2) : Y(w.c) - 6;
    g.fillStyle = '#c0261b'; g.fillText('T' + w.no, mx, my);
  }
  g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.moveTo(pad, ch - 15); g.lineTo(pad + s, ch - 15); g.stroke();
  g.fillStyle = '#000'; g.font = '13px sans-serif'; g.fillText('1 m', pad + s + 6, ch - 10);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
}

// ---------- luồng chính ----------
async function openScanFile(file) {
  if (file.size > 400 * 1024 * 1024) { toast('File quét lớn hơn 400 MB. Hãy xuất ở mức chi tiết thấp hơn (giảm mật độ điểm).', 'err', 8000); return; }
  toast('Đang đọc ' + file.name + ' (' + fmtBytes(file.size) + ')…', 'info', 6000);
  const bytes = new Uint8Array(await file.arrayBuffer());
  return openScanBytes(file.name, bytes);
}
async function openScanBytes(name, bytes, opts = {}) {
  let scan;
  try { scan = await readScanBytes(name, bytes); }
  catch (e) { console.error(e); toast('Không đọc được bản quét: ' + (e.message || e), 'err', 8000); return null; }
  if (opts.direct) return buildFromScan(name, scan, opts);
  scanDialog(name, scan);
  return scan;
}
function scanDialog(name, scan) {
  const pts = scan.pos.length / 3;
  const rp = !!scan.roomplan;
  openDialog('Dựng bản vẽ từ bản quét', `
    <p><b>${esc(name)}</b> · ${fmtInt(scan.total || pts)} điểm${scan.total > pts ? ` (dùng ${fmtInt(pts)} để phân tích)` : ''}${rp ? ' · nhận ra bản quét phòng có sẵn tường, cửa (RoomPlan)' : ''}</p>
    <div class="grid2">
      <label class="fld"><span>Trục đứng của file</span><select class="inp" id="sc-up"><option value="auto">Tự nhận (${chooseUp({ ...scan, up: scan.up }) === 'z' ? 'Z' : 'Y'})</option><option value="y">Y hướng lên (iPhone, iPad)</option><option value="z">Z hướng lên (máy quét, LAS)</option></select></label>
      <label class="fld"><span>Đặt mặt sàn ở cao độ (m)</span><input class="inp num" id="sc-elev" value="${fmt(scanCfg.elev)}" inputmode="decimal"></label>
      <label class="fld"><span>Tường quét được một mặt dày (m)</span><input class="inp num" id="sc-t" value="${fmt(scanCfg.t)}" inputmode="decimal"></label>
      <label class="chk" style="align-self:end"><input type="checkbox" id="sc-keep" ${scanCfg.keep ? 'checked' : ''}>Giữ bản quét làm nền</label>
    </div>
    <label class="chk"><input type="checkbox" id="sc-claude" ${scanCfg.claude && cap.sample ? 'checked' : ''} ${cap.sample ? '' : 'disabled'}>Nhờ Claude hoàn thiện: soát tường, đặt tên phòng${cap.sample ? '' : ' (cần mở artifact trên claude.ai)'}</label>
    <label class="fld"><span>Yêu cầu thêm cho Claude (không bắt buộc)</span><textarea class="inp" id="sc-ask" rows="3" placeholder="Ví dụ: đây là tầng 4, bố trí văn phòng công ty thiết kế CPT Sao Vàng cho 12 người, có phòng họp và phòng giám đốc">${esc(scanCfg.ask)}</textarea></label>
    <p class="note">Ví dụ cao độ: tầng 4 của mẫu Nhà 5 tầng Nha Trang có mặt sàn ở 10,95 m.</p>`,
  [{ label: 'Huỷ' }, { label: 'Dựng bản vẽ', pri: true, run: () => {
    scanCfg.up = $('#sc-up').value;
    scanCfg.elev = Number.isFinite(num($('#sc-elev').value)) ? num($('#sc-elev').value) : 0;
    scanCfg.t = clamp(num($('#sc-t').value) || 0.2, 0.05, 0.6);
    scanCfg.keep = $('#sc-keep').checked;
    scanCfg.claude = $('#sc-claude').checked;
    scanCfg.ask = $('#sc-ask').value.trim().slice(0, 1500);
    lsSet('xuong3d.scan', scanCfg);
    setTimeout(() => buildFromScan(name, scan, {}), 30);
  } }]);
}
async function buildFromScan(name, scan, opts = {}) {
  const up = opts.up || chooseUp(scan);
  const base = name.replace(/\.[^.]+$/, '');
  toast('Đang phân tích bản quét…', 'info', 6000);
  await sleep(30);
  let A;
  try { A = scan.roomplan ? roomPlanFrame(scan, up) : analyzeScan(scan, up); }
  catch (e) { console.error(e); toast(e.message || String(e), 'err', 9000); return null; }
  const elev = opts.elev ?? scanCfg.elev;
  let gDoc;
  if (scan.roomplan) gDoc = roomPlanDoc(A.parts, base, A.floorY);
  else gDoc = scanDrawingDoc(A, base);
  if (scan.roomplan) Object.assign(gDoc.stats, { area: A.area, H: A.H });
  const stats = gDoc.stats;
  delete gDoc.stats;
  const placeAt = placePoint();
  placeAt.y = elev;
  const g = buildNode(gDoc);
  addToContext(g, placeAt, scan.roomplan ? 0 : -A.theta);
  let scanNode = null;
  if ((opts.keep ?? scanCfg.keep) && A.n >= 5000) {
    try {
      const { root, count } = scanPointsObject(A, scan);
      const glb = await gltfBytes(root);
      const ref = await storeModel(base + '-quet.glb', glb);
      const id = rid();
      const d = { id, k: 'model', n: 'Bản quét LiDAR · ' + base, src: name, l: 1, ...ref };
      modelCache.set(d.a ? 'a:' + d.a : 'id:' + id + ':' + (d.b64 ? d.b64.length : 0), Promise.resolve(root));
      scanNode = buildNode(d);
      addToContext(scanNode, placeAt);
      stats.points = count;
    } catch (e) { console.warn(e); toast('Không giữ được bản quét làm nền: ' + e.message, 'err'); }
  }
  checkpoint('Dựng bản vẽ từ bản quét ' + base);
  setSelection([g]);
  setSection(true);
  setSectionH(elev + 1.2);
  setView('top', [g]);
  scanState.last = { A, g, scanNode, stats, name: base, ask: opts.ask ?? scanCfg.ask };
  toast(`Đã dựng ${stats.walls} tường, ${stats.doors} cửa đi, ${stats.wins} cửa sổ${stats.area ? `, sàn ~${fmt(stats.area, 1)} m²` : ''}.`, 'info', 7000);
  if (projectPanelVisible()) renderProjectPanel();
  if ((opts.claude ?? scanCfg.claude) && cap.sample) scanAskClaude();
  return scanState.last;
}
/** Khung toạ độ cho bản quét phòng dạng tham số: lấy sàn, chiều cao, tâm từ chính các bức tường. */
function roomPlanFrame(scan, up) {
  const conv = upAxisConvFor(up);
  const parts = scan.roomplan.map((p) => ({ ...p, center: conv(p.center.clone()) }));
  const walls = parts.filter((p) => p.kind === 'wall');
  let floorY = Infinity, top = -Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const w of walls) {
    floorY = Math.min(floorY, w.center.y - w.size.y / 2);
    top = Math.max(top, w.center.y + w.size.y / 2);
    const r = Math.max(w.size.x, w.size.z) / 2;
    x0 = Math.min(x0, w.center.x - r); x1 = Math.max(x1, w.center.x + r);
    z0 = Math.min(z0, w.center.z - r); z1 = Math.max(z1, w.center.z + r);
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  for (const p of parts) { p.center.x -= cx; p.center.z -= cz; }
  const floors = parts.filter((p) => p.kind === 'floor');
  const area = floors.length ? floors.reduce((a, f) => a + f.size.x * f.size.z, 0) : (x1 - x0) * (z1 - z0);
  const src = scan.pos, n = src.length / 3, P = new Float32Array(src.length);
  for (let i = 0; i < n; i++) { const v = conv(new THREE.Vector3(src[i * 3], src[i * 3 + 1], src[i * 3 + 2])); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
  return { parts, P, n, floorY, ceilY: top, H: top - floorY, cx, cz, theta: 0, walls: [], rects: [], area, band: new Float32Array(0), upAxis: up };
}
function upAxisConvFor(up) {
  return (v) => { if (up === 'z') { const y = v.y; v.y = v.z; v.z = -y; } return v; };
}
/** Gửi bản vẽ vừa dựng + ảnh mặt bằng cho Claude để soát lại và hoàn thiện. */
async function scanAskClaude() {
  const L = scanState.last;
  if (!L || !L.g || !L.g.parent) { toast('Chưa có bản vẽ nào dựng từ bản quét.'); return; }
  if (!cap.sample) { toast('Cần mở artifact trên claude.ai để dùng Claude.', 'err'); return; }
  const walls = [];
  L.g.traverse((o) => { if (isPrim(o.userData.k) && (/^Tường|^Cửa/.test(o.userData.n))) walls.push(aiInfo(o)); });
  let images = null;
  try {
    const lim = await cap.sample.limits().catch(() => null);
    if (lim && lim.images && !L.stats.roomplan) images = [await scanPlanImage(L.A)];
  } catch (e) { console.warn(e); }
  const info = {
    nhom_ban_ve_id: L.g.userData.id, ten: L.g.userData.n, cao_do_san: r2(worldPos(L.g).y), chieu_cao_phong: r2(L.stats.H || 0),
    dien_tich_san_m2: r2(L.stats.area || 0), so_tuong: L.stats.walls, so_cua_di: L.stats.doors, so_cua_so: L.stats.wins,
    khoi_tuong_va_cua: walls.slice(0, 160),
  };
  const ask = `Tôi vừa quét LiDAR "${L.name}" và app đã tự dựng bản vẽ thô (nhóm id ${L.g.userData.id}). ${images ? 'Ảnh kèm theo là mặt bằng nhìn từ trên của bản quét: chấm xám là mặt tường quét được, khung đỏ là tường app đã dựng (T1, T2… theo thứ tự), vạch xanh dương là cửa đi, vạch xanh ngọc là cửa sổ, thước 1 m ở góc dưới. Trên ảnh, trục ngang và dọc trùng hướng các bức tường chính.' : ''}
Hãy hoàn thiện bản vẽ:
1. Soát tường: xoá đoạn tường sai (do đồ đạc), nối chỗ hở, sửa cửa đi/cửa sổ nhận nhầm.
2. Đặt nhãn tên cho từng phòng/khu vực ở giữa phòng (cao độ đáy nhãn bằng cao độ sàn + 1,2 m), đặt vào nhóm bản vẽ.
3. ${L.ask ? 'Yêu cầu của tôi: ' + L.ask : 'Không cần thêm đồ đạc.'}
Thêm khối mới vào nhóm id ${L.g.userData.id}. Trả lời ngắn: đã sửa gì, các phòng tên gì và diện tích ước tính.

Dữ liệu bản vẽ thô (toạ độ thế giới):
${JSON.stringify(info)}`;
  setTab('ai');
  aiSend(ask, { images, display: `Hoàn thiện bản vẽ từ bản quét "${L.name}"${L.ask ? ': ' + L.ask : ''}` });
}

// ---------- giao diện ----------
$('#btn-scan')?.addEventListener('click', () => $('#scan-in').click());
$('#scan-in')?.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) openScanFile(f); });
function scanSectionHTML() {
  const L = scanState.last;
  let h = `<div class="sec"><h2>${icon('ruler')}<span>Bản quét LiDAR → bản vẽ</span></h2>
    <p class="note">Quét phòng bằng iPhone Pro hoặc iPad Pro có LiDAR, tải file lên đây: app dựng tường, cửa, sàn, kích thước; Claude soát lại và đặt tên phòng.</p>
    <div class="row"><button class="btn pri" type="button" data-p="scan">${icon('import')}Chọn file quét…</button>${L && L.g && L.g.parent && cap.sample ? `<button class="btn" type="button" data-p="scanClaude">${icon('spark')}Nhờ Claude hoàn thiện</button>` : ''}</div>`;
  if (L && L.g && L.g.parent) h += `<p class="note">Lần dựng gần nhất: <b>${esc(L.name)}</b> · ${L.stats.walls} tường, ${L.stats.doors} cửa đi, ${L.stats.wins} cửa sổ${L.stats.area ? ` · sàn ~${fmt(L.stats.area, 1)} m² · cao ${fmt(L.stats.H, 2)} m` : ''}.</p>`;
  h += `<details class="adv"><summary>Cách quét và xuất file trên điện thoại</summary><ol class="note" style="margin:6px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:4px">
    <li>Dùng app quét có LiDAR, ví dụ Polycam, 3D Scanner App, Scaniverse, SiteScape. Chế độ quét phòng (Room) cho ra tường và cửa chính xác nhất.</li>
    <li>Đi chậm dọc các bức tường, quét cả sàn và trần, giữ điện thoại cách tường 1–2 m.</li>
    <li>Xuất file: <b>USDZ</b> (chế độ phòng), <b>PLY</b> hoặc <b>LAS</b> (đám mây điểm), hoặc OBJ, GLB (lưới). Lưu vào ứng dụng Tệp hoặc iCloud.</li>
    <li>Bấm <b>Chọn file quét…</b> và chọn file vừa lưu. File để ở thư mục Xuong3D trên máy nhà thì lấy về bằng thẻ Máy nhà.</li></ol></details></div>`;
  return h;
}
