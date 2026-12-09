/** Longest gap honoured, however slow a site's robots.txt asks us to be. */
export const MAX_GAP_MS = 10_000;

/**
 * Spaces this process's requests to one website at least `gapMs` apart.
 *
 * Every crawl carries a `rateLimitDelayMs` — the site's own setting, or the
 * slower of that and the caller's — and until this existed nothing waited on
 * it: page workers asked for the next page the moment they were free. Small
 * sites' hosting reads that as an attack and starts answering 429 and 403, so
 * a competitor crawl stored 300 attempts of which 16 were pages.
 *
 * Each caller reserves the next free slot for the host before it sleeps, so
 * concurrent workers queue behind one another instead of all waking together.
 * Per process: one instance serves every worker in this process, which on a
 * single-instance deployment is every worker there is.
 */
export class HostPacer {
  private readonly nextFree = new Map<string, number>();
  private readonly blockStrikes = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  /** Record a WAF/rate-limit block (403/429) or Retry-After header so subsequent requests back off politely. */
  recordBlock(host: string, retryAfterMs?: number): void {
    const strikes = Math.min(6, (this.blockStrikes.get(host) ?? 0) + 1);
    this.blockStrikes.set(host, strikes);
    if (retryAfterMs && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
      const target = this.now() + Math.min(retryAfterMs, 60_000);
      const current = this.nextFree.get(host) ?? 0;
      if (target > current) this.nextFree.set(host, target);
    }
  }

  /** Record a clean 2xx response to gradually clear any prior WAF backoff. */
  recordSuccess(host: string): void {
    const strikes = this.blockStrikes.get(host) ?? 0;
    if (strikes <= 1) this.blockStrikes.delete(host);
    else this.blockStrikes.set(host, strikes - 1);
  }

  /** True once a host has repeatedly answered with WAF/rate-limit blocks (3+ strikes). */
  isUnderBackoff(host: string): boolean {
    return (this.blockStrikes.get(host) ?? 0) >= 3;
  }

  async wait(host: string, gapMs: number | undefined): Promise<void> {
    const strikes = this.blockStrikes.get(host) ?? 0;
    const baseGap = gapMs && gapMs > 0 ? gapMs : strikes > 0 ? 500 : 0;
    if (baseGap <= 0) return;
    const multiplier = strikes > 0 ? Math.pow(2, Math.min(strikes, 4)) : 1;
    const gap = Math.min(baseGap * multiplier, MAX_GAP_MS);
    const now = this.now();
    const slot = Math.max(now, this.nextFree.get(host) ?? 0);
    this.nextFree.set(host, slot + gap);
    if (this.nextFree.size > 1000) this.forgetIdle(now);
    if (slot > now) await this.sleep(slot - now);
  }

  /** Hosts whose next slot has already passed carry no state worth keeping. */
  private forgetIdle(now: number): void {
    for (const [host, next] of this.nextFree) {
      if (next <= now) {
        this.nextFree.delete(host);
        this.blockStrikes.delete(host);
      }
    }
  }
}
