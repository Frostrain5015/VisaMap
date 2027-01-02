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
const permit: Passport = {
  ...cn,
  id: 'hkmo',
  type: 'hkmo',
  name: '港澳通行证',
  identifier: 'C12345678',
};
const trip = { startsOn: '2026-11-01', endsOn: '2026-11-07', purpose: 'tourism' as const };
const visa: Visa = {
  ...data.visas[0],
  isDemo: false,
  typeId: 'JP:短期滞在-观光',
  startsOn: '2026-01-01',
  expiresOn: '2030-01-01',
  maxStay: 30,
};

test('multi-document map unions mainland documents without cross-borrowing bindings', () => {
  const japan = findDestination('JP')!;
  assert.equal(getMapEligibility(japan, cn, [], trip, true).status, 'required');
  assert.equal(getCombinedMapEligibility(japan, [cn, permit], [visa], trip, true).status, 'owned');
  assert.equal(getCombinedMapEligibility(japan, [permit], [visa], trip, true).status, 'unknown');
  assert.equal(getCombinedMapEligibility(japan, [], [visa], trip, true).status, 'unknown');
  assert.equal(
    getCombinedMapEligibility(findDestination('CN')!, [permit, cn], [], trip, true).status,
    'home',
  );
  assert.equal(getMapEligibility(findDestination('TW')!, cn, [], trip, true).status, 'permit');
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
  const work: Visa = {
    ...visa,
    destination: 'US',
    typeId: 'US:H-1B',
    purpose: 'work',
    maxStay: 365,
  };
  const nonTourism = { ...trip, purpose: 'other' as const };
  assert.equal(
    getCombinedMapEligibility(findDestination('US')!, [cn, permit], [work], nonTourism, false)
      .status,
    'work',
  );
  assert.equal(
    getMapEligibility(findDestination('US')!, permit, [work], nonTourism, false).status,
    'unknown',
  );
});

test('query selection migrates from the default document and preserves an explicit empty selection', () => {
  const archive = { ...data, passports: [cn, permit], selectedPassportIds: [permit.id, cn.id] };
  assert.deepEqual(parseAppData(archive)?.selectedPassportIds, [permit.id, cn.id]);
  assert.deepEqual(parseAppData({ ...archive, selectedPassportIds: [] })?.selectedPassportIds, []);
  const legacy = { ...archive, selectedPassportIds: undefined };
  assert.deepEqual(parseAppData(legacy)?.selectedPassportIds, [cn.id]);
  assert.equal(parseAppData({ ...archive, selectedPassportIds: ['missing'] }), null);
  assert.equal(parseAppData({ ...archive, selectedPassportIds: [permit.id, permit.id] }), null);
});

test('Taiwan entry permit binds strictly to Chinese passport (overseas departure), not HKMO permit', () => {
  const tw = findDestination('TW')!;
  const twEntry: Visa = {
    ...visa,
    passportId: cn.id,
    destination: 'TW',
    typeId: 'TW:ENTRY-TOURISM',
    name: '入台证（境外居留大陆居民观光）',
    maxStay: 15,
  };
  assert.equal(getEligibility(tw, cn, [twEntry], trip, true).status, 'owned');
  assert.notEqual(getEligibility(tw, permit, [twEntry], trip, true).status, 'owned');
});

test('every supported ETA policy has a recognized authorization type for the querying document', () => {
  for (const document of [cn, permit]) {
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
