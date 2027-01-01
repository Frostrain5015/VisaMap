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
export interface Stop {
  id: string;
  cityId?: number;
  code: string;
  start: string;
  end: string;
  city: string;
  en?: string;
  lng: number;
  lat: number;
  poi?: number;
  doc?: string;
  entryId?: string;
  recorded?: string;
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
}
export interface Snapshot {
  revision: number;
  state: Workspace | null;
}
interface Forecast {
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
interface Inbox {
  departure: string | null;
  due: boolean;
}
type Point = [number, number];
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
  keys: string[];
  gaz: Record<string, RecordCity[]>;
  priority: string[];
  region: Record<string, Region>;
  points: { id: number; name: string; art: string; aliases: string[]; sites: Site[] }[];
  primaryCity: Record<string, number>;
}
export type Tile = [string[], [number, number, string][]];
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
async function get<T>(path: string, options?: RequestInit): Promise<T> {
  return (await request('/api/v2/' + path, options)).json() as Promise<T>;
}
export const gateway = {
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
    reset();
  },
  async logout(): Promise<void> {
    await request('/api/auth/logout', { method: 'POST' });
    channel?.postMessage('logout');
    reset();
  },
  directory: () => get<Directory>('atlas'),
  policy: () => get<Pick<PolicyBundle, 'sources' | 'authorizationTypes'>>('policies'),
  evaluate: (revision: number, signal: AbortSignal) =>
    get<Assessment>('evaluations?revision=' + revision, { signal }),
  tile: (key: string, signal: AbortSignal) =>
    get<Tile>('atlas/' + key.replaceAll(',', '/'), { signal }),
  weather: (cityId: number, signal: AbortSignal) =>
    get<Forecast>('briefings/' + cityId + '/weather', { signal }),
  inbox: () => get<Inbox>('inbox'),
  workspace: () => get<Snapshot>('workspace'),
  save: (state: Workspace, revision: number) =>
    get<Snapshot>('workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, state }),
    }),
};
