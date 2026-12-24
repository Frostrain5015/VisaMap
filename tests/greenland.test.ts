import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addMonths, getEligibility, seedData } from '../src/domain';
import type { Visa, Trip } from '../src/domain';
import { findDestination } from '../src/destinations';
import { credentialRequirement, credentialPolicyNotes } from '../src/credentialPresentation';
import { getEntryPaths } from '../src/entryPaths';
import { findVisaType, visaIssuerCode, visaTypesFor } from '../src/visaTypes';

const data = seedData('2026-10-04');
const passport = data.passports[0];
const trip = data.trip;
const greenland = findDestination('GL')!;
const visa: Visa = {
  id: 'gl',
  passportId: passport.id,
  destination: 'GL',
  name: '格陵兰短期访问签证',
  startsOn: '2026-01-01',
  expiresOn: '2027-01-01',
  entries: 'multiple',
  purpose: 'tourism',
  maxStay: 7,
  notes: '',
  typeId: 'GL:SHORT-STAY',
};
const card: Visa = {
  ...visa,
  id: 'card',
  destination: 'SCH',
  typeId: 'SCH:RESIDENCE-CARD',
  name: '申根国家居留许可',
  issuer: 'FR',
  entryPermission: true,
  expiresOn: '2028-01-01',
  maxStay: 90,
};
const evaluate = (records: Visa[] = [], plan: Trip = trip) =>
  getEligibility(greenland, passport, records, plan, true);

test('Greenland ordinary-passport policy requires a specifically valid authorization', () => {
  assert.equal(greenland.base, 'required');
  assert.equal(greenland.policy?.quality, 'official');
  assert.equal(evaluate().status, 'required');
  const requirement = credentialRequirement(greenland, 'tourism', passport);
  assert.equal(requirement.flagCode, 'DK');
  assert.match(requirement.description, /明确注明适用于格陵兰/);
  assert.match(requirement.applicationMethod ?? '', /丹麦/);
  const notes = credentialPolicyNotes(greenland, 'tourism');
  assert.ok(notes.passport.some((text) => text.includes('10年')));
  assert.ok(notes.visa.some((note) => note.text.includes('再次入境')));
  assert.ok(notes.visa.some((note) => note.text.includes('每180天合计最多90天')));
});

test('a normal Schengen visa never opens Greenland and failures identify the missing card', () => {
  for (const typeId of ['SCH:C', 'SCH:C-LTV']) {
    const record = {
      ...visa,
      destination: 'SCH',
      typeId,
      name: '申根签证',
      schengenCountries: ['DK', 'IS'],
    };
    const result = evaluate([record]);
    assert.notEqual(result.status, 'owned');
    assert.ok(result.reasons.some((text) => text.includes('实体居留卡')));
    assert.equal(getEntryPaths(greenland, passport, [record], trip, true)[1].usable, false);
  }
});

test('Greenland visas use the actual duration, full validity, purpose and exact document binding', () => {
  assert.equal(evaluate([visa]).status, 'owned');
  assert.equal(evaluate([visa]).maxStay, 7);
  for (const record of [
    { ...visa, passportId: 'another' },
    { ...visa, entries: 'used' as const },
    { ...visa, expiresOn: trip.startsOn },
    { ...visa, startsOn: trip.endsOn },
    { ...visa, maxStay: null },
    { ...visa, isDemo: true },
  ])
    assert.notEqual(evaluate([record]).status, 'owned');
  assert.notEqual(evaluate([visa], { ...trip, endsOn: addDays(trip.endsOn, 1) }).status, 'owned');
  assert.notEqual(evaluate([visa], { ...trip, purpose: 'work' }).status, 'owned');
  assert.equal(
    getEligibility(findDestination('FR')!, passport, [visa], trip, true).status,
    'required',
  );
});

test('Greenland visa passport buffer is measured in calendar months after departure', () => {
  const expiry = addMonths(trip.endsOn, 3);
  assert.equal(
    getEligibility(greenland, { ...passport, expiresOn: expiry }, [visa], trip, true).status,
    'owned',
  );
  const rejected = getEligibility(
    greenland,
    { ...passport, expiresOn: addDays(expiry, -1) },
    [visa],
    trip,
    true,
  );
  assert.notEqual(rejected.status, 'owned');
  assert.ok(rejected.reasons.some((text) => text.includes('3个月')));
});

test('approved Greenland entry permits use their own full-trip dates and grant limits', () => {
  const record = { ...visa, typeId: 'GL:ENTRY-PERMIT' };
  assert.equal(evaluate([record]).label, '已有许可可用');
  assert.notEqual(evaluate([{ ...record, maxStay: 5 }]).status, 'owned');
  assert.notEqual(evaluate([{ ...record, expiresOn: trip.startsOn }]).status, 'owned');
  assert.equal(
    getEligibility(findDestination('IS')!, passport, [record], trip, true).status,
    'required',
  );
});

test('physical residence cards qualify only with actual issuer and explicit eligibility confirmation', () => {
  const result = evaluate([card]);
  assert.equal(result.status, 'owned');
  assert.equal(result.visa?.id, card.id);
  assert.equal(result.maxStay, 90);
  assert.equal(visaIssuerCode(card), 'FR');
  for (const record of [
    { ...card, issuer: undefined },
    { ...card, issuer: 'US' },
    { ...card, entryPermission: false },
    { ...card, expiresOn: trip.startsOn },
    { ...card, passportId: 'another' },
    { ...card, isDemo: true },
  ])
    assert.notEqual(evaluate([record]).status, 'owned');
  assert.equal(getEligibility(greenland, passport, [card], trip, false).status, 'required');
});

test('resident-card exemption enforces its known commencement date and 90-day short-visit cap', () => {
  assert.notEqual(
    evaluate([card], { ...trip, startsOn: '2026-03-19', endsOn: '2026-03-20' }).status,
    'owned',
  );
  assert.equal(
    evaluate([card], { ...trip, startsOn: '2026-03-20', endsOn: '2026-03-21' }).status,
    'owned',
  );
  assert.equal(evaluate([card], { ...trip, endsOn: addDays(trip.startsOn, 89) }).status, 'owned');
  assert.notEqual(
    evaluate([card], { ...trip, endsOn: addDays(trip.startsOn, 90) }).status,
    'owned',
  );
  assert.notEqual(evaluate([card], { ...trip, purpose: 'work' }).status, 'owned');
});

test('EU free-movement family cards are distinct from ordinary non-Schengen residence permits', () => {
  const family = { ...card, issuer: 'IE', typeId: 'SCH:EU-FAMILY-CARD' };
  assert.equal(evaluate([family]).status, 'owned');
  assert.notEqual(evaluate([{ ...family, typeId: 'SCH:RESIDENCE-CARD' }]).status, 'owned');
  assert.notEqual(
    getEligibility(findDestination('GE')!, passport, [family], trip, true).status,
    'owned',
  );
  assert.equal(
    getEligibility(findDestination('FR')!, passport, [family], trip, true).status,
    'required',
  );
});

test('recognized resident-card catalogs retain actual flags and require specific qualifying cards', () => {
  assert.ok(visaTypesFor('GL').some((type) => type.id === 'GL:SHORT-STAY'));
  assert.ok(visaTypesFor('GL').some((type) => type.id === 'GL:ENTRY-PERMIT'));
  assert.ok(visaTypesFor('SCH').some((type) => type.id === card.typeId));
  assert.match(findVisaType(card.typeId)?.requiresEntryConfirmation ?? '', /不是D类签证/);
  assert.equal(findVisaType('GL:SHORT-STAY')?.singleEntryValidity, undefined);
  assert.equal(findVisaType('GL:SHORT-STAY')?.issuer, 'DK');
  assert.equal(findVisaType('GL:SHORT-STAY')?.maxStayLimit, 90);
});
