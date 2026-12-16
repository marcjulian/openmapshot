export interface RateLimiterOptions {
  max: number;
  windowMs: number;
  maxEntries?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;

function assertPositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer`);
  }
  return value;
}

export class RateLimiter {
  private readonly max: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly buckets = new Map<string, BucketEntry>();

  constructor(options: RateLimiterOptions) {
    this.max = assertPositiveInteger(options.max, 'max');
    this.windowMs = assertPositiveInteger(options.windowMs, 'windowMs');
    this.maxEntries = assertPositiveInteger(
      options.maxEntries ?? DEFAULT_MAX_ENTRIES,
      'maxEntries',
    );
  }

  consume(key: string, now = Date.now()): RateLimitResult {
    const existing = this.buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      this.buckets.delete(key);
      this.evictIfNeeded(now);
      const resetAt = now + this.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.max,
        remaining: this.max - 1,
        resetAt,
        retryAfterSeconds: 0,
      };
    }

    // Refresh insertion order for LRU eviction under IP churn (both allowed and blocked hits)
    this.buckets.delete(key);
    this.buckets.set(key, existing);

    if (existing.count >= this.max) {
      return {
        allowed: false,
        limit: this.max,
        remaining: 0,
        resetAt: existing.resetAt,
        retryAfterSeconds: Math.ceil((existing.resetAt - now) / 1000),
      };
    }

    existing.count += 1;

    return {
      allowed: true,
      limit: this.max,
      remaining: this.max - existing.count,
      resetAt: existing.resetAt,
      retryAfterSeconds: 0,
    };
  }

  private evictIfNeeded(now: number): void {
    if (this.buckets.size < this.maxEntries) {
      return;
    }

    for (const [key, entry] of this.buckets) {
      if (entry.resetAt <= now) {
        this.buckets.delete(key);
      }
    }

    while (this.buckets.size >= this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value;
      this.buckets.delete(oldestKey!);
    }
  }
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  return new RateLimiter(options);
}
