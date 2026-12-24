import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { findVisaType } from '../src/visaTypes';
import { credentialRequirement } from '../src/credentialPresentation';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const destination = findDestination('KG')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-30' };
const tourist: Visa = {
  ...data.visas[0],
  destination: 'KG',
  typeId: 'KG:TS',
  startsOn: '2026-11-01',
  expiresOn: '2026-11-30',
  maxStay: 30,
  isDemo: false,
};

test('Kyrgyzstan current tourism is TS, not the former Sapar tourism category', () => {
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(destination.policy?.base, 'evisa');
  assert.equal(getEligibility(destination, passport, [], trip, true).status, 'required');
  assert.match(credentialRequirement(destination, 'tourism').name, /TS类/);
  assert.equal(getEligibility(destination, passport, [tourist], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...tourist, expiresOn: '2026-12-31', maxStay: 90 }],
      { ...trip, endsOn: '2026-12-01' },
      true,
    ).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...tourist, typeId: 'KG:J', purpose: 'tourism' }],
      trip,
      true,
    ).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [tourist], { ...trip, purpose: 'work' }, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [{ ...tourist, passportId: 'other' }], trip, true).status,
    'owned',
  );
});
test('Kyrgyz passport buffer runs from visa expiry and visa validity must cover the complete stay', () => {
  assert.equal(
    getEligibility(destination, { ...passport, expiresOn: '2027-05-30' }, [tourist], trip, true)
      .status,
    'owned',
  );
  const rejected = getEligibility(
    destination,
    { ...passport, expiresOn: '2027-05-29' },
    [tourist],
    trip,
    true,
  );
  assert.notEqual(rejected.status, 'owned');
  assert.ok(
    rejected.reasons.some((reason) => reason.includes('本签证到期后') && reason.includes('6个月')),
  );
  assert.notEqual(
    getEligibility(destination, passport, [{ ...tourist, expiresOn: '2026-11-29' }], trip, true)
      .status,
    'owned',
  );
});
test('Long foreign visa exemptions check original term over three years instead of remaining validity', () => {
  const shortTrip = { ...trip, endsOn: '2026-11-07' };
  for (const [issuer, typeId] of [
    ['US', 'US:B1/B2'],
    ['SCH', 'SCH:C'],
  ]) {
    const longVisa: Visa = {
      ...tourist,
      destination: issuer,
      typeId,
      startsOn: '2023-11-01',
      expiresOn: '2026-11-02',
      maxStay: null,
    };
    const result = getEligibility(destination, passport, [longVisa], shortTrip, true);
    assert.equal(result.status, 'owned');
    assert.ok(result.checks.some((note) => note.includes('玛纳斯') && note.includes('21天')));
    for (const visa of [
      { ...longVisa, expiresOn: '2026-11-01' },
      { ...longVisa, startsOn: '2026-01-01' },
      { ...longVisa, passportId: 'other' },
      { ...longVisa, isDemo: true },
      { ...longVisa, entries: 'used' as const },
      { ...longVisa, expiresOn: '2026-10-31' },
    ])
      assert.notEqual(
        getEligibility(destination, passport, [visa], shortTrip, true).status,
        'owned',
      );
    assert.notEqual(
      getEligibility(
        destination,
        passport,
        [longVisa],
        { ...shortTrip, endsOn: addDays(shortTrip.endsOn, 1) },
        true,
      ).status,
      'owned',
    );
  }
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...tourist, destination: 'JP', typeId: 'JP:短期滞在-观光' }],
      shortTrip,
      true,
    ).status,
    'owned',
  );
});
test('Kyrgyz catalogue separates work, study, family and transit without inventing fixed validity', () => {
  assert.deepEqual(findVisaType('KG:S')?.purposes, ['study']);
  assert.deepEqual(findVisaType('KG:FF')?.purposes, ['family']);
  assert.deepEqual(findVisaType('KG:SW1')?.purposes, ['work']);
  assert.equal(findVisaType('KG:UNIFIED')?.kind, 'permit');
  assert.equal(findVisaType('KG:TR')?.defaultStay, 3);
  assert.equal(findVisaType('KG:TS')?.singleEntryValidity, undefined);
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...tourist, typeId: 'KG:TR', purpose: 'transit', maxStay: 5 }],
      { ...trip, purpose: 'transit', endsOn: '2026-11-04' },
      true,
    ).status,
    'owned',
  );
  const workPermit: Visa = { ...tourist, typeId: 'KG:UNIFIED', purpose: 'work', maxStay: 30 };
  assert.equal(
    getEligibility(destination, passport, [workPermit], { ...trip, purpose: 'work' }, true).status,
    'owned',
  );
});
