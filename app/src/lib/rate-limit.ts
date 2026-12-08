/**
 * Per-IP sliding-window rate limiter & concurrent SSE connection tracker.
 */

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(maxRequests: number, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): { allowed: boolean; remaining: number; resetAtMs: number } {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? now;
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        resetAtMs: oldest + this.windowMs,
      };
    }

    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      resetAtMs: (active[0] ?? now) + this.windowMs,
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export class ConcurrentConnectionLimiter {
  private readonly active = new Map<string, number>();
  private readonly maxPerIp: number;

  constructor(maxPerIp: number) {
    this.maxPerIp = maxPerIp;
  }

  acquire(ip: string): boolean {
    const current = this.active.get(ip) ?? 0;
    if (current >= this.maxPerIp) return false;
    this.active.set(ip, current + 1);
    return true;
  }

  release(ip: string): void {
    const current = this.active.get(ip) ?? 0;
    if (current <= 1) {
      this.active.delete(ip);
    } else {
      this.active.set(ip, current - 1);
    }
  }

  count(ip: string): number {
    return this.active.get(ip) ?? 0;
  }
}

export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}
