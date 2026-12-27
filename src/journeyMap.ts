import type { FeatureCollection, MultiLineString } from 'geojson';
import type { CityLocation } from './model/v2';
import { findDestination } from './destinations';

export interface JourneyMapPresentation {
  visitedIds: readonly string[];
  residenceId: string | null;
  cities?: readonly CityLocation[];
}
interface JourneyRouteProperties {
  originId: string;
  destinationId: string;
}

export interface TourPoint {
  id: string;
  label?: string;
  kind?: 'origin' | 'stop';
  coordinates: [number, number];
}
const radians = (value: number) => (value * Math.PI) / 180;
const degrees = (value: number) => (value * 180) / Math.PI;

/** Great-circle samples split at the antimeridian so routes never cross the whole map. */
function routeSegments(from: [number, number], to: [number, number]): number[][][] {
  const vector = ([lon, lat]: [number, number]) => [
    Math.cos(radians(lat)) * Math.cos(radians(lon)),
    Math.cos(radians(lat)) * Math.sin(radians(lon)),
    Math.sin(radians(lat)),
  ];
  const a = vector(from),
    b = vector(to);
  const angle = Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        a.reduce((n, v, i) => n + v * b[i], 0),
      ),
    ),
  );
  const sine = Math.sin(angle);
  const lines: number[][][] = [[]];
  for (let i = 0; i <= 64; i++) {
    const t = i / 64;
    const v = a.map((n, j) =>
      Math.abs(sine) < 1e-6
        ? n * (1 - t) + b[j] * t
        : (n * Math.sin((1 - t) * angle) + b[j] * Math.sin(t * angle)) / sine,
    );
    const point =
      i === 0
        ? from
        : i === 64
          ? to
          : [degrees(Math.atan2(v[1], v[0])), degrees(Math.atan2(v[2], Math.hypot(v[0], v[1])))];
    const line = lines.at(-1)!;
    const previous = line.at(-1);
    if (previous && Math.abs(point[0] - previous[0]) > 180) {
      const adjusted = point[0] + (point[0] < previous[0] ? 360 : -360);
      const boundary = previous[0] > 0 ? 180 : -180;
      const latitude =
        previous[1] +
        ((boundary - previous[0]) / (adjusted - previous[0])) * (point[1] - previous[1]);
      line.push([boundary, latitude]);
      lines.push([[-boundary, latitude], point]);
    } else line.push(point);
  }
  return lines.filter((line) => line.length >= 2);
}

/** Ordered itinerary legs (origin → stop 1 → stop 2 …) for the trip planner map. */
export function tourRoutes(
  tour?: readonly TourPoint[],
): FeatureCollection<MultiLineString, JourneyRouteProperties> {
  if (!tour || tour.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  const features: FeatureCollection<MultiLineString, JourneyRouteProperties>['features'] = [];
  for (let index = 0; index < tour.length - 1; index += 1) {
    const from = tour[index];
    const to = tour[index + 1];
    features.push({
      type: 'Feature',
      properties: { originId: from.id, destinationId: to.id },
      geometry: {
        type: 'MultiLineString',
        coordinates: routeSegments(from.coordinates, to.coordinates),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function journeyRoutes(
  presentation?: JourneyMapPresentation,
  anchors?: ReadonlyMap<string, [number, number]>,
): FeatureCollection<MultiLineString, JourneyRouteProperties> {
  const origin = findDestination(presentation?.residenceId ?? '');
  return {
    type: 'FeatureCollection',
    features: origin
      ? [...new Set(presentation?.visitedIds ?? [])].flatMap((id) => {
          const destination = findDestination(id);
          return destination && id !== origin.code
            ? [
                {
                  type: 'Feature' as const,
                  properties: { originId: origin.code, destinationId: id },
                  geometry: {
                    type: 'MultiLineString' as const,
                    coordinates: routeSegments(
                      anchors?.get(origin.code) ?? origin.center,
                      anchors?.get(destination.code) ?? destination.center,
                    ),
                  },
                },
              ]
            : [];
        })
      : [],
  };
}

export function journeyCountryColor(code: string, presentation: JourneyMapPresentation): string {
  const country = findDestination(code)?.parentCode ?? code;
  return country === presentation.residenceId
    ? '#c7a363'
    : presentation.visitedIds.includes(country)
      ? '#4d9380'
      : '#e4dac2';
}

export function journeyCityRoutes(
  presentation?: JourneyMapPresentation,
  anchors?: ReadonlyMap<string, [number, number]>,
): FeatureCollection<MultiLineString, JourneyRouteProperties> {
  const origin = findDestination(presentation?.residenceId ?? '');
  return {
    type: 'FeatureCollection',
    features: origin
      ? (presentation?.cities ?? []).map((city) => ({
          type: 'Feature',
          properties: { originId: origin.code, destinationId: city.id },
          geometry: {
            type: 'MultiLineString',
            coordinates: routeSegments(anchors?.get(origin.code) ?? origin.center, [
              city.longitude,
              city.latitude,
            ]),
          },
        }))
      : [],
  };
}
