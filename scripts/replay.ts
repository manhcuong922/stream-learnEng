// Phân tích + phát lại dữ liệu ghi từ live thật (npm run tiktok -- @user --record <file>).
// Dùng: npm run replay -- tests/fixtures/live-1.json                 (chỉ phân tích)
//       npm run replay -- tests/fixtures/live-1.json --play [--speed 2] [--server http://127.0.0.1:3000]
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { mapChat, mapGift } from '../src/adapters/tiktok/map.js';
import { tokenize } from '../src/game/answer.js';
import type { ChatComment, GiftReceived } from '../src/game/types.js';

const file = process.argv[2];
if (!file || file.startsWith('--')) {
  console.error('Dùng: npm run replay -- <file.json> [--play] [--speed 1] [--server http://127.0.0.1:3000]');
  process.exit(1);
}
const opt = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
};
const play = process.argv.includes('--play');
const speed = Number(opt('speed', '1'));
const serverUrl = opt('server', `http://127.0.0.1:${process.env.PORT ?? 3000}`);

const raw = JSON.parse(readFileSync(file, 'utf8')) as { chat?: unknown[]; gift?: unknown[] };
const createTimeOf = (r: unknown) => Number((r as { common?: { createTime?: unknown } })?.common?.createTime) || 0;

// ---------- chạy qua adapter ----------
type Item = { at: number; comment?: ChatComment; gift?: GiftReceived };
const items: Item[] = [];
let chatDropped = 0;
let giftStreakSkipped = 0;
let giftInvalid = 0;
for (const r of raw.chat ?? []) {
  const c = mapChat(r, createTimeOf(r));
  if (c) items.push({ at: c.createTime, comment: c });
  else chatDropped++;
}
for (const r of raw.gift ?? []) {
  const g = mapGift(r, createTimeOf(r));
  if (g) items.push({ at: createTimeOf(r) || g.receivedAt, gift: g });
  else if ((r as { repeatEnd?: unknown })?.repeatEnd === 0 || (r as { repeatEnd?: unknown })?.repeatEnd === false) giftStreakSkipped++;
  else giftInvalid++;
}
// Event thiếu createTime (hiếm, dữ liệu dựng tay) xếp vào đầu và không tính vào thời lượng.
const timed = items.filter((i) => i.at > 0);
const firstAt = timed.length > 0 ? Math.min(...timed.map((i) => i.at)) : 0;
for (const i of items) if (i.at <= 0) i.at = firstAt;
items.sort((a, b) => a.at - b.at);

// ---------- thống kê ----------
const comments = items.flatMap((i) => (i.comment ? [i.comment] : []));
const gifts = items.flatMap((i) => (i.gift ? [i.gift] : []));
const span = timed.length > 1 ? (items.at(-1)!.at - firstAt) / 1000 : 0;
const perSecond = new Map<number, number>();
for (const c of comments) {
  const sec = Math.floor(c.createTime / 1000);
  perSecond.set(sec, (perSecond.get(sec) ?? 0) + 1);
}
const tokenCounts = comments.map((c) => tokenize(c.text).length);
const share = (pred: (n: number) => boolean) => (comments.length ? Math.round((tokenCounts.filter(pred).length / comments.length) * 100) : 0);
const diamonds = gifts.map((g) => g.diamondCount * g.repeatCount);
const users = new Set(comments.map((c) => c.uniqueId));

console.log(`📼 ${file}`);
console.log(`  Thời lượng: ${Math.round(span)}s · ${users.size} người comment`);
console.log(`  Chat: ${raw.chat?.length ?? 0} event → ${comments.length} comment hợp lệ, ${chatDropped} bị bỏ (thiếu user / sai dạng)`);
console.log(`  Quà: ${raw.gift?.length ?? 0} event → ${gifts.length} lượt tính, ${giftStreakSkipped} đang streak (bỏ đúng), ${giftInvalid} sai dạng`);
console.log(`  Tốc độ comment: TB ${span ? (comments.length / span).toFixed(1) : 0}/s · cao nhất ${Math.max(0, ...perSecond.values())}/s`);
console.log(`  Độ dài comment: ≤1 từ ${share((n) => n <= 1)}% · ≤2 từ ${share((n) => n <= 2)}% · >2 từ ${share((n) => n > 2)}% (comment >answerMaxTokens bị bỏ)`);
if (diamonds.length) console.log(`  Kim cương mỗi lượt quà: min ${Math.min(...diamonds)} · max ${Math.max(...diamonds)} · TB ${Math.round(diamonds.reduce((a, b) => a + b, 0) / diamonds.length)}`);
if (giftInvalid > 0 || chatDropped > comments.length * 0.05) {
  console.warn('  ⚠️  Nhiều event bị bỏ — có thể TikTok/thư viện đổi cấu trúc dữ liệu, cần xem lại src/adapters/tiktok/map.ts');
}

if (!play) process.exit(0);

// ---------- phát lại vào server đang chạy ----------
const ws = new WebSocket(`${serverUrl.replace(/^http/, 'ws')}/ws`, { origin: 'http://localhost' });
await new Promise<void>((resolve, reject) => {
  ws.once('open', () => resolve());
  ws.once('error', reject);
});
console.log(`▶ Phát lại ${items.length} event vào ${serverUrl} (tốc độ x${speed}) — Ctrl+C để dừng`);
const t0 = items[0]?.at ?? 0;
const started = Date.now();
for (const [i, item] of items.entries()) {
  const wait = (item.at - t0) / speed - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const event = item.comment
    ? { kind: 'comment', nickname: item.comment.nickname.slice(0, 40), text: item.comment.text.slice(0, 200) }
    : { kind: 'gift', nickname: item.gift!.nickname.slice(0, 40), diamondCount: Math.min(100_000, item.gift!.diamondCount), repeatCount: Math.min(1000, item.gift!.repeatCount) };
  ws.send(JSON.stringify({ type: 'simulate', event }));
  if ((i + 1) % 200 === 0) console.log(`  ${i + 1}/${items.length}`);
}
console.log('✅ Phát lại xong');
ws.close();
