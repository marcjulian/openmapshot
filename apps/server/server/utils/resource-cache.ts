export interface ResourceCacheOptions {
  maxBytes: number;
  defaultTtlMs: number;
  ttlByKind?: Partial<Record<number, number>>;
}

interface CacheEntry {
  data: Uint8Array;
  expiresAt: number;
  byteLength: number;
}

function assertPositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer`);
  }
  return value;
}

/**
 * Bounded byte-size LRU + TTL cache with in-flight request deduplication for
 * MapLibre GL Native resources (TileJSON sources, vector tiles, sprites, glyphs).
 */
export class ResourceCache {
  private readonly maxBytes: number;
  private readonly defaultTtlMs: number;
  private readonly ttlByKind: Readonly<Record<number, number>>;
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<Uint8Array>>();
  private totalBytes = 0;

  constructor(options: ResourceCacheOptions) {
    this.maxBytes = assertPositiveInteger(options.maxBytes, 'maxBytes');
    this.defaultTtlMs = assertPositiveInteger(options.defaultTtlMs, 'defaultTtlMs');

    const normalizedTtls: Record<number, number> = {};
    if (options.ttlByKind) {
      for (const [rawKind, ttl] of Object.entries(options.ttlByKind)) {
        if (ttl !== undefined) {
          normalizedTtls[Number(rawKind)] = assertPositiveInteger(ttl, `ttlByKind[${rawKind}]`);
        }
      }
    }
    this.ttlByKind = normalizedTtls;
  }

  get currentBytes(): number {
    return this.totalBytes;
  }

  get entryCount(): number {
    return this.entries.size;
  }

  getOrFetch(
    url: string,
    kind: number,
    fetcher: () => Promise<Uint8Array>,
    now = Date.now(),
  ): Promise<Uint8Array> {
    const existing = this.entries.get(url);
    if (existing) {
      if (existing.expiresAt > now) {
        this.entries.delete(url);
        this.entries.set(url, existing);
        return Promise.resolve(existing.data);
      }
      this.entries.delete(url);
      this.totalBytes -= existing.byteLength;
    }

    const pending = this.inFlight.get(url);
    if (pending) {
      return pending;
    }

    const ttlMs = this.ttlByKind[kind] ?? this.defaultTtlMs;
    const promise = (async () => {
      try {
        const data = await fetcher();
        this.store(url, data, now, ttlMs);
        return data;
      } finally {
        this.inFlight.delete(url);
      }
    })();

    this.inFlight.set(url, promise);
    return promise;
  }

  private store(url: string, data: Uint8Array, now: number, ttlMs: number): void {
    const byteLength = data.byteLength;
    if (byteLength > this.maxBytes) {
      return;
    }

    if (this.totalBytes + byteLength > this.maxBytes) {
      for (const [key, entry] of this.entries) {
        if (entry.expiresAt <= now) {
          this.entries.delete(key);
          this.totalBytes -= entry.byteLength;
        }
      }

      while (this.totalBytes + byteLength > this.maxBytes) {
        const oldestKey = this.entries.keys().next().value;
        const oldest = this.entries.get(oldestKey!)!;
        this.entries.delete(oldestKey!);
        this.totalBytes -= oldest.byteLength;
      }
    }

    this.entries.set(url, {
      data,
      expiresAt: now + ttlMs,
      byteLength,
    });
    this.totalBytes += byteLength;
  }
}

export function createResourceCache(options: ResourceCacheOptions): ResourceCache {
  return new ResourceCache(options);
}
