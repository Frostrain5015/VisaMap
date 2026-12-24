import type { Polygon, MultiPolygon } from 'geojson';
import { pointInGeometry } from './mapGeometry';
import type { CityLocation, Stay } from './model/v2';
import { isCityLocation, object } from './model/v2';

export interface CatalogCity extends CityLocation {
  admin: string;
  population: number;
  aliases: string[];
}
const cache = new Map<string, CatalogCity[]>();
export async function loadCities(countryId: string, signal: AbortSignal): Promise<CatalogCity[]> {
  if (!/^[A-Z]{2}$/.test(countryId)) throw new Error('请选择国家或地区');
  const cached = cache.get(countryId);
  if (cached) return cached;
  const response = await fetch(`/cities/${countryId}.json`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('城市目录暂时无法加载');
  const input: unknown = await response.json();
  if (
    !Array.isArray(input) ||
    !input.every(
      (city: unknown): city is CatalogCity =>
        isCityLocation(city) &&
        object(city) &&
        city.countryId === countryId &&
        typeof city.admin === 'string' &&
        typeof city.population === 'number' &&
        Number.isFinite(city.population) &&
        Array.isArray(city.aliases) &&
        city.aliases.every((alias: unknown) => typeof alias === 'string'),
    )
  )
    throw new Error('城市目录格式无效');
  cache.set(countryId, input);
  return input;
}
export function searchCities(cities: readonly CatalogCity[], query: string): CatalogCity[] {
  const key = query.trim().toLocaleLowerCase();
  return cities
    .filter(
      (city) =>
        !key ||
        [city.name, city.english, ...city.aliases].some((name) =>
          name.toLocaleLowerCase().includes(key),
        ),
    )
    .slice(0, 20);
}
export interface VisitedCity extends CityLocation {
  visits: number;
  lastOn: string;
}
export function exploredCities(stays: readonly Stay[], today: string): VisitedCity[] {
  const groups = new Map<string, VisitedCity>();
  for (const stay of stays) {
    if (stay.status === 'planned' || stay.kind === 'transit' || stay.entryOn > today) continue;
    for (const city of stay.cities ?? []) {
      const old = groups.get(city.id);
      groups.set(city.id, {
        ...city,
        visits: (old?.visits ?? 0) + 1,
        lastOn: old && old.lastOn > stay.entryOn ? old.lastOn : stay.entryOn,
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.lastOn.localeCompare(a.lastOn));
}

/** Regional destinations use the same boundary data as the policy map. */
export async function scopeCities(
  cities: CatalogCity[],
  jurisdictionId: string,
  countryId: string,
  signal: AbortSignal,
): Promise<CatalogCity[]> {
  if (jurisdictionId === countryId) return cities;
  const response = await fetch('/data/world-policy-regions.geojson', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!response.ok) throw new Error('地区城市目录暂时无法加载');
  const raw: unknown = await response.json();
  if (!object(raw) || !Array.isArray(raw.features)) throw new Error('地区边界格式无效');
  const feature: unknown = raw.features.find(
    (item: unknown) =>
      object(item) && object(item.properties) && item.properties.code === jurisdictionId,
  );
  if (
    !object(feature) ||
    !object(feature.geometry) ||
    !Array.isArray(feature.geometry.coordinates) ||
    !['Polygon', 'MultiPolygon'].includes(String(feature.geometry.type))
  )
    return [];
  // Trusted, versioned map asset; shape checked above before the geometry boundary.
  const geometry = feature.geometry as unknown as Polygon | MultiPolygon;
  return cities.filter((city) => pointInGeometry([city.longitude, city.latitude], geometry));
}
