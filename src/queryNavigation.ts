import type { AppData, Trip, Visa } from './domain';
import { visaSupportsMapPurpose } from './mapEligibility';
import { resolveVisaType } from './visaTypes';

export function queryForAuthorization(
  data: AppData,
  visa: Visa,
): {
  selectedPassportIds: string[];
  includeVisas: boolean;
  trip: Trip;
} {
  if (!data.passports.some((document) => document.id === visa.passportId))
    throw new Error('授权缺少所属旅行证件');
  const type = resolveVisaType(visa);
  const purpose = visaSupportsMapPurpose(visa, data.trip)
    ? data.trip.purpose
    : visa.purpose !== 'both' && type?.purposes.includes(visa.purpose)
      ? visa.purpose
      : (type?.purposes[0] ?? data.trip.purpose);
  return {
    selectedPassportIds: [visa.passportId],
    includeVisas: true,
    trip: { ...data.trip, purpose },
  };
}
