import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, parseAppData, seedData } from '../src/domain';
import type { Passport, Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { getMapEligibility } from '../src/mapEligibility';
import { destinationForDocument } from '../src/regionalTravel';

const data = seedData('2026-10-03');
const passport = data.passports[0];
const permit: Passport = {
  ...passport,
  id: 'hkmo-doc',
  identifier: 'HKMO123',
  type: 'hkmo',
  name: '港澳通行证',
};
const endorsement: Visa = {
  ...data.visas[0],
  passportId: permit.id,
  destination: 'HK',
  typeId: 'HK:G',
  isDemo: false,
  maxStay: 30,
};
test('passport transit is conditional and limited to seven days', () => {
  for (const code of ['HK', 'MO']) {
    const destination = findDestination(code)!;
    const result = getEligibility(destination, passport, [], data.trip, true);
    assert.equal(result.status, 'free');
    assert.ok(result.reasons.some((text) => text.includes('仅限过境')));
    assert.equal(
      getEligibility(destination, passport, [], { ...data.trip, endsOn: '2026-10-17' }, true)
        .status,
      'unknown',
    );
  }
  assert.equal(
    getEligibility(
      findDestination('MO')!,
      { ...passport, expiresOn: '2026-12-01' },
      [],
      data.trip,
      true,
    ).status,
    'unknown',
  );
});
test('HKMO endorsements require the exact travel permit and enforce G seven-day stay', () => {
  const destination = findDestination('HK')!;
  const result = getEligibility(destination, permit, [endorsement], data.trip, true);
  assert.equal(result.status, 'owned');
  assert.equal(result.maxStay, 7);
  assert.notEqual(
    getEligibility(destination, { ...permit, id: 'another' }, [endorsement], data.trip, true)
      .status,
    'owned',
  );
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...endorsement, passportId: passport.id }],
      data.trip,
      true,
    ).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, permit, [endorsement], { ...data.trip, endsOn: '2026-10-17' }, true)
      .status,
    'owned',
  );
  assert.equal(
    getEligibility(findDestination('US')!, permit, data.visas, data.trip, true).label,
    '不适用',
  );
  assert.equal(
    getMapEligibility(findDestination('CN')!, permit, [], data.trip, true).status,
    'home',
  );
  assert.equal(
    parseAppData({ ...data, passports: [passport, permit] })?.passports[1].name,
    '港澳通行证',
  );
});
test('Taiwan permit is recordable with the supported overseas departure route', () => {
  const destination = findDestination('TW')!;
  const visa: Visa = {
    ...data.visas[0],
    destination: 'TW',
    typeId: 'TW:ENTRY-TOURISM',
    isDemo: false,
    maxStay: 15,
  };
  assert.equal(getEligibility(destination, passport, [visa], data.trip, true).status, 'owned');
  assert.ok(
    destinationForDocument(destination, passport).policy?.tourismCredentialNotes?.some(
      (note) => note.target === 'visa' && note.text.includes('必须从中国大陆境外'),
    ),
  );
  assert.equal(getEligibility(destination, permit, [visa], data.trip, true).status, 'unknown');
});

test('inapplicable documents fail before dates or visa records in both map modes', () => {
  const destination = findDestination('US')!;
  const workVisa: Visa = {
    ...data.visas[1],
    passportId: permit.id,
    typeId: 'US:H-1B',
    purpose: 'work',
    isDemo: false,
  };
  for (const purpose of ['tourism', 'other'] as const) {
    const result = getMapEligibility(
      destination,
      permit,
      [workVisa],
      { ...data.trip, purpose },
      true,
    );
    assert.equal(result.label, '不适用');
    assert.equal(result.documentApplicable, false);
    assert.equal(result.visa, undefined);
    assert.deepEqual(result.checks, []);
  }
  assert.equal(
    getEligibility(
      destination,
      { ...permit, expiresOn: '2020-01-01' },
      [],
      { ...data.trip, startsOn: '' },
      true,
    ).documentApplicable,
    false,
  );
});
