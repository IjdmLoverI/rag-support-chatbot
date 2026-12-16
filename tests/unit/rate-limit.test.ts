import { describe, expect, it } from "vitest";
import { RateLimiter } from "@/lib/guard/rate-limit";

describe("RateLimiter", () => {
  it("allows up to the limit inside the window, then blocks with a retry hint", () => {
    let now = 0;
    const limiter = new RateLimiter({ limit: 3, windowMs: 60_000, now: () => now });
    expect([1, 2, 3].map(() => limiter.check("ip").allowed)).toEqual([true, true, true]);
    now = 10_000;
    const blocked = limiter.check("ip");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(50);
  });

  it("slides: old hits expire individually", () => {
    let now = 0;
    const limiter = new RateLimiter({ limit: 2, windowMs: 1000, now: () => now });
    limiter.check("k");
    now = 600;
    limiter.check("k");
    now = 1001;
    expect(limiter.check("k").allowed).toBe(true);
    expect(limiter.check("k").allowed).toBe(false);
  });

  it("keeps separate buckets per key", () => {
    const limiter = new RateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("b").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
  });

  it("peeks without counting and records outcomes separately", () => {
    const limiter = new RateLimiter({ limit: 2, windowMs: 1000, now: () => 0 });
    expect(limiter.peek("f").allowed).toBe(true);
    limiter.record("f");
    limiter.record("f");
    expect(limiter.peek("f").allowed).toBe(false);
    expect(limiter.peek("g").remaining).toBe(2);
  });

  it("reports remaining requests", () => {
    const limiter = new RateLimiter({ limit: 5, windowMs: 1000, now: () => 0 });
    expect(limiter.check("x").remaining).toBe(4);
  });
});
