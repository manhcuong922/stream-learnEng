import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { ClientMessageSchema, type ServerMessage } from '../shared/protocol.js';
import type { AudioService } from './audio.js';
import { handleAudioHttp } from './audioRoutes.js';
import { parseBotSettings, type Bot } from './bot.js';
import type { GameRunner } from './runner.js';

export interface AppServerOptions {
  readonly runner: GameRunner;
  /** Bot giả lập (tuỳ chọn) — điều khiển từ admin. */
  readonly bot?: Bot;
  /** Signal tắt app — bot dừng theo. */
  readonly signal?: AbortSignal;
  /** Nhạc nền / hiệu ứng (tuỳ chọn). */
  readonly audio?: AudioService;
  /** Thư mục file tĩnh (debug page, overlay build...). */
  readonly webDir: string;
  readonly port: number;
  /** Mặc định 127.0.0.1 — chỉ máy chạy truy cập được. */
  readonly host?: string;
  readonly now?: () => number;
  readonly log?: (message: string) => void;
}

export interface AppServer {
  readonly url: string;
  close(): Promise<void>;
}

const MAX_WS_PAYLOAD = 64 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
};

/** Chỉ cho trang từ localhost kết nối WS — chặn web lạ trong trình duyệt gửi lệnh vào ws://localhost. */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin || origin === 'null') return true;
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

export interface ClientContext {
  readonly runner: GameRunner;
  readonly bot?: Bot | undefined;
  readonly audio?: AudioService | undefined;
  readonly signal: AbortSignal;
  readonly now: () => number;
  readonly simSeq: { n: number };
}

/** Xử lý 1 message client gửi lên; trả message cần gửi lại riêng cho client đó (nếu có). */
export async function handleClientMessage(ctx: ClientContext, raw: string): Promise<ServerMessage | null> {
  const { runner, now, simSeq } = ctx;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { type: 'error', seq: 0, message: 'Message không phải JSON' };
  }
  const parsed = ClientMessageSchema.safeParse(json);
  if (!parsed.success) return { type: 'error', seq: 0, message: `Message không hợp lệ: ${parsed.error.issues[0]?.message ?? ''}` };

  const msg = parsed.data;
  switch (msg.type) {
    case 'resync':
      return runner.snapshotMessage();
    case 'command':
      runner.command(msg.command);
      return null;
    case 'setConfig': {
      const result = runner.setConfig(msg.patch);
      return result.ok ? null : { type: 'error', seq: 0, message: result.error };
    }
    case 'bot': {
      if (!ctx.bot) return { type: 'error', seq: 0, message: 'Bot không được bật trên server này' };
      try {
        ctx.bot.configure(parseBotSettings({ ...ctx.bot.settings(), ...msg.settings }), ctx.signal);
        return null;
      } catch (error) {
        return { type: 'error', seq: 0, message: `Cấu hình bot sai: ${error instanceof Error ? error.message : String(error)}` };
      }
    }
    case 'setAudio': {
      if (!ctx.audio) return { type: 'error', seq: 0, message: 'Âm thanh không được bật trên server này' };
      const result = await ctx.audio.update(msg.patch);
      return result.ok ? null : { type: 'error', seq: 0, message: `Cấu hình âm thanh sai: ${result.error}` };
    }
    case 'simulate': {
      const at = now();
      const ev = msg.event;
      const uniqueId = `sim:${ev.nickname}`;
      if (ev.kind === 'comment') {
        runner.pushComment({ msgId: `sim-${++simSeq.n}`, uniqueId, nickname: ev.nickname, text: ev.text, receivedAt: at, createTime: at });
      } else {
        runner.pushGift({ uniqueId, nickname: ev.nickname, diamondCount: ev.diamondCount, repeatCount: ev.repeatCount, receivedAt: at });
      }
      return null;
    }
  }
}

export async function startAppServer(options: AppServerOptions): Promise<AppServer> {
  const { runner } = options;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => undefined);
  const webRoot = resolve(options.webDir);
  const ctx: ClientContext = { runner, bot: options.bot, audio: options.audio, signal: options.signal ?? new AbortController().signal, now, simSeq: { n: 0 } };

  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/api/stats' && req.method === 'GET') {
      sendJson(res, stats(new URL(req.url ?? '/', 'http://x').searchParams.get('gc') === '1'));
      return;
    }
    handleHttp(req, res, webRoot, runner, options.audio).catch((error: unknown) => {
      log(`HTTP error: ${String(error)}`);
      if (!res.headersSent) res.writeHead(500).end('Internal error');
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD });
  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  loopDelay.enable();
  const stats = (gc: boolean) => {
    const g = globalThis as { gc?: () => void };
    if (gc && typeof g.gc === 'function') g.gc();
    const ms = (ns: number) => Math.round((ns / 1e6) * 10) / 10;
    const delay = { p50: ms(loopDelay.percentile(50)), p99: ms(loopDelay.percentile(99)), max: ms(loopDelay.max) };
    loopDelay.reset();
    return {
      uptimeSec: Math.round(process.uptime()),
      memory: process.memoryUsage(),
      eventLoopDelayMs: delay,
      activeResources: process.getActiveResourcesInfo().length,
      wsClients: wss.clients.size,
      game: runner.stats(),
    };
  };
  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path !== '/ws' || !isAllowedOrigin(req.headers.origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws: WebSocket) => {
    const send = (m: ServerMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    };
    const unsubscribe = runner.subscribe(send);
    const sendAudio = (audio: NonNullable<ReturnType<AudioService['view']>>) => send({ type: 'audio', seq: 0, audio });
    const unsubscribeAudio = options.audio?.subscribe(sendAudio);
    send(runner.snapshotMessage());
    if (options.audio) sendAudio(options.audio.view());
    ws.on('message', (data) => {
      handleClientMessage(ctx, data.toString())
        .then((reply) => reply && send(reply))
        .catch((error: unknown) => log(`WS message error: ${String(error)}`));
    });
    ws.on('close', () => {
      unsubscribe();
      unsubscribeAudio?.();
    });
    ws.on('error', (error) => log(`WS error: ${error.message}`));
  });

  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host ?? '127.0.0.1', () => resolveListen());
  });
  const address = server.address() as AddressInfo;

  return {
    url: `http://${address.address}:${address.port}`,
    close: async () => {
      loopDelay.disable();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}

async function handleHttp(req: IncomingMessage, res: ServerResponse, webRoot: string, runner: GameRunner, audio?: AudioService): Promise<void> {
  if (audio && (await handleAudioHttp(req, res, audio, isAllowedOrigin))) return;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const path = new URL(req.url ?? '/', 'http://x').pathname;

  if (path === '/' || path === '/debug') {
    res.writeHead(302, { location: '/admin' }).end();
    return;
  }
  if (path === '/health') {
    sendJson(res, { ok: true });
    return;
  }
  if (path === '/api/config') {
    sendJson(res, runner.effectiveConfig());
    return;
  }
  if (path === '/overlay' || path === '/admin') {
    await sendFile(res, webRoot, `${path.slice(1)}.html`);
    return;
  }
  await sendFile(res, webRoot, decodeURIComponent(path));
}

function sendJson(res: ServerResponse, body: unknown): void {
  res.writeHead(200, { 'content-type': CONTENT_TYPES['.json']!, 'cache-control': 'no-store' }).end(JSON.stringify(body));
}

async function sendFile(res: ServerResponse, webRoot: string, relative: string): Promise<void> {
  const file = join(webRoot, normalize(relative).replace(/^([/\\])+/, ''));
  if (file !== webRoot && !file.startsWith(webRoot + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}
