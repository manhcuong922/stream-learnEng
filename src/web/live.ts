// Kết nối WS dùng chung cho overlay và admin.
import type { AudioView } from '../shared/audio.js';
import type { ClientMessage, LevelNumber, LiveEvent, OverlayState, ServerMessage } from '../shared/protocol.js';

export interface LiveHandlers {
  onSnapshot(state: OverlayState): void;
  onEvent?(event: LiveEvent, at: number): void;
  onError?(message: string): void;
  onConnection?(connected: boolean): void;
  onAudio?(audio: AudioView): void;
}

export interface LiveConnection {
  send(message: ClientMessage): void;
  /** Giờ server ước lượng (ms) — dùng để đếm ngược khớp server. */
  serverNow(): number;
  close(): void;
}

export function connectLive(handlers: LiveHandlers): LiveConnection {
  let ws: WebSocket | null = null;
  let offset = 0;
  let lastSeq = 0;
  let retry = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const send = (message: ClientMessage) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };

  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      retry = 0;
      lastSeq = 0;
      handlers.onConnection?.(true);
    };
    ws.onclose = () => {
      handlers.onConnection?.(false);
      if (closed) return;
      timer = setTimeout(open, Math.min(5000, 500 * 2 ** retry++));
    };
    ws.onmessage = (e: MessageEvent<string>) => {
      const message = JSON.parse(e.data) as ServerMessage;
      if (message.type === 'error') {
        handlers.onError?.(message.message);
        return;
      }
      if (message.type === 'audio') {
        handlers.onAudio?.(message.audio);
        return;
      }
      if (lastSeq > 0 && message.seq > lastSeq + 1) send({ type: 'resync' });
      lastSeq = Math.max(lastSeq, message.seq);
      if (message.type === 'snapshot') {
        offset = message.state.serverNow - Date.now();
        handlers.onSnapshot(message.state);
      } else {
        handlers.onEvent?.(message.event, message.at);
      }
    };
  };

  open();
  return {
    send,
    serverNow: () => Date.now() + offset,
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
  };
}

export const LEVEL_LABEL: Record<LevelNumber, string> = { 1: 'B1', 2: 'B2', 3: 'C1', 4: 'C2' };

export function esc(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found`);
  return el;
}
