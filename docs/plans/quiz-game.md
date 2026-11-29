# Plan: Live quiz tiếng Anh tự động trên TikTok

Trạng thái: **v3 — đang triển khai.** Xong: bước 1–9 phần tự động (test tải đạt, xem mục 9). Còn: tổng duyệt với live thật — 3 vòng trong [docs/van-hanh.md](../van-hanh.md#4-tổng-duyệt-trước-buổi-live-đầu-tiên), cần người vận hành làm. · Ngày: 2026-11-29

## 1. Yêu cầu

| # | Yêu cầu | Đã chốt |
|---|---------|---------|
| R1 | Mỗi vòng hiện nghĩa tiếng Việt (vd "nóng") + ô trống = số chữ đáp án ("hot" → 3 ô) | |
| R2 | Trong thời gian vòng (mặc định 15s), chữ lộ dần từng chữ làm gợi ý | Luôn giữ ≥ `minHiddenLetters` chữ ẩn và lộ ≤ `maxRevealRatio` số chữ |
| R3 | **Thời gian thực**: comment đúng được chấm và hiện lên overlay ngay lúc nhận, không đợi hết vòng | Xem mục 3 |
| R4 | N người đúng nhanh nhất được điểm theo hạng (`pointsByRank`) | Chỉ tính theo tốc độ, **không** nhân điểm theo số chữ đã lộ |
| R5 | Hết vòng: đọc đáp án (TTS) + thông báo người nhanh nhất | |
| R6 | Quà chỉ đổi độ khó của **K câu tiếp theo**; người tặng không được thưởng điểm | K cấu hình được |
| R6b | Không có quà trong hàng đợi → **random độ khó** | Theo trọng số `randomLevelWeights` |
| R7 | Nhiều quà → xếp hàng, **lần lượt từng quà** | |
| R8 | Vòng **luôn chạy đủ thời gian**, không kết thúc sớm khi đủ N người | |
| R9 | Sau M vòng → BXH chung cuộc → reset BXH | |
| R10 | Mọi thông số chỉnh được từ trang `/admin`, lưu lại, áp dụng từ vòng kế tiếp | |
| R11 | Bộ từ B1–C2 lấy từ nguồn mở trên mạng | Xem 2.4 |
| R12 | Chống spam đoán mò: comment > `answerMaxTokens` từ bị bỏ qua | Mặc định 2 |
| R13 | Tắt/mở lại app giữa mùa → BXH chạy tiếp; reset bằng nút trên admin | |
| R14 | Nhạc nền + hiệu ứng âm thanh tự cấu hình: upload file hoặc link YouTube | Xem 2.6 |
| R15 | Trả lời sai được đoán tiếp không giới hạn; chỉ lần đúng đầu tiên được tính | |

## 2. Kiến trúc

```
TikTok LIVE ──► adapters/tiktok ──AppEvent──► server/runner ──► game (pure reducer)
                (dịch event,                  (dispatch ngay,       state' + effects
                 bỏ gift streak)               timer theo deadline)       │
                                                    │◄────────────────────┘
                                                    ├── WS /ws ──► overlay (1080x1920)
                                                    ├── WS /ws ──► admin (config + giả lập)
                                                    └── data/state.json, config.json
```

### 2.1 Game core — `src/game/` (pure, không I/O)

- `reduce(state, event, now) → { state, effects[] }`
  - event: `Comment | Gift | Timer | AdminCommand | ConfigChanged`
  - effects: `Broadcast(msg) | PlayAudio(id) | Persist | ScheduleTimer(at)`
- Vòng đời:

```
Countdown(3s) → Revealing(roundSeconds) → Result(resultSeconds) → Intermission ─┐
     ▲                                                                           │
     └──── nếu đủ roundsPerSeason: SeasonEnd(seasonEndSeconds) → reset BXH ◄─────┘
```

- Module:
  - `reveal.ts` — lịch lộ chữ đều trong `roundSeconds`, vị trí random theo `rng` truyền vào.
  - `answer.ts` — `normalize()` (lowercase, trim, bỏ dấu câu/emoji), `isCorrect()` (khớp cả comment hoặc 1 từ trong comment — config `answerMatch`); comment có > `answerMaxTokens` từ thì bỏ qua. Chấp nhận `en` và các `alt` của từ.
  - `scoring.ts` — chấm theo `receivedAt`; nhiều comment cùng 1 đợt (TikTok đẩy theo batch ~1s) thì tie-break theo `createTime` TikTok gửi kèm, rồi theo `msgId`; loại comment `< shownAt`, mỗi `uniqueId` 1 lần/vòng, top N = `pointsByRank.length`. Người đúng sau top N vẫn hiện "đúng" nhưng 0 điểm.
  - `giftQueue.ts` — gift → `{ level, roundsLeft: K, by: nickname }` đẩy vào hàng đợi FIFO; mỗi vòng mới lấy entry đầu, giảm `roundsLeft`, hết thì sang quà tiếp theo. Hàng rỗng → random level theo `randomLevelWeights` bằng `rng` truyền vào (test deterministic được). Giới hạn `giftQueueMax`.
  - `leaderboard.ts` — cộng điểm, sort (điểm desc, thời điểm đạt asc), reset mùa.
  - `picker.ts` — chọn từ theo level, không lặp trong `noRepeatWindow` vòng gần nhất.

### 2.2 Server — `src/server/`

- `runner.ts`: giữ state; event tới là `reduce` + broadcast **ngay trong cùng lượt xử lý** (không gom theo tick). Timer: 1 `setTimeout` tới deadline gần nhất (lộ chữ tiếp / hết vòng), luôn clear qua `AbortSignal`.
- HTTP: `/overlay`, `/admin`, `/audio/*`; WS `/ws`. Server chỉ bind `127.0.0.1` → admin chỉ mở được trên máy chạy.
- Persist `data/state.json` (BXH, số câu trong mùa, hàng đợi quà) sau mỗi vòng; khởi động lại thì nạp lại và chạy tiếp mùa.
- Đếm số request sign server trong ngày, admin cảnh báo khi > 80% quota (free tier 2500/ngày).
- Config: `config.json`, validate bằng zod; admin sửa → validate → ghi file → `ConfigChanged` → áp dụng từ vòng kế tiếp. Lỗi validate trả về admin, không ghi.

### 2.3 Adapter TikTok — `src/adapters/tiktok/`

- `chat` → `Comment{uniqueId, nickname, text, receivedAt}`; `gift` → `Gift{uniqueId, nickname, diamondCount, repeatCount}` (bỏ `giftType===1 && !repeatEnd`). 1 combo (vd Rose x5) = 1 lượt quà, level tính theo `diamondCount × repeatCount` — config `giftValueMode: "combo" | "single"`.
- Reconnect exponential backoff 1s → 60s.
- `FakeSource` cùng interface: replay fixture / bot sinh comment & gift → dùng cho test và tổng duyệt.
- `npm run record -- @username`: ghi event thật ra `tests/fixtures/*.json`.

### 2.4 Dữ liệu & âm thanh — `src/data/`

- **Nguồn từ** (bộ mở, dùng được thương mại):
  - B1, B2: **CEFR-J Vocabulary Profile** (Tono, TUFS) — kiểm tra lại điều khoản trên cefr-j.org khi tải.
  - C1, C2: **Octanove C1/C2 Vocabulary Profile** — CC BY-SA 4.0.
  - Cả hai có trong repo `openlanguageprofiles/olp-en-cefrj`. Không dùng Oxford 3000/5000 hay English Vocabulary Profile vì có bản quyền.
  - CC BY-SA ⇒ ghi nguồn trong README + trang admin; file từ đã thêm nghĩa Việt cũng theo CC BY-SA.
- **Level = CEFR**: 1 = B1, 2 = B2, 3 = C1, 4 = C2.
- **Lọc**: 1 từ đơn, chỉ a–z, dài 3–12 chữ, ưu tiên danh/tính/động từ có nghĩa Việt rõ ràng; bỏ tên riêng, từ viết tắt.
- **Nghĩa Việt**: nguồn gốc không có → `scripts/build-words.ts` tạo bản nháp nghĩa Việt (dịch tự động), xuất `words.csv` để bạn duyệt/sửa bằng Excel, rồi build ra `words.json`.
- `words.json`: `{ id, en, alt[], vi, level, pos }`. `alt` = đáp án khác được chấp nhận cùng độ dài.
- `scripts/validate-words.ts`: không trùng, chỉ a–z, `alt` cùng độ dài với `en`, đủ audio, mỗi level ≥ 100 từ.
- TTS sinh sẵn mp3 offline (`scripts/gen-tts.ts`) — không dùng Web Speech API vì browser source thường không có voice. Tên người thắng chỉ hiển thị chữ + jingle cố định, không đọc nickname.

### 2.5 Bộ cấu hình — `config.json`

| Key | Mặc định | Ý nghĩa |
|-----|----------|---------|
| `roundSeconds` | 15 | Thời gian 1 câu |
| `countdownSeconds` | 3 | Đếm ngược trước câu |
| `resultSeconds` | 6 | Hiện đáp án + TTS + người thắng |
| `intermissionSeconds` | 2 | Nghỉ giữa câu |
| `pointsByRank` | `[3,2,1]` | Điểm theo hạng; độ dài = số người được điểm |
| `roundsPerSeason` | 20 | Số câu trước khi reset BXH |
| `seasonEndSeconds` | 10 | Thời gian hiện BXH chung cuộc |
| `minHiddenLetters` | 1 | Số chữ luôn giữ ẩn |
| `maxRevealRatio` | 0.6 | Lộ tối đa bao nhiêu % số chữ (từ 10 chữ lộ tối đa 6); lấy điều kiện chặt hơn giữa 2 cái |
| `answerMatch` | `"token"` | `"exact"` cả comment / `"token"` 1 từ trong comment |
| `answerMaxTokens` | 2 | Comment nhiều hơn số từ này bị bỏ qua (chống đoán mò) |
| `giftTiers` | 1→B1, 5→B2, 30→C1, 100→C2 | `minDiamonds` → level |
| `giftRoundsPerGift` | 3 | Mỗi quà áp độ khó cho bao nhiêu câu |
| `giftValueMode` | `"combo"` | Tính diamond theo cả combo hay 1 quà |
| `giftQueueMax` | 30 | Giới hạn hàng đợi quà |
| `randomLevelWeights` | `[4,3,2,1]` | Trọng số random level 1–4 khi không có quà (`[1,1,1,1]` = đều nhau) |
| `noRepeatWindow` | 50 | Không lặp từ trong X câu gần nhất |
| `leaderboardSize` | 10 | Số dòng BXH hiển thị |
| `audio.*` | xem 2.6 | Nhạc nền, hiệu ứng, âm lượng |

### 2.6 Âm thanh & nhạc — chỉnh trong `/admin`

- **Nhạc nền** — `audio.music.source`:
  - `"files"` (**khuyên dùng**): upload nhiều mp3/ogg/wav lên admin → playlist phát lặp, chọn tuần tự/ngẫu nhiên. Nhạc miễn phí bản quyền lấy hợp pháp từ YouTube Audio Library (Studio → Thư viện âm thanh → tải về) rồi upload lên.
  - `"youtube"`: dán link video/playlist YouTube → overlay nhúng YouTube IFrame Player để phát. Lưu ý: (1) điều khoản YouTube yêu cầu player hiển thị (tối thiểu 200x200), không được ẩn để chỉ lấy tiếng → phải chừa 1 ô góc màn hình; (2) cần mạng ổn định, có quảng cáo xen ngang; (3) nhạc có bản quyền dễ bị TikTok tắt tiếng / gỡ live. Không tải nhạc từ YouTube về (vi phạm điều khoản).
  - `"off"`.
- **Hiệu ứng** — mỗi slot upload 1 file riêng, có nút nghe thử và nút về mặc định:

| Slot | Phát khi |
|------|----------|
| `countdown` | Đếm ngược 3-2-1 |
| `letterReveal` | Lộ 1 chữ |
| `correct` | Có người đúng (gộp nếu nhiều người cùng lúc) |
| `roundEnd` | Hết giờ, trước khi đọc đáp án |
| `gift` | Có quà xếp hàng |
| `seasonEnd` | BXH chung cuộc |

- **Âm lượng**: `master`, `music`, `sfx`, `voice` (TTS đáp án) — slider 0–100. `duckMusic`: tự hạ nhạc nền còn X% khi đọc đáp án.
- Upload: chỉ mp3/ogg/wav, tối đa 20MB/file, kiểm tra cả đuôi file và nội dung đầu file; lưu ở `data/audio/` (gitignore), cấu hình ở `data/audio-config.json`. Hiệu ứng mặc định tổng hợp bằng Web Audio (tự tạo, không dùng file ngoài). Upload/xoá bắt buộc header `X-Admin` + Origin localhost (chống CSRF).
- Đổi nhạc/hiệu ứng áp dụng **ngay** (không đợi vòng sau) qua message WS `audioConfig`.

## 3. Thời gian thực

- **Luồng**: comment tới adapter → `reduce` → broadcast WS → overlay render. Mục tiêu **< 100ms** trên máy chạy (đo bằng log `receivedAt → sentAt`, có test assert).
- Độ trễ không kiểm soát được: TikTok đẩy comment chậm 1–3s, và stream tới người xem trễ thêm 2–5s. Người xem thấy phản hồi sau độ trễ này — ghi rõ "nhanh nhất tính tại máy chủ".
- **Message WS**:
  - `snapshot` — full state, gửi khi client kết nối và khi đổi phase (overlay reload là có lại ngay).
  - `event` — nhỏ, để animate: `correct{rank, nickname, elapsedMs, points}`, `letter{index, char}`, `giftQueued{nickname, level, rounds}`, `config{...}`.
  - Mỗi message có `seq` tăng dần; overlay thấy hụt seq thì xin `snapshot`.
- **Overlay phản hồi ngay**: thẻ người đúng bay vào kèm hạng và thời gian ("@lan 🥇 2.3s"), BXH cập nhật tức thì, toast khi có quà ("@minh tặng quà → 3 câu khó"), hiển thị hàng đợi độ khó sắp tới.
- Comment dồn dập: xử lý tuần tự trong 1 event loop (Node đơn luồng) nên thứ tự `receivedAt` được giữ; overlay gộp animation nếu > 5 event/giây.

## 4. Giao diện tách biệt

**Tách về logic, không tách về triển khai.**

- Overlay chỉ hiển thị state server gửi; không tự đếm giờ quyết định, không chấm điểm. Đồng hồ trên màn hình tính từ `deadlineAt` của server.
- Cùng 1 process Node serve overlay tĩnh → khi live chỉ chạy 1 thứ.
- Hợp đồng chung: `src/shared/protocol.ts` (`OverlayState`, `ServerMessage`, `AdminCommand`, `Config`).
- Overlay: Vite + TS (hoặc Preact), 1080x1920, chừa đáy 25% và phải 15%.

## 5. Phần mềm phát: đề xuất

| | OBS Studio + stream key | TikTok LIVE Studio |
|---|---|---|
| Overlay web | Browser source có sẵn, nhận cả âm thanh | Chưa xác nhận có browser source → dùng Window capture cửa sổ Chrome |
| Chạy dài, ổn định | Rất ổn định, tự reconnect | Ổn, nhưng ít tuỳ chỉnh |
| Điều kiện | Tài khoản phải được cấp stream key (livecenter.tiktok.com), key có thể đổi mỗi phiên | Không cần key |

**Đề xuất**: dùng **OBS + Browser source** nếu tài khoản có stream key — ổn định và gọn nhất cho chạy tự động. Nếu chưa có key: **TikTok LIVE Studio + Window capture** cửa sổ Chrome chế độ app (`chrome --app=http://localhost:3000/overlay --window-size=1080,1920`) và bắt âm thanh cửa sổ đó. Overlay là trang web thuần nên chạy được cả hai, đổi về sau không phải sửa code.

## 6. Chiến lược test

| Tầng | Công cụ | Nội dung | Khi chạy |
|------|---------|----------|----------|
| Unit game | vitest | lộ chữ (không vượt `len - minHidden`), normalize, comment trước `shownAt` bị loại, trùng user, top N + `pointsByRank`, người thứ N+1 đúng 0 điểm, vòng không kết thúc sớm, gift → K câu tiếp, nhiều quà lần lượt FIFO, không quà → random level đúng phân phối trọng số (rng cố định), trọng số 0 thì level đó không bao giờ ra, `giftQueueMax`, gift streak không tính 2 lần, reset sau M câu, config mới chỉ áp từ vòng sau, comment > `answerMaxTokens` từ bị bỏ, đáp án `alt` được chấp nhận, tie-break cùng batch theo `createTime`, sai rồi đúng vẫn được tính, nạp lại state giữa mùa | mỗi commit |
| Data | vitest | `validate-words` chạy trên `words.json` thật; build CSV → JSON giữ nguyên dữ liệu | mỗi commit |
| Audio upload | vitest | chặn file sai định dạng (đổi đuôi .exe → .mp3), file > 20MB, tên file có `../` | mỗi commit |
| Property | fast-check | mọi chuỗi comment ngẫu nhiên: tổng điểm/vòng ≤ sum(pointsByRank), không ai 2 lần/vòng, hạng theo đúng thứ tự `receivedAt` | mỗi commit |
| Config | vitest | zod chặn giá trị sai (`roundSeconds ≤ 0`, `pointsByRank` rỗng, tiers không tăng dần) | mỗi commit |
| Adapter | vitest + fixture | fixture thật → `AppEvent` đúng; backoff 1→2→4…→60s (fake timers) | mỗi commit |
| Integration | vitest + fake timers + WS client | FakeSource chạy trọn 1 mùa; assert chuỗi message, `seq` liên tục, latency comment→WS < 100ms | mỗi commit |
| UI visual | Playwright | `/overlay?mock=<scene>` → screenshot 1080x1920: countdown, đang lộ chữ, 1/3 người đúng xuất hiện, result, BXH, toast quà, nickname dài/emoji | khi sửa overlay |
| UI audio | Playwright | đổi nhạc/âm lượng trên admin → overlay nhận `audioConfig` và đổi `src`/`volume` của thẻ audio; duck nhạc khi TTS phát | khi sửa audio |
| UI layout | Playwright | phần tử chính nằm ngoài đáy 25% / phải 15% | khi sửa overlay |
| UI realtime | Playwright + server + FakeSource | gửi comment đúng → thẻ người thắng hiện trên DOM < 300ms; tắt server → "reconnecting" → tự hồi phục bằng snapshot | trước live |
| Tải | script | bot 50 comment/s × 10 phút: không rò timer/RAM, latency p99 < 100ms | trước live |
| Tổng duyệt | thủ công | (1) `record` 1 live đông người để kiểm adapter; (2) `/admin` bật bot chạy 1 mùa trong OBS/LIVE Studio, nghe audio; (3) live thử ở acc phụ | trước live đầu |

## 7. Các bước triển khai

1. **Setup**: package.json (ESM), TS strict, vitest, fast-check, zod, ws, Vite, Playwright.
2. **Protocol + Config schema** (`src/shared`).
3. **Game core (TDD)**: `answer` → `reveal` → `scoring` → `giftQueue` → `leaderboard` → `picker` → `reduce`.
4. **Server runner** realtime + WS + persist + config hot-reload.
5. **FakeSource + Admin page** (form config, nút giả lập) → chạy toàn hệ thống không cần TikTok.
6. **Overlay UI** + Playwright.
7. **Data**: tải CEFR-J + Octanove → lọc → nháp nghĩa Việt → `words.csv` cho bạn duyệt → `words.json` + validate + gen TTS.
7b. **Âm thanh**: upload/playlist, slot hiệu ứng, slider âm lượng, ducking, chế độ YouTube.
8. **Adapter TikTok thật** + record fixture + reconnect.
9. **Tải + tổng duyệt**.

## 8. Rủi ro

- Live tự động/lặp nội dung có thể bị TikTok giảm phân phối → theo dõi tài khoản những phiên đầu.
- `tiktok-live-connector` không chính thức, có thể hỏng khi TikTok đổi giao thức; adapter cô lập ở biên, FakeSource vẫn chạy được; theo dõi quota sign server.
- Độ trễ comment không đều giữa người xem (mục 3).

## 9. Kết quả test tải

Chạy ngày 2026-11-29 trên máy dev (Windows 11, Node 24) bằng `npm run load`: server riêng, 3 client WebSocket + 1 overlay thật trong Chromium, vòng chơi rút ngắn (8s/câu, 5 câu/mùa) để chạy qua nhiều vòng và nhiều lần reset mùa. Comment gửi qua đúng đường `runner.pushComment` mà adapter TikTok dùng.

| Chỉ số | Ngưỡng | 50 comment/s × 10 phút | 200 comment/s × 60s |
|--------|--------|------------------------|---------------------|
| Comment server nhận | đủ | 30.049 / 30.049 | 12.022 / 12.022 |
| Độ trễ comment đúng → client (p50 / p99 / max) | p99 < 100ms | 0,5 / 1,2 / 2,4 ms | 0,6 / 1,4 / 3,9 ms |
| Event loop p99 (cao nhất) | < 50ms | 20,6 ms | 16,9 ms |
| RAM server tăng sau warm-up | < 20MB | +0,2 MB (heap ~25MB) | +0,3 MB |
| RAM overlay (Chromium) tăng | < 20MB | −0,1 MB (~1,7MB) | +0,1 MB |
| Timer/socket đang mở | không tăng dần | 8–9 | 9–10 |
| Client rớt kết nối | 0 | 0 (mỗi client nhận 12.290 message) | 0 |

Ghi chú:

- Event loop p99 ~16ms là độ phân giải đồng hồ mặc định của Windows (~15,6ms), có cả khi không tải — không phải do xử lý chậm.
- 19/5.951 comment đúng (0,3%) không được tính vì gửi sát giây cuối, tới server sau khi hết giờ — đúng luật (`receivedAt >= endsAt` bị loại).
- Độ trễ đo trên máy chạy (localhost). Người xem thấy chậm hơn thêm 2–5s do TikTok đẩy comment theo đợt và độ trễ stream — ngoài tầm kiểm soát của hệ thống (mục 3).
- Lưu lượng comment thật chưa đo: vòng 1 tổng duyệt (`npm run replay` trên file ghi từ live đông) sẽ cho tốc độ cao nhất thực tế để so với mức 200 comment/s đã test.

