import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, seedData, parseAppData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { destinationForTrip } from '../src/policyWindows';
import { credentialPolicyNotes } from '../src/credentialPresentation';
import { findVisaType } from '../src/visaTypes';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const destination = findDestination('TJ')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-14' };
const electronic: Visa = {
  ...data.visas[0],
  destination: 'TJ',
  typeId: 'TJ:EVISA',
  startsOn: '2026-11-01',
  expiresOn: '2027-01-29',
  maxStay: 60,
  isDemo: false,
};

test('Tajik senior exemption is age-dependent at entry and capped at fourteen days', () => {
  const senior = { ...passport, birthOn: '1971-11-01' };
  assert.equal(getEligibility(destination, senior, [], trip, true).status, 'free');
  assert.equal(
    getEligibility(destination, { ...senior, birthOn: '1971-11-02' }, [], trip, true).status,
    'required',
  );
  assert.equal(getEligibility(destination, passport, [], trip, true).status, 'required');
  assert.equal(
    getEligibility(destination, senior, [], { ...trip, endsOn: '2026-11-15' }, true).status,
    'required',
  );
  for (const purpose of ['work', 'study', 'residence', 'business'] as const)
    assert.notEqual(
      getEligibility(destination, senior, [], { ...trip, purpose }, true).status,
      'free',
    );
  assert.notEqual(
    getEligibility(
      destination,
      senior,
      [],
      { ...trip, startsOn: '2024-04-30', endsOn: '2024-05-01' },
      true,
    ).status,
    'free',
  );
  assert.equal(
    getEligibility(destination, { ...senior, type: 'hkmo' }, [], trip, true).documentApplicable,
    false,
  );
});

test('Senior map and detail resolve the same fourteen-day policy and passport note', () => {
  const senior = { ...passport, birthOn: '1960-02-29', expiresOn: '2026-11-14' };
  const resolved = destinationForTrip(destination, trip, senior);
  assert.equal(resolved.stay, 14);
  assert.equal(getEligibility(destination, senior, [], trip, true).status, 'free');
  assert.ok(
    credentialPolicyNotes(resolved, 'tourism').passport.some(
      (note) => note.includes('55') && note.includes('14'),
    ),
  );
  assert.equal(resolved.policy?.minPassportMonths, null);
});

test('Tajik electronic visa enforces sixty days, full validity, passport buffer and binding', () => {
  const longTrip = { ...trip, endsOn: '2026-12-30' };
  assert.equal(getEligibility(destination, passport, [electronic], longTrip, true).status, 'owned');
  for (const visa of [
    { ...electronic, passportId: 'other' },
    { ...electronic, isDemo: true },
    { ...electronic, entries: 'used' as const },
    { ...electronic, startsOn: '2026-11-02' },
    { ...electronic, expiresOn: '2026-12-29' },
    { ...electronic, typeId: 'TJ:M', purpose: 'tourism' as const },
  ])
    assert.notEqual(getEligibility(destination, passport, [visa], longTrip, true).status, 'owned');
  const result = getEligibility(
    destination,
    passport,
    [{ ...electronic, maxStay: 90 }],
    { ...longTrip, endsOn: '2026-12-31' },
    true,
  );
  assert.notEqual(result.status, 'owned');
  assert.ok(result.reasons.some((reason) => reason.includes('60天')));
  assert.equal(
    getEligibility(destination, { ...passport, expiresOn: '2027-05-01' }, [electronic], trip, true)
      .status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2027-04-30' }, [electronic], trip, true)
      .status,
    'owned',
  );
  assert.equal(
    getEligibility(
      destination,
      { ...passport, birthOn: '1960-01-01' },
      [electronic],
      longTrip,
      true,
    ).status,
    'owned',
  );
});

test('Optional birth dates round-trip and malformed dates cannot unlock senior eligibility', () => {
  assert.ok(parseAppData(data));
  const seniorData = { ...data, passports: [{ ...passport, birthOn: '1960-02-29' }] };
  assert.equal(parseAppData(seniorData)?.passports[0].birthOn, '1960-02-29');
  for (const birthOn of ['1971-02-30', 'garbage', 1960])
    assert.equal(parseAppData({ ...data, passports: [{ ...passport, birthOn }] }), null);
  assert.equal(
    getEligibility(destination, { ...passport, birthOn: '1971-02-30' }, [], trip, true).status,
    'required',
  );
  assert.deepEqual(findVisaType('TJ:M')?.purposes, ['work']);
  assert.deepEqual(findVisaType('TJ:O1')?.purposes, ['study']);
  assert.deepEqual(findVisaType('TJ:TR')?.purposes, ['transit']);
  assert.ok(findVisaType('TJ:EVISA')?.notes?.some((note) => note.includes('GBAO')));
});
