import type { ArchiveV2 } from './model/v2';
import { parseArchiveV2 } from './model/v2';
import { resolveVisaType, visaTypesFor } from './visaTypes';
import { evaluateThirdCountryVisas } from './thirdCountryVisas';
import type { ThirdCountryVisaRule } from './thirdCountryVisas';
import { destinationForDocument, travelDocumentApplies } from './regionalTravel';
import { isSchengenVisa, isSchengenCountry, visaMatchesDestination } from './schengen';
import { destinationForTrip } from './policyWindows';

export type BaseStatus =
  'free' | 'arrival' | 'evisa' | 'eta' | 'required' | 'permit' | 'unknown' | 'home';
export type NonTourismStatus = 'study' | 'work' | 'business' | 'visit';
export type AccessStatus = BaseStatus | 'owned' | NonTourismStatus;
export const TRAVEL_PURPOSES = [
  'tourism',
  'business',
  'study',
  'work',
  'residence',
  'family',
  'transit',
  'other',
] as const;
export type TravelPurpose = (typeof TRAVEL_PURPOSES)[number];
export type VisaPurpose = TravelPurpose | 'both';
export const PURPOSE_LABELS: Record<TravelPurpose, string> = {
  tourism: '旅游',
  business: '商务',
  study: '留学',
  work: '工作',
  residence: '定居',
  family: '探亲 / 团聚',
  transit: '过境',
  other: '其他',
};
export function isTravelPurpose(value: unknown): value is TravelPurpose {
  return typeof value === 'string' && TRAVEL_PURPOSES.some((purpose) => purpose === value);
}
export function isVisaPurpose(value: unknown): value is VisaPurpose {
  return value === 'both' || isTravelPurpose(value);
}
export function visaSupportsPurpose(visa: Visa, purpose: TravelPurpose): boolean {
  const type = resolveVisaType(visa);
  return (
    !!type &&
    type.purposes.includes(purpose) &&
    (visa.purpose === purpose ||
      (visa.purpose === 'both' && (purpose === 'tourism' || purpose === 'business')))
  );
}
export type CredentialKind = 'visa' | 'permit' | 'residence';
export type EntryCount = 'multiple' | 'single' | 'used';
// 'ordinary' = mainland Chinese passport; 'hkmo' = HK/MO travel document issued by
// mainland (往来港澳通行证); 'hksar' = HKSAR passport issued by HK Immigration
// Department to Chinese citizens who are HK permanent residents.
export type PassportType = 'ordinary' | 'hkmo' | 'hksar';
export const PASSPORT_ISSUER_BY_TYPE: Readonly<Record<PassportType, string>> = {
  ordinary: 'CN',
  hkmo: 'CN',
  hksar: 'HK',
};
export const PASSPORT_NAME_BY_TYPE: Readonly<Record<PassportType, string>> = {
  ordinary: '中国护照',
  hkmo: '港澳通行证',
  hksar: '香港特区护照',
};

export interface Passport {
  id: string;
  issuer: string;
  type: PassportType;
  name: string;
  identifier?: string;
  birthOn?: string;
  issuedOn?: string;
  expiresOn: string;
}

export interface Visa {
  id: string;
  passportId: string;
  destination: string;
  name: string;
  startsOn: string;
  issuedOn?: string;
  expiresOn: string;
  entries: EntryCount;
  purpose: VisaPurpose;
  maxStay: number | null;
  notes: string;
  isDemo?: boolean;
  kind?: CredentialKind;
  category?: string;
  entryPermission?: boolean;
  typeId?: string;
  issuer?: string;
  schengenCountries?: string[];
  initialEntryDeadlineOn?: string;
  firstEnteredOn?: string;
}

export interface Trip {
  startsOn: string;
  endsOn: string;
  purpose: TravelPurpose;
}

export interface Destination {
  code: string;
  parentCode?: string;
  flagCode?: string;
  name: string;
  english: string;
  aliases?: string[];
  region: string;
  center: [number, number];
  zoom: number;
  base: BaseStatus;
  stay: number | null;
  description: string;
  policy?: PolicyRecord;
}

export type PolicyQuality =
  'official' | 'community' | 'conflict' | 'special' | 'uncovered' | 'home';
export interface PolicySource {
  title: string;
  url: string;
  kind: 'official' | 'dataset' | 'upstream';
}
export interface PolicyRecord {
  travelDocumentApplicable?: boolean;
  base: BaseStatus;
  stay: number | null;
  quality: PolicyQuality;
  /** Calendar-month stay limit; resolved from the actual arrival date. */
  stayMonths?: number;
  arrivalStayOptions?: number[];
  arrivalStayMonths?: number;
  arrivalExtensionMonths?: number;
  arrivalNotes?: string[];
  entryVisaFreeWindows?: { startsOn: string; endsOn: string; stay: number; note: string }[];
  ageVisaFree?: { minAge: number; stay: number; validFrom: string; note: string };
  reviewedOn: string | null;
  validFrom: string | null;
  validUntil: string | null;
  purposes: TravelPurpose[];
  minPassportMonths: number | null;
  minPassportDays?: number;
  passportValidityFrom: 'entry' | 'exit';
  conditions: string[];
  tourismReminders?: string[];
  tourismCredentialNotes?: {
    text: string;
    target: 'passport' | 'visa';
    stage: 'requirement' | 'all';
  }[];
  tourismCredentialRequirement?: {
    name: string;
    description: string;
    flagCode?: string;
    applicationMethod?: string;
  };
  description: string;
  sources: PolicySource[];
  upstream: {
    requirement: string;
    stay: number | null;
    verifiedOn: string | null;
    source: string | null;
  } | null;
}
export interface PolicySnapshot {
  schemaVersion: 1;
  issuer: string;
  passportType: PassportType;
  sourceVersion: string;
  integratedOn: string;
  attribution: string;
  repository: string;
  commit: string;
  license: string;
  licenseUrl: string;
  baselineCount: number;
  records: Record<string, PolicyRecord>;
}
export interface RegionalPolicyDefinition {
  code: string;
  parentCode: string;
  name: string;
  english: string;
  aliases: string[];
  center: [number, number];
  zoom: number;
  policy: PolicyRecord;
  geometry: {
    adminShapeISO?: string;
    bounds?: [number, number, number, number];
    expectedPolygonCount: number;
  };
}

export interface ReminderSettings {
  enabled: boolean;
  days: number[];
}

export interface AppData {
  normalized?: ArchiveV2;
  version: 1;
  passports: Passport[];
  defaultPassportId: string;
  selectedPassportIds?: string[];
  visas: Visa[];
  reminders: ReminderSettings;
  trip: Trip;
  includeVisas: boolean;
}

export interface Eligibility {
  documentApplicable?: boolean;
  maxStay?: number;
  thirdCountryRule?: ThirdCountryVisaRule;
  status: AccessStatus;
  label: string;
  visa?: Visa;
  reasons: string[];
  checks: string[];
}

export interface Validity {
  days: number;
  ratio: number | null;
  state: 'valid' | 'soon' | 'expired' | 'future' | 'incomplete';
  label: string;
}

export const STATUS: Record<AccessStatus, { label: string; color: string; ink: string }> = {
  study: { label: '留学签证可用', color: '#dddaf5', ink: '#7562ad' },
  work: { label: '工作签证可用', color: '#d2e3f5', ink: '#426b94' },
  business: { label: '商务签证可用', color: '#f8e3b8', ink: '#946a1f' },
  visit: { label: '访问签证可用', color: '#cbe7d8', ink: '#2f775f' },
  free: { label: '免签', color: '#cbe7d8', ink: '#2f775f' },
  owned: { label: '已有签证可用', color: '#cbe7d8', ink: '#2f775f' },
  arrival: { label: '可办理落地签', color: '#d2e3f5', ink: '#426b94' },
  evisa: { label: '需提前办理签证', color: '#f1d9d8', ink: '#ad6264' },
  eta: { label: '需电子旅行授权', color: '#e5d8f2', ink: '#825aa7' },
  required: { label: '需提前办理签证', color: '#f1d9d8', ink: '#ad6264' },
  permit: { label: '需专用通行证 / 许可', color: '#f8e3b8', ink: '#946a1f' },
  unknown: { label: '待确认 / 未覆盖', color: '#e5edf0', ink: '#7b919e' },
  home: { label: '护照签发地', color: '#edf1e6', ink: '#74806a' },
};

const DAY = 86_400_000;
export function dateValue(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp)) return NaN;
  return new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : NaN;
}

export function todayInShanghai(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (kind: string): string => parts.find((item) => item.type === kind)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function addDays(value: string, days: number): string {
  return new Date(dateValue(value) + days * DAY).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((dateValue(to) - dateValue(from)) / DAY);
}

export function addMonths(value: string, months: number): string {
  const original = new Date(dateValue(value));
  const day = original.getUTCDate();
  original.setUTCDate(1);
  original.setUTCMonth(original.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(original.getUTCFullYear(), original.getUTCMonth() + 1, 0),
  ).getUTCDate();
  original.setUTCDate(Math.min(day, lastDay));
  return original.toISOString().slice(0, 10);
}

export function formatDate(value: string): string {
  return value ? value.replaceAll('-', '.') : '未填写';
}

export function formatVisaTerms(visa: Visa): string {
  let validity = `${formatDate(visa.expiresOn)}到期`;
  if (visa.startsOn) {
    const start = new Date(dateValue(visa.startsOn));
    const end = new Date(dateValue(visa.expiresOn));
    const months =
      (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      end.getUTCMonth() -
      start.getUTCMonth();
    const matches = (count: number) =>
      count > 0 &&
      [visa.expiresOn, addDays(visa.expiresOn, 1)].includes(addMonths(visa.startsOn, count));
    if (matches(months)) validity = months % 12 === 0 ? `${months / 12}年` : `${months}个月`;
    else if (matches(months + 1))
      validity = (months + 1) % 12 === 0 ? `${(months + 1) / 12}年` : `${months + 1}个月`;
  }
  const entries =
    visa.entries === 'multiple' ? '多次' : visa.entries === 'single' ? '单次' : '次数已用完';
  return `${validity}${validity.endsWith('到期') ? ' · ' : ''}${entries}`;
}

export function tripError(trip: Trip): string | null {
  if (!Number.isFinite(dateValue(trip.startsOn)) || !Number.isFinite(dateValue(trip.endsOn)))
    return '请填写完整的旅行日期';
  if (trip.endsOn < trip.startsOn) return '离境日期不能早于入境日期';
  return null;
}

export function getValidity(visa: Visa, today: string, threshold = 30): Validity {
  const days = daysBetween(today, visa.expiresOn);
  const duration = daysBetween(visa.startsOn, visa.expiresOn);
  const ratio =
    Number.isFinite(duration) && duration > 0 ? Math.min(1, Math.max(0, days / duration)) : null;
  if (!Number.isFinite(days) || (visa.startsOn && (!Number.isFinite(duration) || duration <= 0))) {
    return { days: 0, ratio: null, state: 'incomplete', label: '日期待确认' };
  }
  if (days < 0) return { days, ratio: 0, state: 'expired', label: '已到期' };
  if (visa.startsOn && visa.startsOn > today)
    return { days, ratio: 1, state: 'future', label: '尚未生效' };
  if (!visa.startsOn) return { days, ratio: null, state: 'incomplete', label: '生效日待补充' };
  if (days <= threshold)
    return { days, ratio, state: 'soon', label: days === 0 ? '今天到期' : '即将到期' };
  return { days, ratio, state: 'valid', label: '日期有效' };
}

export function getEligibility(
  destination: Destination,
  passport: Passport,
  visas: Visa[],
  trip: Trip,
  includeVisas: boolean,
): Eligibility {
  // Document overlay first (selects the right policy snapshot for the passport),
  // then trip overlay (applies entry windows / age rules on top of that policy).
  destination = destinationForTrip(destinationForDocument(destination, passport), trip, passport);
  const policy = destination.policy;
  const base: Eligibility = {
    status: destination.base === 'evisa' ? 'required' : destination.base,
    label: STATUS[destination.base].label,
    checks: [],
    reasons:
      trip.purpose === 'tourism'
        ? (policy?.tourismReminders ?? policy?.conditions ?? [])
        : (policy?.conditions ?? []),
  };
  if (destination.base === 'home') return base;
  if (!travelDocumentApplies(destination, passport))
    return {
      status: 'unknown',
      label: '不适用',
      documentApplicable: false,
      checks: [],
      reasons: base.reasons,
    };
  const error = tripError(trip);
  if (error) return { status: 'unknown', label: '旅行日期待确认', checks: [], reasons: [error] };
  if (PASSPORT_ISSUER_BY_TYPE[passport.type] !== passport.issuer)
    return {
      status: 'unknown',
      label: '暂无此护照数据',
      checks: [],
      reasons: ['该证件类型与签发方不匹配，请核对护照设置。'],
    };
  if (!Number.isFinite(dateValue(passport.expiresOn)) || passport.expiresOn < trip.endsOn) {
    return {
      status: 'unknown',
      label: '护照有效期待确认',
      checks: [],
      reasons: ['护照日期未填写，或无法覆盖计划旅行日期。'],
    };
  }
  if (policy?.quality === 'conflict' && !includeVisas)
    return { ...base, status: 'unknown', label: '政策细节待核对' };
  if (destination.base === 'unknown')
    return {
      ...base,
      reasons: ['暂无该地区的入境规则数据。'],
    };
  const stay = daysBetween(trip.startsOn, trip.endsOn) + 1;
  if (
    passport.type === 'ordinary' &&
    destination.code === 'MO' &&
    trip.purpose === 'tourism' &&
    passport.expiresOn <= addDays(trip.endsOn, 90)
  )
    return {
      ...base,
      status: 'unknown',
      label: '护照剩余有效期不足',
      reasons: ['澳门过境要求护照有效期超过计划逗留期间加90天。', ...base.reasons],
    };
  if (policy?.minPassportDays && policy.purposes.includes(trip.purpose)) {
    const from = policy.passportValidityFrom === 'exit' ? trip.endsOn : trip.startsOn;
    const required = addDays(from, policy.minPassportDays);
    if (passport.expiresOn < required)
      return {
        ...base,
        status: 'unknown',
        label: '护照剩余有效期不足',
        reasons: [
          `本条规则要求${policy.passportValidityFrom === 'exit' ? '计划离境' : '入境'}后至少${policy.minPassportDays}天有效期（至${formatDate(required)}）。`,
          ...base.reasons,
        ],
      };
  }
  if (policy?.minPassportMonths && policy.purposes.includes(trip.purpose)) {
    const from = policy.passportValidityFrom === 'exit' ? trip.endsOn : trip.startsOn;
    const required = addMonths(from, policy.minPassportMonths);
    if (passport.expiresOn < required)
      return {
        ...base,
        status: 'unknown',
        label: '护照剩余有效期不足',
        reasons: [
          `本条规则要求${policy.passportValidityFrom === 'exit' ? '计划离境' : '入境'}后至少${policy.minPassportMonths}个月有效期（至${formatDate(required)}）。`,
          ...base.reasons,
        ],
      };
  }
  if (includeVisas) {
    const candidates = visas.filter(
      (visa) =>
        !visa.isDemo &&
        visa.passportId === passport.id &&
        visaMatchesDestination(visa, destination),
    );
    let missing = false;
    const reasons: string[] = [];
    for (const visa of candidates) {
      const type = resolveVisaType(visa);
      if (!type) {
        missing = true;
        reasons.push(`${visa.name}：签证类型待确认，请从系统目录选择。`);
        continue;
      }
      if (type.documentTypes && !type.documentTypes.includes(passport.type)) {
        reasons.push(`${visa.name}：不适用于当前旅行证件。`);
        continue;
      }
      if (type.issuerChoices && !type.issuerChoices.includes(visa.issuer ?? '')) {
        reasons.push(`${visa.name}：请补充该证件的实际签发国家。`);
        continue;
      }
      if (type.requiresEntryConfirmation && visa.entryPermission !== true) {
        reasons.push(`${visa.name}：请确认${type.requiresEntryConfirmation}。`);
        continue;
      }
      const typeStayLimit =
        visa.entries === 'single'
          ? (type.singleEntryStayLimit ?? type.maxStayLimit)
          : type.maxStayLimit;
      const calendarStayLimit = type.maxStayMonths
        ? daysBetween(trip.startsOn, addMonths(trip.startsOn, type.maxStayMonths))
        : undefined;
      if (
        type.allowedEntries &&
        visa.entries !== 'used' &&
        !type.allowedEntries.includes(visa.entries)
      ) {
        reasons.push(
          `${visa.name}：该类型仅支持${type.allowedEntries.map((entry) => (entry === 'single' ? '单次' : '多次')).join(' / ')}入境，请修正证件记录。`,
        );
        continue;
      }
      if (type.minPassportDays) {
        const from = type.passportValidityFrom === 'exit' ? trip.endsOn : trip.startsOn;
        if (passport.expiresOn < addDays(from, type.minPassportDays)) {
          reasons.push(
            `${visa.name}：护照须在计划${type.passportValidityFrom === 'exit' ? '离境' : '入境'}后至少仍有效${type.minPassportDays}天。`,
          );
          continue;
        }
      }
      if (
        type.minPassportMonths &&
        passport.expiresOn <
          addMonths(
            type.passportValidityFrom === 'exit' ? trip.endsOn : trip.startsOn,
            type.minPassportMonths,
          )
      ) {
        reasons.push(
          `${visa.name}：护照须在计划${type.passportValidityFrom === 'exit' ? '离境' : '入境'}后至少仍有效${type.minPassportMonths}个月。`,
        );
        continue;
      }
      if (typeStayLimit !== undefined && stay > typeStayLimit) {
        reasons.push(`${visa.name}：该类型签证最多允许停留${typeStayLimit}天。`);
        continue;
      }
      if (calendarStayLimit !== undefined && stay > calendarStayLimit) {
        reasons.push(
          `${visa.name}：该类型每次通常最多允许停留${type.maxStayMonths}个月，超过此期限须取得延长临时居留许可。`,
        );
        continue;
      }
      if (
        type.passportValidityAfterExpiry &&
        passport.expiresOn < addMonths(visa.expiresOn, type.passportValidityAfterExpiry.months)
      ) {
        reasons.push(
          `${visa.name}：护照须在本签证到期后至少仍有效${type.passportValidityAfterExpiry.months}个月。`,
        );
        continue;
      }
      if (isSchengenVisa(visa)) {
        if (visa.typeId === 'SCH:C-LTV' && !visa.schengenCountries?.includes(destination.code)) {
          reasons.push(`${visa.name}：此签证的限定地区不包含当前目的地。`);
          continue;
        }
        if (passport.expiresOn < addMonths(trip.endsOn, 3)) {
          reasons.push(`${visa.name}：申根入境要求护照在计划离境后至少剩余3个月有效期。`);
          continue;
        }
        if (stay > 90) {
          reasons.push(`${visa.name}：申根短期停留每180天合计最多90天。`);
          continue;
        }
      }
      if (
        ['HK', 'MO'].includes(type.destination) &&
        type.kind === 'permit' &&
        passport.type !== 'hkmo'
      ) {
        reasons.push(`${visa.name}：此签注须绑定港澳通行证，不能配合该护照使用。`);
        continue;
      }
      if (type.kind === 'residence' && visa.entryPermission !== true) {
        reasons.push(`${visa.name}：尚未确认入境或再入境许可。`);
        continue;
      }
      const permittedStay =
        visa.maxStay ??
        (type.electronicAuthorization ? (typeStayLimit ?? calendarStayLimit) : undefined);
      if (!visa.startsOn || permittedStay === undefined) {
        missing = true;
        reasons.push(`${visa.name}：请补充生效日和单次可停留天数。`);
        continue;
      }
      if (visa.entries === 'used') {
        reasons.push(`${visa.name}：入境次数已用完。`);
        continue;
      }
      if (type.initialEntryMonths) {
        const deadline = visa.initialEntryDeadlineOn;
        const firstEntry = visa.firstEnteredOn;
        if (!deadline || !Number.isFinite(dateValue(deadline))) {
          missing = true;
          reasons.push(`${visa.name}：请补充首次入境截止日。`);
          continue;
        }
        if (deadline < visa.startsOn || deadline > visa.expiresOn) {
          reasons.push(`${visa.name}：首次入境截止日须在签证有效期内，请修正记录。`);
          continue;
        }
        if (
          firstEntry &&
          (!Number.isFinite(dateValue(firstEntry)) ||
            firstEntry < visa.startsOn ||
            firstEntry > deadline ||
            firstEntry > trip.startsOn)
        ) {
          reasons.push(`${visa.name}：记录的首次入境日期不在允许期限内，请修正记录。`);
          continue;
        }
        if (!firstEntry && trip.startsOn > deadline) {
          missing = true;
          reasons.push(
            `${visa.name}：计划日期已超过首次入境截止日；已在期限内使用的签证请补充实际首次入境日期。`,
          );
          continue;
        }
      }
      if (
        visa.startsOn > trip.startsOn ||
        visa.expiresOn < (type.validityBasis === 'entry' ? trip.startsOn : trip.endsOn)
      ) {
        reasons.push(
          `${visa.name}：${type.validityBasis === 'entry' ? '计划入境日超出签证允许入境的有效期。' : '有效期未覆盖完整旅行日期。'}`,
        );
        continue;
      }
      if (!visaSupportsPurpose(visa, trip.purpose)) {
        reasons.push(`${visa.name}：不适用于所选旅行目的。`);
        continue;
      }
      if (
        ['HK', 'MO'].includes(destination.code) &&
        ['G', 'L', 'S'].includes(type.code) &&
        stay > 7
      ) {
        reasons.push(`${visa.name}：此类签注每次最多停留7天。`);
        continue;
      }
      if (stay > permittedStay) {
        reasons.push(`${visa.name}：计划停留超过记录的单次可停留天数。`);
        continue;
      }
      return {
        status: 'owned',
        label: type.electronicAuthorization
          ? '已有授权可用'
          : type.kind === 'residence'
            ? '已有入境证件可用'
            : type.kind === 'permit' || destination.base === 'permit'
              ? '已有许可可用'
              : STATUS.owned.label,
        visa,
        maxStay:
          ['HK', 'MO'].includes(destination.code) && ['G', 'L', 'S'].includes(type.code)
            ? Math.min(7, permittedStay)
            : Math.min(permittedStay, typeStayLimit ?? Infinity, calendarStayLimit ?? Infinity),
        reasons: [],
        checks: [
          type.validityBasis === 'entry'
            ? `${type.electronicAuthorization ? '授权' : '签证'}有效期覆盖入境日`
            : `${destination.base === 'permit' ? '许可' : '签证'}有效期覆盖计划日期`,
          `剩余入境次数：${visa.entries === 'multiple' ? '多次' : '1 次'}`,
          `计划 ${stay} 天 / 允许 ${permittedStay} 天`,
          `已绑定：${passport.name}`,
        ],
      };
    }
    const thirdCountry = evaluateThirdCountryVisas(destination, passport, visas, trip);
    if (thirdCountry?.visa) return thirdCountry;
    reasons.push(...(thirdCountry?.reasons ?? []));
    if (destination.base !== 'free' && missing)
      return {
        status: 'unknown',
        label: destination.base === 'permit' ? '许可信息待补充' : '签证信息待补充',
        checks: [],
        reasons,
      };
    if (reasons.length) base.reasons = [...reasons, ...base.reasons];
  }
  if (policy?.quality === 'conflict')
    return { ...base, status: 'unknown', label: '政策细节待核对' };
  if (destination.base === 'permit') return base;
  if (policy && !policy.purposes.includes(trip.purpose))
    return {
      ...base,
      status: 'unknown',
      label: '此旅行目的待核对',
      reasons: ['这条外部规则未覆盖所选旅行目的。', ...base.reasons],
    };
  if (
    policy &&
    ((policy.validFrom && trip.startsOn < policy.validFrom) ||
      (policy.validUntil && trip.endsOn > policy.validUntil))
  )
    return {
      ...base,
      status: 'unknown',
      label: '旅行超出已知政策期限',
      reasons: ['本条政策的生效窗口未覆盖完整旅行日期；尚未确认接续政策。', ...base.reasons],
    };
  if (destination.base === 'free' && destination.stay === null)
    return {
      ...base,
      status: 'unknown',
      label: '免签停留期限待核对',
      reasons: ['免签类别已有记录，但未确认适用的停留天数；空值不表示无限停留。', ...base.reasons],
    };
  if (destination.base === 'arrival' && destination.stay !== null && stay > destination.stay)
    if (
      policy?.arrivalExtensionMonths &&
      trip.endsOn < addMonths(trip.startsOn, policy.arrivalExtensionMonths)
    )
      return {
        ...base,
        status: 'unknown',
        label: '延长停留资格待确认',
        reasons: [
          policy.arrivalNotes?.[0] ?? '计划超过首次签发期限，须确认延长停留资格及实际获准离境日。',
          ...base.reasons,
        ],
      };
  if (destination.base === 'arrival' && destination.stay !== null && stay > destination.stay)
    return {
      ...base,
      status: 'required',
      label: '需提前办理签证',
      reasons: [
        '计划停留超过落地签首次签发上限，须提前取得适用签证或另行获批延期。',
        ...base.reasons,
      ],
      checks: [],
    };
  if (
    destination.base === 'free' &&
    ((!policy && trip.purpose !== 'tourism') ||
      (destination.stay !== null && stay > destination.stay))
  ) {
    return {
      status: 'unknown',
      label: '旅行条件待确认',
      checks: [],
      reasons: ['计划停留超出本条已知免签时长，或所选旅行目的尚未覆盖。', ...base.reasons],
    };
  }
  return {
    ...base,
    label: destination.base === 'free' ? '免签' : base.label,
    checks:
      destination.base === 'free'
        ? [`已知免签停留上限：${destination.stay} 天`, `本次计划停留 ${stay} 天`]
        : [],
  };
}

export function seedData(today: string): AppData {
  return {
    version: 1,
    passports: [
      {
        id: 'passport-cn',
        issuer: 'CN',
        type: 'ordinary',
        name: '中国护照',
        identifier: '示例护照',
        expiresOn: addDays(today, 2400),
      },
    ],
    defaultPassportId: 'passport-cn',
    selectedPassportIds: ['passport-cn'],
    includeVisas: true,
    trip: { startsOn: addDays(today, 7), endsOn: addDays(today, 13), purpose: 'tourism' },
    reminders: { enabled: true, days: [30, 7] },
    visas: [
      {
        id: 'visa-jp',
        passportId: 'passport-cn',
        destination: 'JP',
        name: '日本旅游签证',
        startsOn: addDays(today, -143),
        expiresOn: addDays(today, 221),
        entries: 'multiple',
        purpose: 'tourism',
        maxStay: 30,
        notes: '用于验证地图颜色变化的示例记录。',
        isDemo: true,
        typeId: 'JP:短期滞在-观光',
      },
      {
        id: 'visa-us',
        passportId: 'passport-cn',
        destination: 'US',
        name: '美国 B1/B2',
        startsOn: addDays(today, -339),
        expiresOn: addDays(today, 25),
        entries: 'multiple',
        purpose: 'both',
        typeId: 'US:B1/B2',
        maxStay: 180,
        notes: '用于验证即将到期状态的示例记录。',
        isDemo: true,
      },
    ],
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isPassport(value: unknown): value is Passport {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    typeof value.issuer === 'string' &&
    ['ordinary', 'hkmo', 'hksar'].includes(String(value.type)) &&
    PASSPORT_ISSUER_BY_TYPE[String(value.type) as PassportType] === value.issuer &&
    typeof value.name === 'string' &&
    (value.birthOn === undefined ||
      (typeof value.birthOn === 'string' && Number.isFinite(dateValue(value.birthOn)))) &&
    (value.identifier === undefined ||
      (typeof value.identifier === 'string' && value.identifier.trim().length <= 80)) &&
    (value.issuedOn === undefined ||
      (typeof value.issuedOn === 'string' &&
        Number.isFinite(dateValue(value.issuedOn)) &&
        value.issuedOn <= String(value.expiresOn))) &&
    typeof value.expiresOn === 'string' &&
    Number.isFinite(dateValue(value.expiresOn))
  );
}
function isVisa(value: unknown): value is Visa {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    typeof value.passportId === 'string' &&
    typeof value.destination === 'string' &&
    typeof value.name === 'string' &&
    typeof value.notes === 'string' &&
    (value.isDemo === undefined || typeof value.isDemo === 'boolean') &&
    (value.issuer === undefined ||
      (typeof value.issuer === 'string' && value.issuer.length <= 20)) &&
    (value.schengenCountries === undefined ||
      (Array.isArray(value.schengenCountries) &&
        value.schengenCountries.length <= 29 &&
        value.schengenCountries.every(
          (code: unknown) => typeof code === 'string' && isSchengenCountry(code),
        ))) &&
    typeof value.startsOn === 'string' &&
    (!value.startsOn || Number.isFinite(dateValue(value.startsOn))) &&
    typeof value.expiresOn === 'string' &&
    Number.isFinite(dateValue(value.expiresOn)) &&
    (!value.startsOn || value.expiresOn > value.startsOn) &&
    ['multiple', 'single', 'used'].includes(String(value.entries)) &&
    isVisaPurpose(value.purpose) &&
    (value.kind === undefined || ['visa', 'permit', 'residence'].includes(String(value.kind))) &&
    (value.category === undefined ||
      (typeof value.category === 'string' && value.category.length <= 80)) &&
    (value.entryPermission === undefined || typeof value.entryPermission === 'boolean') &&
    (value.initialEntryDeadlineOn === undefined ||
      (typeof value.initialEntryDeadlineOn === 'string' &&
        Number.isFinite(dateValue(value.initialEntryDeadlineOn)))) &&
    (value.firstEnteredOn === undefined ||
      (typeof value.firstEnteredOn === 'string' &&
        Number.isFinite(dateValue(value.firstEnteredOn)))) &&
    (value.typeId === undefined ||
      (typeof value.typeId === 'string' &&
        visaTypesFor(String(value.destination)).some((type) => type.id === value.typeId))) &&
    (value.maxStay === null ||
      (typeof value.maxStay === 'number' &&
        Number.isInteger(value.maxStay) &&
        value.maxStay > 0 &&
        value.maxStay <= 3650))
  );
}
export function parseAppData(value: unknown): AppData | null {
  if (
    !isObject(value) ||
    value.version !== 1 ||
    (value.normalized !== undefined && !parseArchiveV2(value.normalized)) ||
    !Array.isArray(value.passports) ||
    value.passports.length < 1 ||
    value.passports.length > 20 ||
    !value.passports.every(isPassport) ||
    typeof value.defaultPassportId !== 'string' ||
    !value.passports.some((passport) => passport.id === value.defaultPassportId)
  )
    return null;
  if (!Array.isArray(value.visas) || value.visas.length > 200 || !value.visas.every(isVisa))
    return null;
  const passports = value.passports;
  const selectedPassportIds = value.selectedPassportIds ?? [value.defaultPassportId];
  if (
    !Array.isArray(selectedPassportIds) ||
    !selectedPassportIds.every(
      (id: unknown) => typeof id === 'string' && passports.some((passport) => passport.id === id),
    ) ||
    new Set(selectedPassportIds).size !== selectedPassportIds.length
  )
    return null;
  if (new Set(passports.map((passport) => passport.id)).size !== passports.length) return null;
  const identifiers = passports
    .filter((passport) => passport.identifier?.trim())
    .map((passport) => `${passport.issuer}:${passport.identifier?.trim().toLocaleLowerCase()}`);
  if (new Set(identifiers).size !== identifiers.length) return null;
  const ids = new Set(value.visas.map((visa) => visa.id));
  if (
    ids.size !== value.visas.length ||
    value.visas.some(
      (visa) => !passports.some((passport: Passport) => passport.id === visa.passportId),
    )
  )
    return null;
  if (
    !isObject(value.reminders) ||
    typeof value.reminders.enabled !== 'boolean' ||
    !Array.isArray(value.reminders.days) ||
    value.reminders.days.length > 10 ||
    !value.reminders.days.every(
      (day: unknown) => typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 365,
    )
  )
    return null;
  if (
    !isObject(value.trip) ||
    typeof value.trip.startsOn !== 'string' ||
    typeof value.trip.endsOn !== 'string' ||
    !isTravelPurpose(value.trip.purpose)
  )
    return null;
  const trip = {
    startsOn: value.trip.startsOn,
    endsOn: value.trip.endsOn,
    purpose: value.trip.purpose as TravelPurpose,
  };
  if (tripError(trip) || typeof value.includeVisas !== 'boolean') return null;
  const previousArchive = value.normalized === undefined ? null : parseArchiveV2(value.normalized);
  const defaultOwner = previousArchive?.documents.find(
    (document) => document.id === value.defaultPassportId,
  )?.travelerId;
  const residenceId = previousArchive?.travelers.find(
    (traveler) => traveler.id === defaultOwner,
  )?.residenceDocumentId;
  const primaryPassportId = value.passports.some(
    (passport) => passport.id === residenceId && passport.type !== 'hkmo',
  )
    ? residenceId!
    : value.defaultPassportId;
  return {
    version: 1,
    ...(value.normalized !== undefined ? { normalized: parseArchiveV2(value.normalized)! } : {}),
    passports: value.passports.map((passport) => ({
      ...passport,
      name: PASSPORT_NAME_BY_TYPE[passport.type],
      identifier: passport.identifier?.trim() ?? '',
    })),
    defaultPassportId: primaryPassportId,
    selectedPassportIds,
    visas: value.visas.map((visa) => {
      const legacyDemo =
        visa.isDemo === undefined &&
        ((visa.id === 'visa-jp' &&
          visa.name === '日本旅游签证' &&
          visa.notes === '用于验证地图颜色变化的示例记录。') ||
          (visa.id === 'visa-us' &&
            visa.name === '美国 B1/B2' &&
            visa.notes === '用于验证即将到期状态的示例记录。'));
      const type = resolveVisaType(visa);
      const normalized = !visa.typeId && type ? { ...visa, typeId: type.id } : visa;
      return legacyDemo ? { ...normalized, isDemo: true } : normalized;
    }),
    reminders: { enabled: value.reminders.enabled, days: value.reminders.days as number[] },
    trip,
    includeVisas: value.includeVisas,
  };
}
