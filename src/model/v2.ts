/** Public archive contract. Catalog identifiers are data, not country/type enums. */
export type InstanceState = 'active' | 'archived' | 'revoked' | 'unverified' | 'demo';
export interface Traveler {
  id: string;
  label: string;
  nationalityIds: string[];
  birthOn: string | null;
  residenceDocumentId?: string | null;
}
export interface TravelDocument {
  id: string;
  travelerId: string;
  typeId: string;
  issuerId: string;
  label: string;
  identifier: string;
  issuedOn: string | null;
  validFrom: string | null;
  validUntil: string;
  state: InstanceState;
  rowVersion: number;
}
export interface Authorization {
  id: string;
  travelerId: string;
  boundDocumentId: string;
  typeId: string | null;
  issuerId: string | null;
  destinationId: string;
  label: string;
  issuedOn: string | null;
  validFrom: string | null;
  validUntil: string;
  entryAllowance: 'single' | 'multiple';
  usageState: 'available' | 'exhausted' | 'unknown';
  perEntryStayDays: number | null;
  purposeIds: string[];
  scopeIds: string[] | null;
  initialEntryDeadlineOn: string | null;
  firstEnteredOn: string | null;
  state: InstanceState;
  rowVersion: number;
  notes: string;
  legacy: { category?: string; kind?: string; isDemo?: boolean; entries?: string } | null;
}
export interface TravelFact {
  id: string;
  code: string;
  travelerId: string;
  documentId: string | null;
  authorizationId: string | null;
  routeId: string | null;
  entryOn: string | null;
  exitOn: string | null;
  value: boolean | string | number;
}
export interface CityLocation {
  id: string;
  name: string;
  english: string;
  countryId: string;
  longitude: number;
  latitude: number;
}
export interface Stay {
  id: string;
  travelerId: string;
  jurisdictionId: string;
  entryOn: string;
  exitOn: string;
  documentId?: string | null;
  authorizationId?: string | null;
  usesAuthorizationEntry?: boolean;
  status?: 'actual' | 'planned';
  kind?: 'visit' | 'transit';
  source?: 'trip-planner';
  plannerTrip?: string;
  title?: string;
  notes?: string;
  cities?: CityLocation[];
}
export interface HistoryCoverage {
  travelerId: string;
  territorySetId: string;
  from: string;
  until: string;
}
export interface ArchiveV2 {
  version: 2;
  travelers: Traveler[];
  documents: TravelDocument[];
  authorizations: Authorization[];
  facts: TravelFact[];
  stays: Stay[];
  historyCoverage: HistoryCoverage[];
  preferences: {
    defaultDocumentId: string | null;
    selectedDocumentIds: string[];
    includeAuthorizations: boolean;
    trip: { entryOn: string; exitOn: string; purposeId: string };
    reminders: { enabled: boolean; days: number[] };
  };
  migration: { sourceVersion: 1 | 2; warnings: string[] };
}

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function dateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const nullableDate = (value: unknown) => value === null || dateOnly(value);
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 128;
const text = (value: unknown, max = 300): value is string =>
  typeof value === 'string' && value.length <= max;
const ids = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length <= 300 &&
  value.every(id) &&
  new Set(value).size === value.length;
const state = (value: unknown) =>
  ['active', 'archived', 'revoked', 'unverified', 'demo'].includes(String(value));
const version = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function traveler(value: unknown): value is Traveler {
  return (
    object(value) &&
    id(value.id) &&
    text(value.label) &&
    ids(value.nationalityIds) &&
    nullableDate(value.birthOn) &&
    (value.residenceDocumentId === undefined ||
      value.residenceDocumentId === null ||
      id(value.residenceDocumentId))
  );
}
function document(value: unknown): value is TravelDocument {
  return (
    object(value) &&
    id(value.id) &&
    id(value.travelerId) &&
    id(value.typeId) &&
    id(value.issuerId) &&
    text(value.label) &&
    text(value.identifier, 80) &&
    nullableDate(value.issuedOn) &&
    nullableDate(value.validFrom) &&
    dateOnly(value.validUntil) &&
    (value.validFrom === null || value.validFrom <= value.validUntil) &&
    (value.issuedOn === null || value.issuedOn <= value.validUntil) &&
    state(value.state) &&
    version(value.rowVersion)
  );
}
function authorization(value: unknown): value is Authorization {
  return (
    object(value) &&
    id(value.id) &&
    id(value.travelerId) &&
    id(value.boundDocumentId) &&
    (value.typeId === null || id(value.typeId)) &&
    (value.issuerId === null || id(value.issuerId)) &&
    id(value.destinationId) &&
    text(value.label) &&
    text(value.notes, 10000) &&
    nullableDate(value.issuedOn) &&
    nullableDate(value.validFrom) &&
    dateOnly(value.validUntil) &&
    (value.validFrom === null || value.validFrom <= value.validUntil) &&
    ['single', 'multiple'].includes(String(value.entryAllowance)) &&
    ['available', 'exhausted', 'unknown'].includes(String(value.usageState)) &&
    (value.perEntryStayDays === null ||
      (typeof value.perEntryStayDays === 'number' &&
        Number.isInteger(value.perEntryStayDays) &&
        value.perEntryStayDays > 0 &&
        value.perEntryStayDays <= 3650)) &&
    ids(value.purposeIds) &&
    (value.scopeIds === null || ids(value.scopeIds)) &&
    nullableDate(value.initialEntryDeadlineOn) &&
    nullableDate(value.firstEnteredOn) &&
    state(value.state) &&
    version(value.rowVersion) &&
    (value.legacy === null ||
      (object(value.legacy) &&
        Object.entries(value.legacy).every(([key, field]) =>
          ['category', 'kind', 'entries'].includes(key)
            ? text(field, 80)
            : key === 'isDemo' && typeof field === 'boolean',
        )))
  );
}
function fact(value: unknown): value is TravelFact {
  return (
    object(value) &&
    id(value.id) &&
    id(value.code) &&
    id(value.travelerId) &&
    (value.documentId === null || id(value.documentId)) &&
    (value.authorizationId === null || id(value.authorizationId)) &&
    (value.routeId === null || id(value.routeId)) &&
    nullableDate(value.entryOn) &&
    nullableDate(value.exitOn) &&
    (typeof value.value === 'boolean' ||
      text(value.value, 1000) ||
      (typeof value.value === 'number' && Number.isFinite(value.value)))
  );
}
export function isCityLocation(value: unknown): value is CityLocation {
  return (
    object(value) &&
    id(value.id) &&
    text(value.name, 200) &&
    value.name.length > 0 &&
    text(value.english, 200) &&
    typeof value.countryId === 'string' &&
    /^[A-Z]{2}$/.test(value.countryId) &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.longitude) &&
    Math.abs(value.longitude) <= 180 &&
    typeof value.latitude === 'number' &&
    Number.isFinite(value.latitude) &&
    Math.abs(value.latitude) <= 90
  );
}
function stay(value: unknown): value is Stay {
  return (
    object(value) &&
    id(value.id) &&
    id(value.travelerId) &&
    id(value.jurisdictionId) &&
    dateOnly(value.entryOn) &&
    dateOnly(value.exitOn) &&
    value.exitOn >= value.entryOn &&
    (value.documentId === undefined || value.documentId === null || id(value.documentId)) &&
    (value.authorizationId === undefined ||
      value.authorizationId === null ||
      id(value.authorizationId)) &&
    (value.usesAuthorizationEntry === undefined ||
      typeof value.usesAuthorizationEntry === 'boolean') &&
    (value.status === undefined || ['actual', 'planned'].includes(String(value.status))) &&
    (value.kind === undefined || ['visit', 'transit'].includes(String(value.kind))) &&
    (value.source === undefined || value.source === 'trip-planner') &&
    (value.plannerTrip === undefined ||
      (typeof value.plannerTrip === 'string' &&
        /^\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/.test(value.plannerTrip))) &&
    (value.title === undefined || text(value.title, 200)) &&
    (value.notes === undefined || text(value.notes, 3000)) &&
    (value.cities === undefined ||
      (Array.isArray(value.cities) &&
        value.cities.length <= 100 &&
        value.cities.every(isCityLocation) &&
        (!/^[A-Z]{2}(?:-.+)?$/.test(String(value.jurisdictionId)) ||
          value.cities.every(
            (city) => city.countryId === String(value.jurisdictionId).split('-')[0],
          )) &&
        new Set(value.cities.map((city) => city.id)).size === value.cities.length)) &&
    (!value.usesAuthorizationEntry || (id(value.authorizationId) && id(value.documentId)))
  );
}
export function parseStay(value: unknown): Stay | null {
  return stay(value) ? value : null;
}
function coverage(value: unknown): value is HistoryCoverage {
  return (
    object(value) &&
    id(value.travelerId) &&
    id(value.territorySetId) &&
    dateOnly(value.from) &&
    dateOnly(value.until) &&
    value.until >= value.from
  );
}
function records<T>(
  value: unknown,
  guard: (item: unknown) => item is T,
  max: number,
): value is T[] {
  return Array.isArray(value) && value.length <= max && value.every(guard);
}
export function parseArchiveV2(value: unknown): ArchiveV2 | null {
  if (
    !object(value) ||
    value.version !== 2 ||
    !records(value.travelers, traveler, 20) ||
    !value.travelers.length ||
    !records(value.documents, document, 100) ||
    !records(value.authorizations, authorization, 1000) ||
    !records(value.facts, fact, 2000) ||
    !records(value.stays, stay, 2000) ||
    !records(value.historyCoverage, coverage, 500) ||
    !object(value.preferences) ||
    !object(value.migration)
  )
    return null;
  const p = value.preferences;
  if (
    (p.defaultDocumentId !== null && !id(p.defaultDocumentId)) ||
    !ids(p.selectedDocumentIds) ||
    typeof p.includeAuthorizations !== 'boolean' ||
    !object(p.trip) ||
    !dateOnly(p.trip.entryOn) ||
    !dateOnly(p.trip.exitOn) ||
    p.trip.exitOn < p.trip.entryOn ||
    !id(p.trip.purposeId) ||
    !object(p.reminders) ||
    typeof p.reminders.enabled !== 'boolean' ||
    !Array.isArray(p.reminders.days) ||
    p.reminders.days.length > 10 ||
    !p.reminders.days.every(
      (day: unknown) => typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 365,
    ) ||
    ![1, 2].includes(Number(value.migration.sourceVersion)) ||
    !Array.isArray(value.migration.warnings) ||
    value.migration.warnings.length > 1000 ||
    !value.migration.warnings.every((warning: unknown) => text(warning, 1000))
  )
    return null;
  const travelers = new Set(value.travelers.map((t) => t.id));
  const documents = new Map(value.documents.map((d) => [d.id, d]));
  const authorizations = new Map(value.authorizations.map((a) => [a.id, a]));
  if (
    travelers.size !== value.travelers.length ||
    documents.size !== value.documents.length ||
    authorizations.size !== value.authorizations.length ||
    new Set(value.facts.map((f) => f.id)).size !== value.facts.length ||
    new Set(value.stays.map((s) => s.id)).size !== value.stays.length ||
    value.documents.some((d) => !travelers.has(d.travelerId)) ||
    value.travelers.some(
      (t) =>
        t.residenceDocumentId != null && documents.get(t.residenceDocumentId)?.travelerId !== t.id,
    ) ||
    value.authorizations.some(
      (a) => documents.get(a.boundDocumentId)?.travelerId !== a.travelerId,
    ) ||
    value.facts.some(
      (f) =>
        !travelers.has(f.travelerId) ||
        (f.documentId !== null && documents.get(f.documentId)?.travelerId !== f.travelerId) ||
        (f.authorizationId !== null &&
          (authorizations.get(f.authorizationId)?.travelerId !== f.travelerId ||
            (f.documentId !== null &&
              authorizations.get(f.authorizationId)?.boundDocumentId !== f.documentId))),
    ) ||
    value.stays.some(
      (s) =>
        !travelers.has(s.travelerId) ||
        (s.documentId != null && documents.get(s.documentId)?.travelerId !== s.travelerId) ||
        (s.authorizationId != null &&
          (authorizations.get(s.authorizationId)?.travelerId !== s.travelerId ||
            authorizations.get(s.authorizationId)?.boundDocumentId !== s.documentId)),
    ) ||
    value.historyCoverage.some((s) => !travelers.has(s.travelerId)) ||
    p.selectedDocumentIds.some((d) => !documents.has(d)) ||
    (p.defaultDocumentId !== null && !documents.has(p.defaultDocumentId))
  )
    return null;
  // Every field above is checked before this boundary cast; callers cannot pass executable rules.
  return value as unknown as ArchiveV2;
}
