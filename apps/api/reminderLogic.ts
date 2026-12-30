import countries from '../../public/data/reference-countries.json';
import type { ArchiveV2 } from '../../src/model/v2';
import { groupStaysIntoTrips } from '../../src/tripGroups';

export const PASSPORT_DOCUMENT_TYPES = new Set(['ordinary', 'hksar']);
export const REMINDER_TIMEZONE = 'Asia/Shanghai';
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

const COUNTRY_NAMES = countries.countries as Record<string, { zh?: string; en?: string }>;

export type ReminderKind = 'passport-expiry' | 'trip-upcoming';

export interface ReminderNotice {
  eventKey: string;
  kind: ReminderKind;
  title: string;
  detail: string;
  /** Expiry date for passports, departure date for trips. */
  on: string;
  daysLeft: number;
  thresholdDays: number;
  items: string[];
}

/** Calendar date in Asia/Shanghai (YYYY-MM-DD). */
export function shanghaiDate(now = new Date()): string {
  return new Date(now.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** Hour (0-23) in Asia/Shanghai. */
export function shanghaiHour(now = new Date()): number {
  return new Date(now.getTime() + SHANGHAI_OFFSET_MS).getUTCHours();
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function countryName(code: string, fallback = ''): string {
  const base = code.split('-')[0].toUpperCase();
  return fallback || COUNTRY_NAMES[base]?.zh || COUNTRY_NAMES[base]?.en || code;
}

export function maskIdentifier(identifier: string): string {
  const value = identifier.trim();
  if (!value) return '';
  if (value.length <= 4) return `${value.slice(0, 1)}***`;
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
}

function selectThreshold(daysLeft: number, thresholds: readonly number[]): number | null {
  if (daysLeft < 0) return null;
  const applicable = thresholds.filter((day) => daysLeft <= day);
  if (applicable.length === 0) return null;
  return Math.min(...applicable);
}

function normalizedThresholds(days: readonly number[]): number[] {
  return Array.from(
    new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 365)),
  ).sort((left, right) => left - right);
}

/** Reminders that are due on `today` according to the archive's reminder settings. */
export function buildDueNotices(archive: ArchiveV2, today: string): ReminderNotice[] {
  const settings = archive.preferences.reminders;
  if (!settings.enabled) return [];
  const thresholds = normalizedThresholds(settings.days);
  if (thresholds.length === 0) return [];
  const notices: ReminderNotice[] = [];

  for (const document of archive.documents) {
    if (document.state !== 'active' || !PASSPORT_DOCUMENT_TYPES.has(document.typeId)) continue;
    const daysLeft = daysBetween(today, document.validUntil);
    const thresholdDays = selectThreshold(daysLeft, thresholds);
    if (thresholdDays === null) continue;
    const masked = maskIdentifier(document.identifier);
    const remaining = Math.max(0, daysLeft);
    notices.push({
      eventKey: `passport-expiry:${document.id}:${document.validUntil}:${thresholdDays}`,
      kind: 'passport-expiry',
      title: `${document.label}${masked ? `（${masked}）` : ''}`,
      detail: `护照有效期至 ${document.validUntil}，还剩 ${remaining} 天。请尽早安排换发，避免影响后续出行。`,
      on: document.validUntil,
      daysLeft: remaining,
      thresholdDays,
      items: [`证件类型：${document.label}`, `有效期至：${document.validUntil}`],
    });
  }

  const plannedStays = archive.stays.filter(
    (stay) => stay.status === 'planned' && stay.kind !== 'transit',
  );
  const trips = groupStaysIntoTrips(plannedStays).filter(
    (group) => group.planned && group.entryOn >= today,
  );
  for (const trip of trips) {
    const daysLeft = daysBetween(today, trip.entryOn);
    const thresholdDays = selectThreshold(daysLeft, thresholds);
    if (thresholdDays === null) continue;
    const stopNames = trip.stays.map((stay) => countryName(stay.jurisdictionId, stay.title || ''));
    const uniqueNames = stopNames.filter(
      (name, index) => index === 0 || name !== stopNames[index - 1],
    );
    const stopItems = trip.stays.map((stay) => {
      const name = countryName(stay.jurisdictionId, stay.title || '');
      const cities = (stay.cities ?? []).map((city) => city.name).filter(Boolean);
      return `${name}${cities.length ? `（${cities.join(' / ')}）` : ''}：${stay.entryOn} 至 ${stay.exitOn}`;
    });
    const remaining = Math.max(0, daysLeft);
    notices.push({
      eventKey: `trip-upcoming:${trip.entryOn}:${trip.stays
        .map((stay) => stay.id)
        .sort()
        .join('+')}:${thresholdDays}`,
      kind: 'trip-upcoming',
      title: uniqueNames.join(' → '),
      detail: `${trip.entryOn} 出发，共 ${trip.days} 天、${trip.stays.length} 站。出发前请核对护照有效期、签证 / 入境授权以及航班与住宿。`,
      on: trip.entryOn,
      daysLeft: remaining,
      thresholdDays,
      items: stopItems,
    });
  }

  return notices.sort(
    (left, right) => left.on.localeCompare(right.on) || left.eventKey.localeCompare(right.eventKey),
  );
}
