import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { findVisaType } from '../src/visaTypes';
import { credentialPolicyNotes } from '../src/credentialPresentation';

const data = seedData('2026-10-03');
const passport = data.passports[0];
test('Iran exemption covers 21 tourist/business days and requires six-month passport validity', () => {
  const destination = findDestination('IR')!;
  const trip = { ...data.trip, startsOn: '2026-10-01', endsOn: '2026-10-21' };
  for (const purpose of ['tourism', 'business'] as const) {
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
      'free',
    );
    assert.notEqual(
      getEligibility(destination, passport, [], { ...trip, purpose, endsOn: '2026-10-22' }, true)
        .status,
      'free',
    );
  }
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2027-03-31' }, [], trip, true).status,
    'free',
  );
  assert.notEqual(
    getEligibility(destination, passport, [], { ...trip, purpose: 'work' }, true).status,
    'free',
  );
  assert.ok(
    credentialPolicyNotes(destination, 'tourism').passport.some((note) => note.includes('以色列')),
  );
});
test('Lebanon initial calendar-month stays and unresolved extension eligibility are separate', () => {
  const destination = findDestination('LB')!;
  const trip = { ...data.trip, startsOn: '2026-10-01', endsOn: '2026-10-31' };
  assert.equal(getEligibility(destination, passport, [], trip, true).status, 'arrival');
  const extension = getEligibility(
    destination,
    passport,
    [],
    { ...trip, endsOn: '2026-11-01' },
    true,
  );
  assert.equal(extension.status, 'unknown');
  assert.equal(extension.label, '延长停留资格待确认');
  assert.equal(
    getEligibility(destination, passport, [], { ...trip, endsOn: '2027-01-01' }, true).status,
    'required',
  );
  const visa: Visa = {
    ...data.visas[0],
    destination: 'LB',
    typeId: 'LB:TOURIST-VISIT',
    startsOn: '2026-09-01',
    expiresOn: '2027-01-01',
    maxStay: 92,
    isDemo: false,
  };
  assert.equal(
    getEligibility(
      destination,
      passport,
      [visa],
      { ...trip, endsOn: addDays(trip.startsOn, 91) },
      true,
    ).status,
    'owned',
  );
  assert.ok(
    credentialPolicyNotes(destination, 'tourism').passport.some((note) => note.includes('以色列')),
  );
});
test('Iran and Lebanon visa classes preserve study, employment, family and transit purposes', () => {
  assert.deepEqual(findVisaType('IR:E')?.purposes, ['study']);
  assert.deepEqual(findVisaType('IR:F')?.purposes, ['work']);
  assert.deepEqual(findVisaType('IR:G')?.purposes, ['transit']);
  assert.deepEqual(findVisaType('IR:M')?.purposes, ['family']);
  assert.deepEqual(findVisaType('LB:STUDENT-VISIT')?.purposes, ['study']);
  assert.deepEqual(findVisaType('LB:WORK')?.purposes, ['work']);
  assert.deepEqual(findVisaType('LB:BUSINESS-VISIT')?.purposes, ['business']);
  assert.deepEqual(findVisaType('LB:FAMILY-VISIT')?.purposes, ['family']);
});
