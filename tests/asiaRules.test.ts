import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, getEligibility, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialPolicyNotes } from '../src/credentialPresentation';
import { findVisaType } from '../src/visaTypes';

const data = seedData('2026-10-03');
const passport = data.passports[0];

test('verified arrival durations do not grant unapproved extensions', () => {
  const indonesia = findDestination('ID')!;
  const nepal = findDestination('NP')!;
  assert.equal(indonesia.stay, 30);
  assert.equal(indonesia.policy?.minPassportMonths, 6);
  assert.deepEqual(nepal.policy?.arrivalStayOptions, [15, 30, 90]);
  for (const [destination, days] of [
    [indonesia, 30],
    [nepal, 90],
  ] as const) {
    const trip = { ...data.trip, endsOn: addDays(data.trip.startsOn, days - 1) };
    assert.equal(getEligibility(destination, passport, [], trip, true).status, 'arrival');
    assert.equal(
      getEligibility(destination, passport, [], { ...trip, endsOn: addDays(trip.endsOn, 1) }, true)
        .status,
      'required',
    );
  }
  assert.equal(findVisaType('ID:B1')?.defaultStay, 30);
  assert.equal(findVisaType('ID:B1')?.defaultEntries, 'single');
  assert.equal(findVisaType('ID:C1')?.defaultStay, 60);
  assert.equal(findVisaType('NP:TOURIST')?.defaultEntries, 'multiple');
});

test('Sri Lanka fee waiver retains ETA requirement and credential-owned entry window', () => {
  const destination = findDestination('LK')!;
  assert.equal(destination.base, 'eta');
  assert.equal(destination.stay, 30);
  assert.equal(destination.policy?.validFrom, '2026-05-25');
  assert.equal(getEligibility(destination, passport, [], data.trip, true).status, 'eta');
  const notes = credentialPolicyNotes(destination, 'tourism');
  assert.equal(notes.passport.length, 0);
  assert.ok(notes.visa.some((note) => note.text.includes('第二次入境不重新计算30天')));
});

test('Philippines Schengen alternative uses visa terms and exact binding, not issuer stay allowance', () => {
  const visa: Visa = {
    ...data.visas[1],
    destination: 'SCH',
    typeId: 'SCH:C',
    isDemo: false,
    startsOn: '2026-01-01',
    expiresOn: '2027-01-01',
    entries: 'single',
    maxStay: 1,
  };
  const destination = findDestination('PH')!;
  const trip = { ...data.trip, endsOn: addDays(data.trip.startsOn, 6) };
  const result = getEligibility(destination, passport, [visa], trip, true);
  assert.equal(result.status, 'owned');
  assert.equal(result.label, '凭申根签证免签');
  assert.equal(result.thirdCountryRule?.maxStay, 7);
  assert.notEqual(
    getEligibility(
      destination,
      passport,
      [{ ...visa, typeId: 'SCH:C-LTV', schengenCountries: ['FR'] }],
      trip,
      true,
    ).status,
    'owned',
  );
  assert.notEqual(
    getEligibility(destination, passport, [{ ...visa, passportId: 'other' }], trip, true).status,
    'owned',
  );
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
  assert.equal(
    getEligibility(destination, passport, [{ ...visa, destination: 'FR' }], trip, true).status,
    'owned',
  );
});
