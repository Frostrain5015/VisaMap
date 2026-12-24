import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addMonths, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { getMapEligibility } from '../src/mapEligibility';

const data = seedData('2026-10-03');
const passport = data.passports[0];
const trip = data.trip;
const visa: Visa = {
  ...data.visas[1],
  isDemo: false,
  typeId: 'US:B1/B2',
  startsOn: '2026-01-01',
  expiresOn: '2030-01-01',
  maxStay: 1,
};
function evaluate(code: string, record = visa, include = true) {
  const destination = findDestination(code);
  assert.ok(destination);
  return getEligibility(destination, passport, [record], trip, include);
}

test('US visa exemptions select the actual bound credential and destination stay limit', () => {
  for (const [code, maxStay] of [
    ['MX', 180],
    ['PA', 30],
    ['BZ', 30],
    ['CL', 90],
    ['PE', 180],
  ] as const) {
    const result = evaluate(code);
    assert.equal(result.status, 'owned', code);
    assert.equal(result.visa?.id, visa.id);
    assert.equal(result.thirdCountryRule?.maxStay, maxStay);
    assert.equal(evaluate(code, visa, false).status, 'required');
  }
  assert.equal(evaluate('FR').status, 'required');
});

test('Philippines accepts recognized Japanese or US visas for seven-day tourism, not residence cards', () => {
  const japanese: Visa = {
    ...visa,
    destination: 'JP',
    typeId: 'JP:短期滞在-观光',
    entries: 'single',
  };
  const result = evaluate('PH', japanese);
  assert.equal(result.status, 'owned');
  assert.equal(result.label, '凭日本签证免签');
  assert.equal(result.thirdCountryRule?.maxStay, 7);
  assert.equal(evaluate('PH', visa).status, 'owned');
  assert.notEqual(
    evaluate('PH', { ...japanese, typeId: 'JP:留学:residence', purpose: 'study' }).status,
    'owned',
  );
  assert.notEqual(evaluate('PH', { ...japanese, entries: 'used' }).status, 'owned');
  assert.notEqual(
    getEligibility(
      findDestination('PH')!,
      passport,
      [japanese],
      { ...trip, endsOn: addDays(trip.startsOn, 7) },
      true,
    ).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(
      findDestination('PH')!,
      { ...passport, expiresOn: addDays(addMonths(trip.endsOn, 6), -1) },
      [japanese],
      trip,
      true,
    ).status,
    'owned',
  );
});

test('third-country exemptions reject demo, wrong passport, unknown type, exhausted or expired visas', () => {
  for (const record of [
    { ...visa, isDemo: true },
    { ...visa, passportId: 'another' },
    { ...visa, typeId: undefined, category: 'unknown', name: 'unknown' },
    { ...visa, entries: 'used' as const },
    { ...visa, expiresOn: addDays(trip.startsOn, -1) },
    { ...visa, startsOn: addDays(trip.startsOn, 1) },
  ])
    assert.notEqual(evaluate('MX', record).status, 'owned');
});

test('US work or study visa can qualify for tourism exemption without granting local work or study rights', () => {
  assert.equal(evaluate('MX', { ...visa, typeId: 'US:F-1', purpose: 'study' }).status, 'owned');
  const mexico = findDestination('MX');
  assert.ok(mexico);
  assert.equal(
    getMapEligibility(mexico, passport, [visa], { ...trip, purpose: 'other' }, true).status,
    'unknown',
  );
});

test('multiple-entry and six-month conditions vary by country, including the 2024 Panama change', () => {
  assert.notEqual(evaluate('MX', { ...visa, entries: 'single' }).status, 'owned');
  assert.notEqual(evaluate('BZ', { ...visa, entries: 'single' }).status, 'owned');
  assert.equal(
    evaluate('PA', { ...visa, entries: 'single', expiresOn: addDays(trip.startsOn, 1) }).status,
    'owned',
  );
  assert.notEqual(
    evaluate('CL', { ...visa, typeId: 'US:C-1', purpose: 'transit' }).status,
    'owned',
  );
  for (const code of ['CL', 'PE']) {
    assert.notEqual(
      evaluate(code, { ...visa, expiresOn: addDays(addMonths(trip.startsOn, 6), -1) }).status,
      'owned',
    );
    assert.equal(
      evaluate(code, { ...visa, expiresOn: addMonths(trip.startsOn, 6) }).status,
      'owned',
    );
  }
  const belize = findDestination('BZ');
  assert.ok(belize);
  assert.notEqual(
    getEligibility(belize, passport, [visa], { ...trip, endsOn: addDays(trip.startsOn, 30) }, true)
      .status,
    'owned',
  );
});
