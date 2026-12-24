import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { destinationForTrip } from '../src/policyWindows';
import { findVisaType } from '../src/visaTypes';
import { suggestedVisaExpiry } from '../src/visaValidity';

const data = seedData('2026-10-03');
const passport = data.passports[0];

test('Cambodia entry window is separate from authorised stay and falls back to visa route', () => {
  const destination = findDestination('KH')!;
  for (const startsOn of ['2026-06-15', '2026-10-15']) {
    const trip = { ...data.trip, startsOn, endsOn: addDays(startsOn, 13) };
    assert.equal(getEligibility(destination, passport, [], trip, true).status, 'free');
    const mapped = destinationForTrip(destination, trip);
    assert.equal(mapped.stay, 14);
    assert.equal(
      destinationForTrip(mapped, trip).policy?.tourismReminders?.length,
      mapped.policy?.tourismReminders?.length,
    );
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, endsOn: addDays(startsOn, 14) }, true)
        .status,
      'arrival',
    );
  }
  for (const startsOn of ['2026-06-14', '2026-10-16'])
    assert.equal(
      getEligibility(
        destination,
        passport,
        [],
        { ...data.trip, startsOn, endsOn: addDays(startsOn, 6) },
        true,
      ).status,
      'arrival',
    );
  assert.notEqual(
    getEligibility(destination, passport, [], { ...data.trip, purpose: 'work' }, true).status,
    'free',
  );
});

test('Lao and Cambodian entry deadline visas allow authorised stays after entry window expires', () => {
  for (const [code, typeId] of [
    ['LA', 'LA:EVISA'],
    ['KH', 'KH:T'],
  ] as const) {
    const visa: Visa = {
      ...data.visas[1],
      destination: code,
      typeId,
      isDemo: false,
      entries: 'single',
      startsOn: '2026-08-01',
      expiresOn: '2026-10-10',
      maxStay: 30,
    };
    const destination = findDestination(code)!;
    const trip = { ...data.trip, startsOn: '2026-10-10', endsOn: '2026-11-08' };
    assert.equal(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
    assert.notEqual(
      getEligibility(destination, passport, [visa], { ...trip, startsOn: '2026-10-11' }, true)
        .status,
      'owned',
    );
    assert.notEqual(
      getEligibility(destination, passport, [visa], { ...trip, endsOn: '2026-11-09' }, true).status,
      'owned',
    );
    assert.notEqual(
      getEligibility(destination, passport, [{ ...visa, passportId: 'other' }], trip, true).status,
      'owned',
    );
  }
  assert.equal(suggestedVisaExpiry(findVisaType('LA:EVISA'), '2026-10-01', 'single'), '2026-11-30');
  assert.equal(suggestedVisaExpiry(findVisaType('KH:T'), '2026-10-01', 'single'), '2027-01-01');
});

test('Maldives bilateral exemption stays distinct from general arrival visas and significant route restrictions persist', () => {
  assert.equal(findDestination('MV')?.base, 'free');
  assert.equal(findDestination('MV')?.policy?.minPassportMonths, 1);
  assert.equal(findDestination('TL')?.stay, 30);
  assert.equal(findDestination('SA')?.stay, 90);
  assert.ok(findDestination('TL')?.policy?.arrivalNotes?.some((note) => note.includes('陆路')));
  assert.ok(findDestination('LA')?.policy?.arrivalNotes?.some((note) => note.includes('磨丁铁路')));
  assert.deepEqual(findVisaType('LA:LA-B2')?.purposes, ['work']);
  assert.deepEqual(findVisaType('LA:NI-B2')?.purposes, ['business']);
  assert.equal(findVisaType('SA:TOURIST')?.defaultEntries, 'multiple');
});
