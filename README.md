# Tung-Le
All man do

## Xưởng Bản Vẽ 3D

Trình chỉnh sửa bản vẽ kiến trúc 3D chạy trên web, đăng dưới dạng artifact của Claude:
**https://claude.ai/artifact/EFg4kGhH7ZqrW3pZYcZXw7**

Mở trên điện thoại, máy cơ quan hay máy nhà đều cùng một dự án. Cài artifact làm ứng dụng trên máy tính ở nhà thì từ xa có thể ra lệnh cho máy nhà: lưu file, mở bằng Blender/AutoCAD/SketchUp, render, chụp màn hình, lấy file về.

### Làm được gì

| Nhóm | Tính năng |
|---|---|
| Dựng hình | Hộp, tường, sàn, cột, trụ, cầu, nón, mái hai dốc, mái một dốc, cửa sổ, cửa đi, cầu thang, cây, nhãn chữ |
| Vẽ | Vẽ tường liên tục bằng cách bấm điểm (gõ số rồi Enter để đúng chiều dài), vẽ sàn theo 2 góc, đo và ghi kích thước; bám đỉnh khối, bám lưới, khoá góc 0/90° |
| Chỉnh sửa | Dời, xoay, co giãn bằng tay nắm; nhập số chính xác (X Đông, Y Nam, Z cao, mét); nhóm/tách nhóm, vào nhóm để sửa bên trong; nhân bản, nhân theo dãy; ẩn, khoá; hoàn tác 60 bước |
| Xem | Phối cảnh, mặt bằng, 4 mặt đứng, hình chiếu song song; mặt cắt ngang theo từng tầng; hướng nắng; tên phòng |
| Vật liệu | Thư viện vật liệu theo dự án: màu, độ trong; đổi một chỗ áp cho mọi khối dùng chung |
| Nhập | .glb .gltf .obj (+ .mtl) .stl .fbx .dae, tự đổi mm/cm sang mét |
| Xuất | GLB (Blender), OBJ + MTL (SketchUp, 3ds Max), DXF 3D mỗi vật liệu một lớp (AutoCAD), STL (in 3D), PNG, file dự án .json |
| Mẫu | **Nhà vườn Nha Trang** (646 khối) và **Nhà 5 tầng Nha Trang** (1.839 khối), chuyển từ hai artifact 3D có sẵn, xếp theo tầng và loại cấu kiện |
| Đám mây | Tự lưu, đồng bộ trực tiếp giữa các thiết bị, ảnh thu nhỏ, danh sách dự án, dọn tệp thừa |
| Trợ lý AI | Nói bằng tiếng Việt để Claude thêm, sửa, xoá khối trên bản vẽ; mỗi lần là một bước hoàn tác; đọc được ý kiến khách hàng để sửa theo |
| Ý kiến khách hàng | Ghim ý kiến của chủ nhà, khách hàng lên đúng chỗ trên mô hình kèm góc nhìn; theo dõi chưa xử lý, đã xong, ghi cách xử lý; Claude tóm tắt thành danh sách việc; khách chỉ có quyền xem gửi ý kiến qua bình luận claude.ai |
| Google Drive (MCP) | Lưu GLB lên Drive, mở file 3D từ Drive qua kết nối Google Drive của bạn trên Claude |
| Máy nhà | Trạm chạy trên máy tính ở nhà, nhận lệnh từ thiết bị khác |

### Điều khiển máy tính ở nhà hoạt động thế nào

```mermaid
flowchart LR
  subgraph Xa["Điện thoại / máy cơ quan"]
    A[Xưởng Bản Vẽ 3D<br/>trên claude.ai]
  end
  subgraph Claude["Dịch vụ artifact của Claude"]
    DB[(Cơ sở dữ liệu<br/>projects · jobs · station)]
    KHO[(Kho tệp<br/>bản vẽ, ảnh render)]
    PHONG((Phòng trực tuyến<br/>máy nhà online?))
  end
  subgraph Nha["Máy tính ở nhà"]
    B[Ứng dụng Xưởng Bản Vẽ 3D<br/>cài từ Claude desktop]
    FS[[Thư mục ~/Xuong3D]]
    BL[Blender · AutoCAD · SketchUp]
  end
  A -- lưu dự án --> KHO
  A -- tạo việc --> DB
  DB -- việc mới --> B
  B -- đọc bản vẽ --> KHO
  B -- ghi file, chạy lệnh --> FS
  B -- mở, render --> BL
  B -- kết quả, ảnh --> KHO
  B -. có mặt .-> PHONG
  PHONG -. trực tuyến .-> A
```

- Không mở cổng mạng, không cần VPN hay tunnel: hai bên chỉ nói chuyện qua dịch vụ artifact của Claude.
- Chỉ chủ artifact tạo được việc (quy tắc `jobs: write owner`); người khác kể cả người có quyền sửa cũng không đọc được `jobs` và `station`.
- Trạm chỉ chạy các loại việc có sẵn (lưu, mở, render, chuyển định dạng, chụp màn hình, liệt kê, lấy file) và các **lệnh do chính bạn đặt tại máy nhà**. Thiết bị khác chỉ thấy tên lệnh, không gửi được lệnh tuỳ ý.
- Việc chờ quá 6 giờ (máy nhà tắt) sẽ bị bỏ, để máy không tự mở phần mềm bất ngờ khi bật lại.

### Bật trạm trên máy nhà

1. Trên máy tính ở nhà, mở **ứng dụng Claude** (bản máy tính) và mở artifact.
2. Thẻ **Máy nhà** → **Cài làm ứng dụng** (hoặc menu ⋯ của artifact → *Install as app*).
3. Mở ứng dụng **Xưởng Bản Vẽ 3D** vừa cài → thẻ **Máy nhà** → **Bật trạm** → **Cho phép**.
4. Để ứng dụng mở (thu nhỏ cũng được). Có [Blender](https://www.blender.org/download/) thì dùng thêm được render và file .blend; trạm tự tìm Blender ở chỗ cài mặc định.

Sau mỗi lần artifact được cập nhật, ứng dụng hỏi lại quyền truy cập máy một lần (quy định của Claude desktop): cần bấm **Cho phép** tại máy nhà.

### Dùng thêm MCP và phần mềm khác

- **Google Drive** (đã gắn sẵn trong artifact): nếu máy nhà cài *Google Drive cho máy tính*, file lưu lên Drive sẽ tự về máy nhà.
- **Claude điều khiển trực tiếp máy nhà**: trong ứng dụng Claude trên máy nhà, bật *Cài đặt → Claude Code → Remote Control* và chia sẻ thư mục `Xuong3D`. Khi đó một phiên Claude Code trên web có thể chạy lệnh, mở phần mềm, sửa file ngay trên máy nhà.
- **Blender MCP** (tuỳ chọn): thêm một máy chủ MCP cho Blender vào Claude desktop ở máy nhà để Claude sửa cảnh Blender trực tiếp; mở file `.blend` do trạm tạo ra là có sẵn camera và nắng theo góc nhìn trên web.

### Mã nguồn

```
src/page.html          giao diện, kiểu dáng, biểu tượng
src/01-core.js         renderer, camera, lưới, ánh sáng
src/02-model.js        vật liệu, nút, lưu/khôi phục, hoàn tác, chọn, cây đối tượng, thuộc tính
src/03-tools.js        vẽ tường/sàn, đo, thêm khối, mặt cắt, phím tắt, nhập/xuất GLB OBJ DXF STL
src/04-cloud.js        năng lực artifact, dự án trên đám mây, mẫu, Google Drive
src/05-home.js         máy nhà: gửi lệnh, trạm desktop, kịch bản Blender
src/06-ai.js           trợ lý AI với công cụ sửa bản vẽ
src/07-feedback.js     ý kiến khách hàng: ghim trên mô hình, trạng thái xử lý
src/08-boot.js         khởi động
tools/build.py         ghép thành app/index.html
tools/extract_templates.py  chuyển dữ liệu khối của artifact nhà 3D thành mẫu
app/index.html         bản đã ghép, đăng làm artifact
app/templates/*.json   hai mẫu nhà Nha Trang
```

Dựng lại sau khi sửa `src/`:

```bash
python3 tools/build.py
```

Định dạng dự án (`.json`): `{format: "xuong3d", version: 1, name, materials: {id: {n, c, r, o, mt, e}}, env, nodes: [...]}`; mỗi nút `{id, k, n, m, p, r, s, c, t, v, a, h, l}` với `k` là `box | cyl | sphere | cone | roof | wedge | group | label | dim | model`, toạ độ three.js (Y lên), kích thước khối nằm trong `s`.

### Giới hạn hiện tại

- Chưa khoét lỗ cửa trên tường (chưa có phép trừ khối); cửa sổ, cửa đi là khối đặt sát tường.
- Mô hình nhập là một khối liền, dời/xoay/co giãn được nhưng không sửa từng mặt.
- DXF là mô hình 3D (3DFACE); chưa xuất mặt bằng 2D dạng nét.
- Trạm máy nhà chỉ chạy khi cửa sổ ứng dụng đang mở.
