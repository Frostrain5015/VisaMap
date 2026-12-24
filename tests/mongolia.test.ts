import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData, parseAppData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { findVisaType, visaTypesFor } from '../src/visaTypes';
import { suggestedVisaExpiry } from '../src/visaValidity';
import { getEntryPaths } from '../src/entryPaths';
import { credentialPolicyNotes } from '../src/credentialPresentation';

const data = seedData('2026-10-04');
const destination = findDestination('MN')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-30' };
const passport = { ...data.passports[0], expiresOn: addDays(trip.startsOn, 180) };
const visa: Visa = {
  ...data.visas[0],
  passportId: passport.id,
  destination: 'MN',
  issuer: 'MN',
  typeId: 'MN:K2-EVISA-SINGLE',
  kind: 'visa',
  purpose: 'tourism',
  isDemo: false,
  startsOn: '2026-06-04',
  expiresOn: '2026-11-01',
  maxStay: 30,
  entries: 'single',
};

test('Mongolian K2 entry validity does not shorten a thirty-day stay starting on the final valid entry day', () => {
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(destination.base, 'evisa');
  assert.equal(destination.stay, 30);
  assert.equal(getEligibility(destination, passport, [], trip, true).status, 'required');
  assert.equal(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
  assert.equal(getEntryPaths(destination, passport, [visa], trip, true)[1].usable, true);
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, startsOn: '2026-11-02' }, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, endsOn: '2026-12-01' }, true).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(
      destination,
      { ...passport, expiresOn: addDays(trip.startsOn, 179) },
      [visa],
      trip,
      true,
    ).status,
    'owned',
  );
});

test('Mongolian K1/K4/K6 check their own purposes and stay caps with exact day-based passport rules', () => {
  for (const [code, purpose, stay] of [
    ['K1', 'business', 10],
    ['K4', 'other', 30],
    ['K6', 'transit', 10],
  ] as const) {
    const record = { ...visa, typeId: `MN:${code}-EVISA-SINGLE`, purpose, maxStay: 150 };
    const specificTrip = { ...trip, purpose, endsOn: addDays(trip.startsOn, stay - 1) };
    assert.equal(
      getEligibility(destination, passport, [record], specificTrip, true).status,
      'owned',
    );
    assert.notEqual(
      getEligibility(
        destination,
        passport,
        [record],
        { ...specificTrip, endsOn: addDays(trip.startsOn, stay) },
        true,
      ).status,
      'owned',
    );
    assert.notEqual(getEligibility(destination, passport, [record], trip, true).status, 'owned');
    if (code !== 'K1')
      assert.notEqual(
        getEligibility(
          destination,
          { ...passport, expiresOn: addDays(trip.startsOn, 179) },
          [record],
          specificTrip,
          true,
        ).status,
        'owned',
      );
  }
  assert.equal(findVisaType('MN:K1-EVISA-SINGLE')?.minPassportDays, undefined);
});

test('Mongolian single-entry variants never accept a multiple-entry record or missing actual stay', () => {
  assert.equal(visaTypesFor('MN').length, 4);
  for (const type of visaTypesFor('MN')) {
    assert.equal(suggestedVisaExpiry(type, '2026-06-04', 'single'), '2026-11-01');
    assert.equal(suggestedVisaExpiry(type, '2026-06-04', 'multiple'), null);
    assert.equal(type.defaultStay, undefined);
  }
  for (const record of [
    { ...visa, entries: 'multiple' as const },
    { ...visa, entries: 'used' as const },
    { ...visa, passportId: 'other' },
    { ...visa, maxStay: null },
    { ...visa, isDemo: true },
  ])
    assert.notEqual(getEligibility(destination, passport, [record], trip, true).status, 'owned');
  assert.equal(
    parseAppData({ ...data, passports: [passport], visas: [visa] })?.visas[0].typeId,
    visa.typeId,
  );
  const notes = credentialPolicyNotes(destination, 'tourism');
  assert.ok(notes.visa.some((note) => note.text.includes('48小时')));
  assert.ok(notes.passport.every((note) => !note.includes('48小时')));
});
