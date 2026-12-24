import test from 'node:test';
import assert from 'node:assert/strict';
import { seedData } from '../src/domain';
import { destinations, findDestination } from '../src/destinations';
import {
  authorizationState,
  isCurrentAuthorization,
  usableAuthorizationIds,
} from '../src/authorizationState';
import { queryForAuthorization } from '../src/queryNavigation';

test('current records exclude future, incomplete, consumed and unrecognized authorizations', () => {
  const visa = { ...seedData('2026-10-04').visas[0], isDemo: false };
  assert.equal(isCurrentAuthorization(visa, '2026-10-04'), true);
  assert.equal(authorizationState({ ...visa, startsOn: '2026-12-01' }, '2026-10-04'), 'future');
  assert.equal(isCurrentAuthorization({ ...visa, startsOn: '' }, '2026-10-04'), false);
  assert.equal(isCurrentAuthorization({ ...visa, entries: 'used' }, '2026-10-04'), false);
  assert.equal(
    isCurrentAuthorization({ ...visa, typeId: undefined, name: 'unrecognized' }, '2026-10-04'),
    false,
  );
  assert.equal(authorizationState({ ...visa, expiresOn: '2026-09-01' }, '2026-10-04'), 'expired');
});
test('map summary uses planned travel, purpose, duration and the bound passport', () => {
  const data = seedData('2026-10-04');
  const visa = { ...data.visas[0], isDemo: false, startsOn: '2026-10-20' };
  const trip = { startsOn: '2026-11-01', endsOn: '2026-11-07', purpose: 'tourism' as const };
  const japan = findDestination('JP')!;
  assert.equal(usableAuthorizationIds([japan], data.passports, [visa], trip).size, 1);
  assert.equal(
    usableAuthorizationIds([japan], data.passports, [visa], { ...trip, purpose: 'work' }).size,
    0,
  );
  assert.equal(
    usableAuthorizationIds([japan], data.passports, [{ ...visa, maxStay: 3 }], trip).size,
    0,
  );
  assert.equal(
    usableAuthorizationIds(
      [japan],
      [{ ...data.passports[0], expiresOn: '2026-11-03' }],
      [visa],
      trip,
    ).size,
    0,
  );
  assert.equal(
    usableAuthorizationIds([japan], data.passports, [{ ...visa, passportId: 'other' }], trip).size,
    0,
  );
});
test('map summary recognizes third-country routes and counts a credential only once', () => {
  const data = seedData('2026-10-04');
  const visa = {
    ...data.visas[1],
    isDemo: false,
    typeId: 'US:H-1B',
    purpose: 'work' as const,
    startsOn: '2026-01-01',
    expiresOn: '2030-01-01',
  };
  const trip = { startsOn: '2026-11-01', endsOn: '2026-11-07', purpose: 'tourism' as const };
  assert.equal(
    usableAuthorizationIds([findDestination('MX')!], data.passports, [visa], trip).size,
    1,
  );
  assert.equal(usableAuthorizationIds(destinations, data.passports, [visa], trip).size, 1);
});
test('wallet navigation selects the exact source document and a compatible purpose without rewriting dates', () => {
  const data = seedData('2026-10-04');
  data.passports.push({
    ...data.passports[0],
    id: 'hk',
    type: 'hksar',
    issuer: 'HK',
    name: '香港特区护照',
  });
  data.selectedPassportIds = ['hk'];
  data.includeVisas = false;
  data.trip.purpose = 'work';
  const result = queryForAuthorization(data, data.visas[0]);
  assert.deepEqual(result.selectedPassportIds, [data.passports[0].id]);
  assert.equal(result.includeVisas, true);
  assert.equal(result.trip.purpose, 'tourism');
  assert.equal(result.trip.startsOn, data.trip.startsOn);
  assert.equal(result.trip.endsOn, data.trip.endsOn);
  assert.deepEqual(data.selectedPassportIds, ['hk']);
});
