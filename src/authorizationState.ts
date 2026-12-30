import type { Stay } from './model/v2';
import { singleEntryUsed } from './travelHistory';
import type { Destination, Passport, Trip, Validity, Visa } from './domain';
import { getValidity } from './domain';
import { resolveVisaType } from './visaTypes';
import { getMapEligibility } from './mapEligibility';
import { visaMatchesDestination } from './schengen';
import { thirdCountryRule } from './thirdCountryVisas';

export type AuthorizationState = Validity['state'] | 'used' | 'unrecognized';
export function authorizationState(
  visa: Visa,
  today: string,
  threshold = 30,
  stays: readonly Stay[] = [],
): AuthorizationState {
  const validity = getValidity(visa, today, threshold);
  if (validity.state === 'expired') return 'expired';
  if (
    visa.entries === 'used' ||
    (visa.entries === 'single' &&
      singleEntryUsed(stays, visa.id, visa.passportId, today, undefined, {
        destinationId: visa.destination,
        typeId: resolveVisaType(visa)?.id ?? visa.typeId ?? null,
        scopeIds: visa.schengenCountries ?? null,
      }))
  )
    return 'used';
  if (!resolveVisaType(visa)) return 'unrecognized';
  return validity.state;
}
export function isCurrentAuthorization(
  visa: Visa,
  today: string,
  threshold = 30,
  stays: readonly Stay[] = [],
): boolean {
  const state = authorizationState(visa, today, threshold, stays);
  return state === 'valid' || state === 'soon';
}
export const AUTHORIZATION_STATE_LABELS: Readonly<Record<AuthorizationState, string>> = {
  valid: '日期有效',
  soon: '即将到期',
  expired: '已过期',
  future: '尚未生效',
  incomplete: '日期待完善',
  used: '次数已用完',
  unrecognized: '类型待确认',
};

// Count each bound credential once, including credentials usable through another issuer's route.
export function usableAuthorizationIds(
  destinations: readonly Destination[],
  passports: readonly Passport[],
  visas: Visa[],
  trip: Trip,
): Set<string> {
  const documents = new Map(passports.map((passport) => [passport.id, passport]));
  const usable = new Set<string>();
  for (const visa of visas) {
    const passport = documents.get(visa.passportId);
    if (!passport || visa.isDemo || !resolveVisaType(visa)) continue;
    for (const destination of destinations) {
      if (
        !visaMatchesDestination(visa, destination) &&
        !(trip.purpose === 'tourism' && thirdCountryRule(destination, visa))
      )
        continue;
      if (getMapEligibility(destination, passport, [visa], trip, true).visa?.id === visa.id) {
        usable.add(visa.id);
        break;
      }
    }
  }
  return usable;
}
