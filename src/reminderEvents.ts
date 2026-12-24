import { historyConsumedVisa } from './travelHistory';
import { todayInShanghai } from './domain';
import type { AppData } from './domain';
import { addDays, dateValue, daysBetween } from './domain';
import { resolveVisaType, visaDisplayName } from './visaTypes';

export interface ReminderEvent {
  id: string;
  kind: 'document-expiry' | 'authorization-expiry' | 'initial-entry-deadline';
  documentId: string;
  authorizationId?: string;
  title: string;
  documentLabel: string;
  flagCode: string;
  on: string;
  label: string;
  isDemo: boolean;
}

export function reminderEvents(data: AppData, today = todayInShanghai()): ReminderEvent[] {
  const events: ReminderEvent[] = data.passports.map((document) => ({
    id: `document-expiry:${document.id}`,
    kind: 'document-expiry',
    documentId: document.id,
    title: `${document.name}${document.identifier ? ` ${document.identifier}` : ''}`,
    documentLabel: document.name,
    flagCode: document.issuer,
    on: document.expiresOn,
    label: '旅行证件到期',
    isDemo: false,
  }));
  const documents = new Map(data.passports.map((document) => [document.id, document]));
  for (const authorization of data.visas) {
    if (authorization.entries === 'used' || historyConsumedVisa(data, authorization, today))
      continue;
    const document = documents.get(authorization.passportId);
    if (!document) continue;
    const type = resolveVisaType(authorization);
    const label = type?.electronicAuthorization
      ? '旅行授权到期'
      : type?.kind === 'residence'
        ? '居留证件到期'
        : type?.kind === 'permit'
          ? '许可 / 签注到期'
          : '签证到期';
    const shared = {
      documentId: document.id,
      authorizationId: authorization.id,
      title: visaDisplayName(authorization),
      documentLabel: `${document.name}${document.identifier ? ` ${document.identifier}` : ''}`,
      flagCode: type?.issuer ?? authorization.issuer ?? authorization.destination,
      isDemo: authorization.isDemo ?? false,
    };
    events.push({
      ...shared,
      id: `authorization-expiry:${authorization.id}`,
      kind: 'authorization-expiry',
      on: authorization.expiresOn,
      label,
    });
    if (authorization.initialEntryDeadlineOn && !authorization.firstEnteredOn)
      events.push({
        ...shared,
        id: `initial-entry-deadline:${authorization.id}`,
        kind: 'initial-entry-deadline',
        on: authorization.initialEntryDeadlineOn,
        label: '首次入境截止',
      });
  }
  return events
    .filter((event) => Number.isFinite(dateValue(event.on)))
    .sort((left, right) => left.on.localeCompare(right.on) || left.id.localeCompare(right.id));
}

export function pendingReminderEvents(data: AppData, today: string): ReminderEvent[] {
  if (!data.reminders.enabled || !data.reminders.days.length) return [];
  const threshold = Math.max(...data.reminders.days);
  return reminderEvents(data, today).filter((event) => daysBetween(today, event.on) <= threshold);
}

function escapeCalendarText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}
function foldCalendarLine(value: string): string {
  const encoder = new TextEncoder();
  let result = '',
    line = '',
    length = 0;
  for (const character of value) {
    const size = encoder.encode(character).length;
    if (length + size > 75) {
      result += `${line}\r\n`;
      line = ' ';
      length = 1;
    }
    line += character;
    length += size;
  }
  return result + line;
}

export function reminderCalendar(data: AppData, today: string, now = new Date()): string {
  const date = (value: string) => value.replaceAll('-', '');
  const stamp = now
    .toISOString()
    .replaceAll('-', '')
    .replaceAll(':', '')
    .replace(/\.\d{3}/, '');
  const rows = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VisaMap//Reminders//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  if (data.reminders.enabled)
    for (const event of reminderEvents(data, today)) {
      for (const day of [...new Set(data.reminders.days)]) {
        const on = addDays(event.on, -day);
        if (on < today) continue;
        const summary = `${event.title} · ${event.label}（提前${day}天）`;
        rows.push(
          'BEGIN:VEVENT',
          `UID:${encodeURIComponent(event.id)}-${day}@visamap.local`,
          `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${date(on)}`,
          `DTEND;VALUE=DATE:${date(addDays(on, 1))}`,
          `SUMMARY:${escapeCalendarText(summary)}`,
          `DESCRIPTION:${escapeCalendarText(`${event.label}：${event.on}。归属：${event.documentLabel}${event.isDemo ? '。示例记录' : ''}`)}`,
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER:PT9H',
          `DESCRIPTION:${escapeCalendarText(summary)}`,
          'END:VALARM',
          'END:VEVENT',
        );
      }
    }
  rows.push('END:VCALENDAR');
  return `${rows.map(foldCalendarLine).join('\r\n')}\r\n`;
}
