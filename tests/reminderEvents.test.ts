import test from 'node:test';
import assert from 'node:assert/strict';
import { seedData } from '../src/domain';
import { reminderEvents, pendingReminderEvents, reminderCalendar } from '../src/reminderEvents';

test('a passport alone still has a timeline, pending reminders and calendar export', () => {
  const data = seedData('2026-10-04');
  data.visas = [];
  data.passports[0].expiresOn = '2026-10-10';
  assert.equal(reminderEvents(data)[0].kind, 'document-expiry');
  assert.equal(pendingReminderEvents(data, '2026-10-04').length, 1);
  const calendar = reminderCalendar(data, '2026-10-03');
  assert.match(calendar, /旅行证件到期/);
  assert.match(calendar, /DTSTART;VALUE=DATE:20261003/);
});
test('initial entry deadlines disappear after first entry, without removing expiry reminders', () => {
  const data = seedData('2026-10-04');
  data.visas[0].initialEntryDeadlineOn = '2026-10-20';
  assert.equal(
    reminderEvents(data).filter((event) => event.kind === 'initial-entry-deadline').length,
    1,
  );
  data.visas[0].firstEnteredOn = '2026-10-05';
  assert.equal(
    reminderEvents(data).filter((event) => event.kind === 'initial-entry-deadline').length,
    0,
  );
  assert.equal(
    reminderEvents(data).filter((event) => event.kind === 'authorization-expiry').length,
    2,
  );
});
test('disabled reminders or an empty window produce no pending events or calendar alarms', () => {
  const data = seedData('2026-10-04');
  data.reminders.enabled = false;
  assert.deepEqual(pendingReminderEvents(data, '2026-10-04'), []);
  assert.doesNotMatch(reminderCalendar(data, '2026-10-04'), /BEGIN:VEVENT/);
  data.reminders.enabled = true;
  data.reminders.days = [];
  assert.deepEqual(pendingReminderEvents(data, '2026-10-04'), []);
  assert.doesNotMatch(reminderCalendar(data, '2026-10-04'), /BEGIN:VEVENT/);
});
test('calendar lines respect UTF-8 limits, escape data and use unique event identities', () => {
  const data = seedData('2026-10-04');
  data.passports[0].identifier = `证件${'测'.repeat(60)}\nBEGIN:VEVENT`;
  data.passports[0].id = 'same\nID';
  data.visas[0].passportId = data.passports[0].id;
  data.visas[0].id = data.passports[0].id;
  data.visas[1].passportId = data.passports[0].id;
  data.visas[0].initialEntryDeadlineOn = '2026-10-25';
  const calendar = reminderCalendar(data, '2026-10-04', new Date('2026-10-04T12:00:00Z'));
  assert.ok(calendar.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  const unfolded = calendar.replaceAll('\r\n ', '');
  assert.match(unfolded, /\\nBEGIN:VEVENT/);
  const ids = [...unfolded.matchAll(/^UID:(.+)$/gm)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(unfolded, /DTSTAMP:20261004T120000Z/);
});
