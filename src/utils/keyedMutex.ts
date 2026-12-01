export class KeyedMutex {
  private readonly queues = new Map<string, Promise<void>>();

  has(key: string): boolean {
    return this.queues.has(key);
  }

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key);
    let release!: () => void;
    const completion = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.queues.set(key, completion);
    try {
      await previous;
      return await work();
    } finally {
      release();
      if (this.queues.get(key) === completion) this.queues.delete(key);
    }
  }
}
