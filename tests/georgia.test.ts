import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';
import { findVisaType } from '../src/visaTypes';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const destination = findDestination('GE')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2027-01-29' };
const record: Visa = {
  ...data.visas[0],
  destination: 'US',
  typeId: 'US:B1/B2',
  startsOn: '2026-10-01',
  expiresOn: trip.startsOn,
  entries: 'single',
  isDemo: false,
  maxStay: null,
};

test('Georgia distinguishes the thirty-day bilateral exemption from ninety-day third-country routes', () => {
  assert.equal(
    getEligibility(destination, passport, [], { ...trip, endsOn: '2026-11-30' }, true).status,
    'free',
  );
  assert.notEqual(
    getEligibility(destination, passport, [], { ...trip, endsOn: '2026-12-01' }, true).status,
    'free',
  );
  for (const [issuer, typeId] of [
    ['US', 'US:B1/B2'],
    ['JP', 'JP:短期滞在-观光'],
    ['SCH', 'SCH:C'],
    ['SCH', 'SCH:C-LTV'],
    ['KR', 'KR:C-3-9'],
    ['BH', 'BH:VOA'],
    ['SA', 'SA:TOURIST'],
  ]) {
    const visa: Visa = {
      ...record,
      destination: issuer,
      typeId,
      schengenCountries: typeId === 'SCH:C-LTV' ? ['FR'] : undefined,
    };
    const result = getEligibility(destination, passport, [visa], trip, true);
    assert.equal(result.status, 'owned', typeId);
    assert.equal(result.thirdCountryRule?.maxStay, 90);
    assert.ok(result.checks.some((note) => note.includes('入境当日') && note.includes('180天')));
    assert.notEqual(
      getEligibility(
        destination,
        passport,
        [visa],
        { ...trip, endsOn: addDays(trip.endsOn, 1) },
        true,
      ).status,
      'owned',
    );
  }
});
test('Georgia alternatives enforce entry-day dates, recognised types and exact binding without granting local work', () => {
  for (const visa of [
    { ...record, passportId: 'other' },
    { ...record, isDemo: true },
    { ...record, entries: 'used' as const },
    { ...record, expiresOn: '2026-10-31' },
    { ...record, startsOn: '2026-11-02' },
    { ...record, typeId: 'US:UNKNOWN' },
  ])
    assert.notEqual(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
  assert.notEqual(getEligibility(destination, passport, [record], trip, false).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [record], { ...trip, purpose: 'work' }, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2027-01-28' }, [record], trip, true)
      .status,
    'owned',
  );
});
test('Japanese residence cards independently qualify for Georgia but not Philippine visa-only exemptions', () => {
  const residence: Visa = {
    ...record,
    destination: 'JP',
    typeId: 'JP:留学:residence',
    kind: 'residence',
    purpose: 'study',
    entryPermission: false,
    entries: 'used',
  };
  const result = getEligibility(destination, passport, [residence], trip, true);
  assert.equal(result.status, 'owned');
  assert.equal(result.label, '凭日本居留许可免签');
  assert.notEqual(
    getEligibility(
      findDestination('PH')!,
      passport,
      [residence],
      { ...trip, endsOn: '2026-11-07' },
      true,
    ).status,
    'owned',
  );
});
test('Georgia local visa categories preserve purposes, legal stay limits and mandatory insurance ownership', () => {
  assert.deepEqual(findVisaType('GE:C2')?.purposes, ['family']);
  assert.deepEqual(findVisaType('GE:C3')?.purposes, ['business']);
  assert.deepEqual(findVisaType('GE:D1')?.purposes, ['work']);
  assert.deepEqual(findVisaType('GE:D3')?.purposes, ['study']);
  const local: Visa = {
    ...record,
    destination: 'GE',
    typeId: 'GE:C1',
    expiresOn: '2027-12-31',
    maxStay: 180,
  };
  assert.notEqual(
    getEligibility(destination, passport, [local], { ...trip, endsOn: '2026-12-01' }, true).status,
    'owned',
  );
  assert.equal(
    getEligibility(destination, passport, [{ ...local, entries: 'multiple' }], trip, true).status,
    'owned',
  );
  assert.equal(
    getEligibility(
      destination,
      { ...passport, expiresOn: '2028-03-31' },
      [{ ...local, entries: 'multiple' }],
      trip,
      true,
    ).status,
    'owned',
  );
  const shortPassport = getEligibility(
    destination,
    { ...passport, expiresOn: '2028-03-30' },
    [{ ...local, entries: 'multiple' }],
    trip,
    true,
  );
  assert.notEqual(shortPassport.status, 'owned');
  assert.ok(shortPassport.reasons.some((reason) => reason.includes('本签证到期后')));
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...local, entries: 'multiple' }],
      { ...trip, endsOn: addDays(trip.endsOn, 1) },
      true,
    ).status,
    'owned',
  );
  assert.ok(
    credentialPolicyNotes(destination, 'tourism').passport.some(
      (note) => note.includes('30000') && note.includes('保险'),
    ),
  );
});
