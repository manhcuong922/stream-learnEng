const BASE_MS = 1000;
const CAP_MS = 60_000;

/** Exponential backoff 1s → 2s → 4s … tối đa 60s, tránh đốt quota sign server khi reconnect liên tục. */
export function backoffDelay(attempt: number): number {
  return Math.min(CAP_MS, BASE_MS * 2 ** Math.max(0, attempt));
}
