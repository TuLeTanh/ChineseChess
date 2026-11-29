# Phân tích ván cờ (Game Analysis)

Tài liệu mô tả kiến trúc, thuật toán chấm điểm, và giao diện của tính năng **Phân tích ván cờ** (hỗ trợ **Cờ Tướng**, chạy bằng **Pikafish UCI + WDL** hoặc tự động dự phòng bằng **Nội bộ (JS)** Web Worker).

## 1. Quy tắc công bằng (Integrity Rule & Ngoại lệ P4)

- **Đấu máy (AI) và Đấu Online**: Phân tích **chỉ** khả dụng sau khi ván cờ kết thúc (từ thẻ kết quả, màn hình xem lại ván đã lưu, hoặc liên kết chia sẻ). Trong khi đang chơi trực tiếp, nút **Phân tích**, thanh đánh giá và mũi tên phân tích bị ẩn hoàn toàn; liên kết sâu tới ván AI/Online chưa kết thúc (`result === 'unfinished'`) cũng bị chặn.
- **Hai người trên cùng máy (Local 2-player Cờ Tướng — Ngoại lệ học tập)**: Cho phép mở **Phân tích** trực tiếp ngay trong ván (phân tích từng thế cờ theo thời gian thực với độ trễ gom `250 ms`, Pikafish `1000 ms` hoặc JS độ sâu `5`, kèm nút **Phân tích cả ván**), và cho phép mở lại từ thư viện kể cả khi ván chưa kết thúc.
- **Cờ Úp (Jieqi)**: Chưa hỗ trợ phân tích ở mọi chế độ; nút **Phân tích** được ẩn và menu `⋯` hiển thị dòng ghi chú *"Cờ Úp chưa hỗ trợ phân tích"*.
- Nếu người dùng chọn **Chơi tiếp từ đây** từ màn hình xem lại, ván mới bắt đầu sạch sẽ (trừ chế độ Hai người nơi người dùng có thể chủ động mở lại **Phân tích**).

## 1b. Giao diện Phân tích v2 (Gọn không cuộn, Ngũ giác & Tính sâu hơn)

Khi bấm **Phân tích**, toàn bộ bảng bên phải (320 px trên máy tính, hoặc bảng trượt toàn màn hình trên điện thoại, 2 cột trên màn hình ngang `< 500 px`) hiển thị gọn không thanh cuộn:
- **Thanh tiêu đề cố định (`40 px`)**: `← Về ván`, `Phân tích` + tên động cơ (`Pikafish` / `Nội bộ (yếu hơn)`), và menu `⋯` (`Cài đặt phân tích…`, `Kèm phân tích khi xuất`).
- **Thanh bước nước (`40 px`)**: `⏮ ◀ Nước X / Y ▶ ⏭`.
- **Thẻ trên (Nhận định + Chất lượng + Tính sâu hơn)**:
  - **Nhận định 5 mức tiếng Việt** (`≥75%` Đỏ lợi thế lớn, `58–75%` Đỏ hơi hơn, `42–58%` Cân bằng, `25–42%` Đen hơi hơn, `<25%` Đen lợi thế lớn), điểm tiếng Việt (`Đỏ +1.8`, `Đen +2.4`, `Cân bằng`, `Chiếu bí sau 3 nước`, `Chiếu bí` — không dùng ký hiệu `M3`/`#`), thanh 2 màu `10 px` và chỉ số `Đỏ x %` / `Đen y %` (`x + y = 100`).
  - **Chất lượng nước đi**: hiển thị biểu tượng + nhãn tiếng Việt (kèm `!! Thiên tài` màu ngọc lam), nước đi theo kiểu ghi hiện tại kèm dạng còn lại trong ngoặc, mức tụt `%` và dòng `Nước tốt hơn: <nước> [Xem] [Thử nước này]` cho các nhóm sai lầm.
  - **Nút `Tính sâu hơn ›`**: mở màn hình con `js/ui/deeperView.js` với bộ chọn `1 2 3 4 5` nước (mỗi nước là 1 ply), quỹ đạo `N+1` điểm, 1 dòng nước đi rút gọn, mũi tên đánh số `1..N`, và nút `▶ Xem trên bàn cờ` phát lại `700 ms/nước` không phá hủy lịch sử ván. Thuật toán `js/analysis/deeperLook.js` kiểm tra hợp lệ qua `XiangqiRules`, mở rộng PV ngắn bằng tìm kiếm biên (`300 ms` Pikafish / độ sâu `4` JS), cache theo `(fen, n, preset, engineKind)` và tái sử dụng tiền tố đã tính.
- **Thẻ biểu đồ (Biểu đồ mảnh + Ngũ giác + Chú thích)**:
  - **Biểu đồ đánh giá mảnh** (`48 px` máy tính / `44 px` điện thoại): đường giữa `50%`, chấm `Thiên tài` (ngọc lam), `Sai lầm` (cam), `Sai lầm nặng` (đỏ), kéo mượt bằng pointer capture, phím `[` / `]` nhảy tới sai lầm trước/sau.
  - **Biểu đồ Ngũ giác (`js/ui/radarChart.js`, SVG thuần)**: 5 trục theo chiều kim đồng hồ từ đỉnh: **Thiên tài** (`brilliant`), **Tốt nhất** (`best`, `only_move`), **Tốt** (`good`), **Sai lầm** (`inaccuracy`, `mistake`), **Sai lầm nặng** (`blunder`, `missed_mate`). Đỏ nét liền + chấm tròn, Đen nét đứt + hình thoi, giới hạn trục chung làm tròn lên bội 10 (tối thiểu 20%), vùng chạm `44 px`, `aria-live` + bảng `sr-only`.
- **Cài đặt đồng bộ (`settings.analysis`)**: lưu `{ preset: 'nhanh'|'chuan'|'sau', arrows: boolean }` trong `xq_settings_v1` (cùng schema `v2`), dùng chung giữa tab **Cài đặt → Phân tích** và hộp thoại **Cài đặt phân tích**.
- **Thanh đánh giá (`EvalBar`)**: rộng `24 px` trên máy tính, hiển thị dạng gọn (`+1.8`, `Bí 3`, `Bí`).

## 2. Động cơ phân tích

### Pikafish (ưu tiên khi chạy `tools/server.py`)
- Bật `UCI_ShowWDL = true`, `Hash = 128 MB`, `MultiPV = 2`, gọi `ucinewgame` một lần ở đầu phiên.
- Endpoint `POST /api/engine/analyze` nhận `{ id, startFen, moves, movetime_ms, multipv }` (trả `202 Accepted`, hoặc `409 Conflict` nếu động cơ đang bận) và phát trực tiếp các sự kiện `pos` (`ply: 0..N`) + `done` qua SSE `GET /api/engine/stream?id=...`.
- Hủy phân tích qua `POST /api/engine/stop` (`< 500 ms`), giữ lại phần đã phân tích và gắn nhãn **Chưa đầy đủ**.
- Ba mức thời gian: **Nhanh** (`150 ms/nước`), **Chuẩn** (`600 ms/nước`), **Sâu** (`2000 ms/nước`).

### Nội bộ (JS) Web Worker (dự phòng tự động)
- Khi không có `tools/server.py` (ví dụ mở qua `node server/index.js --lan` trên điện thoại), `js/analysis/analyzer.js` tự động chạy phân tích từng thế cờ trên `js/ai/worker.js` (không khóa giao diện):
  - **Nhanh**: độ sâu 4
  - **Chuẩn**: độ sâu 5
  - **Sâu**: độ sâu 6

## 3. Chuẩn hóa điểm, tỷ lệ thắng và phân loại nước đi (`js/analysis/math.js`)

- Mọi điểm đánh giá và bộ `WDL [W, D, L]` đều được chuẩn hóa về **góc nhìn quân Đỏ** (`+` lợi cho Đỏ, `-` lợi cho Đen).
- **Tỷ lệ thắng (`winPercent`)**:
  - Nếu động cơ trả về `WDL` hợp lệ (`W + D + L > 0`): $100 \times \frac{W + 0.5 D}{W + D + L}$.
  - Nếu là chiếu bí bắt buộc (`mate`): `100%` (hoặc `0%`).
  - Ngược lại dùng hàm logistic với hằng số $K = 150$: $\frac{100}{1 + e^{-cp / 150}}$.
- **Độ chính xác từng nước (`moveAccuracy`)** theo công thức kiểu Lichess từ mức tụt tỷ lệ thắng $\Delta W$:
  $$\text{acc}(\Delta W) = \text{clamp}_{[0, 100]}\!\left(103.1668 \cdot e^{-0.04354 \cdot \Delta W} - 3.1669\right)$$
- **Phân loại nước đi (`classifierVersion: 2`)**:
  - `!!` **Thiên tài** (`brilliant`, ưu tiên trên `best`, chỉ Cờ Tướng): thỏa đồng thời (a) tụt tỷ lệ thắng $\Delta W \le 2\%$, (b) tỷ lệ thắng của người đi trước nước $\le 85\%$ và sau nước $\ge 45\%$, (c) là **thí quân thật**: nước đáp hay nhất của đối thủ ăn quân người đi, và sau tối đa 3 ply (nước đi + đáp + nước tiếp theo trong PV), chênh lệch vật chất của người đi giảm $\le -200$ điểm (theo giá trị `js/ai/eval.js`: Xe `900`, Pháo `450`, Mã `400`, Tượng `200`, Sĩ `200`, Tốt `100` hoặc `200` sau khi qua sông, không tính Tướng), (d) không thuộc nhóm sai lầm.
  - `★` **Tốt nhất** (`best`): trùng nước tốt nhất của động cơ, hoặc $\Delta W < 2\%$ (hoặc ply 1–2 khai cuộc với $\Delta W < 5\%$).
  - `!` **Nước duy nhất** (`only_move`): trùng nước tốt nhất và nước tốt thứ hai tụt $\ge 15\%$.
  - `✓` **Tốt** (`good`): $\Delta W < 5\%$.
  - `?!` **Thiếu chính xác** (`inaccuracy`): $5\% \le \Delta W < 10\%$.
  - `?` **Sai lầm** (`mistake`): $10\% \le \Delta W < 20\%$.
  - `??` **Sai lầm nghiêm trọng** (`blunder`): $\Delta W \ge 20\%$.
  - `??` **Bỏ lỡ chiếu bí** (`missed_mate`): có chiếu bí bắt buộc trước nước đi nhưng đánh mất sau nước đi.
- **Tự động nâng cấp khi tải (`upgradeAnalysisRecord`)**: khi mở bản phân tích lưu từ phiên bản cũ (`classifierVersion < 2`), hệ thống tự tính lại phân loại `brilliant` và dữ liệu biểu đồ ngũ giác từ `positions` đã lưu hoàn toàn đồng bộ (0 lệnh gọi động cơ, không cần migration IndexedDB).

## 4. Lưu trữ và Xuất

- Kết quả phân tích được lưu trong IndexedDB `xq_games_v1` (phiên bản schema `v2`, kho `analysis`, khóa xác định theo `startFen + moves`, giới hạn 100 bản phân tích, tự động dọn bản cũ nhất khi đầy, xóa sạch cùng `clearAll()`).
- Thư viện ván hiển thị huy hiệu **Độ chính xác: Đỏ X% · Đen Y%** cho các ván đã phân tích.
- Hộp thoại **Xuất** có tùy chọn **Kèm phân tích đã lưu** cho file `.xqgame.json`; không bao giờ nhúng dữ liệu phân tích vào liên kết chia sẻ hoặc file `.pgn`.
