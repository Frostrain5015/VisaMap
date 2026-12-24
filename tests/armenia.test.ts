import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const destination = findDestination('AM')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2027-01-29' };

test('Armenia applies the Chinese passport treaty limit of ninety days, not generic 180 days', () => {
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(destination.policy?.validFrom, '2020-01-19');
  assert.equal(destination.policy?.stay, 90);
  for (const purpose of ['tourism', 'business', 'family', 'transit'] as const)
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
      'free',
    );
  assert.notEqual(
    getEligibility(destination, passport, [], { ...trip, endsOn: addDays(trip.endsOn, 1) }, true)
      .status,
    'free',
  );
  for (const purpose of ['work', 'study', 'residence', 'other'] as const)
    assert.notEqual(
      getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
      'free',
    );
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [],
      { ...trip, startsOn: '2020-01-18', endsOn: '2020-01-18' },
      true,
    ).status,
    'free',
  );
});

test('Armenia checks six calendar months of passport validity from entry with an inclusive boundary', () => {
  assert.equal(
    getEligibility(destination, { ...passport, expiresOn: '2027-05-01' }, [], trip, true).status,
    'free',
  );
  const result = getEligibility(
    destination,
    { ...passport, expiresOn: '2027-04-30' },
    [],
    trip,
    true,
  );
  assert.notEqual(result.status, 'free');
  assert.ok(result.reasons.some((reason) => reason.includes('入境后至少6个月')));
});

test('Armenian rolling stay condition belongs to the passport', () => {
  const notes = credentialPolicyNotes(destination, 'tourism');
  assert.ok(
    notes.passport.some(
      (note) => note.includes('180天') && note.includes('90天') && note.includes('既往'),
    ),
  );
  assert.equal(notes.visa.length, 0);
  assert.deepEqual(credentialPolicyNotes(destination, 'work').passport, []);
});
