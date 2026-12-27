import { ORIGIN_CITIES } from './referenceData';

export const TRIP_PLAN_KEY = 'visamap:trip-planner:v1';

export interface TripPlan {
  origin: string;
  stops: string[];
  cities: Record<string, string>;
}

export function emptyTripPlan(): TripPlan {
  return { origin: ORIGIN_CITIES[0].code, stops: [], cities: {} };
}

function normalize(value: unknown): TripPlan {
  if (!value || typeof value !== 'object') return emptyTripPlan();
  const raw = value as { origin?: unknown; stops?: unknown; cities?: unknown };
  const origin =
    typeof raw.origin === 'string' && ORIGIN_CITIES.some((city) => city.code === raw.origin)
      ? raw.origin
      : emptyTripPlan().origin;
  const stops = Array.isArray(raw.stops)
    ? Array.from(
        new Set(
          raw.stops.filter(
            (code): code is string => typeof code === 'string' && /^[A-Z]{2,3}$/.test(code),
          ),
        ),
      )
    : [];
  const cities: Record<string, string> = {};
  if (raw.cities && typeof raw.cities === 'object') {
    for (const code of stops) {
      const city = (raw.cities as Record<string, unknown>)[code];
      if (typeof city === 'string' && city) cities[code] = city;
    }
  }
  return { origin, stops, cities };
}

export function loadTripPlan(): TripPlan {
  try {
    const raw = localStorage.getItem(TRIP_PLAN_KEY);
    return raw ? normalize(JSON.parse(raw)) : emptyTripPlan();
  } catch {
    return emptyTripPlan();
  }
}

export function saveTripPlan(plan: TripPlan): void {
  try {
    localStorage.setItem(TRIP_PLAN_KEY, JSON.stringify(plan));
  } catch {
    // Local storage unavailable: the plan still works for this session.
  }
}

/** Removes a stop when its planned stay is deleted from 旅迹. */
export function removeStopFromTripPlan(code: string): TripPlan {
  const plan = loadTripPlan();
  const normalized = code.toUpperCase();
  if (!plan.stops.includes(normalized)) return plan;
  const cities = { ...plan.cities };
  delete cities[normalized];
  const next = { ...plan, stops: plan.stops.filter((stop) => stop !== normalized), cities };
  saveTripPlan(next);
  return next;
}

/** Used by the destination detail panel before navigating to the planner. */
export function addStopToTripPlan(code: string): TripPlan {
  const plan = loadTripPlan();
  const normalized = code.toUpperCase();
  if (plan.stops.includes(normalized)) return plan;
  const next = { ...plan, stops: [...plan.stops, normalized] };
  saveTripPlan(next);
  return next;
}
