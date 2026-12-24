import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';
import { findVisaType } from '../src/visaTypes';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-30' };

test('Qatar bilateral thirty-day exemption replaces an unknown arrival visa and preserves purpose', () => {
  const destination = findDestination('QA')!;
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(destination.base, 'free');
  for (const purpose of ['tourism', 'business', 'family', 'transit'] as const)
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
      'free',
    );
  assert.notEqual(
    getEligibility(destination, passport, [], { ...trip, endsOn: '2026-12-01' }, true).status,
    'free',
  );
  for (const purpose of ['work', 'study', 'residence'] as const)
    assert.notEqual(
      getEligibility(destination, passport, [], { ...trip, purpose }, true).status,
      'free',
    );
  assert.equal(
    getEligibility(destination, { ...passport, expiresOn: '2027-02-01' }, [], trip, true).status,
    'free',
  );
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2027-01-31' }, [], trip, true).status,
    'free',
  );
  assert.ok(
    credentialPolicyNotes(destination, 'tourism').passport.some((note) =>
      note.includes('认可保险'),
    ),
  );
});

test('UAE ninety-day exemption resolves the old conflict and retains its first-entry cycle condition', () => {
  const destination = findDestination('AE')!;
  const fullTrip = { ...trip, endsOn: '2027-01-29' };
  assert.equal(destination.policy?.quality, 'official');
  assert.equal(getEligibility(destination, passport, [], fullTrip, true).status, 'free');
  assert.notEqual(
    getEligibility(destination, passport, [], { ...fullTrip, endsOn: '2027-01-30' }, true).status,
    'free',
  );
  assert.equal(
    getEligibility(destination, { ...passport, expiresOn: '2027-05-01' }, [], fullTrip, true)
      .status,
    'free',
  );
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2027-04-30' }, [], fullTrip, true)
      .status,
    'free',
  );
  const notes = credentialPolicyNotes(destination, 'tourism');
  assert.ok(notes.passport.some((note) => note.includes('首次入境') && note.includes('周期结束')));
});

test('UAE study visit is distinct from tourism, single entry and checks passport validity', () => {
  const destination = findDestination('AE')!;
  const visa: Visa = {
    ...data.visas[0],
    destination: 'AE',
    typeId: 'AE:STUDY-TRAINING',
    purpose: 'study',
    entries: 'single',
    startsOn: '2026-11-01',
    expiresOn: '2027-05-01',
    maxStay: 180,
    isDemo: false,
  };
  const studyTrip = { ...trip, purpose: 'study' as const };
  assert.equal(getEligibility(destination, passport, [visa], studyTrip, true).status, 'owned');
  for (const record of [
    { ...visa, entries: 'multiple' as const },
    { ...visa, typeId: 'AE:TOURIST-30' },
    { ...visa, passportId: 'other' },
    { ...visa, isDemo: true },
  ])
    assert.notEqual(
      getEligibility(destination, passport, [record], studyTrip, true).status,
      'owned',
    );
  assert.notEqual(
    getEligibility(destination, { ...passport, expiresOn: '2027-04-30' }, [visa], studyTrip, true)
      .status,
    'owned',
  );
  assert.equal(findVisaType('AE:TOURIST-30')?.defaultStay, 30);
  assert.equal(findVisaType('AE:TOURIST-60')?.defaultStay, 60);
  assert.equal(findVisaType('AE:TOURIST-30')?.singleEntryValidity, undefined);
  const oman = findDestination('OM')!;
  assert.equal(
    getEligibility(oman, passport, [], { ...trip, endsOn: '2026-11-14' }, true).status,
    'free',
  );
  assert.notEqual(
    getEligibility(oman, passport, [], { ...trip, endsOn: '2026-11-15' }, true).status,
    'free',
  );
});
