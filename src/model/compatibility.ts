/** v2 工作区模型向 v1 归档结构的兼容投影工具 */
import type { AppData, Passport, Visa } from '../domain';
import { isTravelPurpose, parseAppData, PASSPORT_NAME_BY_TYPE } from '../domain';
import { findVisaType } from '../visaTypes';
import type { ArchiveV2 } from './v2';

/** Compatibility projection only. Full V2 data travels with it so unknown types are never dropped. */
export function projectArchiveV1(archive: ArchiveV2): AppData | null {
  const passports: Passport[] = archive.documents
    .filter((d) => d.state !== 'archived' && ['ordinary', 'hkmo'].includes(d.typeId))
    .map((d) => ({
      id: d.id,
      issuer: d.issuerId,
      type: d.typeId as Passport['type'],
      name: PASSPORT_NAME_BY_TYPE[d.typeId as Passport['type']],
      identifier: d.identifier,
      expiresOn: d.validUntil,
      ...(d.issuedOn ? { issuedOn: d.issuedOn } : {}),
      ...(archive.travelers.find((t) => t.id === d.travelerId)?.birthOn
        ? { birthOn: archive.travelers.find((t) => t.id === d.travelerId)!.birthOn! }
        : {}),
    }));
  if (!passports.length || !isTravelPurpose(archive.preferences.trip.purposeId)) return null;
  const visas: Visa[] = archive.authorizations
    .filter((a) => a.state !== 'archived' && passports.some((d) => d.id === a.boundDocumentId))
    .map((a) => {
      const type = a.typeId ? findVisaType(a.typeId) : undefined;
      const purpose: Visa['purpose'] =
        a.purposeIds.includes('tourism') && a.purposeIds.includes('business')
          ? 'both'
          : isTravelPurpose(a.purposeIds[0])
            ? a.purposeIds[0]
            : 'other';
      const qualifier = archive.facts.find(
        (f) =>
          f.authorizationId === a.id &&
          f.code === 'authorization.qualifier:' + a.typeId &&
          typeof f.value === 'boolean',
      );
      return {
        id: a.id,
        passportId: a.boundDocumentId,
        destination: a.destinationId,
        name: a.label,
        startsOn: a.validFrom ?? '',
        expiresOn: a.validUntil,
        entries: a.usageState === 'exhausted' ? 'used' : a.entryAllowance,
        purpose,
        maxStay: a.perEntryStayDays,
        notes: a.notes,
        ...(type ? { typeId: type.id } : {}),
        issuer: a.issuerId ?? undefined,
        ...(a.issuedOn ? { issuedOn: a.issuedOn } : {}),
        ...(a.scopeIds ? { schengenCountries: a.scopeIds } : {}),
        ...(qualifier ? { entryPermission: qualifier.value as boolean } : {}),
        ...(a.initialEntryDeadlineOn ? { initialEntryDeadlineOn: a.initialEntryDeadlineOn } : {}),
        ...(a.firstEnteredOn ? { firstEnteredOn: a.firstEnteredOn } : {}),
        ...(a.legacy?.category ? { category: a.legacy.category } : {}),
        isDemo: a.state === 'demo',
        kind: type?.kind,
      };
    });
  const defaultId = passports.some((d) => d.id === archive.preferences.defaultDocumentId)
    ? archive.preferences.defaultDocumentId!
    : passports[0].id;
  return parseAppData({
    version: 1,
    normalized: archive,
    passports,
    visas,
    defaultPassportId: defaultId,
    selectedPassportIds: archive.preferences.selectedDocumentIds.filter((id) =>
      passports.some((d) => d.id === id),
    ),
    includeVisas: archive.preferences.includeAuthorizations,
    trip: {
      startsOn: archive.preferences.trip.entryOn,
      endsOn: archive.preferences.trip.exitOn,
      purpose: archive.preferences.trip.purposeId,
    },
    reminders: archive.preferences.reminders,
  });
}
