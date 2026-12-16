/**
 * This oracle owns the MapLibre resource cache in `apps/server`:
 * `server/utils/resource-cache.ts`, checked on returned payloads, upstream fetch counts,
 * `currentBytes`, `entryCount`, concurrent in-flight deduplication, error propagation, and eager
 * option validation.
 *
 * ```ts
 * const cache = createResourceCache({ maxBytes: 100, defaultTtlMs: 5000, ttlByKind: { 3: 1000 } });
 * await Promise.all([cache.getOrFetch(url, 3, fetchTile, 0), cache.getOrFetch(url, 3, fetchTile, 0)]);
 * // → fetchTile called once; cached until t=1000; oversized payloads bypass cache without evicting
 * ```
 *
 * Four subtle bugs hide behind byte-bounded caches: evicting active LRU entries before purging
 * expired entries (especially when an expired entry was recently touched and sits at the MRU end),
 * evicting existing entries when a single oversized response exceeds `maxBytes`, caching rejected
 * promises or leaking `inFlight` keys after an upstream failure, and letting `totalBytes` drift
 * when replacing or expiring entries.
 *
 * The law below enforces exact byte-budget LRU + per-kind TTL eviction, in-flight request
 * deduplication, non-caching of errors, and eager `RangeError` validation over generated and
 * constructed sequences (Marc Stammerjohann's decision, 2026-12-16).
 *
 * Limits: Assumes non-decreasing timestamps for sequential steps.
 */

import { differs, oracleProperty, pass, violation, type Observation } from '@tanstack/oracles';
import fc from 'fast-check';

import { createResourceCache, type ResourceCacheOptions } from '../server/utils/resource-cache';

const AUTHORITY_CACHE =
  'Decision by Marc Stammerjohann (GitHub marcjulian), 2026-12-16 (MapLibre bounded LRU/TTL/dedup resource cache)';

function getObservation<T>(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): T | undefined {
  const found = observations.find((o) => o.checkpoint === checkpoint);
  return found?.value as T | undefined;
}

interface CacheStep {
  url: 'u1' | 'u2' | 'u3' | 'u4';
  kind: 2 | 3 | 4;
  size: number;
  deltaMs: number;
  shouldFail: boolean;
  concurrentCount: 1 | 2;
}

interface ResourceCacheHistory {
  maxBytes: number;
  defaultTtlMs: number;
  tileTtlMs: number;
  steps: readonly CacheStep[];
}

const cacheStepArb: fc.Arbitrary<CacheStep> = fc.record({
  url: fc.constantFrom('u1', 'u2', 'u3', 'u4'),
  kind: fc.constantFrom(2 as const, 3 as const, 4 as const),
  size: fc.constantFrom(0, 10, 20, 30, 60),
  deltaMs: fc.integer({ min: 0, max: 3000 }),
  shouldFail: fc.boolean(),
  concurrentCount: fc.constantFrom(1 as const, 2 as const),
});

const resourceCacheHistoryArb: fc.Arbitrary<ResourceCacheHistory> = fc.record({
  maxBytes: fc.constantFrom(20, 40, 50),
  defaultTtlMs: fc.constantFrom(2000, 5000),
  tileTtlMs: fc.constantFrom(1000, 1500),
  steps: fc.array(cacheStepArb, { minLength: 2, maxLength: 14 }),
});

interface CacheStepOutcome {
  status: 'ok' | 'error';
  payloadByteLength: number;
  fetchCallsTotal: number;
  currentBytes: number;
  entryCount: number;
}

interface CacheTraceObservation {
  outcomes: CacheStepOutcome[];
  defaultClockWorks: boolean;
  noTtlByKindWorks: boolean;
  invalidOptionsErrors: string[];
}

function refSimulateResourceCache(h: ResourceCacheHistory): CacheStepOutcome[] {
  const entries = new Map<string, { dataLen: number; expiresAt: number }>();
  let totalBytes = 0;
  let fetchCallsTotal = 0;
  let now = 1000;
  const outcomes: CacheStepOutcome[] = [];

  const getTtl = (kind: number) => (kind === 3 ? h.tileTtlMs : h.defaultTtlMs);

  for (const step of h.steps) {
    now += step.deltaMs;
    const existing = entries.get(step.url);

    if (existing && existing.expiresAt > now) {
      entries.delete(step.url);
      entries.set(step.url, existing);
      outcomes.push({
        status: 'ok',
        payloadByteLength: existing.dataLen,
        fetchCallsTotal,
        currentBytes: totalBytes,
        entryCount: entries.size,
      });
      continue;
    }

    if (existing) {
      entries.delete(step.url);
      totalBytes -= existing.dataLen;
    }

    // Concurrent calls for the same URL share one upstream fetch
    fetchCallsTotal += 1;

    if (step.shouldFail) {
      outcomes.push({
        status: 'error',
        payloadByteLength: -1,
        fetchCallsTotal,
        currentBytes: totalBytes,
        entryCount: entries.size,
      });
      continue;
    }

    if (step.size <= h.maxBytes) {
      if (totalBytes + step.size > h.maxBytes) {
        for (const [k, e] of entries) {
          if (e.expiresAt <= now) {
            entries.delete(k);
            totalBytes -= e.dataLen;
          }
        }
        while (totalBytes + step.size > h.maxBytes) {
          const oldestKey = entries.keys().next().value!;
          const oldest = entries.get(oldestKey)!;
          entries.delete(oldestKey);
          totalBytes -= oldest.dataLen;
        }
      }
      entries.set(step.url, { dataLen: step.size, expiresAt: now + getTtl(step.kind) });
      totalBytes += step.size;
    }

    outcomes.push({
      status: 'ok',
      payloadByteLength: step.size,
      fetchCallsTotal,
      currentBytes: totalBytes,
      entryCount: entries.size,
    });
  }

  return outcomes;
}

oracleProperty({
  id: 'resource-cache-lru-ttl-dedup',
  timeout: 15_000,
  owns: ['server/utils/resource-cache.ts'],
  law: {
    statement:
      'For every positive integer maxBytes, defaultTtlMs, optional ttlByKind, and sequence of sequential or concurrent getOrFetch requests, cached bytes never exceed maxBytes, hits refresh LRU recency, expired entries (now >= expiresAt) are purged before active LRU eviction, oversized responses bypass cache without evicting existing entries, concurrent requests for the same URL deduplicate to one upstream fetch, upstream failures are never cached, and invalid constructor options throw RangeError.',
    authority: AUTHORITY_CACHE,
    limits: 'Assumes non-decreasing timestamps across steps.',
  },
  histories: {
    arbitrary: resourceCacheHistoryArb,
    runs: 120,
    fixedSeeds: [20261215],
    states: [
      'concurrent-dedup-and-error-retry',
      'oversized-bypass-preserves-entries',
      'expired-mru-purged-before-active-lru',
      'lru-hit-refreshes-recency',
    ],
    constructed: [
      {
        name: 'concurrent-dedup-and-error-retry',
        enters: ['concurrent-dedup-and-error-retry'],
        build: (base): ResourceCacheHistory => ({
          ...base,
          maxBytes: 40,
          defaultTtlMs: 2000,
          tileTtlMs: 1000,
          steps: [
            { url: 'u1', kind: 3, size: 20, deltaMs: 0, shouldFail: true, concurrentCount: 2 },
            { url: 'u1', kind: 3, size: 20, deltaMs: 100, shouldFail: false, concurrentCount: 2 },
            { url: 'u1', kind: 3, size: 10, deltaMs: 500, shouldFail: false, concurrentCount: 1 }, // hit (t=1600 < 2100)
            { url: 'u1', kind: 3, size: 10, deltaMs: 500, shouldFail: false, concurrentCount: 1 }, // exact expiry (t=2100 === 2100) -> refetch!
          ],
        }),
      },
      {
        name: 'oversized-bypass-preserves-entries',
        enters: ['oversized-bypass-preserves-entries'],
        build: (base): ResourceCacheHistory => ({
          ...base,
          maxBytes: 40,
          defaultTtlMs: 5000,
          tileTtlMs: 1000,
          steps: [
            { url: 'u1', kind: 2, size: 20, deltaMs: 0, shouldFail: false, concurrentCount: 1 },
            { url: 'u2', kind: 2, size: 60, deltaMs: 100, shouldFail: false, concurrentCount: 1 },
            { url: 'u1', kind: 2, size: 10, deltaMs: 100, shouldFail: false, concurrentCount: 1 },
          ],
        }),
      },
      {
        name: 'expired-mru-purged-before-active-lru',
        enters: ['expired-mru-purged-before-active-lru'],
        build: (base): ResourceCacheHistory => ({
          ...base,
          maxBytes: 40,
          defaultTtlMs: 5000,
          tileTtlMs: 1000,
          steps: [
            { url: 'u1', kind: 3, size: 20, deltaMs: 0, shouldFail: false, concurrentCount: 1 }, // expires 2000
            { url: 'u2', kind: 2, size: 20, deltaMs: 200, shouldFail: false, concurrentCount: 1 }, // expires 6200, order=[u1, u2]
            { url: 'u1', kind: 3, size: 20, deltaMs: 200, shouldFail: false, concurrentCount: 1 }, // hit -> order=[u2, u1], u1 still expires 2000
            { url: 'u3', kind: 2, size: 20, deltaMs: 600, shouldFail: false, concurrentCount: 1 }, // t=2000 === u1.expiresAt -> purge u1, keep u2!
            { url: 'u2', kind: 2, size: 10, deltaMs: 100, shouldFail: false, concurrentCount: 1 }, // u2 must still be cached (size=20)!
          ],
        }),
      },
      {
        name: 'lru-hit-refreshes-recency',
        enters: ['lru-hit-refreshes-recency'],
        build: (base): ResourceCacheHistory => ({
          ...base,
          maxBytes: 40,
          defaultTtlMs: 5000,
          tileTtlMs: 1000,
          steps: [
            { url: 'u1', kind: 2, size: 20, deltaMs: 0, shouldFail: false, concurrentCount: 1 },
            { url: 'u2', kind: 2, size: 20, deltaMs: 100, shouldFail: false, concurrentCount: 1 },
            { url: 'u1', kind: 2, size: 10, deltaMs: 100, shouldFail: false, concurrentCount: 1 }, // refresh u1 -> order=[u2, u1]
            { url: 'u3', kind: 2, size: 20, deltaMs: 100, shouldFail: false, concurrentCount: 1 }, // evicts u2, keeps u1!
            { url: 'u1', kind: 2, size: 10, deltaMs: 100, shouldFail: false, concurrentCount: 1 }, // u1 still cached (size=20)!
            { url: 'u2', kind: 2, size: 10, deltaMs: 100, shouldFail: false, concurrentCount: 1 }, // u2 evicted -> fetches size=10
          ],
        }),
      },
    ],
  },
  model: (h) => ({
    outcomes: refSimulateResourceCache(h),
    defaultClockWorks: true,
    noTtlByKindWorks: true,
    invalidOptionsErrors: [
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
    ],
  }),
  reached: (h) => {
    const s: string[] = [];
    if (h.steps.some((st) => st.concurrentCount === 2 && st.shouldFail)) {
      s.push('concurrent-dedup-and-error-retry');
    }
    if (h.steps.some((st) => !st.shouldFail && st.size > h.maxBytes)) {
      s.push('oversized-bypass-preserves-entries');
    }
    if (h.steps.length >= 5 && h.steps[0]!.kind === 3 && h.steps[1]!.kind === 2) {
      s.push('expired-mru-purged-before-active-lru');
    }
    if (h.steps.length >= 6 && h.maxBytes === 40 && h.steps[0]!.kind === 2) {
      s.push('lru-hit-refreshes-recency');
    }
    return s;
  },
  driver: async (h, observe) => {
    try {
      const cache = createResourceCache({
        maxBytes: h.maxBytes,
        defaultTtlMs: h.defaultTtlMs,
        ttlByKind: { 3: h.tileTtlMs, 99: undefined },
      });

      let fetchCallsTotal = 0;
      let now = 1000;
      const outcomes: CacheStepOutcome[] = [];

      for (const step of h.steps) {
        now += step.deltaMs;
        const makeFetcher = () => async (): Promise<Uint8Array> => {
          fetchCallsTotal += 1;
          await Promise.resolve();
          if (step.shouldFail) {
            throw new Error(`upstream-fail:${step.url}`);
          }
          return new Uint8Array(step.size);
        };

        const promises = Array.from({ length: step.concurrentCount }, () =>
          cache.getOrFetch(step.url, step.kind, makeFetcher(), now),
        );

        const settled = await Promise.allSettled(promises);
        const first = settled[0]!;
        const allMatch = settled.every(
          (res) =>
            res.status === first.status &&
            (res.status !== 'fulfilled' ||
              (first.status === 'fulfilled' && res.value.byteLength === first.value.byteLength)),
        );
        if (!allMatch) {
          observe('error', {
            name: 'ConcurrentMismatch',
            message: 'Concurrent getOrFetch callers received different results',
          });
          return;
        }

        outcomes.push({
          status: first.status === 'fulfilled' ? 'ok' : 'error',
          payloadByteLength: first.status === 'fulfilled' ? first.value.byteLength : -1,
          fetchCallsTotal,
          currentBytes: cache.currentBytes,
          entryCount: cache.entryCount,
        });
      }

      // Exercise default `now = Date.now()` and omitted `ttlByKind`
      const defaultCache = createResourceCache({ maxBytes: 100, defaultTtlMs: 60_000 });
      let defaultFetches = 0;
      const d1 = await defaultCache.getOrFetch('k', 2, async () => {
        defaultFetches += 1;
        return new Uint8Array(12);
      });
      const d2 = await defaultCache.getOrFetch('k', 2, async () => {
        defaultFetches += 1;
        return new Uint8Array(12);
      });
      const defaultClockWorks =
        defaultFetches === 1 &&
        d1.byteLength === 12 &&
        d2.byteLength === 12 &&
        defaultCache.currentBytes === 12 &&
        defaultCache.entryCount === 1;

      const minValidCache = createResourceCache({ maxBytes: 1, defaultTtlMs: 1 });
      const noTtlByKindWorks = defaultCache.currentBytes === 12 && minValidCache.entryCount === 0;

      const invalidOptions: ResourceCacheOptions[] = [
        { maxBytes: 0, defaultTtlMs: 1000 },
        { maxBytes: 1.5, defaultTtlMs: 1000 },
        { maxBytes: Number.NaN, defaultTtlMs: 1000 },
        { maxBytes: 100, defaultTtlMs: 0 },
        { maxBytes: 100, defaultTtlMs: 1000, ttlByKind: { 3: 0 } },
        { maxBytes: 100, defaultTtlMs: 1000, ttlByKind: { 3: -5 } },
      ];
      const invalidOptionsErrors = invalidOptions.map((opt) => {
        try {
          createResourceCache(opt);
          return 'no-throw';
        } catch (err) {
          return err instanceof Error ? err.name : typeof err;
        }
      });

      observe('trace', {
        outcomes,
        defaultClockWorks,
        noTtlByKindWorks,
        invalidOptionsErrors,
      } satisfies CacheTraceObservation);
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_h, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `ResourceCache threw unexpectedly: ${err.name}: ${err.message}`,
        'resource-cache-lru-ttl-dedup',
      );
    }
    return (
      differs(
        'trace',
        'resource-cache-lru-ttl-dedup',
        getObservation(observations, 'trace'),
        expected,
        'ResourceCache trace diverged from bounded LRU/TTL/dedup model',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'rejects evicted entry on oversized response',
      law: 'resource-cache-lru-ttl-dedup',
      history: { constructed: 'oversized-bypass-preserves-entries' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'trace') return obs;
          const v = obs.value as CacheTraceObservation;
          const outcomes = v.outcomes.map((o, idx) =>
            idx === 1 ? { ...o, currentBytes: 0, entryCount: 0 } : o,
          );
          return { checkpoint: obs.checkpoint, value: { ...v, outcomes } };
        }),
    },
  ],
});
