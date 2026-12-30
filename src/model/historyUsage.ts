import { isSchengenCountry } from '../schengenCatalog';
import { thirdCountryVisaRules } from '../thirdCountryVisas';
import { findVisaType } from '../visaTypes';
import type { Authorization, Stay } from './v2';

export type AuthorizationTarget = Pick<Authorization, 'destinationId' | 'typeId' | 'scopeIds'> & {
  documentTypeId?: string | null;
};

/** Whether an authorization can be used for a stay in the given destination (incl. Schengen and third-country visa routes). */
export function authorizationMatchesJurisdiction(
  authorization: AuthorizationTarget,
  jurisdictionId: string,
  documentTypeId?: string | null,
  options?: { thirdCountry?: boolean },
): boolean {
  const base = jurisdictionId.split('-')[0];
  const matches = (code: string) => code === jurisdictionId || code === base;
  const type = findVisaType(authorization.typeId ?? undefined);
  const issuer = type?.destination ?? authorization.destinationId;
  if (options?.thirdCountry !== false && (documentTypeId === undefined || documentTypeId === 'ordinary')) {
    const accepted = thirdCountryVisaRules.some((rule) => {
      if (!matches(rule.destination) || rule.issuer !== issuer) return false;
      if (rule.allowedTypeIds)
        return authorization.typeId != null && rule.allowedTypeIds.includes(authorization.typeId);
      if (!type || rule.excludedCodes.includes(type.code)) return false;
      return type.kind === 'visa' || (type.kind === 'residence' && rule.acceptResidence === true);
    });
    if (accepted) return true;
  }
  if (authorization.destinationId === 'SCH' || type?.destination === 'SCH') {
    if (type?.id === 'SCH:C' || type?.id === 'SCH:C-LTV') {
      if (authorization.scopeIds && authorization.scopeIds.length > 0) {
        return isSchengenCountry(base) && authorization.scopeIds.some(matches);
      }
      return type.id === 'SCH:C' && isSchengenCountry(base);
    }
    if (type?.shortVisitDestinations?.some(matches)) return true;
    return !type && isSchengenCountry(base);
  }
  if (!matches(authorization.destinationId)) return false;
  if (authorization.scopeIds && authorization.scopeIds.length > 0 && !authorization.scopeIds.some(matches)) {
    return false;
  }
  return true;
}

/** Historical entry consumption is derived, so correcting history restores the result. */
export function singleEntryUsed(
  stays: readonly Stay[],
  authorizationId: string,
  documentId: string,
  on: string,
  before?: string,
  authorization?: AuthorizationTarget,
): boolean {
  return stays.some(
    (s) =>
      s.authorizationId === authorizationId &&
      s.documentId === documentId &&
      s.usesAuthorizationEntry === true &&
      s.status !== 'planned' &&
      s.entryOn <= on &&
      (!before || s.entryOn < before) &&
      (!authorization ||
        authorizationMatchesJurisdiction(
          authorization,
          s.jurisdictionId,
          authorization.documentTypeId,
          { thirdCountry: false },
        )),
  );
}
