import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { destinationForTrip } from '../src/policyWindows';
import { getMapEligibility } from '../src/mapEligibility';
import { findVisaType } from '../src/visaTypes';

const data = seedData('2026-10-03');
const passport = data.passports[0];

test('Bangladesh and Bahrain verified arrival durations never grant an unapproved extension', () => {
  for (const code of ['BD', 'BH']) {
    const destination = findDestination(code)!;
    const trip = { ...data.trip, startsOn: '2026-10-10', endsOn: '2026-11-08' };
    assert.equal(getEligibility(destination, passport, [], trip, true).status, 'arrival');
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, endsOn: '2026-11-09' }, true).status,
      'required',
    );
    assert.equal(destination.policy?.quality, 'official');
    assert.equal(destination.policy?.tourismReminders?.length, 0);
  }
  assert.deepEqual(findDestination('BH')?.policy?.arrivalStayOptions, [14, 30]);
  assert.ok(findDestination('BH')?.policy?.arrivalNotes?.some((note) => note.includes('国际机场')));
  assert.ok(findDestination('BD')?.policy?.arrivalNotes?.some((note) => note.includes('500美元')));
  assert.equal(findVisaType('BD:VOA')?.defaultStay, 30);
  assert.equal(findVisaType('BD:VOA')?.defaultEntries, 'single');
});

test('Jordan temporary residency uses three calendar months rather than a constant 90 days', () => {
  const destination = findDestination('JO')!;
  for (const [startsOn, endsOn, days] of [
    ['2026-07-01', '2026-09-30', 92],
    ['2027-01-31', '2027-04-29', 89],
    ['2027-02-01', '2027-04-30', 89],
  ] as const) {
    const trip = { ...data.trip, startsOn, endsOn };
    assert.equal(destinationForTrip(destination, trip).stay, days);
    assert.equal(getEligibility(destination, passport, [], trip, true).status, 'arrival');
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, endsOn: addDays(endsOn, 1) }, true)
        .status,
      'required',
    );
  }
  assert.ok(destination.policy?.arrivalNotes?.some((note) => note.includes('侯赛因国王大桥')));
  assert.notEqual(
    getEligibility(destination, passport, [], { ...data.trip, purpose: 'work' }, true).status,
    'arrival',
  );
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [],
      { ...data.trip, startsOn: '2025-12-01', endsOn: '2025-12-08' },
      true,
    ).status,
    'arrival',
  );
});

test('Philippine catalog distinguishes entry deadline, purpose, binding and long-term visa classes', () => {
  const destination = findDestination('PH')!;
  const trip = { ...data.trip, startsOn: '2026-10-10', endsOn: '2026-11-08' };
  const visa: Visa = {
    ...data.visas[0],
    destination: 'PH',
    typeId: 'PH:9(a-2)',
    startsOn: '2026-08-01',
    expiresOn: '2026-10-10',
    maxStay: 30,
    isDemo: false,
  };
  assert.equal(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, startsOn: '2026-10-11' }, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [{ ...visa, passportId: 'other' }], trip, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, purpose: 'work' }, true).status,
    'owned',
  );
  const work: Visa = { ...visa, typeId: 'PH:9(g)', purpose: 'work', expiresOn: '2027-01-01' };
  assert.equal(
    getMapEligibility(destination, passport, [work], { ...trip, purpose: 'other' }, true).status,
    'work',
  );
  assert.deepEqual(findVisaType('PH:9(f)')?.purposes, ['study']);
  assert.deepEqual(findVisaType('PH:9(a-1)')?.purposes, ['business']);
  assert.equal(findVisaType('PH:9(a-2)')?.defaultStay, undefined);
});
