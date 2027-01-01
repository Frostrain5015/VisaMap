import StreetWorker from './street.worker?worker&inline';

export interface Label {
  text: string;
  x: number;
  y: number;
  town: boolean;
  rank: number;
}
export interface StreetImage {
  data: ImageBitmap;
  labels: Label[];
}
export interface TileRequest {
  key: string;
  cancel?: boolean;
  id?: number;
}
interface Result {
  key: string;
  id: number;
  image?: StreetImage;
}
interface Layer extends StreetImage {
  ready: number;
}

export class StreetTiles {
  private worker?: Worker;
  private serial = 0;
  private pending = new Map<string, number>();
  private start() {
    const worker = new StreetWorker();
    worker.onmessage = ({ data: { key, id, image } }: MessageEvent<Result>) => {
      if (this.pending.get(key) !== id) {
        image?.data.close();
        return;
      }
      this.pending.delete(key);
      if (image) {
        this.cache.set(key, { ...image, ready: performance.now() });
        this.trim();
      } else this.failed.add(key);
      this.refresh();
    };
    worker.onerror = () => {
      for (const key of this.pending.keys()) this.failed.add(key);
      this.pending.clear();
      worker.terminate();
      this.worker = undefined;
      this.refresh();
    };
    return worker;
  }
  private trim() {
    // Cap decoded textures, keeping the current screen resident.
    for (const [key, tile] of this.cache) {
      if (this.cache.size <= 24) break;
      if (!this.visible.has(key)) {
        tile.data.close();
        this.cache.delete(key);
      }
    }
  }
  private cache = new Map<string, Layer>();
  private failed = new Set<string>();
  private visible = new Set<string>();
  retry() {
    this.failed.clear();
    this.refresh();
  }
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
  peek(key: string) {
    return this.cache.get(key);
  }
  end(load: boolean) {
    for (const key of this.failed.keys()) if (!this.visible.has(key)) this.failed.delete(key);
    const attr = document.getElementById('attr');
    if (attr)
      attr.dataset.tiles = this.failed.size
        ? 'error'
        : load && [...this.visible].some((k) => !this.cache.has(k))
          ? 'loading'
          : '';
    if (!load) return;
    this.trim();
    for (const key of this.pending.keys())
      if (!this.visible.has(key)) {
        this.worker?.postMessage({ key, cancel: true });
        this.pending.delete(key);
      }
    for (const key of this.visible) {
      if (this.pending.size >= 4) break;
      if (this.cache.has(key) || this.pending.has(key) || this.failed.has(key)) continue;
      this.worker ??= this.start();
      const id = ++this.serial;
      this.pending.set(key, id);
      this.worker.postMessage({ key, id });
    }
  }
  dispose() {
    this.worker?.terminate();
    this.pending.clear();
    for (const item of this.cache.values()) item.data.close();
    this.cache.clear();
  }
}
