import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, parseAppData, seedData, addDays, addMonths } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { SCHENGEN_COUNTRIES } from '../src/schengen';
import { credentialRequirement } from '../src/credentialPresentation';
import { getMapEligibility } from '../src/mapEligibility';
import { resolveVisaType } from '../src/visaTypes';

const data = seedData('2026-10-03');
const passport = data.passports[0];
const visa: Visa = {
  ...data.visas[0],
  destination: 'SCH',
  typeId: 'SCH:C',
  isDemo: false,
  maxStay: 90,
};
test('a single uniform Schengen record covers exactly 29 member countries and uses EU display flag', () => {
  assert.equal(SCHENGEN_COUNTRIES.length, 29);
  for (const code of SCHENGEN_COUNTRIES) {
    const destination = findDestination(code)!;
    assert.ok(destination, code);
    assert.equal(
      getEligibility(destination, passport, [visa], data.trip, true).visa?.id,
      visa.id,
      code,
    );
    assert.equal(credentialRequirement(destination, 'tourism').name, '申根C类短期签证');
    assert.equal(credentialRequirement(destination, 'tourism').flagCode, 'EU');
  }
  for (const code of ['IE', 'CY', 'GB', 'GF'])
    assert.notEqual(
      getEligibility(findDestination(code)!, passport, [visa], data.trip, true).status,
      'owned',
    );
  assert.equal(resolveVisaType(visa)?.issuer, 'EU');
  assert.ok(parseAppData({ ...data, visas: [visa] }));
});
test('limited territorial validity never colors all Schengen countries green', () => {
  const limited: Visa = { ...visa, typeId: 'SCH:C-LTV', schengenCountries: ['FR', 'DE'] };
  assert.equal(
    getEligibility(findDestination('FR')!, passport, [limited], data.trip, true).status,
    'owned',
  );
  const rejected = getEligibility(findDestination('IT')!, passport, [limited], data.trip, true);
  assert.notEqual(rejected.status, 'owned');
  assert.ok(rejected.reasons.some((reason) => reason.includes('限定地区')));
  assert.notEqual(
    getEligibility(
      findDestination('FR')!,
      passport,
      [{ ...limited, schengenCountries: undefined }],
      data.trip,
      true,
    ).status,
    'owned',
  );
  assert.equal(parseAppData({ ...data, visas: [{ ...limited, schengenCountries: ['IE'] }] }), null);
});
test('Schengen records enforce exact passport binding, full travel dates, duration and purpose', () => {
  const destination = findDestination('FR')!;
  for (const record of [
    { ...visa, passportId: 'other' },
    { ...visa, isDemo: true },
    { ...visa, entries: 'used' as const },
    { ...visa, expiresOn: addDays(data.trip.startsOn, -1) },
  ]) {
    assert.notEqual(
      getEligibility(destination, passport, [record], data.trip, true).status,
      'owned',
    );
  }
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [visa],
      { ...data.trip, endsOn: addDays(data.trip.startsOn, 90) },
      true,
    ).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(
      destination,
      { ...passport, expiresOn: addDays(addMonths(data.trip.endsOn, 3), -1) },
      [visa],
      data.trip,
      true,
    ).status,
    'owned',
  );
  assert.equal(
    getMapEligibility(destination, passport, [visa], { ...data.trip, purpose: 'other' }, true)
      .status,
    'unknown',
  );
  assert.equal(
    getMapEligibility(
      destination,
      passport,
      [{ ...visa, purpose: 'business' }],
      { ...data.trip, purpose: 'other' },
      true,
    ).status,
    'business',
  );
});
