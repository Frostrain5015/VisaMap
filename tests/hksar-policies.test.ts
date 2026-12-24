import test from 'node:test';
import assert from 'node:assert/strict';
import snapshot from '../src/data/hksar-policies.json';
import { getEligibility, parseAppData, seedData } from '../src/domain';
import type { Passport, Visa } from '../src/domain';
import {
  allDestinations,
  findDestination,
  hksarData,
  policySnapshots,
  travelData,
} from '../src/destinations';
import { destinationForDocument, travelDocumentApplies } from '../src/regionalTravel';
import { getMapEligibility } from '../src/mapEligibility';
import { credentialRequirement } from '../src/credentialPresentation';
import { SCHENGEN_COUNTRIES } from '../src/schengen';

const today = '2026-10-04';
const data = seedData(today);
const cnPassport = data.passports[0];
const hksarPassport: Passport = {
  id: 'passport-hksar',
  issuer: 'HK',
  type: 'hksar',
  name: '香港特区护照',
  identifier: 'K1234567',
  expiresOn: '2034-06-30',
};
const trip = { startsOn: '2026-10-11', endsOn: '2026-10-17', purpose: 'tourism' as const };
const evaluate = (
  code: string,
  passport: Passport = hksarPassport,
  visas: Visa[] = [],
  include = false,
) => getEligibility(findDestination(code)!, passport, visas, trip, include);

test('HKSAR snapshot matches the PolicySnapshot schema and covers the catalog', () => {
  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.issuer, 'HK');
  assert.equal(snapshot.passportType, 'hksar');
  assert.equal(snapshot.baselineCount, Object.keys(snapshot.records).length);
  assert.ok(snapshot.baselineCount >= 200, 'snapshot should carry at least 200 records');
  for (const [code, record] of Object.entries(snapshot.records)) {
    const destination = findDestination(code);
    assert.ok(destination, `record ${code} has no catalog destination`);
    assert.ok(
      ['free', 'arrival', 'evisa', 'eta', 'required', 'permit', 'unknown', 'home'].includes(
        record.base,
      ),
      `record ${code} has an invalid base tier: ${record.base}`,
    );
    assert.ok(
      ['official', 'community', 'conflict', 'special', 'uncovered', 'home'].includes(
        record.quality,
      ),
      `record ${code} has an invalid quality tier: ${record.quality}`,
    );
    assert.ok(
      Array.isArray(record.sources) && record.sources.length > 0,
      `${code} missing sources`,
    );
  }
});

test('snapshot registry exposes mainland and HKSAR independently while hkmo reuses the mainland one', () => {
  assert.equal(policySnapshots.ordinary, travelData);
  assert.equal(policySnapshots.hkmo, travelData);
  assert.equal(policySnapshots.hksar, hksarData);
  assert.notEqual(travelData.records.JP.base, hksarData.records.JP.base);
});

test('HKSAR passport applies globally; HK/MO travel document stays Greater-China only', () => {
  assert.ok(travelDocumentApplies(findDestination('US')!, hksarPassport));
  assert.ok(travelDocumentApplies(findDestination('JP')!, hksarPassport));
  assert.ok(!travelDocumentApplies(findDestination('US')!, { ...cnPassport, type: 'hkmo' }));
});

test('mainland-only eligibility no longer blocks HKSAR, and free routes evaluate', () => {
  const japan = evaluate('JP');
  assert.equal(japan.status, 'free');
  assert.equal(japan.label, '免签');
  const united = evaluate('GB');
  assert.equal(united.status, 'eta');
});

test('HK is home and mainland / Macao / Taiwan use Greater-China special paths', () => {
  assert.equal(evaluate('HK').status, 'home');
  const cn = evaluate('CN');
  assert.equal(cn.status, 'unknown');
  assert.equal(cn.documentApplicable, false);
  assert.ok(
    destinationForDocument(findDestination('CN')!, hksarPassport).policy?.conditions?.some((note) =>
      note.includes('回乡证'),
    ),
  );
  const mo = evaluate('MO');
  assert.equal(mo.status, 'free');
  assert.equal(evaluate('MO', hksarPassport, [], false).maxStay, undefined);
  assert.equal(
    getEligibility(
      findDestination('MO'),
      hksarPassport,
      [],
      { ...trip, endsOn: '2026-10-18' },
      false,
    ).status,
    'unknown',
  );
  const tw = evaluate('TW');
  assert.equal(tw.status, 'permit');
});

test('Guam and NMI require advance ETA and a Hong Kong identity card', () => {
  for (const code of ['GU', 'MP']) {
    const overlaid = destinationForDocument(findDestination(code)!, hksarPassport);
    assert.equal(overlaid.base, 'eta');
    assert.equal(overlaid.stay, 45);
    assert.ok(
      overlaid.policy?.tourismCredentialNotes?.some(
        (note) => note.text.includes('香港身份证') && note.text.includes('G-CNMI ETA'),
      ),
      `${code} missing HKPIC credential note`,
    );
  }
});

test('quality=conflict records surface as policy-confirmation status, never a green route', () => {
  const senegal = evaluate('SN');
  assert.equal(senegal.status, 'unknown');
  assert.equal(senegal.label, '政策细节待核对');
});

test('reviewed HKSAR conflicts use official caps instead of old community values', () => {
  for (const [code, days] of Object.entries({ TH: 30, MU: 90, PE: 90, LC: 28, MN: 14, MX: 180 })) {
    assert.equal(hksarData.records[code].quality, 'official');
    assert.equal(hksarData.records[code].stay, days);
    assert.equal(evaluate(code).status, 'free');
    const start = '2026-10-11';
    const end = new Date(`${start}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + days);
    assert.equal(
      getEligibility(
        findDestination(code)!,
        hksarPassport,
        [],
        {
          startsOn: start,
          endsOn: end.toISOString().slice(0, 10),
          purpose: 'tourism',
        },
        false,
      ).status,
      'unknown',
      `${code} must reject ${days + 1} days`,
    );
  }
  assert.equal(hksarData.records.CO.stay, 90, 'extension is not automatic');
  assert.equal(hksarData.records.PG.base, 'evisa');
  assert.equal(hksarData.records.MV.base, 'arrival');
  assert.equal(hksarData.records.ZM.base, 'free');
});

test('calendar-month exemptions use the arrival date, including leap years and month ends', () => {
  for (const [code, start, lastDay, tooLate] of [
    ['KI', '2026-07-01', '2026-09-30', '2026-10-01'], // 92 days, not 90
    ['CV', '2028-01-31', '2028-02-28', '2028-02-29'], // month-end clamp
    ['ZW', '2026-10-11', '2027-04-10', '2027-04-11'],
  ]) {
    assert.equal(
      getEligibility(
        findDestination(code)!,
        hksarPassport,
        [],
        {
          startsOn: start,
          endsOn: lastDay,
          purpose: 'tourism',
        },
        false,
      ).status,
      'free',
    );
    assert.equal(
      getEligibility(
        findDestination(code)!,
        hksarPassport,
        [],
        {
          startsOn: start,
          endsOn: tooLate,
          purpose: 'tourism',
        },
        false,
      ).status,
      'unknown',
    );
  }
});

test('temporary HKSAR exemptions evaluate entry deadlines and keep a non-free fallback', () => {
  for (const [code, entry, exit, expected] of [
    ['AZ', '2027-02-02', '2027-02-08', 'free'],
    ['AZ', '2027-02-03', '2027-02-09', 'unknown'],
    ['KH', '2026-10-15', '2026-10-28', 'free'],
    ['KH', '2026-10-16', '2026-10-22', 'required'],
  ] as const) {
    assert.equal(
      getEligibility(
        findDestination(code)!,
        hksarPassport,
        [],
        {
          startsOn: entry,
          endsOn: exit,
          purpose: 'tourism',
        },
        false,
      ).status,
      expected,
    );
  }
  assert.equal(evaluate('LA').status, 'arrival');
  assert.equal(evaluate('KW').status, 'arrival');
});

test('Korea evaluates free inside the K-ETA waiver window', () => {
  const withinWindow = getEligibility(
    findDestination('KR')!,
    hksarPassport,
    [],
    { startsOn: '2026-11-01', endsOn: '2026-11-05', purpose: 'tourism' },
    false,
  );
  assert.equal(withinWindow.status, 'free');
  assert.ok(
    hksarData.records.KR.entryVisaFreeWindows?.some((window) => window.endsOn === '2026-12-31'),
    'KR should carry the K-ETA waiver window',
  );
});

test('map eligibility colors HKSAR routes independently of the mainland snapshot', () => {
  const japan = getMapEligibility(findDestination('JP')!, hksarPassport, [], trip, false);
  assert.equal(japan.status, 'free');
  const japanForMainland = getMapEligibility(findDestination('JP')!, cnPassport, [], trip, false);
  assert.notEqual(japanForMainland.status, 'free');
});

test('credentialRequirement names the correct mainland and Macao documents for HKSAR', () => {
  const cn = credentialRequirement(findDestination('CN')!, 'tourism', hksarPassport);
  assert.match(cn.name, /回乡证/);
  const mo = credentialRequirement(findDestination('MO')!, 'tourism', hksarPassport);
  assert.match(mo.name, /HKPIC/);
});

test('parseAppData accepts HKSAR passports, rejects issuer/type mismatches, and keeps names in sync', () => {
  const accepted = parseAppData({
    ...data,
    passports: [cnPassport, hksarPassport],
    defaultPassportId: hksarPassport.id,
  });
  assert.ok(accepted);
  assert.equal(accepted!.passports[1].name, '香港特区护照');
  const mismatched = parseAppData({
    ...data,
    passports: [{ ...hksarPassport, issuer: 'CN' }],
  });
  assert.equal(mismatched, null);
});

test('every catalog destination either has a HKSAR record or is explicitly uncovered', () => {
  for (const destination of allDestinations) {
    if (destination.parentCode) continue;
    const overlaid = destinationForDocument(destination, hksarPassport);
    if (!hksarData.records[destination.code]) {
      assert.equal(overlaid.base, 'unknown', `${destination.code} should be unknown`);
      assert.equal(overlaid.policy, undefined);
    } else {
      assert.equal(overlaid.base, hksarData.records[destination.code].base);
    }
  }
});

test('K-ETA waiver ends on the entry deadline and never grants permanent visa-free access', () => {
  for (const [entry, exit, expected] of [
    ['2026-12-31', '2027-01-06', 'free'],
    ['2027-01-01', '2027-01-07', 'eta'],
  ] as const) {
    assert.equal(
      getEligibility(
        findDestination('KR')!,
        hksarPassport,
        [],
        { startsOn: entry, endsOn: exit, purpose: 'tourism' },
        false,
      ).status,
      expected,
    );
  }
});

test('passport bindings and type eligibility remain isolated for HKSAR permits', () => {
  const visa: Visa = {
    ...data.visas[0],
    id: 'hk-tw',
    passportId: hksarPassport.id,
    destination: 'TW',
    typeId: 'TW:HK-TEMPORARY-ENTRY',
    name: '台湾港澳居民临时入台许可',
    startsOn: '2026-10-01',
    expiresOn: '2026-12-31',
    maxStay: 30,
    entries: 'single',
    purpose: 'tourism',
    isDemo: false,
  };
  assert.equal(evaluate('TW', hksarPassport, [visa], true).status, 'owned');
  assert.equal(
    evaluate('TW', { ...hksarPassport, expiresOn: '2027-02-01' }, [visa], true).status,
    'owned',
  );
  assert.equal(evaluate('TW', cnPassport, [visa], true).status, 'permit');
  assert.notEqual(
    evaluate('TW', cnPassport, [{ ...visa, passportId: cnPassport.id }], true).status,
    'owned',
  );
});

test('HKSAR non-tourism visas validate independently of conflicting tourism policy', () => {
  const visa: Visa = {
    ...data.visas[1],
    id: 'hk-work',
    passportId: hksarPassport.id,
    destination: 'US',
    typeId: 'US:H-1B',
    name: '美国H-1B类工作签证',
    startsOn: '2026-01-01',
    expiresOn: '2028-01-01',
    maxStay: 365,
    entries: 'multiple',
    purpose: 'work',
    isDemo: false,
  };
  const result = getMapEligibility(
    findDestination('US')!,
    hksarPassport,
    [visa],
    { ...trip, purpose: 'other' },
    true,
  );
  assert.equal(result.status, 'work');
  assert.equal(result.visa?.id, visa.id);
});

test('all Schengen members share HKSAR exemption and departure-based passport validity', () => {
  for (const code of SCHENGEN_COUNTRIES) {
    assert.equal(evaluate(code).status, 'free');
    const shortPassport = { ...hksarPassport, expiresOn: '2026-12-31' };
    assert.equal(evaluate(code, shortPassport).status, 'unknown');
    assert.ok(
      hksarData.records[code].tourismCredentialNotes?.some(
        (note) => note.text.includes('全区') || note.text.includes('合并计算'),
      ),
    );
  }
});

test('published HKSAR snapshot is identical and source kinds match the declared schema', async () => {
  const { readFile } = await import('node:fs/promises');
  assert.deepEqual(JSON.parse(await readFile('public/data/hksar-policies.json', 'utf8')), snapshot);
  for (const record of Object.values(snapshot.records))
    for (const source of record.sources)
      assert.ok(['official', 'dataset', 'upstream'].includes(source.kind));
});
