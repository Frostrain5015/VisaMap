import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addMonths, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';
import { findVisaType } from '../src/visaTypes';
import { suggestedVisaExpiry } from '../src/visaValidity';
import { getEntryPaths } from '../src/entryPaths';

const data = seedData('2026-10-04');
const destination = findDestination('BT')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-08' };
const passport = { ...data.passports[0], expiresOn: addMonths(trip.endsOn, 6) };
const visa: Visa = {
  ...data.visas[0],
  passportId: passport.id,
  destination: 'BT',
  issuer: 'BT',
  typeId: 'BT:TOURIST',
  purpose: 'tourism',
  kind: 'visa',
  startsOn: '2026-11-01',
  expiresOn: '2027-02-28',
  entries: 'single',
  maxStay: 120,
  isDemo: false,
};

test('Bhutan requires advance e-visa and six passport months after exit, including for a short trip', () => {
  assert.equal(destination.base, 'evisa');
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(getEligibility(destination, passport, [], trip, true).status, 'required');
  assert.equal(getEligibility(destination, passport, [visa], trip, true).status, 'owned');
  const shortPassport = { ...passport, expiresOn: addDays(passport.expiresOn, -1) };
  assert.notEqual(getEligibility(destination, shortPassport, [visa], trip, true).status, 'owned');
  assert.equal(getEntryPaths(destination, shortPassport, [visa], trip, true)[1].usable, false);
  const notes = credentialPolicyNotes(destination, 'tourism');
  assert.ok(notes.passport.some((note) => note.includes('离境') && note.includes('6个月')));
  assert.ok(notes.visa.some((note) => note.text.includes('导游')));
  assert.ok(notes.visa.every((note) => !note.text.includes('保险')));
});

test('Bhutan tourist maximum ninety days does not override shorter approved dates, actual stay or purpose', () => {
  const fullTrip = { ...trip, endsOn: addDays(trip.startsOn, 89) };
  const longPassport = { ...passport, expiresOn: '2030-01-01' };
  assert.equal(getEligibility(destination, longPassport, [visa], fullTrip, true).status, 'owned');
  assert.notEqual(
    getEligibility(
      destination,
      longPassport,
      [visa],
      { ...fullTrip, endsOn: addDays(trip.startsOn, 90) },
      true,
    ).status,
    'owned',
  );
  for (const changed of [
    { ...visa, expiresOn: '2026-11-07' },
    { ...visa, maxStay: 7 },
    { ...visa, maxStay: null },
    { ...visa, passportId: 'another-passport' },
    { ...visa, entries: 'used' as const },
  ])
    assert.notEqual(getEligibility(destination, passport, [changed], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(destination, passport, [visa], { ...trip, purpose: 'study' }, true).status,
    'owned',
  );
  const type = findVisaType('BT:TOURIST')!;
  assert.equal(type.defaultStay, undefined);
  assert.equal(suggestedVisaExpiry(type, '2026-10-04', 'single'), null);
});

test('Bhutan course students use their approved study visa with departure-based passport validity', () => {
  const study = { ...visa, typeId: 'BT:STUDY', purpose: 'study' as const };
  const studyTrip = { ...trip, purpose: 'study' as const };
  assert.equal(getEligibility(destination, passport, [study], studyTrip, true).status, 'owned');
  assert.notEqual(
    getEligibility(
      destination,
      { ...passport, expiresOn: addMonths(trip.startsOn, 6) },
      [study],
      studyTrip,
      true,
    ).status,
    'owned',
  );
  const longTrip = { ...studyTrip, endsOn: '2027-02-15' };
  assert.equal(
    getEligibility(destination, { ...passport, expiresOn: '2030-01-01' }, [study], longTrip, true)
      .status,
    'owned',
  );
  assert.equal(getEntryPaths(destination, passport, [study], studyTrip, false)[1].usable, true);
  assert.equal(findVisaType('BT:STUDY')?.defaultStay, undefined);
  assert.equal(findVisaType('BT:STUDY')?.maxStayLimit, undefined);
});
