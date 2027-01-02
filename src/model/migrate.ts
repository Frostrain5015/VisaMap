/** v1 本地归档到 v2 工作区模型的数据结构迁移器 */
import type { AppData } from '../domain';
import { resolveVisaType, findVisaType } from '../visaTypes';
import type { ArchiveV2 } from './v2';
import { parseArchiveV2 } from './v2';

/** Deterministic, lossless identity migration. Never mint new documents to repair orphans. */
export function migrateArchiveV1(data: AppData): ArchiveV2 {
  const warnings: string[] = [];
  const birthdays = [
    ...new Set(data.passports.map((p) => p.birthOn).filter((date) => date !== undefined)),
  ];
  if (birthdays.length > 1)
    warnings.push('旧证件记录的出生日期不一致；已保留原档，旅客出生日期待确认。');
  const previous = data.normalized;
  const travelerId =
    previous?.documents.find((d) => d.id === previous.preferences.defaultDocumentId)?.travelerId ??
    previous?.travelers[0]?.id ??
    'traveler-primary';
  const normalized: ArchiveV2 = {
    version: 2,
    travelers: [
      {
        id: travelerId,
        label: '本人',
        nationalityIds: ['CN'],
        birthOn: birthdays.length === 1 ? birthdays[0]! : null,
      },
    ],
    documents: data.passports.map((d) => ({
      id: d.id,
      travelerId: previous?.documents.find((p) => p.id === d.id)?.travelerId ?? travelerId,
      typeId: d.type,
      issuerId: d.issuer,
      label: d.name,
      identifier: d.identifier ?? '',
      issuedOn: d.issuedOn ?? null,
      validFrom: previous?.documents.find((p) => p.id === d.id)?.validFrom ?? null,
      validUntil: d.expiresOn,
      state: previous?.documents.find((p) => p.id === d.id)?.state ?? 'active',
      rowVersion: 1,
    })),
    authorizations: data.visas.map((a) => {
      const type = resolveVisaType(a);
      if (!type) warnings.push(`授权${a.id}的类型未识别，保留待确认。`);
      return {
        id: a.id,
        travelerId:
          previous?.documents.find((p) => p.id === a.passportId)?.travelerId ?? travelerId,
        boundDocumentId: a.passportId,
        typeId: type?.id ?? null,
        issuerId: a.issuer ?? type?.issuer ?? null,
        destinationId: a.destination,
        label: a.name,
        issuedOn: a.issuedOn ?? null,
        validFrom: a.startsOn || null,
        validUntil: a.expiresOn,
        entryAllowance:
          a.entries === 'used'
            ? (previous?.authorizations.find((p) => p.id === a.id)?.entryAllowance ?? 'single')
            : a.entries,
        usageState:
          a.entries === 'used'
            ? 'exhausted'
            : previous?.authorizations.find((p) => p.id === a.id)?.usageState === 'unknown'
              ? 'unknown'
              : 'available',
        perEntryStayDays: a.maxStay,
        purposeIds: a.purpose === 'both' ? ['tourism', 'business'] : [a.purpose],
        scopeIds: a.schengenCountries ?? null,
        initialEntryDeadlineOn: a.initialEntryDeadlineOn ?? null,
        firstEnteredOn: a.firstEnteredOn ?? null,
        state: a.isDemo
          ? 'demo'
          : (previous?.authorizations.find((p) => p.id === a.id)?.state ??
            (type ? 'active' : 'unverified')),
        rowVersion: 1,
        notes: a.notes,
        legacy: {
          ...(a.category ? { category: a.category } : {}),
          ...(a.kind ? { kind: a.kind } : {}),
          ...(a.isDemo !== undefined ? { isDemo: a.isDemo } : {}),
          entries: a.entries,
        },
      };
    }),
    facts: data.visas
      .filter((a) => a.entryPermission !== undefined)
      .map((a) => ({
        id: `legacy-qualifier:${a.id}`,
        code: `authorization.qualifier:${resolveVisaType(a)?.id ?? 'unrecognized'}`,
        travelerId:
          previous?.documents.find((p) => p.id === a.passportId)?.travelerId ?? travelerId,
        documentId: a.passportId,
        authorizationId: a.id,
        routeId: null,
        entryOn: null,
        exitOn: null,
        value: a.entryPermission!,
      })),
    stays: [],
    historyCoverage: [],
    preferences: {
      defaultDocumentId: data.defaultPassportId,
      selectedDocumentIds: data.selectedPassportIds ?? [data.defaultPassportId],
      includeAuthorizations: data.includeVisas,
      trip: { entryOn: data.trip.startsOn, exitOn: data.trip.endsOn, purposeId: data.trip.purpose },
      reminders: data.reminders,
    },
    migration: { sourceVersion: 1, warnings },
  };
  if (previous) {
    normalized.travelers = previous.travelers.some((t) => t.id === travelerId)
      ? previous.travelers.map((t) =>
          t.id === travelerId
            ? { ...t, birthOn: birthdays.length === 1 ? birthdays[0]! : t.birthOn }
            : t,
        )
      : [...previous.travelers, ...normalized.travelers];
    // Existing normalized instances outside the compatibility editor remain intact.
    const visibleTypes = new Set(['ordinary', 'hkmo']);
    const newDocs = new Set(normalized.documents.map((d) => d.id));
    normalized.documents.push(
      ...previous.documents
        .filter((d) => !newDocs.has(d.id))
        .map((d) => (visibleTypes.has(d.typeId) ? { ...d, state: 'archived' as const } : d)),
    );
    const newAuth = new Set(normalized.authorizations.map((a) => a.id));
    normalized.authorizations.push(
      ...previous.authorizations
        .filter((a) => !newAuth.has(a.id))
        .map((a) =>
          a.typeId && findVisaType(a.typeId) ? { ...a, state: 'archived' as const } : a,
        ),
    );
    normalized.facts = [
      ...previous.facts.filter((f) => !f.id.startsWith('legacy-qualifier:')),
      ...normalized.facts,
    ];
    normalized.stays = previous.stays;
    normalized.historyCoverage = previous.historyCoverage;
    normalized.migration = previous.migration;
  }
  // The primary document is also the residence anchor; keep legacy storage fields aligned.
  const primary = normalized.documents.find((document) => document.id === data.defaultPassportId);
  if (primary && primary.typeId !== 'hkmo') {
    normalized.travelers = normalized.travelers.map((traveler) =>
      traveler.id === primary.travelerId
        ? { ...traveler, residenceDocumentId: primary.id }
        : traveler,
    );
  }
  const checked = parseArchiveV2(normalized);
  if (!checked) throw new Error('Legacy archive has invalid identities or bindings');
  return checked;
}
