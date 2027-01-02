/** 旧版单目的地入境路径枚举器（保留用于规则单元测试回归） */
import type { Destination, Eligibility, Passport, Trip, Visa } from './domain';
import { getMapEligibility } from './mapEligibility';
import { visaMatchesDestination } from './schengen';
import { thirdCountryRule } from './thirdCountryVisas';

// Transitional adapter for the local prototype. The backend will return these
// paths directly; this file adds no country-specific policy branches.
export interface EntryPath {
  id: string;
  kind: 'travel-document' | 'document-and-authorization';
  documentId: string;
  authorizationId?: string;
  usable: boolean;
  enabled: boolean;
  result: Eligibility;
}

// Preserve user ordering within each group and never mutate the source archive.
export function prioritizeUsable<T>(items: readonly T[], isUsable: (item: T) => boolean): T[] {
  const usable: T[] = [];
  const remaining: T[] = [];
  for (const item of items) (isUsable(item) ? usable : remaining).push(item);
  return [...usable, ...remaining];
}

export function getEntryPaths(
  destination: Destination,
  passport: Passport,
  visas: Visa[],
  trip: Trip,
  includeVisas: boolean,
): EntryPath[] {
  const baseline = getMapEligibility(destination, passport, [], trip, false);
  const documentPath: EntryPath = {
    id: `document:${passport.id}:${destination.code}`,
    kind: 'travel-document',
    documentId: passport.id,
    usable: baseline.status === 'free',
    enabled: true,
    result: baseline,
  };
  const authorizationPaths = visas
    .filter(
      (visa) =>
        !visa.isDemo &&
        visa.passportId === passport.id &&
        (visaMatchesDestination(visa, destination) ||
          (trip.purpose === 'tourism' && !!thirdCountryRule(destination, visa))),
    )
    .map((visa): EntryPath => {
      const result = getMapEligibility(destination, passport, [visa], trip, true);
      return {
        id: `authorization:${visa.id}:${destination.code}`,
        kind: 'document-and-authorization',
        documentId: passport.id,
        authorizationId: visa.id,
        usable: result.visa?.id === visa.id,
        enabled: trip.purpose !== 'tourism' || includeVisas,
        result,
      };
    });
  return [documentPath, ...authorizationPaths];
}
