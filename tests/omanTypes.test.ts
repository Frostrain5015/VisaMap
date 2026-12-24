import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, parseAppData, seedData } from '../src/domain';
import type { Visa } from '../src/domain';
import { findDestination } from '../src/destinations';
import { findVisaType } from '../src/visaTypes';
import { suggestedInitialEntryDeadline, suggestedVisaExpiry } from '../src/visaValidity';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const oman = findDestination('OM')!;
const trip = { ...data.trip, startsOn: '2026-11-01', endsOn: '2026-11-30' };
const visa: Visa = {
  ...data.visas[0],
  destination: 'OM',
  typeId: 'OM:26B',
  purpose: 'tourism',
  entries: 'single',
  startsOn: '2026-10-01',
  expiresOn: '2026-11-01',
  maxStay: 30,
  isDemo: false,
};

test('Oman single tourist evisa expiry means entry deadline, not a cutoff of approved stay', () => {
  assert.equal(getEligibility(oman, passport, [visa], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(oman, passport, [visa], { ...trip, startsOn: '2026-11-02' }, true).status,
    'owned',
  );
  assert.equal(suggestedVisaExpiry(findVisaType('OM:26B'), '2026-10-01', 'single'), '2026-11-01');
  assert.equal(suggestedVisaExpiry(findVisaType('OM:26A'), '2026-01-31', 'single'), '2026-02-28');
  for (const record of [
    { ...visa, entries: 'multiple' as const },
    { ...visa, purpose: 'work' as const },
    { ...visa, passportId: 'other' },
    { ...visa, isDemo: true },
  ])
    assert.notEqual(getEligibility(oman, passport, [record], trip, true).status, 'owned');
  assert.notEqual(
    getEligibility(oman, { ...passport, expiresOn: '2027-04-30' }, [visa], trip, true).status,
    'owned',
  );
});
test('Oman year-multiple evisa requires timely first use instead of only a future expiry', () => {
  const multiple: Visa = {
    ...visa,
    typeId: 'OM:36B',
    entries: 'multiple',
    expiresOn: '2027-10-01',
    initialEntryDeadlineOn: '2026-11-01',
  };
  assert.equal(suggestedInitialEntryDeadline(findVisaType('OM:36B'), '2026-10-01'), '2026-11-01');
  assert.equal(getEligibility(oman, passport, [multiple], trip, true).status, 'owned');
  const later = { ...trip, startsOn: '2026-12-01', endsOn: '2026-12-30' };
  assert.notEqual(getEligibility(oman, passport, [multiple], later, true).status, 'owned');
  assert.equal(
    getEligibility(oman, passport, [{ ...multiple, firstEnteredOn: '2026-10-15' }], later, true)
      .status,
    'owned',
  );
  for (const firstEnteredOn of ['2026-09-30', '2026-11-02', '2026-02-30'])
    assert.notEqual(
      getEligibility(oman, passport, [{ ...multiple, firstEnteredOn }], later, true).status,
      'owned',
    );
  assert.notEqual(
    getEligibility(oman, passport, [{ ...multiple, initialEntryDeadlineOn: undefined }], trip, true)
      .status,
    'owned',
  );
  assert.notEqual(
    getEligibility(
      oman,
      passport,
      [{ ...multiple, firstEnteredOn: '2026-10-15' }],
      { ...later, endsOn: '2026-12-31' },
      true,
    ).status,
    'owned',
  );
});
test('first entry dates survive schema-one import while invalid calendar dates are rejected', () => {
  const record = {
    ...visa,
    typeId: 'OM:36B',
    entries: 'multiple' as const,
    expiresOn: '2027-10-01',
    initialEntryDeadlineOn: '2026-11-01',
    firstEnteredOn: '2026-10-15',
  };
  assert.equal(
    parseAppData({ ...data, visas: [record] })?.visas[0].firstEnteredOn,
    record.firstEnteredOn,
  );
  assert.equal(
    parseAppData({ ...data, visas: [{ ...record, initialEntryDeadlineOn: '2026-02-30' }] }),
    null,
  );
  assert.equal(
    parseAppData({ ...data, visas: [{ ...record, firstEnteredOn: '2026-02-30' }] }),
    null,
  );
});
