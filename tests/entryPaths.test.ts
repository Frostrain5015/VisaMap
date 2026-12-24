import test from 'node:test';
import assert from 'node:assert/strict';
import { seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { getEntryPaths, prioritizeUsable } from '../src/entryPaths';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-07' };
const visa: Visa = {
  ...data.visas[0],
  isDemo: false,
  destination: 'JP',
  typeId: 'JP:短期滞在-观光',
  purpose: 'tourism',
  startsOn: '2026-01-01',
  expiresOn: '2030-01-01',
  maxStay: 30,
};

test('visa-free document and each valid document/visa combination are independent entry paths', () => {
  const free = getEntryPaths(findDestination('SG')!, passport, [], trip, true);
  assert.equal(free[0].usable, true);
  assert.equal(free[0].kind, 'travel-document');
  const paths = getEntryPaths(
    findDestination('JP')!,
    passport,
    [visa, { ...visa, id: 'second' }],
    trip,
    true,
  );
  assert.equal(paths[0].usable, false);
  assert.equal(paths.filter((path) => path.usable && path.enabled).length, 2);
  assert.deepEqual(
    paths.slice(1).map((path) => path.authorizationId),
    [visa.id, 'second'],
  );
  assert.ok(paths.every((path) => path.documentId === passport.id));
});
test('disabled overlay, wrong binding, unsuitable purpose and expired documents cannot create highlighted paths', () => {
  const disabled = getEntryPaths(findDestination('JP')!, passport, [visa], trip, false);
  assert.equal(disabled[1].enabled, false);
  assert.equal(
    getEntryPaths(findDestination('JP')!, passport, [{ ...visa, passportId: 'other' }], trip, true)
      .length,
    1,
  );
  assert.equal(
    getEntryPaths(
      findDestination('JP')!,
      passport,
      [visa],
      { ...trip, purpose: 'study' },
      true,
    ).some((path) => path.usable),
    false,
  );
  assert.equal(
    getEntryPaths(
      findDestination('SG')!,
      { ...passport, expiresOn: '2026-10-01' },
      [],
      trip,
      true,
    )[0].usable,
    false,
  );
  assert.equal(
    getEntryPaths(findDestination('SG')!, passport, [], { ...trip, endsOn: '2026-12-10' }, true)[0]
      .usable,
    false,
  );
});

test('usable-first presentation respects current route validation and leaves archive order unchanged', () => {
  const valid = { ...visa, id: 'valid' };
  const expired = { ...visa, id: 'expired', expiresOn: '2026-01-01' };
  const paths = getEntryPaths(findDestination('JP')!, passport, [expired, valid], trip, true);
  const order = paths.map((path) => path.id);
  const sorted = prioritizeUsable(paths, (path) => path.usable && path.enabled);
  assert.equal(sorted[0].authorizationId, 'valid');
  assert.deepEqual(
    sorted.slice(1).map((path) => path.id),
    [paths[0].id, paths[1].id],
  );
  assert.deepEqual(
    paths.map((path) => path.id),
    order,
  );
  const disabled = getEntryPaths(findDestination('JP')!, passport, [expired, valid], trip, false);
  assert.deepEqual(
    prioritizeUsable(disabled, (path) => path.usable && path.enabled),
    disabled,
  );
});
