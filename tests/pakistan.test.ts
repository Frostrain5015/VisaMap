import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, getEligibility, parseAppData, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { findVisaType, visaTypesFor, visaTypeName } from '../src/visaTypes';
import { suggestedVisaExpiry } from '../src/visaValidity';
import { getEntryPaths } from '../src/entryPaths';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const destination = findDestination('PK')!;
const trip = {
  ...data.trip,
  startsOn: '2026-11-01',
  endsOn: '2026-11-08',
  purpose: 'work' as const,
};
const visa: Visa = {
  ...data.visas[0],
  id: 'pk-work',
  passportId: passport.id,
  destination: 'PK',
  issuer: 'PK',
  typeId: 'PK:WORK-ENTRY',
  purpose: 'work',
  kind: 'visa',
  startsOn: '2026-10-01',
  expiresOn: '2027-03-01',
  entries: 'single',
  maxStay: 100,
  isDemo: false,
};

test('Pakistan recognizes Chinese e-visa eligibility without publishing an obsolete VPA or unlimited tourist stay', () => {
  assert.equal(destination.base, 'evisa');
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(destination.stay, null);
  assert.equal(
    getEligibility(destination, passport, [], { ...trip, purpose: 'tourism' }, true).status,
    'required',
  );
  assert.equal(visaTypesFor('PK').length, 4);
  assert.equal(findVisaType('PK:VPA'), undefined);
  for (const type of visaTypesFor('PK')) {
    assert.equal(type.defaultStay, undefined);
    assert.equal(suggestedVisaExpiry(type, '2026-10-04', 'single'), null);
    assert.ok(visaTypeName(type).startsWith('巴基斯坦'));
  }
});

test('Approved Pakistani work entry and extension are separate paths with calendar-month and entry limits', () => {
  assert.equal(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
  const fullTrip = { ...trip, endsOn: '2027-01-31' };
  assert.equal(getEligibility(destination, passport, [visa], fullTrip, true).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...fullTrip, endsOn: '2027-02-01' }, true)
      .status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [{ ...visa, entries: 'multiple' }], trip, true).status,
    'owned',
  );
  const extension = {
    ...visa,
    typeId: 'PK:WORK-EXTENSION',
    entries: 'multiple' as const,
    expiresOn: '2029-01-01',
    maxStay: 1000,
  };
  assert.equal(getEligibility(destination, passport, [extension], fullTrip, true).status, 'owned');
  const longTrip = { ...trip, endsOn: addMonths(trip.startsOn, 24) };
  assert.notEqual(
    getEligibility(destination, passport, [extension], longTrip, true).status,
    'owned',
  );
});

test('Pakistan visas retain exact document binding, purpose, dates and actual authorised stay', () => {
  for (const changed of [
    { ...visa, passportId: 'another-passport' },
    { ...visa, maxStay: null },
    { ...visa, entries: 'used' as const },
    { ...visa, expiresOn: '2026-10-31' },
    { ...visa, isDemo: true },
  ])
    assert.notEqual(getEligibility(destination, passport, [changed], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, purpose: 'study' }, true).status,
    'owned',
  );
  const study = { ...visa, typeId: 'PK:STUDY', purpose: 'study' as const };
  assert.equal(
    getEntryPaths(destination, passport, [study], { ...trip, purpose: 'study' }, true)[1].usable,
    true,
  );
  assert.equal(parseAppData({ ...data, visas: [study] })?.visas[0].typeId, 'PK:STUDY');
  const business = {
    ...visa,
    typeId: 'PK:BUSINESS',
    purpose: 'business' as const,
    entries: 'multiple' as const,
  };
  assert.equal(
    getEligibility(destination, passport, [business], { ...trip, purpose: 'business' }, true)
      .status,
    'owned',
  );
});
