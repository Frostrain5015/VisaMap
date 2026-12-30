import type { Trip } from './domain';
import { addDays, daysBetween, tripError } from './domain';
import { findDestination } from './destinations';
import type { ArchiveV2, CityLocation, Stay } from './model/v2';
import type { FlightGraph } from './referenceData';
import { cityAirportsOf, cityZhName, landingCities } from './referenceData';
import type { TripPlan } from './tripPlanStorage';

function plannerTravelerId(archive: ArchiveV2): string {
  const document =
    archive.documents.find((item) => item.id === archive.preferences.defaultDocumentId) ??
    archive.documents[0];
  return document?.travelerId ?? archive.travelers[0]?.id ?? 'traveler-primary';
}

export function plannerStopDates(trip: Trip, count: number): { entryOn: string; exitOn: string }[] {
  const totalDays = Math.max(1, daysBetween(trip.startsOn, trip.endsOn) + 1);
  return Array.from({ length: count }, (_, index) => {
    const startOffset = Math.min(totalDays - 1, Math.floor((index * totalDays) / count));
    const rawEnd = Math.floor(((index + 1) * totalDays) / count) - 1;
    const endOffset = Math.min(totalDays - 1, Math.max(startOffset, rawEnd));
    return {
      entryOn: addDays(trip.startsOn, startOffset),
      exitOn: addDays(trip.startsOn, endOffset),
    };
  });
}

function cityLocationFor(
  graph: FlightGraph | null,
  countryCode: string,
  city: string | undefined,
): CityLocation | null {
  if (!graph || !city) return null;
  const airport = cityAirportsOf(graph, countryCode, city)[0];
  if (!airport) return null;
  const index = graph.byIata.get(airport.iata);
  if (index === undefined) return null;
  return {
    id: `planner-city:${countryCode}:${airport.iata}`,
    name: cityZhName(city),
    english: city,
    countryId: countryCode,
    longitude: graph.airports[index][4],
    latitude: graph.airports[index][3],
  };
}

/**
 * Converts the local trip draft into planned stays for the traveler archive.
 * Returns null when the draft has no stops or the travel dates are incomplete.
 */
export function buildPlannerStays(
  plan: TripPlan,
  trip: Trip,
  archive: ArchiveV2,
  graph: FlightGraph | null,
): Stay[] | null {
  if (plan.stops.length === 0) return [];
  if (tripError(trip)) return null;
  const dates = plannerStopDates(trip, plan.stops.length);
  const existing = archive.stays
    .filter((stay) => stay.status === 'planned' && stay.kind !== 'transit')
    .sort(
      (left, right) =>
        Number(right.source === 'trip-planner') - Number(left.source === 'trip-planner') ||
        left.entryOn.localeCompare(right.entryOn),
    );
  const fallbackTravelerId = plannerTravelerId(archive);
  return plan.stops.map((code, index) => {
    const previous = existing.find((stay) => stay.jurisdictionId === code);
    const city = cityLocationFor(graph, code, plan.cities[code]);
    return {
      id: previous?.id ?? crypto.randomUUID(),
      travelerId: previous?.travelerId ?? fallbackTravelerId,
      jurisdictionId: code,
      entryOn: dates[index].entryOn,
      exitOn: dates[index].exitOn,
      status: 'planned',
      kind: 'visit',
      source: 'trip-planner',
      documentId: previous?.documentId ?? null,
      authorizationId: previous?.authorizationId ?? null,
      usesAuthorizationEntry: previous?.usesAuthorizationEntry ?? false,
      title: previous?.title ?? '',
      notes: previous?.notes ?? '',
      cities: city ? [city] : [],
    };
  });
}

function stayKey(stay: Stay): string {
  return [
    stay.jurisdictionId,
    stay.entryOn,
    stay.exitOn,
    stay.travelerId,
    stay.status ?? 'actual',
    stay.kind ?? 'visit',
    ...(stay.cities ?? []).map((city) => city.id),
  ].join('|');
}

export function isPlannerPlannedStay(stay: Stay): boolean {
  return (
    stay.source === 'trip-planner' &&
    (stay.status ?? 'actual') === 'planned' &&
    stay.kind !== 'transit'
  );
}

/** Replaces planner-owned planned stays while preserving actual trips converted from a plan. */
export function mergePlannerStays(existing: readonly Stay[], planned: readonly Stay[]): Stay[] {
  const replaced = new Set(planned.map((stay) => stay.id));
  return [
    ...existing.filter((stay) => {
      if (isPlannerPlannedStay(stay)) return false;
      if (!replaced.has(stay.id)) return true;
      return (stay.status ?? 'actual') !== 'planned' || stay.kind === 'transit';
    }),
    ...planned,
  ];
}

export function plannerStaysSignature(stays: readonly Stay[]): string {
  return stays.filter(isPlannerPlannedStay).map(stayKey).sort().join(';');
}

export function plannerStaysMatch(existing: readonly Stay[], expected: readonly Stay[]): boolean {
  return plannerStaysSignature(existing) === plannerStaysSignature(expected);
}

/** Reconstructs a planner draft from planned stays stored in the travel archive. */
export function planFromPlannedStays(
  archive: ArchiveV2,
  graph: FlightGraph | null,
  origin: string,
): TripPlan {
  const stays = archive.stays
    .filter((stay) => stay.status === 'planned' && stay.kind !== 'transit')
    .sort(
      (left, right) =>
        left.entryOn.localeCompare(right.entryOn) || left.exitOn.localeCompare(right.exitOn),
    );
  const stops: string[] = [];
  const cities: Record<string, string> = {};
  stays.forEach((stay) => {
    const destination = findDestination(stay.jurisdictionId);
    const code = (destination?.parentCode ?? stay.jurisdictionId).toUpperCase();
    if (!code || code === 'CN' || stops.includes(code)) return;
    stops.push(code);
    const city = stay.cities?.[0];
    if (!city || !graph) return;
    const match = landingCities(graph, code).find(
      (option) =>
        option.city.toLowerCase() === city.english.toLowerCase() ||
        option.city === city.english ||
        cityZhName(option.city).toLowerCase() === city.name.toLowerCase(),
    );
    if (match) cities[code] = match.city;
  });
  return { origin, stops, cities };
}
