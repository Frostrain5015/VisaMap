/** 签证与免签政策有效期窗口（起止日期与滚动自然月）计算工具 */
import type { Destination, Trip, Passport } from './domain';

// Entry windows govern the arrival day; an authorised stay may finish after the promotion.
export function destinationForTrip(
  destination: Destination,
  trip: Trip,
  passport?: Passport,
): Destination {
  const policy = destination.policy;
  const ageRule = policy?.ageVisaFree;
  if (
    ageRule &&
    passport?.issuer === 'CN' &&
    passport.type === 'ordinary' &&
    passport.birthOn &&
    trip.purpose === 'tourism' &&
    trip.startsOn >= ageRule.validFrom
  ) {
    const birthday = new Date(`${passport.birthOn}T00:00:00Z`);
    const entry = new Date(`${trip.startsOn}T00:00:00Z`);
    const stay = (Date.parse(trip.endsOn) - Date.parse(trip.startsOn)) / 86400000 + 1;
    if (
      Number.isFinite(birthday.getTime()) &&
      birthday.toISOString().slice(0, 10) === passport.birthOn &&
      Number.isFinite(entry.getTime()) &&
      birthday <= entry
    ) {
      const beforeBirthday =
        entry.getUTCMonth() < birthday.getUTCMonth() ||
        (entry.getUTCMonth() === birthday.getUTCMonth() &&
          entry.getUTCDate() < birthday.getUTCDate());
      const age = entry.getUTCFullYear() - birthday.getUTCFullYear() - (beforeBirthday ? 1 : 0);
      if (age >= ageRule.minAge && stay > 0 && stay <= ageRule.stay) {
        return {
          ...destination,
          base: 'free',
          stay: ageRule.stay,
          description: ageRule.note,
          policy: {
            ...policy,
            base: 'free',
            stay: ageRule.stay,
            minPassportMonths: null,
            validFrom: ageRule.validFrom,
            tourismReminders: [ageRule.note],
            tourismCredentialNotes: [{ text: ageRule.note, target: 'passport', stage: 'all' }],
          },
        };
      }
    }
  }
  const stayMonths =
    policy?.stayMonths ?? (policy?.base === 'arrival' ? policy.arrivalStayMonths : undefined);
  if (policy && stayMonths && policy.purposes.includes(trip.purpose)) {
    const entry = new Date(`${trip.startsOn}T00:00:00Z`);
    if (Number.isFinite(entry.getTime())) {
      const day = entry.getUTCDate();
      entry.setUTCDate(1);
      entry.setUTCMonth(entry.getUTCMonth() + stayMonths);
      const last = new Date(
        Date.UTC(entry.getUTCFullYear(), entry.getUTCMonth() + 1, 0),
      ).getUTCDate();
      entry.setUTCDate(Math.min(day, last));
      const days = (entry.getTime() - Date.parse(trip.startsOn)) / 86400000;
      return { ...destination, stay: days, policy: { ...policy, stay: days } };
    }
  }
  if (policy?.base === 'free' && destination.base === 'free') return destination;
  const stay = (Date.parse(trip.endsOn) - Date.parse(trip.startsOn)) / 86400000 + 1;
  const window = policy?.entryVisaFreeWindows?.find(
    (item) =>
      trip.purpose === 'tourism' &&
      trip.startsOn >= item.startsOn &&
      trip.startsOn <= item.endsOn &&
      stay > 0 &&
      stay <= item.stay,
  );
  if (!policy || !window) return destination;
  return {
    ...destination,
    base: 'free',
    stay: window.stay,
    description: window.note,
    policy: {
      ...policy,
      base: 'free',
      stay: window.stay,
      validFrom: null,
      validUntil: null,
      description: window.note,
      tourismReminders: [...(policy.tourismReminders ?? []), window.note],
      tourismCredentialNotes: [
        ...(policy.tourismCredentialNotes ?? []),
        { text: window.note, target: 'passport', stage: 'all' },
      ],
    },
  };
}
