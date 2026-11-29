# Vận hành & tổng duyệt

Hướng dẫn cho người chạy live: cài đặt phần mềm phát, 3 vòng tổng duyệt trước buổi live đầu tiên, checklist ngày live và cách xử lý sự cố.

## 1. Chuẩn bị máy (làm 1 lần)

1. Cài Node.js ≥ 22.
2. Trong thư mục project: `npm install` rồi `npx playwright install chromium` (chỉ cần nếu chạy test giao diện / test tải).
3. Tạo file `.env` từ `.env.example`:
   ```
   TIKTOK_USERNAME=@tai_khoan_live_cua_ban
   SIGN_API_KEY=            # để trống được; hay bị giới hạn lượt thì lấy key miễn phí ở eulerstream.com
   PORT=3000
   ```
4. Chạy `npm run build` một lần để kiểm tra mọi thứ biên dịch được.

## 2. Chạy hằng ngày

| Lệnh | Khi nào |
|------|---------|
| `npm run dev` | Đang chỉnh sửa / thử — tự build lại giao diện khi sửa code |
| `npm run build && npm start` | Buổi live thật — chạy bản đã build, ổn định hơn |

Sau khi chạy:

- **Admin:** http://localhost:3000/admin — điều khiển, cấu hình, âm thanh, bot, log sự kiện.
- **Overlay:** http://localhost:3000/overlay — đưa vào OBS / LIVE Studio.
- **Sức khoẻ server:** http://localhost:3000/api/stats — RAM, độ trễ, số client.

Tắt bằng **Ctrl+C** trong cửa sổ terminal: server lưu BXH và tiến độ mùa rồi mới thoát. Mở lại là chạy tiếp mùa đang dở.

## 3. Cài phần mềm phát

### Cách A — OBS Studio (khuyên dùng nếu tài khoản có stream key)

1. **Settings → Video:** Base (Canvas) Resolution và Output Resolution đều **1080x1920**, FPS 30.
2. **Sources → + → Browser:**
   - URL: `http://localhost:3000/overlay`
   - Width **1080**, Height **1920**
   - Bật **Control audio via OBS** (để OBS bắt được nhạc, hiệu ứng, giọng đọc).
   - Tắt **Shutdown source when not visible** và **Refresh browser when scene becomes active**.
3. Căn chỉnh lần đầu: tạm đổi URL thành `http://localhost:3000/overlay?guides=1` để thấy viền đỏ vùng comment (đáy 25%) và nút tim/share (phải 15%). Xong thì bỏ `?guides=1`.
4. **Settings → Stream:** Service = Custom, dán Server URL + Stream Key lấy ở livecenter.tiktok.com (key có thể đổi mỗi phiên — kiểm tra lại trước khi lên live).
5. Muốn đặt overlay lên nền/camera riêng: dùng `http://localhost:3000/overlay?bg=transparent`.

### Cách B — TikTok LIVE Studio (khi chưa có stream key)

1. Mở overlay thành cửa sổ riêng bằng Chrome:
   ```
   chrome --app=http://localhost:3000/overlay --window-size=1080,1920
   ```
   Overlay tự co giãn vừa cửa sổ.
2. Trong LIVE Studio: thêm nguồn **Window Capture** chọn cửa sổ đó, chế độ dọc (portrait).
3. Thêm nguồn âm thanh của cửa sổ/ứng dụng Chrome để phát nhạc + giọng đọc.
4. Lần đầu Chrome có thể chặn tự phát âm thanh: bấm vào cửa sổ overlay một lần.

> **Lưu ý:** đừng mở trang `/admin` trên cùng máy mà dùng loa ngoài khi đang live — admin có bản xem trước nhưng đã tắt tiếng (`?mute=1`), nên không bị đọc đáp án 2 lần; còn nút ▶ nghe thử hiệu ứng trên admin thì vẫn phát ra loa.

## 4. Tổng duyệt trước buổi live đầu tiên

### Vòng 1 — Kiểm tra đọc comment với live thật đông người (15 phút)

Mục đích: chắc chắn phần đọc comment/quà vẫn đúng với dữ liệu TikTok hiện tại.

1. Tìm 1 người **đang live đông** (vài trăm người xem trở lên).
2. Ghi lại 5–10 phút:
   ```
   npm run tiktok -- @ten_nguoi_do --record tests/fixtures/live-1.json
   ```
   Thấy comment chạy trên màn hình là kết nối OK. Ctrl+C để dừng và lưu file.
3. Phân tích file vừa ghi:
   ```
   npm run replay -- tests/fixtures/live-1.json
   ```
   Kiểm tra: không có dòng ⚠️, tốc độ comment cao nhất, tỉ lệ comment ≤ 2 từ (nếu quá thấp thì cân nhắc tăng `answerMaxTokens`).
4. `npm test` — file vừa ghi tự thành test hồi quy cho adapter.
5. Xem game chạy với comment thật: mở `npm run dev` ở một terminal, terminal khác chạy
   ```
   npm run replay -- tests/fixtures/live-1.json --play
   ```
   rồi xem overlay / admin.

### Vòng 2 — Chạy thử 1 mùa trong OBS / LIVE Studio với bot (30 phút)

1. `npm run dev`, mở `/admin`, bật **Bot người xem giả** (vd 5 comment/s, đúng 20%, 3 quà/phút).
2. Đưa overlay vào OBS / LIVE Studio như mục 3, bật **xem trước dọc**.
3. Đánh dấu khi xem:
   - [ ] Chữ, ô đáp án, BXH không nằm dưới vùng comment / nút bên phải (xem trên điện thoại nếu được)
   - [ ] Đếm ngược 3-2-1, lộ chữ, người thắng hiện ngay khi bot trả lời đúng
   - [ ] Hết giờ nghe hiệu ứng rồi giọng đọc đáp án; nhạc nền nhỏ lại khi đọc
   - [ ] Quà của bot → câu sau đổi độ khó, có dòng "Đề bởi …"
   - [ ] Hết mùa hiện bục vinh danh, mùa mới BXH về 0
   - [ ] Đổi âm lượng / nhạc trên admin → overlay đổi ngay
   - [ ] Tắt server (Ctrl+C) rồi bật lại → overlay tự kết nối lại, BXH còn nguyên
4. Tắt bot trước khi live thật.

### Vòng 3 — Live thử bằng tài khoản phụ (30 phút)

1. Đặt `TIKTOK_USERNAME` = tài khoản phụ, chạy `npm run build && npm start`.
2. Lên live (chế độ riêng tư / ít người), admin phải hiện **nguồn: TikTok ✓**.
3. Dùng 1–2 tài khoản khác comment đáp án — so thời điểm gõ với lúc tên hiện trên overlay (độ trễ thực tế thường 2–5s do TikTok + độ trễ stream).
4. Tặng 1 quà nhỏ (Rose 1 xu) → log admin hiện 🎁, câu sau đổi độ khó.
5. Thử rớt mạng ngắn (tắt Wi-Fi 10s) → admin báo offline rồi tự kết nối lại.

## 5. Ngày live — checklist

**Trước khi lên live**

- [ ] `npm run words:check` (bộ từ hợp lệ, đủ file đọc)
- [ ] `npm test`
- [ ] `npm run build && npm start` — log có `✅ Đã kết nối TikTok`
- [ ] Admin: nguồn **TikTok ✓**, bot **tắt**, cấu hình game + âm thanh đúng ý
- [ ] OBS: overlay hiện đúng, có tiếng, stream key mới nhất

**Trong khi live:** để mắt tới admin (trạng thái nguồn, log sự kiện) và `/api/stats` nếu nghi máy chậm.

## 6. Sự cố thường gặp

| Hiện tượng | Nguyên nhân / cách xử lý |
|-----------|--------------------------|
| Admin báo **TikTok offline** | Mạng rớt hoặc chưa bắt đầu live. Server tự thử lại (1s → 60s), không cần làm gì. Lâu không lên: kiểm tra `TIKTOK_USERNAME`, thử `npm run tiktok`. |
| Log báo lỗi giới hạn lượt / 429 | Hết quota sign server miễn phí → lấy `SIGN_API_KEY` ở eulerstream.com, đặt vào `.env`, khởi động lại. |
| Overlay trắng / đứng | Chuột phải Browser source → **Refresh**. Trạng thái game nằm ở server nên không mất gì. |
| Overlay báo "Mất kết nối" | Server đã tắt / crash → chạy lại `npm start`; BXH và tiến độ mùa được giữ. |
| Không nghe tiếng | OBS: bật **Control audio via OBS** + kiểm tra mixer. Chrome: bấm vào cửa sổ overlay 1 lần. Admin: kiểm tra thanh âm lượng. |
| Nhạc bị TikTok tắt tiếng | Nhạc có bản quyền → đổi sang nhạc miễn phí (YouTube Audio Library) upload vào admin. |
| Comment đúng nhưng không được tính | Comment quá `answerMaxTokens` từ, gõ khi chưa hiện đề / sau khi hết giờ, hoặc người đó đã được tính ở câu này. |
| Máy chậm, độ trễ cao | Xem `/api/stats`: `eventLoopDelayMs.p99` > 50ms là quá tải — đóng bớt ứng dụng, giảm FPS OBS. |

## 7. Kết quả test tải

Xem mục cuối [plans/quiz-game.md](plans/quiz-game.md#9-kết-quả-test-tải). Tự chạy lại: `npm run load -- --rate 50 --duration 600` (báo cáo ở `test-results/load/report.json`).
