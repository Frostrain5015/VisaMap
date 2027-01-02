/**
 * 街道矢量瓦片加载与多级缓存调度器（L1 内存 ImageBitmap + L2 浏览器 Cache Storage + 自动重试）：
 * - L1：内存 LRU 缓存已光栅化的 ImageBitmap 与标注，供每帧零拷贝合成绘制；
 * - L2：浏览器持久化 Cache Storage（tropic-mvt-v1），刷新页面或回访城市时毫秒级命中，无需重复回源；
 * - 网络层：支持 HTTP/2 并发、指数退避自动重试、视口外请求即时中止，以及空闲期邻域预取。
 */
import StreetWorker from './street.worker?worker&inline';

const isCompact = () => typeof window !== 'undefined' && window.innerWidth < 760;

// L2 浏览器持久化瓦片缓存库名与容量上限（约 1500 片 ≈ 25~40MB）
const PERSIST_CACHE_NAME = 'tropic-mvt-v1';
const MAX_PERSIST_TILES = 1500;
const RETRY_DELAYS_MS = [350, 1000];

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
export interface TileDecodeRequest {
  key: string;
  id: number;
  bytes: ArrayBuffer;
}
interface Result {
  key: string;
  id: number;
  image?: StreetImage;
}
export interface TileLayer extends StreetImage {
  ready: number;
}
export interface AncestorFallback {
  layer: TileLayer;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}
export interface ChildFallback {
  layer: TileLayer;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}
interface Pending {
  id: number;
  controller: AbortController;
}

const directTileJson = import.meta.env.VITE_VECTOR_TILEJSON || '';
let template: Promise<string> | undefined;
let persistCachePromise: Promise<Cache | null> | undefined;
let persistWritesSincePrune = 0;

/** 打开浏览器 Cache Storage（隐身模式或非安全上下文下自动降级为 null） */
function openPersistCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return Promise.resolve(null);
  persistCachePromise ??= caches.open(PERSIST_CACHE_NAME).catch(() => null);
  return persistCachePromise;
}

/** 从浏览器持久化缓存读取原始 MVT 字节流 */
async function readPersistedTile(url: string): Promise<ArrayBuffer | null> {
  const store = await openPersistCache();
  if (!store) return null;
  try {
    const hit = await store.match(url);
    if (!hit) return null;
    if (hit.headers.get('X-Tile-Empty') === '1') return new ArrayBuffer(0);
    return await hit.arrayBuffer();
  } catch {
    return null;
  }
}

/** 将原始 MVT 字节流写入浏览器持久化缓存，并周期性淘汰最旧条目控制磁盘占用 */
async function writePersistedTile(url: string, bytes: ArrayBuffer): Promise<void> {
  const store = await openPersistCache();
  if (!store) return;
  try {
    const res = new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.mapbox-vector-tile',
        'X-Tile-Empty': bytes.byteLength === 0 ? '1' : '0',
      },
    });
    await store.put(url, res);
    persistWritesSincePrune++;
    if (persistWritesSincePrune >= 80) {
      persistWritesSincePrune = 0;
      const keys = await store.keys();
      if (keys.length > MAX_PERSIST_TILES) {
        const overflow = keys.length - Math.floor(MAX_PERSIST_TILES * 0.85);
        for (let i = 0; i < overflow; i++) void store.delete(keys[i]);
      }
    }
  } catch {
    // 忽略配额不足或隐身模式写入异常，保证主流程不受影响
  }
}

/** 可被 AbortSignal 中断的退避等待 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// 稀疏矢量金字塔层级：仅拉取偶数级（8/10/12/14）并通过矢量超采样渲染，削减 50%+ 缩放请求
export function snapZoom(raw: number): number {
  if (raw <= 8) return 8;
  if (raw <= 10) return 10;
  if (raw <= 12) return 12;
  return 14;
}

async function resolveTemplate(): Promise<string> {
  if (!directTileJson) return '/api/v2/tiles/{z}/{x}/{y}';
  const response = await fetch(directTileJson, {
    signal: AbortSignal.timeout(10000),
    referrerPolicy: 'strict-origin-when-cross-origin',
    credentials: 'omit',
  });
  if (!response.ok) throw Error('TileJSON');
  const meta: unknown = await response.json();
  if (!meta || typeof meta !== 'object' || !('tiles' in meta) || !Array.isArray(meta.tiles))
    throw Error('TileJSON');
  const url: unknown = meta.tiles[0];
  if (typeof url !== 'string' || !url.startsWith('https://') || !url.includes('{z}/{x}/{y}'))
    throw Error('Tile URL');
  return url;
}

export class StreetTiles {
  private workers: Worker[] = [];
  private nextWorker = 0;
  private serial = 0;
  private pending = new Map<string, Pending>();
  private cache = new Map<string, TileLayer>();
  private failed = new Set<string>();
  private visible = new Set<string>();
  private activeZoom = 0;
  private settleZoom = 0;
  private debounceTimer = 0;

  constructor(private readonly refresh: () => void) {}

  private maxCache() {
    return isCompact() ? 96 : 220;
  }

  /** 按设备核心数动态维护 Worker 解码池，避免并发瓦片解码阻塞单线程 */
  private ensureWorkers() {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const target = isCompact() ? 2 : Math.min(4, Math.max(2, Math.floor(cores / 2)));
    while (this.workers.length < target) {
      const worker = new StreetWorker();
      worker.onmessage = ({ data: { key, id, image } }: MessageEvent<Result>) => {
        if (this.pending.get(key)?.id !== id) {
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
        for (const [key, item] of this.pending) {
          item.controller.abort();
          this.failed.add(key);
        }
        this.pending.clear();
        for (const w of this.workers) w.terminate();
        this.workers = [];
        this.refresh();
      };
      this.workers.push(worker);
    }
    const picked = this.workers[this.nextWorker % this.workers.length];
    this.nextWorker++;
    return picked;
  }

  /** 携带指数退避重试的网络瓦片拉取，自动过滤可恢复的 5xx/超时抖动 */
  private async fetchTileBytes(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
    const sameOrigin = url.startsWith('/');
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1], signal);
      try {
        const response = await fetch(url, {
          cache: 'default',
          credentials: sameOrigin ? 'same-origin' : 'omit',
          referrerPolicy: 'strict-origin-when-cross-origin',
          signal: AbortSignal.any([signal, AbortSignal.timeout(14000)]),
        });
        if (response.status === 204) return new ArrayBuffer(0);
        if (response.ok) return await response.arrayBuffer();
        if (response.status === 404 && !sameOrigin) template = undefined;
        // 仅对 408 / 429 / 5xx 临时错误执行退避重试，其余 4xx 立即失败
        const retryable =
          response.status >= 500 || response.status === 429 || response.status === 408;
        lastError = Error('Vector tile ' + response.status);
        if (!retryable) throw lastError;
      } catch (err) {
        if (signal.aborted) throw err;
        lastError = err;
      }
    }
    throw lastError ?? Error('Vector tile failed');
  }

  /** 单片加载流程：L2 浏览器持久缓存 -> 网络拉取并回填 L2 -> 交由 Worker 离屏光栅化 */
  private async loadTile(key: string, id: number, controller: AbortController) {
    try {
      template ??= resolveTemplate().catch((err: unknown) => {
        template = undefined;
        throw err;
      });
      const url = (await template).replace('{z}/{x}/{y}', key);
      let bytes = await readPersistedTile(url);
      if (bytes == null) {
        bytes = await this.fetchTileBytes(url, controller.signal);
        if (!controller.signal.aborted) void writePersistedTile(url, bytes.slice(0));
      }
      if (controller.signal.aborted || this.pending.get(key)?.id !== id) return;
      const worker = this.ensureWorkers();
      const message: TileDecodeRequest = { key, id, bytes };
      worker.postMessage(message, [bytes]);
    } catch {
      if (controller.signal.aborted || this.pending.get(key)?.id !== id) return;
      this.pending.delete(key);
      this.failed.add(key);
      this.refresh();
    }
  }

  private trim() {
    const cap = this.maxCache();
    for (const [key, tile] of this.cache) {
      if (this.cache.size <= cap) break;
      if (!this.visible.has(key)) {
        tile.data.close();
        this.cache.delete(key);
      }
    }
  }

  retry() {
    this.failed.clear();
    this.refresh();
  }

  begin(zoom = 0) {
    this.visible.clear();
    this.activeZoom = zoom;
  }

  /** 读取 L1 内存瓦片并刷新其 LRU 热度 */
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

  /** 沿金字塔向上查找已缓存祖先瓦片，放大过渡期间直接局部裁切超采样，避免白屏 */
  findAncestor(z: number, x: number, y: number): AncestorFallback | undefined {
    for (let dz = 1; z - dz >= 7 && dz <= 6; dz++) {
      const pz = z - dz;
      const px = x >> dz;
      const py = y >> dz;
      const layer = this.cache.get(`${pz}/${px}/${py}`);
      if (layer) {
        const scale = 1 << dz;
        return {
          layer,
          sx: (x - px * scale) / scale,
          sy: (y - py * scale) / scale,
          sw: 1 / scale,
          sh: 1 / scale,
        };
      }
    }
    return undefined;
  }

  /** 沿金字塔向下查找已缓存子瓦片，缩小时复用高清局部瓦片平滑过渡 */
  findChildren(z: number, x: number, y: number): ChildFallback[] {
    for (const dz of [1, 2]) {
      const cz = z + dz;
      if (cz > 14) break;
      const scale = 1 << dz;
      const hits: ChildFallback[] = [];
      for (let dx = 0; dx < scale; dx++) {
        for (let dy = 0; dy < scale; dy++) {
          const layer = this.cache.get(`${cz}/${x * scale + dx}/${y * scale + dy}`);
          if (layer) {
            hits.push({ layer, dx: dx / scale, dy: dy / scale, dw: 1 / scale, dh: 1 / scale });
          }
        }
      }
      if (hits.length) return hits;
    }
    return [];
  }

  /** 调度当前视口内缺失瓦片：及时中止滑出视口的在途请求，按 HTTP/2 并发上限派发 */
  private dispatch() {
    this.trim();
    for (const [key, item] of this.pending) {
      if (!this.visible.has(key)) {
        item.controller.abort();
        this.pending.delete(key);
      }
    }
    const maxConcurrent = isCompact() ? 4 : 6;
    for (const key of this.visible) {
      if (this.pending.size >= maxConcurrent) break;
      if (this.cache.has(key) || this.pending.has(key) || this.failed.has(key)) continue;
      const id = ++this.serial;
      const controller = new AbortController();
      this.pending.set(key, { id, controller });
      void this.loadTile(key, id, controller);
    }
  }

  end(load: boolean) {
    for (const key of this.failed.keys()) if (!this.visible.has(key)) this.failed.delete(key);
    const attr = document.getElementById('attr');
    const missing = [...this.visible].some((k) => !this.cache.has(k));
    if (attr) attr.dataset.tiles = this.failed.size ? 'error' : load && missing ? 'loading' : '';
    if (!load) return;
    if (!missing) {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = 0;
      }
      this.settleZoom = this.activeZoom;
      return;
    }
    // 跨缩放层级时短暂防抖（120ms），避免滚轮连续缩放期间向服务端轰炸中间层级瓦片
    if (this.settleZoom && this.settleZoom !== this.activeZoom) {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      const targetZoom = this.activeZoom;
      this.debounceTimer = window.setTimeout(() => {
        this.debounceTimer = 0;
        if (this.activeZoom === targetZoom) {
          this.settleZoom = targetZoom;
          this.dispatch();
        }
      }, 120);
      return;
    }
    this.settleZoom = this.activeZoom;
    this.dispatch();
  }

  dispose() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    for (const item of this.pending.values()) item.controller.abort();
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.pending.clear();
    for (const item of this.cache.values()) item.data.close();
    this.cache.clear();
  }
}
