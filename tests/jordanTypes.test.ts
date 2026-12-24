import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, getEligibility, seedData, parseAppData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { findVisaType, visaTypesFor, visaTypeName } from '../src/visaTypes';
import { suggestedVisaExpiry } from '../src/visaValidity';

const data = seedData('2026-10-04'),
  passport = data.passports[0],
  destination = findDestination('JO')!;
function record(months: number): Visa {
  const type = findVisaType(`JO:TOURIST-EVISA-${months}M`)!;
  return {
    ...data.visas[0],
    destination: 'JO',
    name: visaTypeName(type),
    typeId: type.id,
    entries: months === 3 ? 'single' : 'multiple',
    purpose: 'tourism',
    startsOn: '2026-01-31',
    expiresOn: addMonths('2026-01-31', months),
    maxStay: 100,
    isDemo: false,
  };
}

test('Jordan recognizes fixed single and multiple tourist evisas without confusing duration with stay', () => {
  assert.equal(visaTypesFor('JO').length, 4);
  for (const months of [3, 6, 12, 60]) {
    const type = findVisaType(`JO:TOURIST-EVISA-${months}M`)!;
    assert.equal(type.validitySuggestion?.source.includes('moi.gov.jo'), true);
    assert.equal(type.maxStayMonths, 3);
    assert.equal(type.defaultStay, undefined);
    assert.equal(type.initialEntryMonths, undefined);
    assert.equal(type.validityBasis, 'entry');
    assert.equal(
      suggestedVisaExpiry(type, '2026-01-31', type.defaultEntries!),
      addMonths('2026-01-31', months),
    );
  }
  assert.equal(
    suggestedVisaExpiry(findVisaType('JO:TOURIST-EVISA-60M'), '2024-02-29', 'multiple'),
    '2029-02-28',
  );
});

test('Jordan visa can be used on its final entry day without covering the whole stay', () => {
  const visa = record(3),
    trip = { ...data.trip, startsOn: '2026-04-30', endsOn: '2026-05-09' };
  assert.equal(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, startsOn: '2026-05-01' }, true).status,
    'owned',
  );
  const multi = record(6);
  assert.equal(
    getEligibility(
      destination,
      passport,
      [multi],
      { ...trip, startsOn: '2026-07-20', endsOn: '2026-08-20' },
      true,
    ).status,
    'owned',
  );
});

test('Jordan checks calendar-month stay and actual days, purpose, binding and entry count', () => {
  const visa = record(6),
    trip = { ...data.trip, startsOn: '2026-01-31', endsOn: '2026-04-29' };
  const eligible = getEligibility(destination, passport, [visa], trip, true);
  assert.equal(eligible.status, 'owned');
  assert.equal(eligible.maxStay, 89);
  const tooLong = getEligibility(
    destination,
    passport,
    [visa],
    { ...trip, endsOn: '2026-04-30' },
    true,
  );
  assert.notEqual(tooLong.status, 'owned');
  assert(tooLong.reasons.some((r) => r.includes('3个月')));
  for (const modified of [
    { ...visa, maxStay: null },
    { ...visa, maxStay: 30 },
    { ...visa, passportId: 'other' },
    { ...visa, isDemo: true },
    { ...visa, entries: 'single' as const },
    { ...visa, entries: 'used' as const },
  ])
    assert.notEqual(getEligibility(destination, passport, [modified], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, purpose: 'work' }, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2026-07-30' }, [visa], trip, true)
      .status,
    'owned',
  );
  assert.equal(getEligibility(destination, passport, [visa], trip, false).status, 'arrival');
  const restored = parseAppData({ ...data, visas: [visa] });
  assert.equal(restored?.visas[0].typeId, visa.typeId);
});
