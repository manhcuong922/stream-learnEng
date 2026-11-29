import { ControlEvent, TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';
import type { ChatComment, GiftReceived } from '../../game/types.js';
import { backoffDelay } from './backoff.js';
import { mapChat, mapGift } from './map.js';

export type SourceStatus =
  | { readonly kind: 'connecting'; readonly attempt: number }
  | { readonly kind: 'connected'; readonly roomId: string }
  | { readonly kind: 'offline'; readonly retryInMs: number; readonly reason: string }
  | { readonly kind: 'stopped' };

export interface SourceHandlers {
  readonly onComment: (comment: ChatComment) => void;
  readonly onGift: (gift: GiftReceived) => void;
  readonly onStatus?: (status: SourceStatus) => void;
  /** Event gốc chưa dịch — chỉ dùng để ghi fixture. */
  readonly onRaw?: (type: 'chat' | 'gift', raw: unknown) => void;
}

/**
 * typed-emitter (CJS) mà thư viện dùng không resolve đúng dưới module NodeNext nên mất `on/once`.
 * Dùng interface tối thiểu này thay vì `any`.
 */
interface ConnectionEvents {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  once(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface TikTokSourceOptions {
  readonly username: string;
  readonly signApiKey?: string | undefined;
  readonly now?: () => number;
}

/**
 * Kết nối TikTok LIVE, tự reconnect (backoff 1s → 60s) khi rớt mạng hoặc streamer chưa live.
 * Dừng hẳn khi `signal` abort.
 */
export async function runTikTokSource(options: TikTokSourceOptions, handlers: SourceHandlers, signal: AbortSignal): Promise<void> {
  const now = options.now ?? Date.now;
  let attempt = 0;

  while (!signal.aborted) {
    handlers.onStatus?.({ kind: 'connecting', attempt });
    const connection = new TikTokLiveConnection(options.username, {
      ...(options.signApiKey ? { signApiKey: options.signApiKey } : {}),
      processInitialData: false,
    });

    const events = connection as unknown as ConnectionEvents;
    events.on(WebcastEvent.CHAT, (raw: unknown) => {
      handlers.onRaw?.('chat', raw);
      const comment = mapChat(raw, now());
      if (comment) handlers.onComment(comment);
    });
    events.on(WebcastEvent.GIFT, (raw: unknown) => {
      handlers.onRaw?.('gift', raw);
      const gift = mapGift(raw, now());
      if (gift) handlers.onGift(gift);
    });

    let reason: string;
    try {
      const state = await connection.connect();
      attempt = 0;
      handlers.onStatus?.({ kind: 'connected', roomId: String(state.roomId) });
      reason = await waitForDisconnect(events, signal);
    } catch (error) {
      reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    } finally {
      await connection.disconnect().catch(() => undefined);
    }

    if (signal.aborted) break;
    const retryInMs = backoffDelay(attempt++);
    handlers.onStatus?.({ kind: 'offline', retryInMs, reason });
    await sleep(retryInMs, signal);
  }
  handlers.onStatus?.({ kind: 'stopped' });
}

function waitForDisconnect(connection: ConnectionEvents, signal: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    const done = (reason: string) => {
      signal.removeEventListener('abort', onAbort);
      resolve(reason);
    };
    const onAbort = () => done('aborted');
    signal.addEventListener('abort', onAbort, { once: true });
    connection.once(ControlEvent.DISCONNECTED, () => done('disconnected'));
    connection.once(WebcastEvent.STREAM_END, () => done('stream ended'));
  });
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}
