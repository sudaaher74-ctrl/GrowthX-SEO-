/** Ceiling for exponential penalty only; an origin's requested delay is never shortened. */
export const MAX_GAP_MS = 10_000;
interface SharedPacer { eval(script: string, count: number, ...args: Array<string | number>): Promise<unknown>; }

/** Per-origin reservations use Redis TIME when available, so all worker
 * processes honour the same pacing/backoff even when their clocks differ. */
export class HostPacer {
  private readonly blockedUntil = new Map<string, number>();
  private readonly nextFree = new Map<string, number>();
  private readonly blockStrikes = new Map<string, number>();
  constructor(
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
    private readonly shared: () => SharedPacer | undefined = () => undefined,
  ) {}

  private key(host: string): string { return `crawl:origin:${host.toLowerCase().replace(/^www\./, '')}`; }

  async recordBlock(host: string, retryAfterMs?: number): Promise<void> {
    this.blockStrikes.set(host, Math.min(6, (this.blockStrikes.get(host) ?? 0) + 1));
    const delay = Number.isFinite(retryAfterMs) && retryAfterMs! > 0 ? retryAfterMs! : 0;
    this.blockedUntil.set(host, Math.max(this.blockedUntil.get(host) ?? 0, this.now() + delay));
    this.nextFree.set(host, Math.max(this.nextFree.get(host) ?? 0, this.now() + delay));
    const redis = this.shared();
    if (redis) await redis.eval(`
      local t = redis.call('TIME'); local now = t[1]*1000 + math.floor(t[2]/1000)
      local strikes = math.min(6, tonumber(redis.call('HGET', KEYS[1], 'strikes') or '0')+1)
      local next = math.max(tonumber(redis.call('HGET', KEYS[1], 'next') or '0'), now+tonumber(ARGV[1]))
      redis.call('HSET', KEYS[1], 'strikes', strikes, 'next', next, 'blockedUntil', math.max(tonumber(redis.call('HGET', KEYS[1], 'blockedUntil') or '0'), now+tonumber(ARGV[1])))
      redis.call('PEXPIRE', KEYS[1], math.max(60000, next-now+60000))
      return strikes`, 1, this.key(host), delay);
  }

  async recordSuccess(host: string): Promise<void> {
    const strikes = this.blockStrikes.get(host) ?? 0;
    if (strikes <= 1) this.blockStrikes.delete(host);
    else this.blockStrikes.set(host, strikes - 1);
    const redis = this.shared();
    if (redis) await redis.eval(`
      local n = tonumber(redis.call('HGET', KEYS[1], 'strikes') or '0')
      if n > 0 then redis.call('HSET', KEYS[1], 'strikes', n-1) end
      return 1`, 1, this.key(host));
  }

  isUnderBackoff(host: string): boolean { return (this.blockStrikes.get(host) ?? 0) >= 3; }

  async wait(host: string, gapMs: number | undefined): Promise<void> {
    const delay = await this.reserve(host, gapMs);
    if (delay > 0) await this.sleep(delay);
    // An origin can announce a new Retry-After after our slot was reserved.
    let backoff = await this.remainingBackoff(host);
    while (backoff > 0) { await this.sleep(backoff); backoff = await this.remainingBackoff(host); }
  }

  async remainingBackoff(host: string): Promise<number> {
    const redis = this.shared();
    if (redis) return Number(await redis.eval(`
      local t = redis.call('TIME'); local now = t[1]*1000 + math.floor(t[2]/1000)
      return math.max(0, tonumber(redis.call('HGET', KEYS[1], 'blockedUntil') or '0')-now)`, 1, this.key(host)));
    return Math.max(0, (this.blockedUntil.get(host) ?? 0) - this.now());
  }

  async reserve(host: string, gapMs: number | undefined): Promise<number> {
    const base = Number.isFinite(gapMs) && gapMs! > 0 ? gapMs! : 0;
    const redis = this.shared();
    if (redis) {
      const result = await redis.eval(`
        local t = redis.call('TIME'); local now = t[1]*1000 + math.floor(t[2]/1000)
        local strikes = tonumber(redis.call('HGET', KEYS[1], 'strikes') or '0')
        local base = tonumber(ARGV[1]); if base == 0 and strikes > 0 then base = 500 end
        local gap = math.max(base, math.min(base*math.pow(2, math.min(strikes, 4)), 10000))
        local slot = math.max(now, tonumber(redis.call('HGET', KEYS[1], 'next') or '0'))
        redis.call('HSET', KEYS[1], 'next', slot+gap)
        redis.call('PEXPIRE', KEYS[1], math.max(60000, slot+gap-now+60000))
        return {slot-now, strikes}`, 1, this.key(host), base) as [number, number];
      this.blockStrikes.set(host, Number(result[1]));
      return Math.max(0, Number(result[0]));
    }
    const strikes = this.blockStrikes.get(host) ?? 0;
    const baseGap = base || (strikes > 0 ? 500 : 0);
    const now = this.now();
    const gap = Math.max(baseGap, Math.min(baseGap * 2 ** Math.min(strikes, 4), MAX_GAP_MS));
    const slot = Math.max(now, this.nextFree.get(host) ?? 0);
    this.nextFree.set(host, slot + gap);
    if (this.nextFree.size > 1000) {
      for (const [h, next] of this.nextFree) if (next <= now) { this.nextFree.delete(h); this.blockStrikes.delete(h); this.blockedUntil.delete(h); }
    }
    return Math.max(0, slot - now);
  }
}
