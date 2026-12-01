export class GroupStateCache {
  private readonly hydrated = new Set<string>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private generation = 0;

  constructor(
    private readonly capacity: number,
    private readonly deleteGroup: (groupJid: string) => void,
    private readonly isBusy: (groupJid: string) => boolean = () => false,
  ) {}

  remember(groupJid: string): void {
    this.hydrated.delete(groupJid);
    this.hydrated.add(groupJid);
    for (const oldest of this.hydrated) {
      if (this.hydrated.size <= this.capacity) break;
      if (!this.isBusy(oldest)) this.forget(oldest);
    }
  }

  forget(groupJid: string): void {
    this.hydrated.delete(groupJid);
    this.deleteGroup(groupJid);
  }

  async hydrate<T>(
    groupJid: string,
    load: () => Promise<T>,
    apply: (value: T) => void,
  ): Promise<void> {
    if (this.hydrated.has(groupJid)) {
      this.remember(groupJid);
      return;
    }

    const existing = this.inFlight.get(groupJid);
    if (existing) return existing;

    const generation = this.generation;
    const pending = (async () => {
      const value = await load();
      if (generation !== this.generation) return;
      apply(value);
      this.remember(groupJid);
    })();
    this.inFlight.set(groupJid, pending);
    try {
      await pending;
    } finally {
      if (this.inFlight.get(groupJid) === pending) this.inFlight.delete(groupJid);
    }
  }

  clear(): void {
    this.generation++;
    this.hydrated.clear();
    this.inFlight.clear();
  }
}
