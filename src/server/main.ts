// Khởi động toàn hệ thống: npm run dev
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runTikTokSource } from '../adapters/tiktok/source.js';
import type { GameSnapshot } from '../game/reducer.js';
import { DEFAULT_GAME_CONFIG, parseGameConfig, type GameConfig } from '../shared/config.js';
import { buildWordBank } from '../shared/words.js';
import { AudioService } from './audio.js';
import { Bot } from './bot.js';
import { startAppServer } from './http.js';
import { GameRunner } from './runner.js';
import { JsonFileWriter, SnapshotSchema, loadJsonFile } from './store.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const log = (message: string) => console.log(`${new Date().toLocaleTimeString('vi-VN', { hour12: false })}  ${message}`);
const DATA_DIR = process.env.DATA_DIR ?? 'data';
const CONFIG_PATH = join(DATA_DIR, 'config.json');
const STATE_PATH = join(DATA_DIR, 'state.json');
const WORDS_PATH = process.env.WORDS_PATH ?? join('src', 'data', 'words.json');
const PORT = Number(process.env.PORT ?? 3000);
const USERNAME = process.env.DISABLE_TIKTOK === '1' ? '' : (process.env.TIKTOK_USERNAME ?? '').trim();

const configWriter = new JsonFileWriter(CONFIG_PATH, (e) => log(`❌ Lỗi ghi ${CONFIG_PATH}: ${String(e)}`));
const stateWriter = new JsonFileWriter(STATE_PATH, (e) => log(`❌ Lỗi ghi ${STATE_PATH}: ${String(e)}`));

async function loadConfig(): Promise<GameConfig> {
  const result = await loadJsonFile(CONFIG_PATH, parseGameConfig);
  if (result.kind === 'ok') return result.value;
  if (result.kind === 'invalid') log(`⚠️  ${CONFIG_PATH} không hợp lệ (${result.error}) — đã chuyển sang ${result.movedTo}, dùng mặc định`);
  await configWriter.write(DEFAULT_GAME_CONFIG);
  return DEFAULT_GAME_CONFIG;
}

async function loadSnapshot(): Promise<GameSnapshot | undefined> {
  const result = await loadJsonFile(STATE_PATH, (x) => SnapshotSchema.parse(x));
  if (result.kind === 'ok') return result.value;
  if (result.kind === 'invalid') log(`⚠️  ${STATE_PATH} không hợp lệ (${result.error}) — đã chuyển sang ${result.movedTo}, bắt đầu mùa mới`);
  return undefined;
}

const config = await loadConfig();
const words = buildWordBank(JSON.parse(await readFile(WORDS_PATH, 'utf8')));
const snapshot = await loadSnapshot();
const controller = new AbortController();

const runner = new GameRunner({
  config,
  words,
  ...(snapshot ? { snapshot } : {}),
  rng: Math.random,
  now: Date.now,
  onPersist: (s) => void stateWriter.write(s),
  onConfigSaved: (c) => {
    void configWriter.write(c);
    log('💾 Đã lưu cấu hình (áp dụng từ câu sau)');
  },
  onError: (e) => log(`❌ ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`),
});

const bot = new Bot({
  target: runner,
  rng: Math.random,
  now: Date.now,
  onStatus: (s) => {
    runner.setBotStatus(s);
    log(s.enabled ? `🤖 Bot bật: ${s.commentsPerSecond} comment/s, đúng ${Math.round(s.correctRatio * 100)}%, ${s.giftsPerMinute} quà/phút` : '🤖 Bot tắt');
  },
});

const audio = await AudioService.load({
  dir: join(DATA_DIR, 'audio'),
  configPath: join(DATA_DIR, 'audio-config.json'),
  onError: (e) => log(`❌ Lỗi lưu cấu hình âm thanh: ${String(e)}`),
});

const server = await startAppServer({ runner, bot, audio, signal: controller.signal, webDir: 'web', port: PORT, log });
log(`🚀 Admin:   ${server.url}/admin`);
log(`📺 Overlay: ${server.url}/overlay   (thêm ?guides=1 để thấy vùng cấm, ?bg=transparent để nền trong suốt)`);
if (!existsSync(join('web', 'dist', 'overlay.js'))) log('⚠️  Chưa build giao diện — chạy npm run dev hoặc npm run build:web');
log(`🎵 Âm thanh: ${audio.view().files.length} file, nhạc nền: ${audio.view().config.music.source}`);
log(`📚 Bộ từ: ${[1, 2, 3, 4].map((l) => `L${l}=${words[l as 1].length}`).join(' ')}`);
if (snapshot) log(`↩️  Chạy tiếp mùa ${snapshot.season}, câu ${snapshot.roundInSeason}/${config.roundsPerSeason}`);

runner.start(controller.signal);

let sourceDone: Promise<void> = Promise.resolve();
if (USERNAME && USERNAME !== '@your_unique_id') {
  sourceDone = runTikTokSource(
    { username: USERNAME, signApiKey: process.env.SIGN_API_KEY || undefined },
    {
      onComment: (c) => runner.pushComment(c),
      onGift: (g) => runner.pushGift(g),
      onStatus: (s) => {
        runner.setSourceStatus(s);
        if (s.kind === 'connected') log(`✅ Đã kết nối TikTok ${USERNAME} (room ${s.roomId})`);
        if (s.kind === 'offline') log(`⚠️  TikTok offline (${s.reason}) — thử lại sau ${s.retryInMs / 1000}s`);
      },
    },
    controller.signal,
  );
} else {
  log('ℹ️  Chưa đặt TIKTOK_USERNAME trong .env → chỉ chạy giả lập (vào /admin để bật bot hoặc gửi comment/quà giả)');
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`Nhận ${signal}, đang tắt...`);
  const finalState = runner.persistable();
  controller.abort();
  await stateWriter.write(finalState);
  await Promise.all([configWriter.flush(), audio.flush(), sourceDone, server.close()]);
  log('Đã lưu trạng thái. Tạm biệt!');
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
