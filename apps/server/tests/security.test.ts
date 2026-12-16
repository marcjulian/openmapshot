import { describe, expect, it } from 'vitest';

import { evaluateAccess, hasValidApiKey, matchesAllowedOrigin } from '../server/utils/access';
import { RenderCapacityError, createConcurrencyLimiter } from '../server/utils/concurrency';
import { createRateLimiter } from '../server/utils/rate-limit';

describe('matchesAllowedOrigin', () => {
  it('matches exact hostnames and subdomain wildcards without false positives', () => {
    const rules = ['kiek.co', '*.kiek.co', 'localhost'];

    expect(matchesAllowedOrigin('kiek.co', rules)).toBe(true);
    expect(matchesAllowedOrigin('app.kiek.co', rules)).toBe(true);
    expect(matchesAllowedOrigin('map.kiek.co', rules)).toBe(true);
    expect(matchesAllowedOrigin('deep.sub.kiek.co', rules)).toBe(true);
    expect(matchesAllowedOrigin('localhost', rules)).toBe(true);

    expect(matchesAllowedOrigin('evil-kiek.co', rules)).toBe(false);
    expect(matchesAllowedOrigin('kiek.co.evil.com', rules)).toBe(false);
    expect(matchesAllowedOrigin('example.com', rules)).toBe(false);
    expect(matchesAllowedOrigin('', rules)).toBe(false);
  });

  it('does not match apex domain when only wildcard *.domain is listed', () => {
    expect(matchesAllowedOrigin('kiek.co', ['*.kiek.co'])).toBe(false);
    expect(matchesAllowedOrigin('app.kiek.co', ['*.kiek.co'])).toBe(true);
  });
});

describe('hasValidApiKey & evaluateAccess', () => {
  it('allows open access with wildcard CORS when neither API_KEY nor ALLOWED_ORIGINS is configured', () => {
    expect(evaluateAccess(new Headers(), { allowedOrigins: [] })).toEqual({
      allowed: true,
      corsOrigin: '*',
    });
  });

  it('enforces API_KEY via Authorization Bearer or X-API-Key when only API_KEY is set', () => {
    expect(hasValidApiKey(new Headers({ authorization: 'Bearer secret-123' }), 'secret-123')).toBe(
      true,
    );
    expect(hasValidApiKey(new Headers({ 'x-api-key': 'secret-123' }), 'secret-123')).toBe(true);
    expect(hasValidApiKey(new Headers({ authorization: 'Bearer wrong' }), 'secret-123')).toBe(
      false,
    );
    expect(hasValidApiKey(new Headers(), 'secret-123')).toBe(false);

    expect(
      evaluateAccess(new Headers(), { apiKey: 'secret-123', allowedOrigins: [] }),
    ).toMatchObject({ allowed: false, status: 401 });

    expect(
      evaluateAccess(new Headers({ authorization: 'Bearer secret-123' }), {
        apiKey: 'secret-123',
        allowedOrigins: [],
      }),
    ).toEqual({ allowed: true, corsOrigin: '*' });
  });

  it('enforces ALLOWED_ORIGINS via Origin or Referer and allows API_KEY bypass', () => {
    const config = {
      apiKey: 'server-secret',
      allowedOrigins: ['kiek.co', '*.kiek.co'],
    };

    // Browser fetch() sends Origin
    expect(evaluateAccess(new Headers({ origin: 'https://app.kiek.co' }), config)).toEqual({
      allowed: true,
      corsOrigin: 'https://app.kiek.co',
      varyOrigin: true,
    });

    // Browser <img> sends Referer without Origin
    expect(
      evaluateAccess(new Headers({ referer: 'https://map.kiek.co/s/hamburg' }), config),
    ).toEqual({
      allowed: true,
      varyOrigin: true,
    });

    // Missing Origin and Referer without API key -> 403
    expect(evaluateAccess(new Headers(), config)).toMatchObject({ allowed: false, status: 403 });

    // Unlisted domain -> 403
    expect(
      evaluateAccess(new Headers({ referer: 'https://evil.example.com/page' }), config),
    ).toMatchObject({ allowed: false, status: 403 });

    // Non-http(s) protocol -> 403
    expect(
      evaluateAccess(new Headers({ referer: 'file:///Users/test/index.html' }), config),
    ).toMatchObject({ allowed: false, status: 403 });

    // Backend server call with API_KEY and no Referer -> allowed (still sets Vary when origins configured)
    expect(evaluateAccess(new Headers({ 'x-api-key': 'server-secret' }), config)).toEqual({
      allowed: true,
      varyOrigin: true,
    });
  });
});

describe('createRateLimiter', () => {
  it('enforces per-key limits, resets after window expiry, and caps tracked entries', () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 10_000, maxEntries: 2 });

    expect(limiter.consume('1.1.1.1', 1000)).toEqual({
      allowed: true,
      limit: 2,
      remaining: 1,
      resetAt: 11_000,
      retryAfterSeconds: 0,
    });
    expect(limiter.consume('1.1.1.1', 2000)).toEqual({
      allowed: true,
      limit: 2,
      remaining: 0,
      resetAt: 11_000,
      retryAfterSeconds: 0,
    });
    expect(limiter.consume('1.1.1.1', 3000)).toEqual({
      allowed: false,
      limit: 2,
      remaining: 0,
      resetAt: 11_000,
      retryAfterSeconds: 8,
    });

    // Different IP gets its own quota
    expect(limiter.consume('2.2.2.2', 3000).allowed).toBe(true);

    // Window expiry resets quota
    expect(limiter.consume('1.1.1.1', 11_000)).toEqual({
      allowed: true,
      limit: 2,
      remaining: 1,
      resetAt: 21_000,
      retryAfterSeconds: 0,
    });

    // Third IP triggers bounded eviction without throwing
    expect(limiter.consume('3.3.3.3', 11_500).allowed).toBe(true);
  });
});

describe('createConcurrencyLimiter', () => {
  it('bounds concurrent executions, queues up to maxQueue, and rejects overflow with RenderCapacityError', async () => {
    const limiter = createConcurrencyLimiter({ maxConcurrent: 2, maxQueue: 1 });
    const releases: Array<() => void> = [];

    const hold = () =>
      new Promise<string>((resolve) => {
        releases.push(() => resolve('done'));
      });

    const p1 = limiter.run(hold);
    const p2 = limiter.run(hold);
    const p3 = limiter.run(hold); // queued (slot 1 of 1)

    expect(limiter.activeCount).toBe(2);
    expect(limiter.queuedCount).toBe(1);

    // Overflow beyond maxQueue rejects immediately
    await expect(limiter.run(async () => 'overflow')).rejects.toThrow(RenderCapacityError);

    // Releasing active slots drains queued task cleanly
    releases.shift()!();
    await expect(p1).resolves.toBe('done');

    releases.shift()!();
    await expect(p2).resolves.toBe('done');

    releases.shift()!();
    await expect(p3).resolves.toBe('done');

    expect(limiter.activeCount).toBe(0);
    expect(limiter.queuedCount).toBe(0);
  });
});
