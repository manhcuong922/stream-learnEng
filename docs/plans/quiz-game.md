# Plan: Live quiz tiếng Anh tự động trên TikTok

Trạng thái: **DRAFT v2 — đã chốt các câu hỏi mở, chờ duyệt** · Ngày: 2026-11-29

## 1. Yêu cầu

| # | Yêu cầu | Đã chốt |
|---|---------|---------|
| R1 | Mỗi vòng hiện nghĩa tiếng Việt (vd "nóng") + ô trống = số chữ đáp án ("hot" → 3 ô) | |
| R2 | Trong thời gian vòng (mặc định 15s), chữ lộ dần từng chữ làm gợi ý | Luôn giữ ≥ `minHiddenLetters` chữ ẩn |
| R3 | **Thời gian thực**: comment đúng được chấm và hiện lên overlay ngay lúc nhận, không đợi hết vòng | Xem mục 3 |
| R4 | N người đúng nhanh nhất được điểm theo hạng (`pointsByRank`) | Chỉ tính theo tốc độ, **không** nhân điểm theo số chữ đã lộ |
| R5 | Hết vòng: đọc đáp án (TTS) + thông báo người nhanh nhất | |
| R6 | Quà chỉ đổi độ khó của **K câu tiếp theo**; người tặng không được thưởng điểm | K cấu hình được |
| R6b | Không có quà trong hàng đợi → **random độ khó** | Theo trọng số `randomLevelWeights` |
| R7 | Nhiều quà → xếp hàng, **lần lượt từng quà** | |
| R8 | Vòng **luôn chạy đủ thời gian**, không kết thúc sớm khi đủ N người | |
| R9 | Sau M vòng → BXH chung cuộc → reset BXH | |
| R10 | Mọi thông số chỉnh được từ trang `/admin`, lưu lại, áp dụng từ vòng kế tiếp | |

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
  - `answer.ts` — `normalize()` (lowercase, trim, bỏ dấu câu/emoji), `isCorrect()` (khớp cả comment hoặc 1 từ trong comment — config `answerMatch`).
  - `scoring.ts` — chấm theo `receivedAt`, loại comment `< shownAt`, mỗi `uniqueId` 1 lần/vòng, top N = `pointsByRank.length`. Người đúng sau top N vẫn hiện "đúng" nhưng 0 điểm.
  - `giftQueue.ts` — gift → `{ level, roundsLeft: K, by: nickname }` đẩy vào hàng đợi FIFO; mỗi vòng mới lấy entry đầu, giảm `roundsLeft`, hết thì sang quà tiếp theo. Hàng rỗng → random level theo `randomLevelWeights` bằng `rng` truyền vào (test deterministic được). Giới hạn `giftQueueMax`.
  - `leaderboard.ts` — cộng điểm, sort (điểm desc, thời điểm đạt asc), reset mùa.
  - `picker.ts` — chọn từ theo level, không lặp trong `noRepeatWindow` vòng gần nhất.

### 2.2 Server — `src/server/`

- `runner.ts`: giữ state; event tới là `reduce` + broadcast **ngay trong cùng lượt xử lý** (không gom theo tick). Timer: 1 `setTimeout` tới deadline gần nhất (lộ chữ tiếp / hết vòng), luôn clear qua `AbortSignal`.
- HTTP: `/overlay`, `/admin`, `/audio/*`; WS `/ws`.
- Config: `config.json`, validate bằng zod; admin sửa → validate → ghi file → `ConfigChanged` → áp dụng từ vòng kế tiếp. Lỗi validate trả về admin, không ghi.

### 2.3 Adapter TikTok — `src/adapters/tiktok/`

- `chat` → `Comment{uniqueId, nickname, text, receivedAt}`; `gift` → `Gift{uniqueId, nickname, diamondCount, repeatCount}` (bỏ `giftType===1 && !repeatEnd`). 1 combo (vd Rose x5) = 1 lượt quà, level tính theo `diamondCount × repeatCount` — config `giftValueMode: "combo" | "single"`.
- Reconnect exponential backoff 1s → 60s.
- `FakeSource` cùng interface: replay fixture / bot sinh comment & gift → dùng cho test và tổng duyệt.
- `npm run record -- @username`: ghi event thật ra `tests/fixtures/*.json`.

### 2.4 Dữ liệu & âm thanh — `src/data/`

- `words.json`: `{ id, en, vi, level }`. Level 1: 3–4 chữ, 2: 5–6, 3: 7–9, 4: 10+.
- `scripts/validate-words.ts`: không trùng, chỉ a–z, đủ audio.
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
| `answerMatch` | `"token"` | `"exact"` cả comment / `"token"` 1 từ trong comment |
| `giftTiers` | 1→L1, 5→L2, 30→L3, 100→L4 | `minDiamonds` → level |
| `giftRoundsPerGift` | 3 | Mỗi quà áp độ khó cho bao nhiêu câu |
| `giftValueMode` | `"combo"` | Tính diamond theo cả combo hay 1 quà |
| `giftQueueMax` | 30 | Giới hạn hàng đợi quà |
| `randomLevelWeights` | `[4,3,2,1]` | Trọng số random level 1–4 khi không có quà (`[1,1,1,1]` = đều nhau) |
| `noRepeatWindow` | 50 | Không lặp từ trong X câu gần nhất |
| `leaderboardSize` | 10 | Số dòng BXH hiển thị |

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
| Unit game | vitest | lộ chữ (không vượt `len - minHidden`), normalize, comment trước `shownAt` bị loại, trùng user, top N + `pointsByRank`, người thứ N+1 đúng 0 điểm, vòng không kết thúc sớm, gift → K câu tiếp, nhiều quà lần lượt FIFO, không quà → random level đúng phân phối trọng số (rng cố định), trọng số 0 thì level đó không bao giờ ra, `giftQueueMax`, gift streak không tính 2 lần, reset sau M câu, config mới chỉ áp từ vòng sau | mỗi commit |
| Property | fast-check | mọi chuỗi comment ngẫu nhiên: tổng điểm/vòng ≤ sum(pointsByRank), không ai 2 lần/vòng, hạng theo đúng thứ tự `receivedAt` | mỗi commit |
| Config | vitest | zod chặn giá trị sai (`roundSeconds ≤ 0`, `pointsByRank` rỗng, tiers không tăng dần) | mỗi commit |
| Adapter | vitest + fixture | fixture thật → `AppEvent` đúng; backoff 1→2→4…→60s (fake timers) | mỗi commit |
| Integration | vitest + fake timers + WS client | FakeSource chạy trọn 1 mùa; assert chuỗi message, `seq` liên tục, latency comment→WS < 100ms | mỗi commit |
| UI visual | Playwright | `/overlay?mock=<scene>` → screenshot 1080x1920: countdown, đang lộ chữ, 1/3 người đúng xuất hiện, result, BXH, toast quà, nickname dài/emoji | khi sửa overlay |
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
7. **Data**: words.json (~300 từ / 4 level) + validate + gen TTS.
8. **Adapter TikTok thật** + record fixture + reconnect.
9. **Tải + tổng duyệt**.

## 8. Rủi ro

- Live tự động/lặp nội dung có thể bị TikTok giảm phân phối → theo dõi tài khoản những phiên đầu.
- `tiktok-live-connector` không chính thức, có thể hỏng khi TikTok đổi giao thức; adapter cô lập ở biên, FakeSource vẫn chạy được; theo dõi quota sign server.
- Độ trễ comment không đều giữa người xem (mục 3).
