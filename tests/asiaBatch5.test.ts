import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, seedData } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';

const data = seedData('2026-10-04');
const passport = data.passports[0];
test('Central Asian mutual exemptions enforce thirty days, purpose and treaty effective dates', () => {
  for (const [code, effectiveDate] of [
    ['KZ', '2023-11-10'],
    ['UZ', '2025-06-01'],
    ['AZ', '2025-07-16'],
  ]) {
    const destination = findDestination(code)!;
    const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-30' };
    for (const purpose of ['tourism', 'business', 'family', 'transit'] as const) {
      assert.equal(
        getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
        'free',
      );
    }
    assert.notEqual(
      getEligibility(destination, passport, [], { ...trip, endsOn: '2026-12-01' }, true).status,
      'free',
    );
    for (const purpose of ['study', 'work', 'residence'] as const) {
      assert.notEqual(
        getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
        'free',
      );
    }
    assert.equal(destination.policy?.validFrom, effectiveDate);
    assert.notEqual(
      getEligibility(
        destination,
        passport,
        [],
        { ...trip, startsOn: '2023-01-01', endsOn: '2023-01-10' },
        true,
      ).status,
      'free',
    );
    assert.equal(destination.policy?.quality, 'official');
    assert.ok(
      credentialPolicyNotes(destination, 'tourism').passport.some(
        (note) => note.includes('180天') && note.includes('既往'),
      ),
    );
  }
});
test('Azerbaijan registration belongs to the passport, not a generic visa or warning block', () => {
  const notes = credentialPolicyNotes(findDestination('AZ')!, 'tourism');
  assert.ok(notes.passport.some((note) => note.includes('超过15天') && note.includes('登记')));
  assert.equal(notes.visa.length, 0);
  for (const code of ['KZ', 'UZ']) {
    assert.ok(
      !credentialPolicyNotes(findDestination(code)!, 'tourism').passport.some((note) =>
        note.includes('超过15天'),
      ),
    );
  }
});
