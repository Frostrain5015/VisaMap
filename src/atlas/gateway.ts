/**
 * 前端 API 网关封装：
 * - 动态会话与工作区接口采用 `no-store` 强一致读写，并携带 CSRF 令牌与多标签页退出同步；
 * - 静态/慢变图集资源（世界底图、中国省市边界、政策元数据、汇率）启用浏览器 Cache Storage
 *   持久化缓存（Stale-While-Revalidate + 瞬时失败重试），实现二次加载毫秒级秒开。
 */
import type { EligibilityV2Response, PolicyBundle } from '../engine/contracts';
import type { QuotaUsage } from '../entryView';

export interface Assessment extends EligibilityV2Response {
  revision: number;
  baselineIds: string[];
  itinerary: Record<string, EligibilityV2Response['results'][number]>;
  quotas?: QuotaUsage[];
  stopQuotas?: Record<string, QuotaUsage>;
}

export interface Session {
  csrfToken: string;
  authenticated: boolean;
  local: boolean;
  username?: string | null;
  avatarUrl?: string | null;
}
export interface Journey {
  id: string;
  name: string;
}
export interface VisaRecord {
  id: string;
  typeId: string;
  boundDocumentId: string;
  issuerId?: string | null;
  validFrom: string;
  validUntil: string;
  entryAllowance: 'single' | 'multiple';
  perEntryStayDays?: number | null;
  label?: string | null;
  issuedOn?: string | null;
}
export interface StopSpot {
  id: string;
  name: string;
  lng: number;
  lat: number;
  poi?: number | null;
  custom?: boolean;
}
export interface Stop {
  id: string;
  cityId?: number | null;
  code: string;
  start: string;
  end: string;
  city: string;
  en?: string;
  lng: number;
  lat: number;
  poi?: number | null;
  spots?: StopSpot[];
  doc?: string;
  entryId?: string;
  recorded?: string;
  reminderDays?: number;
  tripId?: string;
}
interface Fact {
  id: string;
  code: string;
  routeId: string;
  travelerId: string;
  documentId: string;
  authorizationId: string | null;
  entryOn: string;
  exitOn: string;
  value: boolean;
}
export interface Workspace {
  query: {
    ids: string[];
    expires?: Record<string, string>;
    include: boolean;
    trip: { startsOn: string; endsOn: string; purpose: 'tourism' };
  };
  facts: Fact[];
  tools: string[];
  line: Stop[];
  trips: Stop[];
  favs: string[];
  reminders: boolean;
  journeys?: Journey[];
  visas?: VisaRecord[];
  homeCityId?: number | null;
}
export interface Snapshot {
  revision: number;
  state: Workspace | null;
}
interface Forecast {
  severe: string[];
  rain: string[];
  coverage: string;
  source: string;
  timezone: string;
  fetchedAt: number;
  days: {
    date: string;
    high: number;
    low: number;
    rain: number | null;
    weatherCode: number | null;
  }[];
}
export interface ExchangeRates {
  base: string;
  source: string;
  fetchedAt: number;
  rates: Record<string, number>;
}
interface Inbox {
  departure: string | null;
  due: boolean;
}
type Point = [number, number];
export type CnProvince = [string, string, string, Point, Point[][][]];
export type CnCity = [string, string, string, string, Point, Point[][][]];
export interface CnProvincesPayload {
  items: CnProvince[];
  borders: Point[][];
}
export interface CnCitiesPayload {
  items: CnCity[];
  borders: Point[][];
}
type Site = [string, string, string, number, number, string?, string?];
type RecordCity = [number, string, string, number, number, string, string];
type Region = [
  string,
  string,
  number,
  number,
  string,
  string,
  string,
  string,
  string,
  number[][],
  Site[],
];
interface Directory {
  world: [string, Point, Point[][][]][];
  gaz: Record<string, RecordCity[]>;
  priority: string[];
  region: Record<string, Region>;
  points: { id: number; name: string; art: string; aliases: string[]; sites: Site[] }[];
  primaryCity: Record<string, number>;
}
export class GatewayError extends Error {
  constructor(public readonly status: number) {
    super('HTTP ' + status);
  }
}
let token = '';
const channel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('tropic-session');
function reset() {
  location.replace('/');
}
channel?.addEventListener('message', reset);
async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, {
    ...options,
    cache: 'no-store',
    signal: AbortSignal.any([
      AbortSignal.timeout(15000),
      ...(options.signal ? [options.signal] : []),
    ]),
    headers: { ...(options.method ? { 'X-CSRF-TOKEN': token } : {}), ...options.headers },
  });
  if (!response.ok) {
    if ((response.status === 401 || response.status === 403) && path.startsWith('/api/v2/'))
      reset();
    throw new GatewayError(response.status);
  }
  return response;
}
const STATIC_CACHE_NAME = 'tropic-static-v1';
let staticCachePromise: Promise<Cache | null> | undefined;

function openStaticCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return Promise.resolve(null);
  staticCachePromise ??= caches.open(STATIC_CACHE_NAME).catch(() => null);
  return staticCachePromise;
}

/** 面向静态/低频变更资源的浏览器持久化缓存请求（SWR 策略 + 瞬时错误自动重试） */
async function getCached<T>(path: string, ttlMs: number, signal?: AbortSignal): Promise<T> {
  const fullPath = '/api/v2/' + path;
  const store = await openStaticCache();

  const fetchAndStore = async (): Promise<T> => {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(fullPath, {
          cache: 'default',
          signal: AbortSignal.any([AbortSignal.timeout(16000), ...(signal ? [signal] : [])]),
        });
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) reset();
          throw new GatewayError(res.status);
        }
        const text = await res.text();
        if (store) {
          const cachedRes = new Response(text, {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-Cached-At': String(Date.now()),
            },
          });
          void store.put(fullPath, cachedRes).catch(() => {});
        }
        return JSON.parse(text) as T;
      } catch (err) {
        if (signal?.aborted || (err instanceof GatewayError && err.status < 500)) throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  };

  if (store) {
    try {
      const hit = await store.match(fullPath);
      if (hit) {
        const cachedAt = Number(hit.headers.get('X-Cached-At') || 0);
        const data = (await hit.json()) as T;
        // 超过 TTL 后立即返回旧缓存秒开渲染，并在后台静默拉新回填
        if (Date.now() - cachedAt > ttlMs) void fetchAndStore().catch(() => {});
        return data;
      }
    } catch {
      // 缓存损坏时自动回退至网络请求
    }
  }
  return fetchAndStore();
}

async function get<T>(path: string, options?: RequestInit): Promise<T> {
  return (await request('/api/v2/' + path, options)).json() as Promise<T>;
}
export const gateway = {
  get,
  post: <T>(path: string, body: unknown) =>
    get<T>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  async session(): Promise<Session> {
    const session: Session = await (await request('/api/auth/session')).json();
    token = session.csrfToken;
    return session;
  },
  async login(password: string): Promise<void> {
    await request('/api/auth/local', {
      method: 'POST',
      body: new URLSearchParams({ username: 'traveler', password }),
    });
    channel?.postMessage('changed');
    location.replace(location.search === '?connect' ? '/?connect' : '/');
  },
  async logout(): Promise<void> {
    await request('/api/auth/logout', { method: 'POST' });
    channel?.postMessage('logout');
    reset();
  },
  directory: () => getCached<Directory>('atlas', 7 * 24 * 3600 * 1000),
  cnProvinces: () => getCached<CnProvincesPayload>('atlas/cn/provinces', 7 * 24 * 3600 * 1000),
  cnCities: () => getCached<CnCitiesPayload>('atlas/cn/cities', 7 * 24 * 3600 * 1000),
  policy: () =>
    getCached<Pick<PolicyBundle, 'sources' | 'authorizationTypes'>>('policies', 12 * 3600 * 1000),
  evaluate: (revision: number, signal: AbortSignal) =>
    get<Assessment>('evaluations?revision=' + revision, { signal }),
  weather: (cityId: number, signal: AbortSignal) =>
    get<Forecast>('briefings/' + cityId + '/weather', { signal }),
  rates: (signal?: AbortSignal) =>
    getCached<ExchangeRates>('briefings/rates', 30 * 60 * 1000, signal),
  inbox: () => get<Inbox>('inbox'),
  workspace: () => get<Snapshot>('workspace'),
  save: (state: Workspace, revision: number) =>
    get<Snapshot>('workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, state }),
    }),
  setFavorite: (item: string, starred: boolean) =>
    get<{ favs: string[] }>('workspace/favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item, starred }),
    }),
};
