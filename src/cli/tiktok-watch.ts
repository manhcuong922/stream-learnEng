// Kết nối thử 1 phiên TikTok LIVE và in comment/quà ra terminal.
// Dùng:  npm run tiktok -- @username
//        npm run tiktok -- @username --record tests/fixtures/live-1.json
// Không truyền username thì lấy TIKTOK_USERNAME trong .env. Ctrl+C để dừng.
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { levelForDiamonds, giftValue } from '../game/difficulty.js';
import { DEFAULT_GAME_CONFIG } from '../shared/config.js';
import { runTikTokSource } from '../adapters/tiktok/source.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const args = process.argv.slice(2);
const recordIdx = args.indexOf('--record');
const recordPath = recordIdx >= 0 ? args[recordIdx + 1] : undefined;
const positional = args.filter((a, i) => !a.startsWith('--') && !(recordIdx >= 0 && i === recordIdx + 1));
const username = (positional[0] ?? process.env.TIKTOK_USERNAME ?? '').trim();

if (!username || username === '@your_unique_id') {
  console.error('Thiếu username. Dùng: npm run tiktok -- @username  (hoặc đặt TIKTOK_USERNAME trong .env)');
  process.exit(1);
}

const recorded: { chat: unknown[]; gift: unknown[] } = { chat: [], gift: [] };
const controller = new AbortController();
const time = () => new Date().toLocaleTimeString('vi-VN', { hour12: false });
let comments = 0;
let gifts = 0;

process.on('SIGINT', () => {
  console.log('\nĐang dừng...');
  controller.abort();
});

await runTikTokSource(
  { username, signApiKey: process.env.SIGN_API_KEY || undefined },
  {
    onComment: (c) => {
      comments++;
      console.log(`${time()}  💬 ${c.nickname} (@${c.uniqueId}): ${c.text}`);
    },
    onGift: (g) => {
      gifts++;
      const value = giftValue(g, DEFAULT_GAME_CONFIG.giftValueMode);
      const level = levelForDiamonds(value, DEFAULT_GAME_CONFIG.giftTiers);
      console.log(`${time()}  🎁 ${g.nickname} tặng ${g.diamondCount}💎 x${g.repeatCount} = ${value}💎 → level ${level ?? '-'}`);
    },
    onStatus: (s) => {
      if (s.kind === 'connecting') console.log(`${time()}  ⏳ Đang kết nối @${username.replace(/^@/, '')} (lần ${s.attempt + 1})...`);
      if (s.kind === 'connected') console.log(`${time()}  ✅ Đã kết nối, roomId=${s.roomId}. Đang chờ comment...`);
      if (s.kind === 'offline') console.log(`${time()}  ⚠️  Mất kết nối / chưa live (${s.reason}). Thử lại sau ${s.retryInMs / 1000}s`);
    },
    ...(recordPath
      ? { onRaw: (type: 'chat' | 'gift', raw: unknown) => void recorded[type].push(raw) }
      : {}),
  },
  controller.signal,
);

console.log(`Tổng: ${comments} comment, ${gifts} quà.`);
if (recordPath) {
  await mkdir(dirname(recordPath), { recursive: true });
  await writeFile(recordPath, JSON.stringify(recorded, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), 2));
  console.log(`Đã ghi ${recorded.chat.length} chat + ${recorded.gift.length} gift vào ${recordPath}`);
}
