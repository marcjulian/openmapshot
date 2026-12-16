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
    if (!Number.isInteger(options.maxConcurrent) || options.maxConcurrent < 1) {
      throw new RangeError('maxConcurrent must be a positive integer');
    }
    const maxQueue = options.maxQueue ?? options.maxConcurrent * 4;
    if (!Number.isInteger(maxQueue) || maxQueue < 0) {
      throw new RangeError('maxQueue must be a non-negative integer');
    }
    this.maxConcurrent = options.maxConcurrent;
    this.maxQueue = maxQueue;
  }

  get activeCount(): number {
    return this.active;
  }

  get queuedCount(): number {
    return this.queue.length;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
    } else if (this.queue.length >= this.maxQueue) {
      throw new RenderCapacityError();
    } else {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }

    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next();
    } else {
      this.active -= 1;
    }
  }
}

export function createConcurrencyLimiter(options: ConcurrencyLimiterOptions): ConcurrencyLimiter {
  return new ConcurrencyLimiter(options);
}
