import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  dateValue,
  getEligibility,
  getValidity,
  parseAppData,
  seedData,
} from '../src/domain';
import type { Destination, Passport, Visa } from '../src/domain';

const today = '2026-10-03';
const data = seedData(today);
data.visas = data.visas.map((visa) => ({ ...visa, isDemo: false }));
const passport = data.passports[0];
// Keep mechanics tests independent of changing external travel rules.
const japan: Destination = {
  code: 'JP',
  name: '日本',
  english: 'Japan',
  region: '亚洲',
  center: [138, 37],
  zoom: 4,
  base: 'required',
  stay: null,
  description: 'Test fixture',
};
const singapore: Destination = { ...japan, code: 'SG', base: 'free', stay: 30 };
const evaluate = (visas: Visa[], include = true, document: Passport = passport) =>
  getEligibility(japan, document, visas, data.trip, include);

test('valid passport-bound visa changes eligibility; disabling it restores the base', () => {
  assert.equal(evaluate(data.visas).status, 'owned');
  assert.equal(evaluate(data.visas, false).status, 'required');
});
test('visa on another passport does not change the map', () => {
  assert.equal(evaluate([{ ...data.visas[0], passportId: 'another' }]).status, 'required');
});

test('extended purposes preserve exact matching and legacy tourism/business scope', () => {
  const categories = {
    study: 'US:F-1',
    work: 'US:H-1B',
    residence: 'US:IR1',
    family: 'US:B-2',
    transit: 'US:C-1',
  } as const;
  const destination = { ...japan, code: 'US' };
  for (const purpose of ['study', 'work', 'residence', 'family', 'transit'] as const) {
    const trip = { ...data.trip, purpose };
    const credential: Visa = {
      ...data.visas[0],
      destination: 'US',
      purpose,
      typeId: categories[purpose],
      kind: 'visa',
    };
    assert.equal(getEligibility(destination, passport, [credential], trip, true).status, 'owned');
    assert.equal(
      getEligibility(destination, passport, [{ ...credential, purpose: 'both' }], trip, true)
        .status,
      'required',
    );
    const restored = parseAppData({ ...data, trip, visas: [credential] });
    assert.equal(restored?.trip.purpose, purpose);
    assert.equal(restored?.visas[0].category, credential.category);
  }
  assert.equal(parseAppData({ ...data, trip: { ...data.trip, purpose: 'invalid' } }), null);
});

test('a residence document requires explicit entry permission and still belongs to one passport', () => {
  const trip = { ...data.trip, purpose: 'study' as const };
  const credential: Visa = {
    ...data.visas[0],
    purpose: 'study',
    kind: 'residence',
    category: '留学',
    typeId: 'JP:留学:residence',
  };
  assert.equal(getEligibility(japan, passport, [credential], trip, true).status, 'required');
  const withEntry = { ...credential, entryPermission: true };
  assert.equal(getEligibility(japan, passport, [withEntry], trip, true).status, 'owned');
  assert.equal(
    getEligibility(japan, { ...passport, id: 'other' }, [withEntry], trip, true).status,
    'required',
  );
  assert.equal(parseAppData({ ...data, trip, visas: [withEntry] })?.visas[0].entryPermission, true);
});

test('special permits use the same passport-bound validity and stay checks as visas', () => {
  const destination: Destination = { ...japan, code: 'HK', base: 'permit' };
  const permit: Visa = {
    ...data.visas[0],
    destination: 'HK',
    name: '香港旅行许可',
    typeId: 'HK:G',
    kind: 'permit',
  };
  const eligibility = (record: Visa, include = true) =>
    getEligibility(destination, { ...passport, type: 'hkmo' }, [record], data.trip, include);
  assert.equal(eligibility(permit).status, 'owned');
  assert.equal(eligibility(permit, false).status, 'permit');
  for (const patch of [
    { passportId: 'another' },
    { destination: 'MO' },
    { expiresOn: addDays(today, -1) },
    { startsOn: addDays(today, 50) },
    { entries: 'used' as const },
    { maxStay: 1 },
    { purpose: 'business' as const },
    { isDemo: true },
  ])
    assert.notEqual(eligibility({ ...permit, ...patch }).status, 'owned');
  assert.equal(eligibility({ ...permit, startsOn: '' }).status, 'unknown');
});
test('expired, future, exhausted, and wrong-purpose visas cannot create a green route', () => {
  for (const patch of [
    { expiresOn: addDays(today, -1) },
    { startsOn: addDays(today, 50) },
    { entries: 'used' as const },
    { purpose: 'business' as const },
    { maxStay: 3 },
  ])
    assert.notEqual(evaluate([{ ...data.visas[0], ...patch }]).status, 'owned');
});
test('the travel window must be covered, including the final day', () => {
  const next = { ...data.visas[0], expiresOn: data.trip.startsOn };
  assert.equal(evaluate([next]).status, 'required');
});
test('missing validity start or stay limit reports unknown', () => {
  assert.equal(evaluate([{ ...data.visas[0], startsOn: '' }]).status, 'unknown');
  assert.equal(evaluate([{ ...data.visas[0], maxStay: null }]).status, 'unknown');
});
test('passport expiry blocks a green personal route', () => {
  assert.equal(evaluate(data.visas, true, { ...passport, expiresOn: today }).status, 'unknown');
});
test('uncovered destinations remain unknown even with a personal visa', () => {
  assert.equal(
    getEligibility({ ...japan, base: 'unknown' }, passport, data.visas, data.trip, true).status,
    'unknown',
  );
});
test('visa-free fixture checks the trip length, even with unusable visa records', () => {
  const trip = { ...data.trip, endsOn: addDays(data.trip.startsOn, 40) };
  const visas = [{ ...data.visas[0], destination: 'SG', entries: 'used' as const }];
  assert.equal(getEligibility(singapore, passport, visas, trip, true).status, 'unknown');
});
test('validity ratio is remaining lifetime; missing start does not invent a percent', () => {
  const validity = getValidity(data.visas[0], today);
  assert.equal(validity.days, 221);
  assert.equal(Math.round(validity.ratio! * 100), 61);
  assert.equal(getValidity({ ...data.visas[0], startsOn: '' }, today).ratio, null);
  assert.equal(getValidity(data.visas[1], today).state, 'soon');
});
test('expiry date itself is the final valid date, then expired the next day', () => {
  const visa = { ...data.visas[0], expiresOn: today };
  assert.equal(getValidity(visa, today).label, '今天到期');
  assert.equal(getValidity(visa, addDays(today, 1)).state, 'expired');
});
test('impossible dates are rejected rather than normalized', () => {
  assert.ok(Number.isNaN(dateValue('2026-02-30')));
  assert.ok(Number.isFinite(dateValue('2028-02-29')));
});
test('stored data preserves passport bindings and validates imported dates', () => {
  assert.deepEqual(parseAppData(JSON.parse(JSON.stringify(data)) as unknown), data);
  assert.equal(
    parseAppData({ ...data, visas: [{ ...data.visas[0], passportId: 'missing' }] }),
    null,
  );
  assert.equal(
    parseAppData({ ...data, visas: [{ ...data.visas[0], expiresOn: '2026-02-30' }] }),
    null,
  );
  assert.equal(parseAppData({ ...data, visas: [data.visas[0], data.visas[0]] }), null);
});
test('multiple passports from the same issuer stay distinct through storage, renaming and default changes', () => {
  const second = { ...passport, id: 'passport-second', identifier: '备用护照' };
  const owned = { ...data.visas[0], isDemo: false };
  const multiple = {
    ...data,
    passports: [passport, second],
    visas: [owned],
    defaultPassportId: second.id,
  };
  const restored = parseAppData(JSON.parse(JSON.stringify(multiple)) as unknown)!;
  assert.equal(restored.passports.length, 2);
  assert.equal(restored.visas[0].passportId, passport.id);
  assert.equal(
    getEligibility(japan, restored.passports[1], restored.visas, data.trip, true).status,
    'required',
  );
  assert.equal(
    getEligibility(
      japan,
      { ...restored.passports[0], identifier: '更新名称' },
      restored.visas,
      data.trip,
      true,
    ).status,
    'owned',
  );
  assert.equal(
    parseAppData({ ...multiple, passports: [passport, { ...second, id: passport.id }] }),
    null,
  );
  assert.equal(
    parseAppData({
      ...multiple,
      passports: [passport, { ...second, identifier: passport.identifier }],
    }),
    null,
  );
  const legacy = parseAppData({
    ...data,
    passports: [{ ...passport, name: '中国大陆普通护照', identifier: undefined }],
  })!;
  assert.equal(legacy.passports[0].name, '中国护照');
  assert.equal(legacy.passports[0].identifier, '');
  assert.equal(legacy.visas[0].passportId, passport.id);
});
