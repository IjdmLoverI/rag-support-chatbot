export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
  now?: () => number;
}

/**
 * Sliding-window-log limiter kept in memory. One app instance is the expected deployment; for
 * several instances, swap this for a Redis-backed limiter with the same interface.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private lastSweep = 0;

  constructor(options: RateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
  }

  /** Counts a request and says whether it fits in the window. */
  check(key: string): RateLimitResult {
    const result = this.peek(key);
    if (result.allowed) this.record(key);
    return { ...result, remaining: Math.max(0, result.remaining - (result.allowed ? 1 : 0)) };
  }

  /** Whether one more event would fit, without counting anything. */
  peek(key: string): RateLimitResult {
    const now = this.now();
    this.sweep(now);
    const since = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    if (list.length >= this.limit) {
      const oldest = list[0] as number;
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }
    return { allowed: true, remaining: this.limit - list.length, retryAfterSeconds: 0 };
  }

  /** Counts an event (for limits on outcomes, such as failed sign-ins). */
  record(key: string): void {
    const list = this.hits.get(key) ?? [];
    list.push(this.now());
    this.hits.set(key, list);
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    const since = now - this.windowMs;
    for (const [key, list] of this.hits) {
      if (!list.some((t) => t > since)) this.hits.delete(key);
    }
  }
}
