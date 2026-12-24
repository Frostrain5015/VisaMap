import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import { findDestination } from '../src/destinations';
import { getEntryPaths } from '../src/entryPaths';
import { credentialPolicyNotes } from '../src/credentialPresentation';

const data = seedData('2026-10-04');
const destination = findDestination('TR')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-07' };
const passport = { ...data.passports[0], expiresOn: addDays(trip.startsOn, 150) };

test('Türkiye checks 150 days against the exemption allowance even for a seven-day trip', () => {
  assert.equal(getEligibility(destination, passport, [], trip, false).status, 'free');
  const short = { ...passport, expiresOn: addDays(trip.startsOn, 149) };
  const result = getEligibility(destination, short, [], trip, false);
  assert.equal(result.label, '护照剩余有效期不足');
  assert.match(result.reasons.join(' '), /150天/);
  assert.equal(getEntryPaths(destination, short, [], trip, true)[0].usable, false);
  assert.equal(getEntryPaths(destination, passport, [], trip, true)[0].usable, true);
  const notes = credentialPolicyNotes(destination, 'tourism');
  assert.ok(notes.passport.some((note) => note.includes('150天') && note.includes('建议')));
  assert.deepEqual(notes.visa, []);
});

test('Türkiye tourism and transit exemptions retain purpose and ninety-day limits', () => {
  const fullTrip = { ...trip, endsOn: addDays(trip.startsOn, 89) };
  for (const purpose of ['tourism', 'transit'] as const) {
    assert.equal(
      getEligibility(destination, passport, [], { ...fullTrip, purpose }, false).status,
      'free',
    );
    assert.notEqual(
      getEligibility(
        destination,
        passport,
        [],
        { ...fullTrip, purpose, endsOn: addDays(trip.startsOn, 90) },
        false,
      ).status,
      'free',
    );
  }
  for (const purpose of ['study', 'work', 'business', 'residence'] as const)
    assert.notEqual(
      getEligibility(destination, passport, [], { ...trip, purpose }, false).status,
      'free',
    );
});

test('Day-based passport requirements use their configured reference date without replacing month rules', () => {
  const policy = destination.policy!;
  const exitBased = {
    ...destination,
    policy: { ...policy, minPassportDays: 60, passportValidityFrom: 'exit' as const },
  };
  const exitPassport = { ...passport, expiresOn: addDays(trip.endsOn, 60) };
  assert.equal(getEligibility(exitBased, exitPassport, [], trip, false).status, 'free');
  assert.notEqual(
    getEligibility(
      exitBased,
      { ...exitPassport, expiresOn: addDays(trip.endsOn, 59) },
      [],
      trip,
      false,
    ).status,
    'free',
  );
  const combined = { ...destination, policy: { ...policy, minPassportMonths: 6 } };
  assert.notEqual(getEligibility(combined, passport, [], trip, false).status, 'free');
});
