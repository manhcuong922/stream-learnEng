# Commands
- Dev: `npm run dev` (overlay: http://localhost:3000/overlay, control: /admin)
- Build: `npm run build`
- Test toàn bộ: `npm test`
- Test 1 file: `npm test -- src/game/scoring.test.ts`
- E2E giao diện (Playwright, tự bật server cổng 3210): `npm run e2e` — ảnh chụp ở `test-results/overlay/`
- Xem cảnh overlay không cần server: `/overlay?mock=revealing` (danh sách cảnh: `src/web/scenes.ts`)
- Sửa bộ từ: sửa `src/data/words.csv` (mở bằng Excel được) → `npm run words:build` → `npm run words:tts` (sinh mp3 còn thiếu) → `npm test`. Thêm từ mới: `npm run words:candidates -- 3` liệt kê từ C1 chưa dùng
- Test tải: `npm run load -- --rate 50 --duration 600` (server riêng cổng 3320, báo cáo `test-results/load/report.json`, fail → exit 1)
- Phân tích / phát lại live đã ghi: `npm run replay -- tests/fixtures/<file>.json [--play]`; file trong `tests/fixtures/` tự thành test hồi quy adapter
- Hướng dẫn vận hành + tổng duyệt cho người chạy live: `docs/van-hanh.md`
- Chạy trước khi báo xong: `npm run typecheck && npm run build && npm test` (+ `npm run e2e` nếu sửa `src/web`/`web`)

# Conventions (khác mặc định)
- ESM only (`"type": "module"`), import nội bộ kèm đuôi `.js`
- `src/game/**` là pure logic: không I/O, không `Date.now()`, không `Math.random()` —
  nhận `now` và `rng` qua tham số để test deterministic
- Adapter `src/adapters/tiktok` dịch event lib sang `AppEvent` nội bộ ngay tại biên;
  `src/game` không được import type của `tiktok-live-connector`
- State là `readonly`, luôn trả object mới, không mutate
- Async nhận `AbortSignal`; không để `setInterval`/`setTimeout` không clear được

# Gotchas
- Gift streak: bỏ qua event khi `giftType === 1 && !repeatEnd`, nếu không cộng điểm 2 lần
- Gift áp độ khó cho **vòng sau** (enqueue), không đổi câu đang chạy
- Map gift → độ khó theo `diamondCount`, không theo tên gift (tên đổi theo region)
- Chấm đáp án theo thứ tự `receivedAt` tại server; loại comment có timestamp < lúc hiện đề
- Key người chơi là `uniqueId`; `nickname` chỉ để hiển thị (nickname đổi được)
- Không connect TikTok thật trong test — dùng fixture JSON ở `tests/fixtures/`
- Reconnect phải exponential backoff (1s → cap 60s); loop vô hạn sẽ đốt quota sign server
- `SIGN_API_KEY` đọc từ `.env` (đã gitignore), không hard-code
- Overlay 1080x1920: chừa đáy ~25% (comment feed) và phải ~15% (nút tim/share)
- Âm thanh: config riêng `data/audio-config.json`, áp dụng NGAY (khác config game áp từ câu sau); message WS `audio` có `seq: 0`, không tính vào seq game
- API ghi (upload/xoá audio) phải có header `X-Admin: 1` + Origin localhost — đừng bỏ, đó là chống CSRF
- Admin preview nhúng `/overlay?mute=1` — bỏ `mute` là bị đọc đáp án 2 lần khi mở admin cùng OBS

# Workflow
- Việc đụng nhiều file: đưa plan trước khi sửa
- Sửa nghiệp vụ: sửa `docs/plans/*.md` → viết test (RED) → code (GREEN) → chạy full test
- Không commit khi chưa được yêu cầu
- Khi compact: giữ danh sách file đã sửa và lệnh test
