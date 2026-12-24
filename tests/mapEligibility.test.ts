import test from 'node:test';
import assert from 'node:assert/strict';
import { findDestination } from '../src/destinations';
import { seedData } from '../src/domain';
import { getMapEligibility } from '../src/mapEligibility';
import { isPersistentFlag } from '../src/mapPresentation';

test('non-tourism maps use only actual passport-bound non-tourism credentials', () => {
  const data = seedData('2026-10-03');
  const us = findDestination('US');
  const thailand = findDestination('TH');
  assert.ok(us && thailand);
  const trip = { ...data.trip, purpose: 'other' as const };
  const china = findDestination('CN');
  assert.ok(china);
  assert.equal(getMapEligibility(china, data.passports[0], [], trip, false).status, 'home');
  assert.equal(isPersistentFlag('CN', 'home', false), true);
  assert.equal(getMapEligibility(thailand, data.passports[0], [], trip, true).status, 'unknown');
  assert.equal(isPersistentFlag('TH', 'unknown', false), false);
  const work = {
    ...data.visas[1],
    isDemo: false,
    typeId: 'US:H-1B',
    purpose: 'work' as const,
    startsOn: '2026-01-01',
    expiresOn: '2027-12-31',
    maxStay: 365,
  };
  assert.equal(getMapEligibility(us, data.passports[0], [work], trip, false).status, 'work');
  assert.equal(isPersistentFlag('US', 'work', false), true);
  assert.equal(
    getMapEligibility(us, data.passports[0], [{ ...work, passportId: 'other' }], trip, true).status,
    'unknown',
  );
  assert.equal(
    getMapEligibility(us, data.passports[0], [{ ...work, expiresOn: '2026-01-01' }], trip, true)
      .status,
    'unknown',
  );
  assert.equal(
    getMapEligibility(
      us,
      data.passports[0],
      [{ ...work, typeId: 'US:B-2', purpose: 'tourism' }],
      trip,
      true,
    ).status,
    'unknown',
  );
  assert.equal(
    getMapEligibility(
      us,
      data.passports[0],
      [{ ...work, typeId: 'US:F-1', purpose: 'study' }],
      trip,
      true,
    ).status,
    'study',
  );
  assert.equal(
    getMapEligibility(
      us,
      data.passports[0],
      [{ ...work, typeId: 'US:B-1', purpose: 'business' }],
      trip,
      true,
    ).status,
    'business',
  );
  assert.equal(
    getMapEligibility(
      us,
      data.passports[0],
      [{ ...work, typeId: 'US:B-2', purpose: 'family' }],
      trip,
      true,
    ).status,
    'visit',
  );
});
