/** A transient result to retry through BullMQ's delayed set, never a sleeping worker. */
export class PageRetry extends Error {
  constructor(readonly delayMs: number, message: string, readonly consumeAttempt = true, readonly originReadyAt?: number) { super(message); this.name = 'PageRetry'; }
}
export interface PageAttempt {
  queued: boolean;
  attempt: number;
  maxAttempts: number;
}

export function retryDelay(attempt: number, retryAfterMs = 0): number {
  return Math.max(retryAfterMs, Math.min(60000, 2000 * 2 ** Math.min(10, Math.max(0, attempt))));
}
