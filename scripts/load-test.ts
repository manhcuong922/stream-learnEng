// Test tải: bơm comment/quà vào server thật, đo độ trễ và theo dõi rò rỉ bộ nhớ / timer.
// Dùng: npm run load -- --rate 50 --duration 600 [--correct 0.3] [--clients 3] [--gifts 6] [--no-overlay]
// Kết quả: test-results/load/report.json + bảng tóm tắt; không đạt ngưỡng → exit 1.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type CDPSession } from '@playwright/test';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../src/shared/protocol.js';

// ---------- tham số ----------
function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
}
const RATE = arg('rate', 50); // comment / giây
const DURATION = arg('duration', 600); // giây
const CORRECT = arg('correct', 0.3); // tỉ lệ comment đúng khi đang hỏi
const CLIENTS = arg('clients', 3); // số client WS nghe (overlay, admin, ...)
const GIFTS_PER_MIN = arg('gifts', 6);
const WITH_OVERLAY = !process.argv.includes('--no-overlay');
const PORT = arg('port', 3320);
const SAMPLE_EVERY = 15; // giây
const WARMUP = Math.min(60, Math.floor(DURATION / 4)); // giây — bỏ qua khi so RAM

const LIMITS = { latencyP99Ms: 100, eventLoopP99Ms: 50, serverHeapGrowthMB: 20, overlayHeapGrowthMB: 20, activeResourcesGrowth: 5 };

const BASE = `http://127.0.0.1:${PORT}`;
const OUT_DIR = join('test-results', 'load');
const DATA_DIR = join(OUT_DIR, 'data');
const words = (JSON.parse(readFileSync('src/data/words.json', 'utf8')) as { words: { en: string; vi: string }[] }).words;
const answerOf = new Map(words.map((w) => [w.vi, w.en]));
const WRONG = ['cold', 'water', 'happy', 'school', 'hello', 'ok', '???', 'khó quá', '🔥🔥', 'a b c d'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (sorted: number[], p: number) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!);
const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

// ---------- server riêng, dữ liệu sạch, vòng chơi ngắn để chạy nhiều vòng + nhiều mùa ----------
rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(
  join(DATA_DIR, 'config.json'),
  JSON.stringify({ countdownSeconds: 1, roundSeconds: 8, resultSeconds: 2, intermissionSeconds: 1, roundsPerSeason: 5, seasonEndSeconds: 3 }),
);
const server = spawn(process.execPath, ['--expose-gc', '--import', 'tsx', 'src/server/main.ts'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR, DISABLE_TIKTOK: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let serverLog = '';
server.stdout.on('data', (d: Buffer) => (serverLog += d.toString()));

async function waitHealthy(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      /* chưa lên */
    }
    await sleep(200);
  }
  throw new Error('Server không khởi động được');
}

interface Stats {
  memory: { heapUsed: number; rss: number };
  eventLoopDelayMs: { p50: number; p99: number; max: number };
  activeResources: number;
  wsClients: number;
  game: { comments: number; correct: number; broadcasts: number };
}
const getStats = async () => (await (await fetch(`${BASE}/api/stats?gc=1`)).json()) as Stats;

function openClient(): Promise<{ ws: WebSocket; received: () => number; bytes: () => number; closed: () => boolean }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`, { origin: 'http://localhost' });
    let received = 0;
    let bytes = 0;
    let closed = false;
    ws.on('message', (d: Buffer) => {
      received++;
      bytes += d.length;
    });
    ws.on('close', () => (closed = true));
    ws.once('open', () => resolve({ ws, received: () => received, bytes: () => bytes, closed: () => closed }));
    ws.once('error', reject);
  });
}

async function main(): Promise<number> {
  await waitHealthy();
  console.log(`🚀 Test tải: ${RATE} comment/s × ${DURATION}s, đúng ${CORRECT * 100}% khi đang hỏi, ${GIFTS_PER_MIN} quà/phút, ${CLIENTS} client${WITH_OVERLAY ? ' + overlay Chromium' : ''}`);

  // Client 0 vừa nghe vừa gửi; theo dõi phase + đáp án hiện tại qua snapshot.
  const listeners = await Promise.all(Array.from({ length: CLIENTS }, () => openClient()));
  const driver = listeners[0]!.ws;
  let phase = 'idle';
  let answer: string | undefined;
  const sentAt = new Map<string, number>();
  const latencies: number[] = [];
  driver.on('message', (d: Buffer) => {
    const m = JSON.parse(d.toString()) as ServerMessage;
    if (m.type === 'snapshot') {
      phase = m.state.phase;
      answer = m.state.round?.prompt ? answerOf.get(m.state.round.prompt) : undefined;
    } else if (m.type === 'event' && m.event.kind === 'correct') {
      const t = sentAt.get(m.event.nickname);
      if (t !== undefined) {
        latencies.push(performance.now() - t);
        sentAt.delete(m.event.nickname);
      }
    }
  });

  // Overlay thật trong Chromium để đo RAM phía trình duyệt.
  const browser = WITH_OVERLAY ? await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }) : null;
  let cdp: CDPSession | null = null;
  if (browser) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
    await page.goto(`${BASE}/overlay`);
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
  }
  const overlayHeap = async () => {
    if (!cdp) return 0;
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] };
    return metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0;
  };

  // Bơm comment theo nhịp 20ms (gom theo lượt để đúng RATE dù timer lệch).
  let sent = 0;
  let sentCorrect = 0;
  let gifts = 0;
  const started = performance.now();
  const pump = setInterval(() => {
    const elapsed = (performance.now() - started) / 1000;
    const due = Math.floor(elapsed * RATE) - sent;
    for (let i = 0; i < due; i++) {
      const nickname = `u${sent}`;
      const correct = phase === 'revealing' && answer !== undefined && Math.random() < CORRECT;
      const text = correct ? answer! : WRONG[sent % WRONG.length]!;
      if (correct) {
        sentAt.set(nickname, performance.now());
        sentCorrect++;
      }
      driver.send(JSON.stringify({ type: 'simulate', event: { kind: 'comment', nickname, text } }));
      sent++;
    }
    const giftsDue = Math.floor((elapsed / 60) * GIFTS_PER_MIN) - gifts;
    for (let i = 0; i < giftsDue; i++) {
      driver.send(JSON.stringify({ type: 'simulate', event: { kind: 'gift', nickname: `g${gifts}`, diamondCount: [1, 5, 30, 100][gifts % 4], repeatCount: 1 } }));
      gifts++;
    }
  }, 20);

  // Lấy mẫu định kỳ.
  const samples: { t: number; heapMB: number; rssMB: number; loopP99: number; resources: number; overlayHeapMB: number; comments: number }[] = [];
  for (let t = 0; t <= DURATION; t += SAMPLE_EVERY) {
    if (t > 0) await sleep(SAMPLE_EVERY * 1000);
    const s = await getStats();
    const sample = {
      t,
      heapMB: mb(s.memory.heapUsed),
      rssMB: mb(s.memory.rss),
      loopP99: s.eventLoopDelayMs.p99,
      resources: s.activeResources,
      overlayHeapMB: mb(await overlayHeap()),
      comments: s.game.comments,
    };
    samples.push(sample);
    const lat = [...latencies].sort((a, b) => a - b);
    console.log(
      `  t=${String(t).padStart(4)}s  comment=${String(s.game.comments).padStart(6)}  heap=${sample.heapMB}MB  rss=${sample.rssMB}MB  loop p99=${sample.loopP99}ms  resources=${sample.resources}  overlay=${sample.overlayHeapMB}MB  latency p99=${pct(lat, 99).toFixed(1)}ms`,
    );
  }
  clearInterval(pump);
  await sleep(1000);

  // ---------- đánh giá ----------
  const lat = [...latencies].sort((a, b) => a - b);
  const steady = samples.filter((s) => s.t >= WARMUP);
  const first = steady[0] ?? samples[0]!;
  const last = samples.at(-1)!;
  const final = await getStats();
  const result = {
    config: { RATE, DURATION, CORRECT, CLIENTS, GIFTS_PER_MIN, WITH_OVERLAY },
    sent: { comments: sent, correct: sentCorrect, gifts },
    server: { commentsProcessed: final.game.comments, correctScored: final.game.correct, broadcasts: final.game.broadcasts },
    latencyMs: { samples: lat.length, p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99), max: lat.at(-1) ?? 0 },
    eventLoopP99MaxMs: Math.max(...samples.map((s) => s.loopP99)),
    serverHeapGrowthMB: Math.round((last.heapMB - first.heapMB) * 10) / 10,
    overlayHeapGrowthMB: Math.round((last.overlayHeapMB - first.overlayHeapMB) * 10) / 10,
    activeResources: { min: Math.min(...steady.map((s) => s.resources)), max: Math.max(...steady.map((s) => s.resources)) },
    clients: listeners.map((c) => ({ messages: c.received(), kb: Math.round(c.bytes() / 1024), disconnected: c.closed() })),
    samples,
  };
  const checks = [
    ['Server nhận đủ comment', final.game.comments >= sent, `${final.game.comments}/${sent}`],
    ['Độ trễ p99 < 100ms', result.latencyMs.p99 < LIMITS.latencyP99Ms && lat.length > 0, `${result.latencyMs.p99.toFixed(1)}ms (${lat.length} mẫu)`],
    ['Event loop p99 < 50ms', result.eventLoopP99MaxMs < LIMITS.eventLoopP99Ms, `${result.eventLoopP99MaxMs}ms`],
    ['RAM server tăng < 20MB', result.serverHeapGrowthMB < LIMITS.serverHeapGrowthMB, `${result.serverHeapGrowthMB}MB`],
    ['RAM overlay tăng < 20MB', !WITH_OVERLAY || result.overlayHeapGrowthMB < LIMITS.overlayHeapGrowthMB, WITH_OVERLAY ? `${result.overlayHeapGrowthMB}MB` : 'bỏ qua'],
    ['Không rò timer/socket', result.activeResources.max - result.activeResources.min <= LIMITS.activeResourcesGrowth, `${result.activeResources.min}–${result.activeResources.max}`],
    ['Không client nào rớt', result.clients.every((c) => !c.disconnected), result.clients.map((c) => `${c.messages} msg`).join(', ')],
  ] as const;

  writeFileSync(join(OUT_DIR, 'report.json'), JSON.stringify({ ...result, checks }, null, 2));
  console.log('\n📊 Kết quả');
  console.log(`  Đã gửi: ${sent} comment (${sentCorrect} đúng), ${gifts} quà · server chấm đúng ${final.game.correct}, broadcast ${final.game.broadcasts} message`);
  console.log(`  Độ trễ comment đúng → client: p50 ${result.latencyMs.p50.toFixed(1)}ms · p95 ${result.latencyMs.p95.toFixed(1)}ms · p99 ${result.latencyMs.p99.toFixed(1)}ms · max ${result.latencyMs.max.toFixed(1)}ms`);
  for (const [name, ok, detail] of checks) console.log(`  ${ok ? '✅' : '❌'} ${name}: ${detail}`);
  console.log(`  Báo cáo: ${join(OUT_DIR, 'report.json')}`);

  await browser?.close();
  for (const c of listeners) c.ws.close();
  return checks.every(([, ok]) => ok) ? 0 : 1;
}

let code = 1;
try {
  code = await main();
} catch (error) {
  console.error('❌', error);
  console.error(serverLog.slice(-2000));
} finally {
  server.kill('SIGINT');
}
process.exit(code);
