import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { addMonths, getEligibility, parseAppData, seedData, STATUS } from '../src/domain';
import type { Passport, Trip, Visa } from '../src/domain';
import { destinations, dataCoverage, findDestination, travelData } from '../src/destinations';

const data = seedData('2026-10-03');
const officialOverrides = JSON.parse(
  readFileSync('data/official-overrides.json', 'utf8'),
) as Record<string, { reviewedOn: string }>;
const passport = data.passports[0];
const evaluate = (
  code: string,
  trip: Trip = data.trip,
  document: Passport = passport,
  visas: Visa[] = [],
) => getEligibility(findDestination(code)!, document, visas, trip, true);

test('all China baseline records and the global directory join by unique region codes', () => {
  assert.equal(dataCoverage.baseline, 196);
  assert.equal(destinations.length, 253);
  assert.equal(
    new Set(destinations.map((destination) => destination.code)).size,
    destinations.length,
  );
  assert.equal(
    Object.values(travelData.records).filter((record) => record.upstream !== null).length,
    196,
  );
  assert.equal(
    dataCoverage.community +
      dataCoverage.official +
      dataCoverage.special +
      dataCoverage.conflict +
      dataCoverage.uncovered,
    252,
  );
  for (const [code, policy] of Object.entries(travelData.records)) {
    assert.ok(findDestination(code));
    assert.ok(policy.base in STATUS);
    assert.ok(policy.stay === null || (Number.isInteger(policy.stay) && policy.stay > 0));
    assert.ok(policy.sources.length > 0);
    for (const source of policy.sources)
      assert.ok(['http:', 'https:'].includes(new URL(source.url).protocol));
    if (policy.quality === 'official') {
      assert.equal(policy.reviewedOn, officialOverrides[code]?.reviewedOn);
      assert.match(policy.reviewedOn ?? '', /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(policy.sources.some((source) => source.kind === 'official'));
    }
  }
});
test('official reviews keep upstream verification separate from import and review dates', () => {
  const policy = travelData.records.VN;
  assert.equal(policy.quality, 'official');
  assert.equal(policy.reviewedOn, '2026-12-31');
  assert.deepEqual(
    [dataCoverage.community, dataCoverage.uncovered, dataCoverage.conflict],
    [0, 0, 0],
  );
  assert.equal(travelData.sourceVersion, '2026-08-11');
  assert.equal(policy.upstream?.verifiedOn, null);
});
test('published snapshot and source hashes match the consumed local data', () => {
  assert.deepEqual(
    JSON.parse(readFileSync('src/data/destination-catalog.json', 'utf8')) as unknown,
    JSON.parse(readFileSync('public/data/destination-catalog.json', 'utf8')) as unknown,
  );
  const manifest = JSON.parse(readFileSync('public/data/provenance.json', 'utf8')) as {
    hashes: Record<string, string>;
  };
  assert.equal(
    createHash('sha256').update(readFileSync('data/sources/matrix.csv')).digest('hex'),
    manifest.hashes.matrix,
  );
  assert.deepEqual(
    JSON.parse(readFileSync('public/data/china-policies.json', 'utf8')) as unknown,
    travelData,
  );
});
test('official corrections override baseline without losing the original row', () => {
  assert.equal(findDestination('TH')?.stay, 30);
  assert.equal(travelData.records.TH.upstream?.stay, 60);
  assert.equal(findDestination('PH')?.base, 'free');
  assert.equal(travelData.records.PH.upstream?.requirement, 'visa_required');
  assert.equal(findDestination('JP')?.base, 'required');
  assert.equal(travelData.records.JP.upstream?.requirement, 'evisa');
  assert.equal(findDestination('OM')?.stay, 14);
});
test('temporary policies do not turn future trips green beyond their known validity', () => {
  const beyondBrazil = {
    startsOn: '2029-01-01',
    endsOn: '2029-01-07',
    purpose: 'tourism' as const,
  };
  assert.equal(evaluate('BR', beyondBrazil).status, 'unknown');
  assert.equal(
    evaluate('PH', { ...beyondBrazil, startsOn: '2028-01-16', endsOn: '2028-01-20' }).status,
    'unknown',
  );
  assert.equal(
    evaluate('BR', { ...beyondBrazil, startsOn: '2028-12-31', endsOn: '2029-01-02' }).status,
    'unknown',
  );
  for (const code of ['PH', 'BR'])
    assert.equal(
      evaluate(code, { ...beyondBrazil, startsOn: '2027-01-18', endsOn: '2027-01-20' }).status,
      'free',
    );
  assert.equal(evaluate('RU').status, 'free');
});
test('specific port and cumulative stay conditions remain visible, never counted as passed checks', () => {
  const philippines = evaluate('PH');
  assert.equal(philippines.label, '免签');
  assert.ok(philippines.reasons.some((reason) => reason.includes('NAIA')));
  assert.ok(!philippines.checks.some((check) => check.includes('NAIA')));
  assert.ok(evaluate('BR').reasons.some((reason) => reason.includes('累计')));
  assert.ok(evaluate('MY').reasons.some((reason) => reason.includes('累计')));
});
test('tourism reminders suppress redundant context while retaining required actions and actual failures', () => {
  assert.ok(evaluate('TH').reasons.some((reason) => reason.includes('TDAC')));
  assert.ok(evaluate('TH').reasons.every((reason) => !/工作|学习|护照/.test(reason)));
  assert.ok(evaluate('VN').reasons.some((reason) => reason.includes('电子签证')));
  assert.ok(travelData.records.TH.conditions.some((condition) => condition.includes('工作')));
  const invalid = evaluate('SG', data.trip, { ...passport, expiresOn: '2027-01-01' });
  assert.equal(invalid.status, 'unknown');
  assert.ok(invalid.reasons.some((reason) => reason.includes('6个月')));
});
test('published six-month passport requirement and trip duration affect eligibility', () => {
  const document = { ...passport, expiresOn: '2027-01-01' };
  assert.equal(evaluate('SG', data.trip, document).status, 'unknown');
  assert.equal(evaluate('PH', data.trip, document).status, 'unknown');
  const realVisa = { ...data.visas[0], destination: 'SG', isDemo: false };
  assert.equal(evaluate('SG', data.trip, document, [realVisa]).status, 'unknown');
  assert.equal(evaluate('TH', { ...data.trip, endsOn: '2026-11-20' }).status, 'unknown');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
});
test('null stay limits, policy ambiguity and uncovered territories never become an unlimited green route', () => {
  const ambiguous = {
    ...findDestination('AE')!,
    policy: { ...findDestination('AE')!.policy!, quality: 'conflict' as const },
  };
  assert.equal(getEligibility(ambiguous, passport, [], data.trip, false).status, 'unknown');
  assert.equal(evaluate('KR').status, 'required');
  assert.equal(evaluate('GF').status, 'required');
  const missing = {
    ...findDestination('GF')!,
    base: 'unknown' as const,
    policy: {
      ...findDestination('GF')!.policy!,
      base: 'unknown' as const,
      quality: 'uncovered' as const,
    },
  };
  assert.equal(getEligibility(missing, passport, [], data.trip, false).status, 'unknown');
  const destination = { ...findDestination('SG')!, stay: null };
  assert.equal(getEligibility(destination, passport, [], data.trip, false).status, 'unknown');
});
test('Hong Kong, Macao and Taiwan use special document rules, never generic visa categories', () => {
  for (const code of ['HK', 'MO']) assert.equal(evaluate(code).status, 'free');
  assert.equal(evaluate('TW').status, 'permit');
});
test('tourist matrix is not silently applied to business trips', () => {
  assert.equal(evaluate('VN', { ...data.trip, purpose: 'business' }).status, 'unknown');
  assert.equal(evaluate('MY', { ...data.trip, purpose: 'business' }).status, 'free');
});
test('an exhausted user visa does not bypass the policy purpose scope', () => {
  const visa = { ...data.visas[0], destination: 'VN', isDemo: false, entries: 'used' as const };
  assert.equal(
    evaluate('VN', { ...data.trip, purpose: 'business' }, passport, [visa]).status,
    'unknown',
  );
});
test('seeded and legacy demo visas cannot create personal green routes; explicit real records can', () => {
  assert.equal(evaluate('JP', data.trip, passport, data.visas).status, 'required');
  assert.equal(
    evaluate('JP', data.trip, passport, [{ ...data.visas[0], isDemo: false }]).status,
    'owned',
  );
  const legacy = { ...data, visas: data.visas.map(({ isDemo: _demo, ...visa }) => visa) };
  assert.ok(parseAppData(legacy)?.visas.every((visa) => visa.isDemo === true));
});
