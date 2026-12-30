import type { Trip } from './domain';
import { addDays, daysBetween, tripError } from './domain';
import { findDestination, regionalDestinations } from './destinations';
import type { ArchiveV2, CityLocation, Stay } from './model/v2';
import type { FlightGraph } from './referenceData';
import { cityAirportsOf, cityZhName, landingCities } from './referenceData';
import type { TripPlan } from './tripPlanStorage';

export function plannerTravelerId(archive: ArchiveV2): string {
  const document =
    archive.documents.find((item) => item.id === archive.preferences.defaultDocumentId) ??
    archive.documents[0];
  return document?.travelerId ?? archive.travelers[0]?.id ?? 'traveler-primary';
}

export interface PlannerStayScope {
  trip?: Trip;
  previousTrip?: Trip;
  travelerId?: string;
}

export function plannerTripKey(trip: Trip): string {
  return `${trip.startsOn}:${trip.endsOn}`;
}

function inTripDates(stay: Stay, trip: Trip): boolean {
  return !tripError(trip) && stay.entryOn >= trip.startsOn && stay.exitOn <= trip.endsOn;
}

function belongsToPlannerTrip(stay: Stay, trip: Trip): boolean {
  if (tripError(trip)) return false;
  if (stay.plannerTrip !== undefined) {
    return stay.source === 'trip-planner' && stay.plannerTrip === plannerTripKey(trip);
  }
  return inTripDates(stay, trip);
}

function matchesScope(stay: Stay, scope?: PlannerStayScope): boolean {
  if (!scope) return true;
  if (scope.travelerId !== undefined && stay.travelerId !== scope.travelerId) return false;
  const trips = [scope.trip, scope.previousTrip].filter((trip): trip is Trip => trip !== undefined);
  if (trips.length === 0) return true;
  return trips.some((trip) => belongsToPlannerTrip(stay, trip));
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
  previousTrip?: Trip,
): Stay[] | null {
  if (plan.stops.length === 0) return [];
  if (tripError(trip)) return null;
  const dates = plannerStopDates(trip, plan.stops.length);
  const travelerId = plannerTravelerId(archive);
  const ownerTrip = previousTrip ?? trip;
  const existing = archive.stays
    .filter((stay) => {
      if (stay.status !== 'planned' || stay.kind === 'transit' || stay.travelerId !== travelerId)
        return false;
      if (stay.source === 'trip-planner') return belongsToPlannerTrip(stay, ownerTrip);
      // Stays detached from the planner keep their marker so the planner will not adopt them again.
      return stay.plannerTrip === undefined && inTripDates(stay, trip);
    })
    .sort(
      (left, right) =>
        Number(right.source === 'trip-planner') - Number(left.source === 'trip-planner') ||
        left.entryOn.localeCompare(right.entryOn),
    );
  return plan.stops.map((code, index) => {
    const previous = existing.find((stay) => stay.jurisdictionId === code);
    const city = cityLocationFor(graph, code, plan.cities[code]);
    return {
      id: previous?.id ?? crypto.randomUUID(),
      travelerId: previous?.travelerId ?? travelerId,
      jurisdictionId: code,
      entryOn: dates[index].entryOn,
      exitOn: dates[index].exitOn,
      status: 'planned',
      kind: 'visit',
      source: 'trip-planner',
      plannerTrip: plannerTripKey(trip),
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

export function isPlannerStayInTripScope(stay: Stay, trip: Trip, travelerId: string): boolean {
  return (
    isPlannerPlannedStay(stay) && stay.travelerId === travelerId && belongsToPlannerTrip(stay, trip)
  );
}

/** True when the archive holds planner-owned planned stays for this trip and traveler. */
export function hasPlannerStaysInTrip(archive: ArchiveV2, trip: Trip, travelerId: string): boolean {
  return archive.stays.some((stay) => isPlannerStayInTripScope(stay, trip, travelerId));
}

/**
 * Rewrites the current planner stays when the global trip dates change.
 * Returns null until flight data is ready so callers can retry after the graph loads.
 */
export function plannerTripChangeSync(
  archive: ArchiveV2,
  plan: TripPlan,
  graph: FlightGraph | null,
  previousTrip: Trip,
  nextTrip: Trip,
  travelerId: string,
): { stays: Stay[]; scope: PlannerStayScope } | null {
  if (plannerTripKey(previousTrip) === plannerTripKey(nextTrip)) return null;
  if (!graph) return null;
  if (!hasPlannerStaysInTrip(archive, previousTrip, travelerId)) return null;
  const stays = buildPlannerStays(plan, nextTrip, archive, graph, previousTrip);
  if (!stays) return null;
  return { stays, scope: { trip: nextTrip, previousTrip, travelerId } };
}

export function isStayInPlannerScope(stay: Stay, trip: Trip, travelerId: string): boolean {
  return (
    stay.status === 'planned' &&
    stay.kind !== 'transit' &&
    stay.travelerId === travelerId &&
    belongsToPlannerTrip(stay, trip)
  );
}

function sameCities(
  left: readonly CityLocation[] | undefined,
  right: readonly CityLocation[] | undefined,
) {
  const a = left ?? [];
  const b = right ?? [];
  return (
    a.length === b.length &&
    a.every(
      (city, index) =>
        city.id === b[index].id && city.name === b[index].name && city.english === b[index].english,
    )
  );
}

/** Keeps planner ownership only when manual edits did not touch planner-managed fields. */
export function nextStaySource(existing: Stay | undefined, next: Stay): 'trip-planner' | undefined {
  if (!existing || existing.source !== 'trip-planner') return undefined;
  if (existing.status !== 'planned' || next.status !== 'planned') return undefined;
  if (existing.travelerId !== next.travelerId) return undefined;
  if (existing.jurisdictionId !== next.jurisdictionId) return undefined;
  if (existing.entryOn !== next.entryOn || existing.exitOn !== next.exitOn) return undefined;
  if ((existing.kind ?? 'visit') !== (next.kind ?? 'visit')) return undefined;
  if (!sameCities(existing.cities, next.cities)) return undefined;
  return 'trip-planner';
}

/** A planner-generated stay that was manually detached from planner ownership. */
export function shouldDetachPlannerStop(existing: Stay | undefined, next: Stay): boolean {
  return (
    existing?.source === 'trip-planner' &&
    existing.status === 'planned' &&
    next.source !== 'trip-planner' &&
    existing.travelerId === next.travelerId &&
    existing.jurisdictionId === next.jurisdictionId
  );
}

/** Marker written onto a planner-generated stay once manual edits detach it. */
export function detachedPlannerMarker(existing: Stay | undefined, trip: Trip): string | undefined {
  if (!existing || existing.source !== 'trip-planner') return undefined;
  if (existing.plannerTrip) return existing.plannerTrip;
  return tripError(trip) ? undefined : plannerTripKey(trip);
}

/** Stop code to remove from the local plan when a current-trip planner stay is detached. */
export function detachedPlannerStopCode(
  existing: Stay | undefined,
  next: Stay,
  trip: Trip,
  travelerId: string,
): string | undefined {
  if (!existing || !shouldDetachPlannerStop(existing, next)) return undefined;
  if (!isPlannerStayInTripScope(existing, trip, travelerId)) return undefined;
  const destination = findDestination(existing.jurisdictionId);
  const code = (destination?.parentCode ?? existing.jurisdictionId).toUpperCase();
  return code || undefined;
}

export function plannerStopDateOverrides(
  stops: readonly string[],
  trip: Trip,
): Record<string, { entryOn: string; exitOn: string }> | undefined {
  if (stops.length === 0 || tripError(trip)) return undefined;
  const dates = plannerStopDates(trip, stops.length);
  const map: Record<string, { entryOn: string; exitOn: string }> = {};
  stops.forEach((code, index) => {
    map[code] = dates[index];
    regionalDestinations.forEach((region) => {
      if (region.parentCode === code) map[region.code] = dates[index];
    });
  });
  return map;
}

/** Replaces planner-owned planned stays while preserving actual trips converted from a plan. */
export function mergePlannerStays(
  existing: readonly Stay[],
  planned: readonly Stay[],
  scope?: PlannerStayScope,
): Stay[] {
  const replaced = new Set(planned.map((stay) => stay.id));
  return [
    ...existing.filter((stay) => {
      if (isPlannerPlannedStay(stay) && matchesScope(stay, scope)) return false;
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
  trip?: Trip,
  travelerId?: string,
): TripPlan {
  if (trip !== undefined && tripError(trip)) return { origin, stops: [], cities: {} };
  const traveler = travelerId ?? plannerTravelerId(archive);
  const stays = archive.stays
    .filter((stay) => {
      if (stay.status !== 'planned' || stay.kind === 'transit') return false;
      if (trip !== undefined && !belongsToPlannerTrip(stay, trip)) return false;
      if ((trip !== undefined || travelerId !== undefined) && stay.travelerId !== traveler)
        return false;
      return true;
    })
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
