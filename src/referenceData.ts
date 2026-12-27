/**
 * Reference data integrated from 签途 (qiantu): country profiles, historical flight
 * routes (OpenFlights snapshot, ODbL) and emergency numbers (CC BY-SA 4.0).
 * Everything here is read-only reference material; it never changes visa policy results.
 */

export interface SourceInfo {
  name: string;
  url: string;
  license: string;
  retrievedAt?: string;
}

export interface CountryReference {
  zh: string;
  en: string;
  officialZh?: string;
  capital?: string;
  region?: string;
  subregion?: string;
  languages?: string[];
  currencies?: string[];
  callingCode?: string;
  timezones?: string[];
  borders?: string[];
  area?: number;
  latlng?: [number, number];
}

export interface ReferenceCountriesFile {
  source: SourceInfo;
  timezoneSource: SourceInfo;
  note: string;
  countries: Record<string, CountryReference>;
}

export type FlightAirport = [iata: string, city: string, iso: string, lat: number, lon: number];
export type FlightRoute = [from: number, to: number];

export interface ReferenceFlightsFile {
  source: SourceInfo;
  note: string;
  airports: FlightAirport[];
  routes: FlightRoute[];
}

export interface EmergencyNumber {
  number: string;
  note?: string;
}

export interface ReferenceEmergencyFile {
  source: SourceInfo & { wikipedia?: string; generatedAt?: string };
  disclaimer: string;
  numbers: Record<string, EmergencyNumber>;
}

export interface ReferenceData {
  countries: ReferenceCountriesFile | null;
  flights: ReferenceFlightsFile | null;
  emergency: ReferenceEmergencyFile | null;
}

export const EMPTY_REFERENCE_DATA: ReferenceData = {
  countries: null,
  flights: null,
  emergency: null,
};

const SOURCE_PATHS = {
  countries: '/data/reference-countries.json',
  flights: '/data/flights.json',
  emergency: '/data/emergency.json',
};

/** Reads the three optional reference files; each failure only disables its own module. */
export async function fetchReferenceData(): Promise<ReferenceData> {
  const read = async <T>(path: string): Promise<T | null> => {
    try {
      const response = await fetch(path, { cache: 'force-cache' });
      if (!response.ok) return null;
      return (await response.json()) as T;
    } catch {
      return null;
    }
  };
  const [countries, flights, emergency] = await Promise.all([
    read<ReferenceCountriesFile>(SOURCE_PATHS.countries),
    read<ReferenceFlightsFile>(SOURCE_PATHS.flights),
    read<ReferenceEmergencyFile>(SOURCE_PATHS.emergency),
  ]);
  return {
    countries: countries?.countries ? countries : null,
    flights:
      flights && Array.isArray(flights.airports) && Array.isArray(flights.routes) ? flights : null,
    emergency: emergency?.numbers ? emergency : null,
  };
}

/* ---------- Flight graph ---------- */

export interface FlightGraph {
  airports: FlightAirport[];
  routes: FlightRoute[];
  out: number[][];
  inn: number[][];
  byCountry: Map<string, number[]>;
  byIata: Map<string, number>;
}

const graphCache = new WeakMap<ReferenceFlightsFile, FlightGraph>();

export function buildFlightGraph(flights: ReferenceFlightsFile): FlightGraph {
  const { airports, routes } = flights;
  const out: number[][] = airports.map(() => []);
  const inn: number[][] = airports.map(() => []);
  routes.forEach(([from, to]) => {
    if (airports[from] && airports[to]) {
      out[from].push(to);
      inn[to].push(from);
    }
  });
  const byCountry = new Map<string, number[]>();
  const byIata = new Map<string, number>();
  airports.forEach((airport, index) => {
    const country = airport[2];
    if (!byCountry.has(country)) byCountry.set(country, []);
    byCountry.get(country)!.push(index);
    if (!byIata.has(airport[0])) byIata.set(airport[0], index);
  });
  return { airports, routes, out, inn, byCountry, byIata };
}

export function flightGraphOf(flights: ReferenceFlightsFile | null): FlightGraph | null {
  if (!flights) return null;
  const cached = graphCache.get(flights);
  if (cached) return cached;
  const graph = buildFlightGraph(flights);
  graphCache.set(flights, graph);
  return graph;
}

export function internationalDegree(graph: FlightGraph, index: number): number {
  const country = graph.airports[index][2];
  return graph.out[index].filter((to) => graph.airports[to][2] !== country).length;
}

export function directPairs(
  graph: FlightGraph,
  fromIso: string,
  toIso: string,
): [number, number][] {
  const pairs: [number, number][] = [];
  (graph.byCountry.get(fromIso) ?? []).forEach((from) => {
    graph.out[from].forEach((to) => {
      if (graph.airports[to][2] === toIso) pairs.push([from, to]);
    });
  });
  return pairs;
}

export interface AirportOption {
  iata: string;
  city: string;
}

export interface HubAirportEntry {
  iata: string;
  city: string;
  combos: number;
  toAirports?: AirportOption[];
  detourKm?: number;
  detourRatio?: number;
}

export interface HubCountryEntry {
  country: string;
  combos: number;
  airports: HubAirportEntry[];
  detourKm?: number;
  detourRatio?: number;
}

interface HubDetour {
  extraKm: number;
  ratio: number;
}

function airportPoint(graph: FlightGraph, index: number): { lat: number; lon: number } {
  return { lat: graph.airports[index][3], lon: graph.airports[index][4] };
}

function routeDetour(
  graph: FlightGraph,
  originIndexes: number[],
  hubIndex: number,
  destIndexes: number[],
): HubDetour | null {
  if (originIndexes.length === 0 || destIndexes.length === 0) return null;
  const hubPoint = airportPoint(graph, hubIndex);
  let directKm = Infinity;
  let toHubKm = Infinity;
  for (const originIndex of originIndexes) {
    const originPoint = airportPoint(graph, originIndex);
    toHubKm = Math.min(toHubKm, haversineKm(originPoint, hubPoint));
    for (const destIndex of destIndexes) {
      directKm = Math.min(directKm, haversineKm(originPoint, airportPoint(graph, destIndex)));
    }
  }
  let fromHubKm = Infinity;
  for (const destIndex of destIndexes) {
    fromHubKm = Math.min(fromHubKm, haversineKm(hubPoint, airportPoint(graph, destIndex)));
  }
  if (!Number.isFinite(directKm) || directKm <= 0 || !Number.isFinite(toHubKm + fromHubKm)) {
    return null;
  }
  const viaKm = toHubKm + fromHubKm;
  return { extraKm: Math.max(0, viaKm - directKm), ratio: viaKm / directKm };
}

/** Keeps hubs that do not require an absurd detour; direct routes enforce a tighter limit. */
function allowHubDetour(detour: HubDetour | null, hasDirect: boolean): boolean {
  if (!detour) return true;
  if (detour.ratio > (hasDirect ? 1.8 : 2.15)) return false;
  if (detour.extraKm > (hasDirect ? 2500 : 4500)) return false;
  return true;
}

function recordHubMetric(hub: HubCountryEntry, detour: HubDetour | null) {
  if (!detour) return;
  if (hub.detourRatio === undefined || detour.ratio < hub.detourRatio)
    hub.detourRatio = detour.ratio;
  if (hub.detourKm === undefined || detour.extraKm < hub.detourKm) hub.detourKm = detour.extraKm;
}

function compareHubAirports(left: HubAirportEntry, right: HubAirportEntry): number {
  return (
    right.combos - left.combos ||
    (left.detourRatio ?? Infinity) - (right.detourRatio ?? Infinity) ||
    (left.detourKm ?? Infinity) - (right.detourKm ?? Infinity) ||
    left.iata.localeCompare(right.iata)
  );
}

function sortHubs(hubs: HubCountryEntry[]): HubCountryEntry[] {
  hubs.forEach((hub) => {
    hub.airports.sort(compareHubAirports);
    const main = hub.airports[0];
    if (main?.detourRatio !== undefined) hub.detourRatio = main.detourRatio;
    if (main?.detourKm !== undefined) hub.detourKm = main.detourKm;
  });
  return hubs.sort((left, right) => {
    const leftRatio = left.detourRatio ?? Infinity;
    const rightRatio = right.detourRatio ?? Infinity;
    if (Number.isFinite(leftRatio) && Number.isFinite(rightRatio)) {
      if (Math.abs(leftRatio - rightRatio) > 0.08) return leftRatio - rightRatio;
      const leftExtra = left.detourKm ?? Infinity;
      const rightExtra = right.detourKm ?? Infinity;
      if (leftExtra !== rightExtra) return leftExtra - rightExtra;
    }
    return right.combos - left.combos || left.country.localeCompare(right.country);
  });
}

/** One-stop hubs grouped by country: counts combinable 「origin country → hub → destination country」 routes. */
export function oneStopHubs(graph: FlightGraph, fromIso: string, toIso: string): HubCountryEntry[] {
  const hubs = new Map<string, HubCountryEntry>();
  const originIndexes = graph.byCountry.get(fromIso) ?? [];
  const destIndexes = graph.byCountry.get(toIso) ?? [];
  const hasDirect = directPairs(graph, fromIso, toIso).length > 0;
  graph.airports.forEach((airport, index) => {
    const country = airport[2];
    if (country === fromIso || country === toIso) return;
    let fromCount = 0;
    graph.inn[index].forEach((from) => {
      if (graph.airports[from][2] === fromIso) fromCount += 1;
    });
    if (fromCount === 0) return;
    let toCount = 0;
    graph.out[index].forEach((to) => {
      if (graph.airports[to][2] === toIso) toCount += 1;
    });
    if (toCount === 0) return;
    const detour = routeDetour(graph, originIndexes, index, destIndexes);
    if (!allowHubDetour(detour, hasDirect)) return;
    if (!hubs.has(country)) hubs.set(country, { country, combos: 0, airports: [] });
    const hub = hubs.get(country)!;
    hub.combos += fromCount * toCount;
    recordHubMetric(hub, detour);
    hub.airports.push({
      iata: airport[0],
      city: airport[1],
      combos: fromCount * toCount,
      detourKm: detour?.extraKm,
      detourRatio: detour?.ratio,
    });
  });
  return sortHubs(Array.from(hubs.values()));
}

/** Two-stop combinations: only counts country pairs and routes, never enumerates them. */
export function twoStopCombos(
  graph: FlightGraph,
  fromIso: string,
  toIso: string,
): { countryPairs: number; routes: number } {
  const reachable = new Set<number>();
  (graph.byCountry.get(fromIso) ?? []).forEach((from) => {
    graph.out[from].forEach((to) => reachable.add(to));
  });
  const reachesTarget = new Set<number>();
  (graph.byCountry.get(toIso) ?? []).forEach((target) => {
    graph.inn[target].forEach((from) => reachesTarget.add(from));
  });
  const pairs = new Set<string>();
  let routes = 0;
  graph.routes.forEach(([from, to]) => {
    if (!reachable.has(from) || !reachesTarget.has(to)) return;
    const first = graph.airports[from][2];
    const second = graph.airports[to][2];
    if (
      first === second ||
      first === fromIso ||
      first === toIso ||
      second === fromIso ||
      second === toIso
    ) {
      return;
    }
    pairs.add(`${first}>${second}`);
    routes += 1;
  });
  return { countryPairs: pairs.size, routes };
}

/** From one airport to a destination country (legacy country-level view). */
export function hubOptionsFromAirport(
  graph: FlightGraph,
  iata: string,
  toIso: string,
): { direct: number[]; hubs: HubCountryEntry[] } | null {
  const origin = graph.byIata.get(iata);
  if (origin === undefined) return null;
  const originCountry = graph.airports[origin][2];
  const destIndexes = graph.byCountry.get(toIso) ?? [];
  const direct = graph.out[origin].filter((to) => graph.airports[to][2] === toIso);
  const hasDirect = direct.length > 0;
  const hubs = new Map<string, HubCountryEntry>();
  graph.out[origin].forEach((index) => {
    const country = graph.airports[index][2];
    if (country === toIso || country === originCountry) return;
    let toCount = 0;
    graph.out[index].forEach((to) => {
      if (graph.airports[to][2] === toIso) toCount += 1;
    });
    if (toCount === 0) return;
    const detour = routeDetour(graph, [origin], index, destIndexes);
    if (!allowHubDetour(detour, hasDirect)) return;
    if (!hubs.has(country)) hubs.set(country, { country, combos: 0, airports: [] });
    const hub = hubs.get(country)!;
    hub.combos += toCount;
    recordHubMetric(hub, detour);
    hub.airports.push({
      iata: graph.airports[index][0],
      city: graph.airports[index][1],
      combos: toCount,
      detourKm: detour?.extraKm,
      detourRatio: detour?.ratio,
    });
  });
  return { direct, hubs: sortHubs(Array.from(hubs.values())) };
}

/* ---------- Cities ---------- */

export interface LandingCity {
  city: string;
  international: number;
  total: number;
  airports: { iata: string; international: number }[];
}

/** Landing city recommendations: merges airports by city and ranks by international routes. */
export function landingCities(graph: FlightGraph, iso: string, limit?: number): LandingCity[] {
  const cities = new Map<string, LandingCity>();
  (graph.byCountry.get(iso) ?? []).forEach((index) => {
    const airport = graph.airports[index];
    const city = airport[1] || airport[0];
    if (!cities.has(city)) cities.set(city, { city, international: 0, total: 0, airports: [] });
    const entry = cities.get(city)!;
    const international = internationalDegree(graph, index);
    entry.international += international;
    entry.total += graph.out[index].length;
    entry.airports.push({ iata: airport[0], international });
  });
  const list = Array.from(cities.values())
    .filter((entry) => entry.international > 0)
    .map((entry) => {
      entry.airports.sort(
        (left, right) =>
          right.international - left.international || left.iata.localeCompare(right.iata),
      );
      return entry;
    })
    .sort(
      (left, right) =>
        right.international - left.international ||
        right.total - left.total ||
        left.city.localeCompare(right.city),
    );
  return Number.isInteger(limit) ? list.slice(0, limit) : list;
}

export function cityAirportsOf(
  graph: FlightGraph,
  iso: string,
  city: string,
): { index: number; iata: string; city: string; international: number }[] {
  if (!city) return [];
  return (graph.byCountry.get(iso) ?? [])
    .filter((index) => graph.airports[index][1] === city)
    .map((index) => ({
      index,
      iata: graph.airports[index][0],
      city: graph.airports[index][1],
      international: internationalDegree(graph, index),
    }))
    .sort(
      (left, right) =>
        right.international - left.international || left.iata.localeCompare(right.iata),
    );
}

/** From origin airport to a landing city: direct airports plus one-stop hub airports. */
export function hubOptionsToCity(
  graph: FlightGraph,
  originIata: string,
  destIso: string,
  destCity: string,
): { direct: AirportOption[]; hubs: HubCountryEntry[] } | null {
  const origin = graph.byIata.get(originIata);
  if (origin === undefined) return null;
  const destAirports = cityAirportsOf(graph, destIso, destCity);
  const destSet = new Set(destAirports.map((airport) => airport.iata));
  if (destSet.size === 0) return null;
  const destIndexes = destAirports.map((airport) => airport.index);
  const originCountry = graph.airports[origin][2];
  const direct = graph.out[origin]
    .map((index) => graph.airports[index])
    .filter((airport) => destSet.has(airport[0]))
    .map((airport) => ({ iata: airport[0], city: airport[1] }));
  const hasDirect = direct.length > 0;
  const hubs = new Map<string, HubCountryEntry>();
  graph.out[origin].forEach((index) => {
    const airport = graph.airports[index];
    if (destSet.has(airport[0])) return;
    const country = airport[2];
    if (country === originCountry || country === destIso) return;
    const matchesIndexes = graph.out[index].filter((to) => destSet.has(graph.airports[to][0]));
    if (matchesIndexes.length === 0) return;
    const detour = routeDetour(graph, [origin], index, destIndexes);
    if (!allowHubDetour(detour, hasDirect)) return;
    const hubPoint = airportPoint(graph, index);
    const matches = matchesIndexes
      .map((to) => ({
        iata: graph.airports[to][0],
        city: graph.airports[to][1],
        km: haversineKm(hubPoint, airportPoint(graph, to)),
      }))
      .sort((left, right) => left.km - right.km || left.iata.localeCompare(right.iata))
      .map(({ iata, city }) => ({ iata, city }));
    if (!hubs.has(country)) hubs.set(country, { country, combos: 0, airports: [] });
    const hub = hubs.get(country)!;
    hub.combos += matches.length;
    recordHubMetric(hub, detour);
    hub.airports.push({
      iata: airport[0],
      city: airport[1],
      combos: matches.length,
      toAirports: matches,
      detourKm: detour?.extraKm,
      detourRatio: detour?.ratio,
    });
  });
  return { direct, hubs: sortHubs(Array.from(hubs.values())) };
}

export function mainCityOf(graph: FlightGraph, iso: string): string {
  const cities = landingCities(graph, iso, 1);
  return cities.length > 0 ? cities[0].city : '';
}

export function isCapitalCity(city: string, capital?: string): boolean {
  const clean = (value: string) => value.toLowerCase().replace(/[^a-z]/g, '');
  const left = clean(city);
  const right = clean(capital ?? '');
  return Boolean(left) && Boolean(right) && left === right;
}

export function haversineKm(
  left: { lat: number; lon: number },
  right: { lat: number; lon: number },
): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(right.lat - left.lat);
  const dLon = toRad(right.lon - left.lon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(left.lat)) * Math.cos(toRad(right.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function utcOffsetHours(timeZone: string): number | null {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
    const part = formatter.formatToParts(new Date()).find((item) => item.type === 'timeZoneName');
    const value = part ? part.value : '';
    if (value === 'GMT' || value === 'UTC') return 0;
    const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(value);
    if (!match) return null;
    const hours = Number(match[2]) + (match[3] ? Number(match[3]) / 60 : 0);
    return match[1] === '-' ? -hours : hours;
  } catch {
    return null;
  }
}

export function formatOffset(value: number): string {
  const sign = value < 0 ? '-' : '+';
  const abs = Math.abs(value);
  const hours = Math.floor(abs);
  const minutes = Math.round((abs - hours) * 60);
  return `UTC${sign}${hours}${minutes > 0 ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

export function formatHours(value: number): string {
  const hours = Math.floor(value);
  const minutes = Math.round((value - hours) * 60);
  return minutes > 0 ? `${hours} 小时 ${minutes} 分` : `${hours} 小时`;
}

export function diffFromBeijing(offset: number): string {
  const diff = offset - 8;
  if (diff === 0) return '与北京时间相同';
  return diff > 0 ? `比北京时间早 ${formatHours(diff)}` : `比北京时间晚 ${formatHours(-diff)}`;
}

export function offsetsOf(info: CountryReference | null): number[] {
  return Array.from(
    new Set(
      (info?.timezones ?? [])
        .map(utcOffsetHours)
        .filter((value): value is number => value !== null),
    ),
  ).sort((left, right) => left - right);
}

/* ---------- Trip order suggestion ---------- */

export interface TripOrderSuggestion {
  same: boolean;
  order: string[];
  best: { transfers: number; km: number };
  current: { transfers: number; km: number };
}

/** Minimises transfer legs first, then total distance. Exhaustive only up to 7 stops, no return leg. */
export function suggestTripOrder(
  graph: FlightGraph,
  countries: Record<string, CountryReference> | null,
  originCode: string,
  stops: { code: string }[],
): TripOrderSuggestion | null {
  const originIndex = graph.byIata.get(originCode);
  if (originIndex === undefined) return null;
  const pointOf = (code: string) => {
    const info = countries?.[code];
    if (info && Array.isArray(info.latlng) && info.latlng.length === 2) {
      return { lat: info.latlng[0], lon: info.latlng[1] };
    }
    const airports = graph.byCountry.get(code) ?? [];
    if (airports.length === 0) return null;
    const best = airports
      .slice()
      .sort(
        (left, right) => internationalDegree(graph, right) - internationalDegree(graph, left),
      )[0];
    return { lat: graph.airports[best][3], lon: graph.airports[best][4] };
  };
  const points = stops.map((stop) => pointOf(stop.code));
  if (points.some((point) => !point)) return null;
  const originPoint = { lat: graph.airports[originIndex][3], lon: graph.airports[originIndex][4] };
  const count = stops.length;
  const distance = stops.map(() => new Array<number>(count).fill(0));
  const direct = stops.map(() => new Array<boolean>(count).fill(false));
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      if (i === j) continue;
      distance[i][j] = haversineKm(points[i]!, points[j]!);
      direct[i][j] = directPairs(graph, stops[i].code, stops[j].code).length > 0;
    }
  }
  const originDistance = points.map((point) => haversineKm(originPoint, point!));
  const originDirect = stops.map((stop) => {
    const options = hubOptionsFromAirport(graph, originCode, stop.code);
    return Boolean(options && options.direct.length > 0);
  });
  const score = (order: number[]) => {
    let transfers = originDirect[order[0]] ? 0 : 1;
    let km = originDistance[order[0]];
    for (let i = 1; i < order.length; i += 1) {
      if (!direct[order[i - 1]][order[i]]) transfers += 1;
      km += distance[order[i - 1]][order[i]];
    }
    return { transfers, km };
  };
  const current = score(stops.map((_, index) => index));
  let best: { transfers: number; km: number } | null = null;
  let bestOrder: number[] | null = null;
  const used = new Array<boolean>(count).fill(false);
  const order: number[] = [];
  const walk = () => {
    if (order.length === count) {
      const value = score(order);
      if (
        !best ||
        value.transfers < best.transfers ||
        (value.transfers === best.transfers && value.km < best.km - 1)
      ) {
        best = value;
        bestOrder = order.slice();
      }
      return;
    }
    for (let index = 0; index < count; index += 1) {
      if (used[index]) continue;
      used[index] = true;
      order.push(index);
      walk();
      order.pop();
      used[index] = false;
    }
  };
  walk();
  if (!bestOrder) return null;
  return {
    same: (bestOrder as number[]).every((value, index) => value === index),
    order: (bestOrder as number[]).map((index) => stops[index].code),
    best: best!,
    current,
  };
}

/* ---------- Constants ---------- */

export const ORIGIN_CITIES = [
  { code: 'PVG', name: '上海' },
  { code: 'PEK', name: '北京' },
  { code: 'CAN', name: '广州' },
  { code: 'SZX', name: '深圳' },
  { code: 'CTU', name: '成都' },
  { code: 'KMG', name: '昆明' },
  { code: 'URC', name: '乌鲁木齐' },
  { code: 'HRB', name: '哈尔滨' },
];

export const TRANSIT_HUBS = [
  { airport: 'HKG', countryCode: 'HK', city: '香港', label: '中国香港' },
  { airport: 'SIN', countryCode: 'SG', city: '新加坡', label: '新加坡' },
  { airport: 'BKK', countryCode: 'TH', city: '曼谷', label: '泰国' },
  { airport: 'KUL', countryCode: 'MY', city: '吉隆坡', label: '马来西亚' },
  { airport: 'DXB', countryCode: 'AE', city: '迪拜', label: '阿联酋' },
  { airport: 'DOH', countryCode: 'QA', city: '多哈', label: '卡塔尔' },
  { airport: 'IST', countryCode: 'TR', city: '伊斯坦布尔', label: '土耳其' },
  { airport: 'ICN', countryCode: 'KR', city: '首尔', label: '韩国' },
  { airport: 'NRT', countryCode: 'JP', city: '东京', label: '日本' },
];

export const REGION_HUB_PREFERENCE: Record<string, string[]> = {
  东南亚: ['SIN', 'BKK', 'KUL', 'HKG'],
  东亚: ['ICN', 'NRT', 'HKG', 'SIN'],
  中东: ['DXB', 'DOH', 'IST', 'SIN'],
  欧洲: ['IST', 'DXB', 'DOH', 'SIN'],
  北美: ['ICN', 'NRT', 'HKG', 'SIN'],
  北美洲: ['ICN', 'NRT', 'HKG', 'SIN'],
  大洋洲: ['SIN', 'HKG', 'BKK'],
  非洲: ['DXB', 'DOH', 'IST', 'SIN'],
};

export const DEFAULT_HUBS = ['HKG', 'SIN', 'BKK', 'DXB', 'DOH', 'IST', 'ICN', 'NRT'];

export const ROUTE_SOURCE_NOTE =
  '航线数据来自 OpenFlights 的历史航线快照（ODbL），不代表当前航班时刻与票价；是否需要过境签、行李能否直挂、要不要换机场，以承运人、购票平台与中转地边检为准。';

export type LinkProviderId = 'bing' | 'google';
export const LINK_PROVIDERS: Record<
  LinkProviderId,
  { label: string; flight: (from: string, to: string) => string }
> = {
  bing: {
    label: 'Bing 搜索',
    flight: (from, to) =>
      `https://www.bing.com/search?q=${encodeURIComponent(`${from} 到 ${to} 航班`)}`,
  },
  google: {
    label: 'Google Flights',
    flight: (from, to) =>
      `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${from} to ${to}`)}`,
  },
};

export function flightLink(provider: LinkProviderId, from: string, to: string): string {
  return (LINK_PROVIDERS[provider] ?? LINK_PROVIDERS.bing).flight(from, to);
}

export interface EmergencyScene {
  title: string;
  steps: string[];
}

export const EMERGENCY_SCENES: EmergencyScene[] = [
  {
    title: '护照遗失或被盗',
    steps: [
      '先到当地警察局报警，保存好报警回执。',
      '通过「中国领事」APP 或直接联系驻外使领馆，申请补发护照或旅行证。',
      '旅行证主要用于回国，部分国家不认可其国际旅行功能；补发前先确认后续行程怎么走。',
      '已购买保险的，同时联系保险公司报案。',
    ],
  },
  {
    title: '生病或受伤',
    steps: [
      '危及生命时先拨当地急救电话，不要等保险流程。',
      '联系保险公司的救援电话，确认就医范围与垫付方式。',
      '保留诊断、处方、费用清单与票据，回国理赔要用。',
      '需要协助时联系驻外使领馆。',
    ],
  },
  {
    title: '航班取消、延误或滞留',
    steps: [
      '第一时间联系承运人，确认改签、退票与食宿安排。',
      '保留航班变动通知、登机牌与额外支出的凭证。',
      '停留期或签证有效期受影响时，及时向当地边检或驻外使领馆确认处理方式。',
    ],
  },
  {
    title: '财物丢失',
    steps: [
      '先确保人身安全，再到当地警察局报警并保留回执。',
      '银行卡或手机丢失时，立即联系发卡行或运营商挂失。',
      '回执与挂失记录是保险理赔的必要材料。',
    ],
  },
  {
    title: '遭遇治安事件',
    steps: [
      '先离开危险区域，到有人值守的公共场所或酒店。',
      '拨当地报警电话；需要医疗救助时拨当地急救电话。',
      '联系驻外使领馆，说明位置、经过与需要的协助。',
    ],
  },
  {
    title: '被拘留或卷入法律纠纷',
    steps: [
      '可以要求联系本国使领馆，说明自己的身份与处境。',
      '不要签署看不懂的文件；需要时联系当地律师。',
      '保留相关文书与联系方式，后续处理要用。',
    ],
  },
  {
    title: '自然灾害或突发公共事件',
    steps: [
      '关注当地官方预警与使领馆通知，按当地主管部门的指引避险或撤离。',
      '确认住宿、交通与通讯是否可用，必要时改签行程。',
      '把位置与状况告知国内亲属，避免失联。',
    ],
  },
];

export const KIT_ITEMS = [
  '护照与签证页复印件（纸质一份、手机里一份）',
  '行程单、机票与酒店订单',
  '保险单与保险公司救援电话',
  '驻外使领馆领保电话与 12308',
  '行程各地的当地紧急电话',
  '紧急联系人与国内亲属联系方式',
  '常用药品与处方',
  '备用银行卡与少量当地现金',
  '离线地图与翻译工具',
];

export const OFFICIAL_LINKS = [
  {
    label: '中国领事服务网 · 查目的地报警急救电话与驻外使领馆领保电话',
    url: 'http://cs.mfa.gov.cn/zggmcgx/lsbhyxz/cjwd_149483/',
  },
  {
    label: '外交部 · 护照遗失补发与旅行证办理说明',
    url: 'https://www.fmprc.gov.cn/wjbzwfwpt/byw/hzlxz/',
  },
  {
    label: '外交部全球领事保护与服务应急热线 12308（24 小时，境外拨 +86-10-12308）',
    url: 'tel:+861012308',
  },
];

export const CITY_NAME_ZH: Record<string, string> = {
  London: '伦敦',
  Paris: '巴黎',
  Moscow: '莫斯科',
  Istanbul: '伊斯坦布尔',
  Amsterdam: '阿姆斯特丹',
  Frankfurt: '法兰克福',
  Dubai: '迪拜',
  Rome: '罗马',
  Munich: '慕尼黑',
  Berlin: '柏林',
  Brussels: '布鲁塞尔',
  Dublin: '都柏林',
  Duesseldorf: '杜塞尔多夫',
  Barcelona: '巴塞罗那',
  Zurich: '苏黎世',
  Manchester: '曼彻斯特',
  Stockholm: '斯德哥尔摩',
  Vienna: '维也纳',
  Seoul: '首尔',
  'Hong Kong': '香港',
  Madrid: '马德里',
  Bangkok: '曼谷',
  Toronto: '多伦多',
  Singapore: '新加坡',
  Doha: '多哈',
  Copenhagen: '哥本哈根',
  Taipei: '台北',
  Tokyo: '东京',
  'New York': '纽约',
  'Palma de Mallorca': '帕尔马',
  Malaga: '马拉加',
  Geneva: '日内瓦',
  'Kuala Lumpur': '吉隆坡',
  Milano: '米兰',
  Warsaw: '华沙',
  Prague: '布拉格',
  Beijing: '北京',
  Lisbon: '里斯本',
  Alicante: '阿利坎特',
  Jeddah: '吉达',
  'Abu Dhabi': '阿布扎比',
  Charleroi: '沙勒罗瓦',
  Cologne: '科隆',
  Miami: '迈阿密',
  Shanghai: '上海',
  Newark: '纽瓦克',
  Oslo: '奥斯陆',
  'Tel-aviv': '特拉维夫',
  Hamburg: '汉堡',
  Budapest: '布达佩斯',
  Sharjah: '沙迦',
  Tenerife: '特内里费',
  Malta: '马耳他',
  Casablanca: '卡萨布兰卡',
  Helsinki: '赫尔辛基',
  Birmingham: '伯明翰',
  Cairo: '开罗',
  'Panama City': '巴拿马城',
  Kiev: '基辅',
  Athens: '雅典',
  Bergamo: '贝加莫',
  Nice: '尼斯',
  'St. Petersburg': '圣彼得堡',
  Edinburgh: '爱丁堡',
  Houston: '休斯敦',
  Riga: '里加',
  Marseille: '马赛',
  Montreal: '蒙特利尔',
  Stuttgart: '斯图加特',
  Bristol: '布里斯托尔',
  Chicago: '芝加哥',
  'Gran Canaria': '大加那利',
  Venice: '威尼斯',
  'Los Angeles': '洛杉矶',
  Atlanta: '亚特兰大',
  Eindhoven: '埃因霍温',
  Faro: '法鲁',
  Bucharest: '布加勒斯特',
  Johannesburg: '约翰内斯堡',
  Mulhouse: '米卢斯',
  Beauvais: '博韦',
  Antalya: '安塔利亚',
  Cancun: '坎昆',
  Kuwait: '科威特城',
  Nairobi: '内罗毕',
  Porto: '波尔图',
  Riyadh: '利雅得',
  Pisa: '比萨',
  Amman: '安曼',
  Delhi: '德里',
  Bologna: '博洛尼亚',
  Tunis: '突尼斯',
  'East Midlands': '东米德兰兹',
  Luxemburg: '卢森堡',
  'Addis Ababa': '亚的斯亚贝巴',
  Larnaca: '拉纳卡',
  Lyon: '里昂',
  Heraklion: '伊拉克利翁',
  Muscat: '马斯喀特',
  Belgrade: '贝尔格莱德',
  'Sao Paulo': '圣保罗',
  Guangzhou: '广州',
  Washington: '华盛顿',
  Krakow: '克拉科夫',
  Ibiza: '伊维萨',
  'Dallas-Fort Worth': '达拉斯',
  Hahn: '哈恩',
  Gothenborg: '哥德堡',
  Marrakech: '马拉喀什',
  Gerona: '赫罗纳',
  Hannover: '汉诺威',
  Liverpool: '利物浦',
  Leeds: '利兹',
  Fuerteventura: '富埃特文图拉',
  Tashkent: '塔什干',
  Vilnius: '维尔纽斯',
  'Punta Cana': '蓬塔卡纳',
  Beirut: '贝鲁特',
  Osaka: '大阪',
  Valencia: '瓦伦西亚',
  Manila: '马尼拉',
  Arrecife: '阿雷西费',
  Thessaloniki: '塞萨洛尼基',
  'Mexico City': '墨西哥城',
  Tehran: '德黑兰',
  Vancouver: '温哥华',
  Algier: '阿尔及尔',
  Gdansk: '格但斯克',
  'San Juan': '圣胡安',
  'Buenos Aires': '布宜诺斯艾利斯',
  'Minsk 2': '明斯克',
  Newcastle: '纽卡斯尔',
  Glasgow: '格拉斯哥',
  Bahrain: '巴林',
  Mumbai: '孟买',
  Sydney: '悉尼',
  Sofia: '索非亚',
  Nantes: '南特',
  Rhodos: '罗德岛',
  Naples: '那不勒斯',
  Bremen: '不来梅',
  Dubrovnik: '杜布罗夫尼克',
  Lima: '利马',
  Baku: '巴库',
  Colombo: '科伦坡',
  'Fort Lauderdale': '劳德代尔堡',
  Weeze: '韦策',
  Billund: '比隆',
  Rygge: '吕格',
  Dammam: '达曼',
  Bogota: '波哥大',
  'Ho Chi Minh City': '胡志明市',
  Bordeaux: '波尔多',
  Chania: '哈尼亚',
  'San Francisco': '旧金山',
  Philadelphia: '费城',
  Split: '斯普利特',
  'Kerkyra/corfu': '科孚',
  Kaohsiung: '高雄',
  Busan: '釜山',
  Shenzhen: '深圳',
  Chengdu: '成都',
  Hangzhou: '杭州',
  Nanjing: '南京',
  Wuhan: '武汉',
  Chongqing: '重庆',
  Tianjin: '天津',
  Qingdao: '青岛',
  Xiamen: '厦门',
  Kunming: '昆明',
  Sanya: '三亚',
  Haikou: '海口',
  Urumqi: '乌鲁木齐',
  Harbin: '哈尔滨',
  Changsha: '长沙',
  Zhengzhou: '郑州',
  Fuzhou: '福州',
  Jinan: '济南',
  Shenyang: '沈阳',
  Dalian: '大连',
  Hefei: '合肥',
  Nanchang: '南昌',
  Guiyang: '贵阳',
  Nanning: '南宁',
  Lanzhou: '兰州',
  Taiyuan: '太原',
  Shijiazhuang: '石家庄',
  Changchun: '长春',
  Hohhot: '呼和浩特',
  Yinchuan: '银川',
  Xining: '西宁',
  Lhasa: '拉萨',
  Macau: '澳门',
  Seattle: '西雅图',
  Boston: '波士顿',
  Denver: '丹佛',
  Phoenix: '凤凰城',
  'Las Vegas': '拉斯维加斯',
  Orlando: '奥兰多',
  'San Diego': '圣迭戈',
  Detroit: '底特律',
  Minneapolis: '明尼阿波利斯',
  Honolulu: '檀香山',
  Calgary: '卡尔加里',
  Ottawa: '渥太华',
  Perth: '珀斯',
  Brisbane: '布里斯班',
  Melbourne: '墨尔本',
  Adelaide: '阿德莱德',
  Wellington: '惠灵顿',
  Auckland: '奥克兰',
  Christchurch: '基督城',
  'Rio de Janeiro': '里约热内卢',
  Santiago: '圣地亚哥',
  Caracas: '加拉加斯',
  Havana: '哈瓦那',
  Quito: '基多',
  Montevideo: '蒙得维的亚',
  Lagos: '拉各斯',
  Accra: '阿克拉',
  Dakar: '达喀尔',
  'Cape Town': '开普敦',
  Durban: '德班',
  Kampala: '坎帕拉',
  Karachi: '卡拉奇',
  Lahore: '拉合尔',
  Dhaka: '达卡',
  Kathmandu: '加德满都',
  Islamabad: '伊斯兰堡',
  Almaty: '阿拉木图',
  Astana: '阿斯塔纳',
  Tbilisi: '第比利斯',
  Yerevan: '埃里温',
  Baghdad: '巴格达',
  Damascus: '大马士革',
  Jerusalem: '耶路撒冷',
  Tallinn: '塔林',
  Reykjavik: '雷克雅未克',
  Bergen: '卑尔根',
  Florence: '佛罗伦萨',
  Seville: '塞维利亚',
  Toulouse: '图卢兹',
  Hanoi: '河内',
  Phuket: '普吉',
  'Chiang Mai': '清迈',
  Penang: '槟城',
  Jakarta: '雅加达',
  Denpasar: '登巴萨',
  Surabaya: '泗水',
  Yangon: '仰光',
  'Phnom Penh': '金边',
  Vientiane: '万象',
  Male: '马累',
  Nagoya: '名古屋',
  Fukuoka: '福冈',
  Sapporo: '札幌',
  Sendai: '仙台',
  Hiroshima: '广岛',
  Okinawa: '冲绳',
  Naha: '那霸',
  Kagoshima: '鹿儿岛',
  Kumamoto: '熊本',
  Nagasaki: '长崎',
  Niigata: '新潟',
  Shizuoka: '静冈',
  Matsuyama: '松山',
  Takamatsu: '高松',
  Okayama: '冈山',
  Kochi: '高知',
  Miyazaki: '宫崎',
  Oita: '大分',
  Saga: '佐贺',
  Komatsu: '小松',
  Cheju: '济州',
  Jeju: '济州',
  Daegu: '大邱',
  Gwangju: '光州',
  Cheongju: '清州',
  'Ko Samui': '苏梅岛',
  Krabi: '甲米',
  'Hat Yai': '合艾',
  'Surat Thani': '素叻他尼',
  'Udon Thani': '乌隆他尼',
  'Ubon Ratchathani': '乌汶',
  'Khon Kaen': '孔敬',
  'Nakhon Si Thammarat': '洛坤',
  Phitsanulok: '彭世洛',
  Taichung: '台中',
  Tainan: '台南',
};

export function cityZhName(city: string): string {
  return CITY_NAME_ZH[city] ?? city;
}

/* ---------- Local preferences ---------- */

export const LINK_PROVIDER_KEY = 'visamap:reference:link-provider';
export const ORIGIN_KEY = 'visamap:reference:origin';
export const KIT_KEY = 'visamap:reference:kit:v1';

export function readStoredValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredValue(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Local storage unavailable: keep the choice for this session only.
  }
}

export function loadLinkProvider(): LinkProviderId {
  const saved = readStoredValue(LINK_PROVIDER_KEY);
  return saved === 'google' || saved === 'bing' ? saved : 'bing';
}

export function loadOriginCity(): string {
  const saved = readStoredValue(ORIGIN_KEY);
  return ORIGIN_CITIES.some((city) => city.code === saved) ? saved! : ORIGIN_CITIES[0].code;
}

export function loadKit(): string[] {
  try {
    const parsed: unknown = JSON.parse(readStoredValue(KIT_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveKit(list: string[]): void {
  writeStoredValue(KIT_KEY, JSON.stringify(list));
}
