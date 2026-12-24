import test from 'node:test';
import assert from 'node:assert/strict';
import { allDestinations, findDestination } from '../src/destinations';
import { getEligibility, parseAppData, seedData } from '../src/domain';
import type { Passport, Visa } from '../src/domain';
import { getCombinedMapEligibility, getMapEligibility } from '../src/mapEligibility';
import { destinationForDocument } from '../src/regionalTravel';
import { visaTypesFor } from '../src/visaTypes';

const data = seedData('2026-10-04');
const cn = data.passports[0];
const hk: Passport = {
  id: 'hk',
  issuer: 'HK',
  type: 'hksar',
  name: '香港特区护照',
  identifier: 'K1234567',
  expiresOn: '2034-06-30',
};
const permit: Passport = { ...cn, id: 'hkmo', type: 'hkmo', name: '港澳通行证' };
const trip = { startsOn: '2026-11-01', endsOn: '2026-11-07', purpose: 'tourism' as const };
const visa: Visa = {
  ...data.visas[0],
  isDemo: false,
  typeId: 'JP:短期滞在-观光',
  startsOn: '2026-01-01',
  expiresOn: '2030-01-01',
  maxStay: 30,
};

test('multi-document map unions independent policies without changing individual results', () => {
  const japan = findDestination('JP')!;
  assert.equal(getMapEligibility(japan, cn, [], trip, true).status, 'required');
  assert.equal(getMapEligibility(japan, hk, [], trip, true).status, 'free');
  for (const documents of [
    [cn, hk],
    [hk, cn],
  ])
    assert.equal(getCombinedMapEligibility(japan, documents, [], trip, true).status, 'free');
  assert.equal(getCombinedMapEligibility(japan, [cn, permit], [visa], trip, true).status, 'owned');
  assert.equal(getCombinedMapEligibility(japan, [permit], [visa], trip, true).status, 'unknown');
  assert.equal(getCombinedMapEligibility(japan, [], [visa], trip, true).status, 'unknown');
  assert.equal(
    getCombinedMapEligibility(findDestination('CN')!, [hk, cn], [], trip, true).status,
    'home',
  );
  assert.equal(
    getCombinedMapEligibility(findDestination('HK')!, [cn, hk], [], trip, true).status,
    'home',
  );
});

test('a visa on an expired or unselected document cannot be borrowed by another document', () => {
  const japan = findDestination('JP')!;
  const fresh = { ...cn, id: 'fresh' };
  const expired = { ...cn, expiresOn: '2026-01-01' };
  assert.equal(
    getCombinedMapEligibility(japan, [expired, fresh], [visa], trip, true).status,
    'required',
  );
  assert.equal(getCombinedMapEligibility(japan, [fresh], [visa], trip, true).status, 'required');
  assert.equal(
    getCombinedMapEligibility(japan, [cn, fresh], [visa], trip, false).status,
    'required',
  );
  assert.equal(
    getCombinedMapEligibility(japan, [cn, { ...hk, expiresOn: '2026-01-01' }], [], trip, true)
      .status,
    'required',
  );
  const work: Visa = {
    ...visa,
    destination: 'US',
    typeId: 'US:H-1B',
    purpose: 'work',
    maxStay: 365,
  };
  const nonTourism = { ...trip, purpose: 'other' as const };
  assert.equal(
    getCombinedMapEligibility(findDestination('US')!, [cn, hk], [work], nonTourism, false).status,
    'work',
  );
  assert.equal(
    getMapEligibility(findDestination('US')!, hk, [work], nonTourism, false).status,
    'unknown',
  );
});

test('query selection migrates from the default document and preserves an explicit empty selection', () => {
  const archive = { ...data, passports: [cn, hk], selectedPassportIds: [hk.id, cn.id] };
  assert.deepEqual(parseAppData(archive)?.selectedPassportIds, [hk.id, cn.id]);
  assert.deepEqual(parseAppData({ ...archive, selectedPassportIds: [] })?.selectedPassportIds, []);
  const legacy = { ...archive, selectedPassportIds: undefined };
  assert.deepEqual(parseAppData(legacy)?.selectedPassportIds, [cn.id]);
  assert.equal(parseAppData({ ...archive, selectedPassportIds: ['missing'] }), null);
  assert.equal(parseAppData({ ...archive, selectedPassportIds: [hk.id, hk.id] }), null);
});

test('ETA validates exact passport, purpose, entry deadline and calendar-month stay', () => {
  const uk = findDestination('GB')!;
  const eta: Visa = {
    ...visa,
    passportId: hk.id,
    destination: 'GB',
    typeId: 'GB:ETA',
    name: '英国电子旅行授权',
    maxStay: null,
    expiresOn: '2026-11-01',
  };
  const evaluate = (record = eta, document = hk, journey = trip) =>
    getEligibility(uk, document, [record], journey, true);
  assert.equal(evaluate().status, 'owned');
  assert.equal(evaluate().maxStay, 181);
  assert.equal(evaluate({ ...eta, passportId: cn.id }, cn).status, 'required');
  assert.notEqual(evaluate({ ...eta, passportId: 'another' }).status, 'owned');
  assert.notEqual(evaluate({ ...eta, expiresOn: '2026-10-31' }).status, 'owned');
  assert.notEqual(
    getEligibility(uk, hk, [eta], { ...trip, purpose: 'work' }, true).status,
    'owned',
  );
  assert.equal(evaluate(eta, hk, { ...trip, endsOn: '2027-04-30' }).status, 'owned');
  assert.notEqual(evaluate(eta, hk, { ...trip, endsOn: '2027-05-01' }).status, 'owned');
});

test('Guam ETA requires the paired Hong Kong identity document confirmation', () => {
  const eta: Visa = {
    ...visa,
    passportId: hk.id,
    destination: 'GU',
    typeId: 'GU:G-CNMI-ETA',
    name: '关岛电子旅行授权',
    maxStay: null,
  };
  const destination = findDestination('GU')!;
  const missing = getEligibility(destination, hk, [eta], trip, true);
  assert.notEqual(missing.status, 'owned');
  assert.ok(missing.reasons.some((reason) => reason.includes('香港永久性居民身份证')));
  assert.equal(
    getEligibility(destination, hk, [{ ...eta, entryPermission: true }], trip, true).status,
    'owned',
  );
});

test('every supported ETA policy has a recognized authorization type for the querying document', () => {
  for (const document of [cn, hk]) {
    for (const destination of allDestinations) {
      const policy = destinationForDocument(destination, document);
      if (policy.base !== 'eta') continue;
      assert.ok(
        visaTypesFor(destination.code).some(
          (type) =>
            type.electronicAuthorization &&
            (!type.documentTypes || type.documentTypes.includes(document.type)),
        ),
        `${document.type}:${destination.code} missing ETA entry`,
      );
    }
  }
});
