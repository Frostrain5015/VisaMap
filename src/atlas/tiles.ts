import { gateway, type Tile } from './gateway';
interface Layer {
  data: Tile;
  ready: number;
}
export class StreetTiles {
  private pending = new Map<string, AbortController>();
  private cache = new Map<string, Layer>();
  private retryAfter = new Map<string, number>();
  private visible = new Set<string>();
  private timeout = 0;
  constructor(private readonly refresh: () => void) {}
  begin() {
    this.visible.clear();
  }
  read(key: string) {
    this.visible.add(key);
    const item = this.cache.get(key);
    if (item) {
      this.cache.delete(key);
      this.cache.set(key, item);
      return item;
    }
    return undefined;
  }
  end() {
    for (const [key, request] of this.pending)
      if (!this.visible.has(key)) {
        request.abort();
        this.pending.delete(key);
      }
    for (const key of this.visible) {
      if (this.pending.size >= 6) break;
      if (
        this.cache.has(key) ||
        this.pending.has(key) ||
        (this.retryAfter.get(key) ?? 0) > Date.now()
      )
        continue;
      const controller = new AbortController();
      this.pending.set(key, controller);
      gateway
        .tile(key, controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return;
          this.cache.set(key, { data, ready: performance.now() });
          this.retryAfter.delete(key);
          if (this.cache.size > 160) {
            const stale = Array.from(this.cache.keys()).find((k) => !this.visible.has(k));
            if (stale) this.cache.delete(stale);
          }
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          this.retryAfter.set(key, Date.now() + 8000);
          clearTimeout(this.timeout);
          this.timeout = window.setTimeout(this.refresh, 8100);
        })
        .finally(() => {
          if (controller.signal.aborted) return;
          this.pending.delete(key);
          this.refresh();
        });
    }
  }
  dispose() {
    clearTimeout(this.timeout);
    for (const item of this.pending.values()) item.abort();
    this.pending.clear();
    this.cache.clear();
  }
}
