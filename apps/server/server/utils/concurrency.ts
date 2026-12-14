export class RenderCapacityError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds = 5) {
    super('Map renderer is currently at capacity. Please retry shortly.');
    this.name = 'RenderCapacityError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface ConcurrencyLimiterOptions {
  maxConcurrent: number;
  maxQueue?: number;
}

export class ConcurrencyLimiter {
  private readonly maxConcurrent: number;
  private readonly maxQueue: number;
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(options: ConcurrencyLimiterOptions) {
    this.maxConcurrent = Math.max(1, options.maxConcurrent);
    this.maxQueue = options.maxQueue ?? this.maxConcurrent * 4;
  }

  get activeCount(): number {
    return this.active;
  }

  get queuedCount(): number {
    return this.queue.length;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return Promise.resolve();
    }

    if (this.queue.length >= this.maxQueue) {
      return Promise.reject(new RenderCapacityError());
    }

    return new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next();
    } else {
      this.active = Math.max(0, this.active - 1);
    }
  }
}

export function createConcurrencyLimiter(options: ConcurrencyLimiterOptions): ConcurrencyLimiter {
  return new ConcurrencyLimiter(options);
}
