import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { parseGameConfig } from '../shared/config.js';
import type { ServerMessage } from '../shared/protocol.js';
import { seededRng } from '../game/rng.js';
import type { WordBank } from '../game/types.js';
import { isAllowedOrigin, startAppServer, type AppServer } from './http.js';
import { GameRunner } from './runner.js';

const words: WordBank = {
  1: [{ id: 'hot', en: 'hot', alt: [], vi: 'nóng', level: 1 }],
  2: [],
  3: [],
  4: [],
};

describe('isAllowedOrigin', () => {
  test.each([
    [undefined, true],
    ['null', true],
    ['http://localhost:3000', true],
    ['http://127.0.0.1:5173', true],
    ['https://evil.example.com', false],
    ['http://localhost.evil.com', false],
    ['not a url', false],
  ])('%s -> %s', (origin, allowed) => {
    expect(isAllowedOrigin(origin)).toBe(allowed);
  });
});

class Client {
  readonly messages: ServerMessage[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => this.messages.push(JSON.parse(d.toString()) as ServerMessage));
  }

  static open(url: string, origin = 'http://localhost:3000'): Promise<Client> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { origin });
      const client = new Client(ws);
      ws.once('open', () => resolve(client));
      ws.once('error', reject);
      ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    });
  }

  send(body: unknown): void {
    this.ws.send(JSON.stringify(body));
  }

  async waitFor(predicate: (m: ServerMessage) => boolean, timeoutMs = 2000): Promise<ServerMessage> {
    const started = Date.now();
    for (;;) {
      const found = this.messages.find(predicate);
      if (found) return found;
      if (Date.now() - started > timeoutMs) throw new Error('timeout waiting for message');
      await new Promise((r) => setTimeout(r, 2));
    }
  }
}

let server: AppServer;
let runner: GameRunner;
let controller: AbortController;
let wsUrl: string;

beforeEach(async () => {
  runner = new GameRunner({
    config: parseGameConfig({ countdownSeconds: 0, roundSeconds: 30, randomLevelWeights: [1, 0, 0, 0] }),
    words,
    rng: seededRng(1),
    now: Date.now,
  });
  server = await startAppServer({ runner, webDir: 'web', port: 0 });
  wsUrl = `${server.url.replace('http', 'ws')}/ws`;
  controller = new AbortController();
});

afterEach(async () => {
  controller.abort();
  await server.close();
});

describe('WebSocket /ws', () => {
  test('sends a snapshot as soon as a client connects', async () => {
    const client = await Client.open(wsUrl);

    const first = await client.waitFor(() => true);

    expect(first).toMatchObject({ type: 'snapshot', state: { phase: 'idle' } });
    client.ws.close();
  });

  test('rejects connections from foreign origins', async () => {
    await expect(Client.open(wsUrl, 'https://evil.example.com')).rejects.toThrow(/403/);
  });

  test('replies with an error to malformed messages', async () => {
    const client = await Client.open(wsUrl);

    client.send({ type: 'hack' });
    client.ws.send('not json');

    const invalid = await client.waitFor((m) => m.type === 'error' && /không hợp lệ/.test(m.message));
    const notJson = await client.waitFor((m) => m.type === 'error' && /JSON/.test(m.message));
    expect(invalid.type).toBe('error');
    expect(notJson.type).toBe('error');
    client.ws.close();
  });

  test('realtime: a correct comment reaches the client in < 100ms', async () => {
    const client = await Client.open(wsUrl);
    runner.start(controller.signal);
    await client.waitFor((m) => m.type === 'snapshot' && m.state.phase === 'revealing');

    const sentAt = performance.now();
    client.send({ type: 'simulate', event: { kind: 'comment', nickname: 'Lan', text: 'HOT!' } });
    const event = await client.waitFor((m) => m.type === 'event' && m.event.kind === 'correct');
    const latency = performance.now() - sentAt;

    expect(event).toMatchObject({ event: { kind: 'correct', nickname: 'Lan', rank: 1, points: 3 } });
    expect(latency).toBeLessThan(100);
    client.ws.close();
  });

  test('commands and config changes from the admin are applied', async () => {
    const client = await Client.open(wsUrl);

    runner.start(controller.signal);
    await client.waitFor((m) => m.type === 'snapshot' && m.state.phase === 'revealing');

    client.send({ type: 'command', command: 'skipRound' });
    await client.waitFor((m) => m.type === 'snapshot' && m.state.phase === 'result');

    client.send({ type: 'setConfig', patch: { roundSeconds: 0 } });
    await client.waitFor((m) => m.type === 'error');

    client.send({ type: 'setConfig', patch: { roundSeconds: 25 } });
    await expect.poll(async () => ((await (await fetch(`${server.url}/api/config`)).json()) as { roundSeconds: number }).roundSeconds).toBe(25);
    client.ws.close();
  });

  test('bot command without a bot on the server returns an error', async () => {
    const client = await Client.open(wsUrl);

    client.send({ type: 'bot', settings: { enabled: true } });

    expect(await client.waitFor((m) => m.type === 'error')).toMatchObject({ message: expect.stringMatching(/Bot/) });
    client.ws.close();
  });

  test('resync returns the current snapshot', async () => {
    const client = await Client.open(wsUrl);
    await client.waitFor(() => true);
    client.messages.length = 0;

    client.send({ type: 'resync' });

    expect(await client.waitFor((m) => m.type === 'snapshot')).toMatchObject({ type: 'snapshot', state: { phase: 'idle' } });
    client.ws.close();
  });
});

describe('HTTP', () => {
  test('health, redirect, overlay and admin pages', async () => {
    expect(await (await fetch(`${server.url}/health`)).json()).toEqual({ ok: true });

    const root = await fetch(`${server.url}/`, { redirect: 'manual' });
    expect(root.status).toBe(302);
    expect(root.headers.get('location')).toBe('/admin');

    for (const page of ['/overlay', '/admin']) {
      const res = await fetch(`${server.url}${page}`);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('<title>');
    }
  });

  test('does not serve files outside the web folder', async () => {
    const res = await fetch(`${server.url}/..%2f..%2fpackage.json`);

    expect([403, 404]).toContain(res.status);
  });

  test('rejects non-GET methods', async () => {
    expect((await fetch(`${server.url}/health`, { method: 'POST' })).status).toBe(405);
  });
});

describe('GET /api/stats', () => {
  test('reports memory, event loop delay, active resources, ws clients and game counters', async () => {
    const client = await Client.open(wsUrl);
    await client.waitFor(() => true);

    const stats = (await (await fetch(`${server.url}/api/stats`)).json()) as Record<string, unknown>;

    expect(stats).toMatchObject({
      uptimeSec: expect.any(Number),
      memory: { heapUsed: expect.any(Number), rss: expect.any(Number) },
      eventLoopDelayMs: { p50: expect.any(Number), p99: expect.any(Number), max: expect.any(Number) },
      activeResources: expect.any(Number),
      wsClients: 1,
      game: { comments: 0, broadcasts: expect.any(Number) },
    });
    client.ws.close();
  });
});
