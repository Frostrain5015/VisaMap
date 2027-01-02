/** 旧版多证件综合地图可达性计算器（保留用于回归测试） */
import type { Destination, Eligibility, Passport, Trip, Visa, NonTourismStatus } from './domain';
import { getEligibility, TRAVEL_PURPOSES, visaSupportsPurpose, STATUS } from './domain';
import { travelDocumentApplies } from './regionalTravel';
import { visaMatchesDestination } from './schengen';

// A union of independently validated document routes. Never pool authorizations.
const MAP_PRIORITY: readonly Eligibility['status'][] = [
  'home',
  'owned',
  'free',
  'study',
  'work',
  'business',
  'visit',
  'arrival',
  'eta',
  'permit',
  'required',
  'unknown',
];
export function getCombinedMapEligibility(
  destination: Destination,
  passports: readonly Passport[],
  visas: Visa[],
  trip: Trip,
  includeVisas: boolean,
): Eligibility {
  const results = passports.map((passport) =>
    getMapEligibility(destination, passport, visas, trip, includeVisas),
  );
  for (const status of MAP_PRIORITY) {
    const result = results.find((candidate) => candidate.status === status);
    if (result) return result;
  }
  return { status: 'unknown', label: '请选择旅行证件', checks: [], reasons: [] };
}

export function getMapEligibility(
  destination: Destination,
  passport: Passport,
  visas: Visa[],
  trip: Trip,
  includeVisas: boolean,
): Eligibility {
  if (!travelDocumentApplies(destination, passport))
    return getEligibility(destination, passport, [], trip, false);
  if (destination.code === passport.issuer)
    return { status: 'home', label: STATUS.home.label, checks: [], reasons: [] };
  if (trip.purpose === 'tourism')
    return getEligibility(destination, passport, visas, trip, includeVisas);
  const reasons: string[] = [];
  // Evaluate each recorded purpose independently, without applying tourist policy defaults.
  for (const visa of visas) {
    if (
      visa.isDemo ||
      visa.passportId !== passport.id ||
      !visaMatchesDestination(visa, destination)
    )
      continue;
    for (const purpose of TRAVEL_PURPOSES.filter((value) => value !== 'tourism')) {
      if (!visaSupportsPurpose(visa, purpose)) continue;
      const result = getEligibility(
        { ...destination, base: 'required', policy: undefined },
        passport,
        [visa],
        { ...trip, purpose },
        true,
      );
      if (result.visa) {
        const status: NonTourismStatus =
          purpose === 'study'
            ? 'study'
            : purpose === 'work' || purpose === 'residence'
              ? 'work'
              : purpose === 'business'
                ? 'business'
                : 'visit';
        return { ...result, status, label: STATUS[status].label };
      }
      reasons.push(...result.reasons);
    }
  }
  return {
    status: 'unknown',
    label: '暂无可用的非旅游签证',
    checks: [],
    reasons: [...new Set(reasons)],
  };
}

export function visaSupportsMapPurpose(visa: Visa, trip: Trip): boolean {
  return trip.purpose === 'tourism'
    ? visaSupportsPurpose(visa, 'tourism')
    : TRAVEL_PURPOSES.some(
        (purpose) => purpose !== 'tourism' && visaSupportsPurpose(visa, purpose),
      );
}
