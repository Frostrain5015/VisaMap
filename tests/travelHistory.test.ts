import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parseArchiveV2 } from '../src/model/v2';
import type { Stay } from '../src/model/v2';
import { exploredCountries, travelHistorySummary, historyConsumedVisa } from '../src/travelHistory';
import { evaluateRoutes } from '../src/engine/evaluate';
import { parsePolicyBundle } from '../src/engine/schema';
import raw from '../data/runtime/policy-bundle.json';
import { authorizationState } from '../src/authorizationState';
import { authorizationMatchesJurisdiction } from '../src/model/historyUsage';
import { planArchiveImport } from '../src/archiveImport';
import { openDatabase } from '../apps/api/database';
import { readConfig } from '../apps/api/config';
import { ArchiveRepository } from '../apps/api/archive';
import { HistoryRepository } from '../apps/api/history';
import { NormalizedArchiveConflict, InvalidNormalizedArchive } from '../apps/api/normalizedArchive';

function sample() {
  const data = seedData('2026-10-05');
  data.visas = [
    {
      ...data.visas[0],
      id: 'jp-single',
      typeId: 'JP:短期滞在-观光',
      startsOn: '2026-01-01',
      expiresOn: '2026-12-31',
      isDemo: false,
      entries: 'single',
      purpose: 'tourism',
      maxStay: 30,
    },
  ];
  data.passports[0].issuedOn = '2024-01-01';
  return data;
}
function stay(): Stay {
  const data = sample();
  return {
    id: 'trip',
    travelerId: 'traveler-primary',
    jurisdictionId: 'JP',
    documentId: data.passports[0].id,
    authorizationId: 'jp-single',
    usesAuthorizationEntry: true,
    status: 'actual',
    kind: 'visit',
    entryOn: '2026-08-01',
    exitOn: '2026-08-07',
    title: '初次遇见东京',
    notes: '',
    cities: [
      {
        id: 'geonames:1850147',
        name: '东京',
        english: 'Tokyo',
        countryId: 'JP',
        longitude: 139.6917,
        latitude: 35.6895,
      },
      {
        id: 'geonames:1853909',
        name: '大阪',
        english: 'Osaka',
        countryId: 'JP',
        longitude: 135.5023,
        latitude: 34.6937,
      },
    ],
  };
}
test('empty history means no earlier travel; plans and transit do not create explored-country stamps', () => {
  const archive = migrateArchiveV1(sample());
  assert.deepEqual(exploredCountries([], '2026-10-05'), []);
  assert.equal(travelHistorySummary(archive, '2026-10-05').days, 0);
  archive.stays = [
    stay(),
    {
      ...stay(),
      id: 'planned',
      jurisdictionId: 'US',
      status: 'planned',
      entryOn: '2026-09-01',
      exitOn: '2026-09-07',
    },
    { ...stay(), id: 'transit', jurisdictionId: 'AE', kind: 'transit' },
  ];
  const summary = travelHistorySummary(archive, '2026-10-05');
  assert.equal(summary.countries.length, 1);
  assert.equal(summary.countries[0].code, 'JP');
  assert.equal(summary.days, 7);
});
test('country aggregation joins region visits without losing the actual historical destination', () => {
  const history = [
    { ...stay(), jurisdictionId: 'KR-49' },
    { ...stay(), id: 'second', jurisdictionId: 'KR', entryOn: '2026-09-01', exitOn: '2026-09-05' },
  ];
  const countries = exploredCountries(history, '2026-10-05');
  assert.equal(countries.length, 1);
  assert.equal(countries[0].code, 'KR');
  assert.equal(countries[0].visits, 2);
  assert.equal(history[0].jurisdictionId, 'KR-49');
});
test('single-use authorization consumption is derived and reverses when the linked history is removed', () => {
  const data = sample();
  data.normalized = migrateArchiveV1(data);
  data.normalized.stays = [stay()];
  assert.equal(historyConsumedVisa(data, data.visas[0], '2026-10-05'), true);
  assert.equal(authorizationState(data.visas[0], '2026-10-05', 30, data.normalized.stays), 'used');
  const bundle = parsePolicyBundle(raw)!;
  let paths = evaluateRoutes(bundle, migrateArchiveV1(data), ['JP'], [data.passports[0].id]);
  assert.equal(paths.find((p) => p.authorizationId === 'jp-single')?.state, 'not_applicable');
  assert.ok(
    paths.some((p) => p.conditions.some((c) => c.message.includes('旅行历史显示这张单次签证'))),
  );
  data.normalized.stays = [];
  paths = evaluateRoutes(bundle, migrateArchiveV1(data), ['JP'], [data.passports[0].id]);
  assert.equal(paths.find((p) => p.authorizationId === 'jp-single')?.state, 'eligible');
  data.normalized.stays = [{ ...stay(), status: 'planned' }];
  assert.equal(historyConsumedVisa(data, data.visas[0], '2026-10-05'), false);
});
test('a history stay in an unrelated destination does not consume a single-entry authorization', () => {
  const data = sample();
  data.normalized = migrateArchiveV1(data);
  data.normalized.stays = [{ ...stay(), jurisdictionId: 'FR', cities: [] }];
  assert.equal(historyConsumedVisa(data, data.visas[0], '2026-10-05'), false);
  assert.equal(authorizationState(data.visas[0], '2026-10-05', 30, data.normalized.stays), 'valid');
  const bundle = parsePolicyBundle(raw)!;
  const paths = evaluateRoutes(bundle, migrateArchiveV1(data), ['JP'], [data.passports[0].id]);
  assert.equal(paths.find((p) => p.authorizationId === 'jp-single')?.state, 'eligible');
  // A third-country visa route (e.g. Philippines accepting a Japanese visa) does not consume Japan entries.
  data.normalized.stays = [{ ...stay(), jurisdictionId: 'PH', cities: [] }];
  assert.equal(historyConsumedVisa(data, data.visas[0], '2026-10-05'), false);
});
test('authorization matching covers direct, Schengen and third-country routes only', () => {
  const japan = { destinationId: 'JP', typeId: 'JP:短期滞在-观光', scopeIds: null };
  assert.equal(authorizationMatchesJurisdiction(japan, 'JP', 'ordinary'), true);
  assert.equal(authorizationMatchesJurisdiction(japan, 'FR', 'ordinary'), false);
  assert.equal(authorizationMatchesJurisdiction(japan, 'KR-49', 'ordinary'), false);
  assert.equal(authorizationMatchesJurisdiction(japan, 'PH', 'ordinary'), true);

  const us = { destinationId: 'US', typeId: 'US:B1/B2', scopeIds: null };
  assert.equal(authorizationMatchesJurisdiction(us, 'PH', 'ordinary'), true);
  assert.equal(authorizationMatchesJurisdiction(us, 'PH', 'hksar'), false);
  assert.equal(authorizationMatchesJurisdiction(us, 'FR', 'ordinary'), false);

  const card = { destinationId: 'SCH', typeId: 'SCH:RESIDENCE-CARD', scopeIds: null };
  assert.equal(authorizationMatchesJurisdiction(card, 'FR', 'ordinary'), true);
  assert.equal(authorizationMatchesJurisdiction(card, 'GL', 'ordinary'), true);
  const limited = { destinationId: 'SCH', typeId: 'SCH:C-LTV', scopeIds: ['FR'] };
  assert.equal(authorizationMatchesJurisdiction(limited, 'FR', 'ordinary'), true);
  assert.equal(authorizationMatchesJurisdiction(limited, 'DE', 'ordinary'), false);
});
test('a trip can only link an authorization to its exact travel document and traveler', () => {
  const archive = migrateArchiveV1(sample());
  archive.documents.push({ ...archive.documents[0], id: 'different' });
  archive.stays = [{ ...stay(), documentId: 'different' }];
  assert.equal(parseArchiveV2(archive), null);
});
test('backup merge preserves history and remaps copied document and authorization IDs together', () => {
  const current = sample();
  current.normalized = migrateArchiveV1(current);
  current.normalized.stays = [stay()];
  const incoming = structuredClone(current);
  incoming.passports[0].expiresOn = '2035-01-01';
  incoming.visas[0].expiresOn = '2027-01-01';
  incoming.normalized!.stays[0].title = '另一段旅迹';
  let seq = 0;
  const merged = planArchiveImport(current, incoming, 'merge', () => `copied-${++seq}`).data;
  assert.equal(merged.normalized!.stays.length, 2);
  const copied = merged.normalized!.stays.find((s) => s.title === '另一段旅迹')!;
  assert.notEqual(copied.documentId, stay().documentId);
  assert.notEqual(copied.authorizationId, stay().authorizationId);
  assert.equal(
    merged.visas.find((v) => v.id === copied.authorizationId)?.passportId,
    copied.documentId,
  );
  assert.ok(parseArchiveV2(merged.normalized));
});
test('backup merge treats a stay with and without plannerTrip marker as the same record', () => {
  const current = sample();
  current.normalized = migrateArchiveV1(current);
  const travelerId = current.normalized.travelers[0].id;
  const plannedStay: Stay = {
    id: 'planned-jp',
    travelerId,
    jurisdictionId: 'JP',
    entryOn: '2026-12-31',
    exitOn: '2027-01-02',
    status: 'planned',
    kind: 'visit',
    source: 'trip-planner',
    plannerTrip: '2026-12-31:2027-01-06',
    title: '',
    notes: '',
    cities: [],
  };
  current.normalized.stays = [plannedStay];
  const incoming = structuredClone(current);
  const legacyStay: Stay = { ...plannedStay };
  delete legacyStay.plannerTrip;
  incoming.normalized!.stays = [legacyStay];
  let seq = 0;
  const merged = planArchiveImport(current, incoming, 'merge', () => `copied-${++seq}`).data;
  assert.equal(merged.normalized!.stays.length, 1);
  assert.equal(merged.normalized!.stays[0].id, 'planned-jp');
  assert.equal(merged.normalized!.stays[0].plannerTrip, '2026-12-31:2027-01-06');
  assert.equal(seq, 0);
});
test('history resources use normalized SQL columns, archive revisions, ownership and exact foreign keys', async () => {
  const db = await openDatabase(readConfig({ VISAMAP_DATA_DIR: 'memory://' }));
  try {
    const owner = randomUUID(),
      other = randomUUID();
    for (const [id, subject] of [
      [owner, 'a'],
      [other, 'b'],
    ])
      await db.query('INSERT INTO vm_account(id,issuer,subject,display_name) VALUES($1,$2,$3,$3)', [
        id,
        'https://id.test',
        subject,
      ]);
    const archives = new ArchiveRepository(db),
      history = new HistoryRepository(db);
    const initial = await archives.save(owner, 0, sample());
    const saved = await history.save(owner, initial.revision, stay());
    assert.equal(saved.data!.stays.length, 1);
    assert.deepEqual(saved.data!.stays[0].cities, stay().cities);
    assert.equal(
      (await db.query('SELECT city_id FROM vm_city_visit WHERE account_id=$1', [owner])).length,
      2,
    );
    assert.deepEqual((await history.load(other)).items, []);
    const columns = await db.query<{
      document_id: string;
      authorization_id: string;
      status: string;
    }>('SELECT document_id,authorization_id,status FROM vm_travel_history WHERE account_id=$1', [
      owner,
    ]);
    assert.equal(columns[0].authorization_id, 'jp-single');
    assert.equal(columns[0].document_id, stay().documentId);
    await assert.rejects(
      history.remove(owner, initial.revision, 'trip'),
      NormalizedArchiveConflict,
    );
    await assert.rejects(history.save(other, 0, stay()), InvalidNormalizedArchive);
    const next = await history.save(owner, saved.revision, { ...stay(), title: 'Updated' }, 'trip');
    const removed = await history.remove(owner, next.revision, 'trip');
    assert.deepEqual(removed.data!.stays, []);
    assert.equal(
      (await db.query('SELECT city_id FROM vm_city_visit WHERE account_id=$1', [owner])).length,
      0,
    );
    assert.equal((await history.load(owner)).revision, removed.revision);
  } finally {
    await db.close();
  }
});

test('city validation rejects duplicates, foreign countries and invalid coordinates', () => {
  const archive = migrateArchiveV1(sample());
  archive.stays = [stay()];
  assert.ok(parseArchiveV2(archive));
  const invalid = [
    [...stay().cities!, stay().cities![0]],
    [{ ...stay().cities![0], countryId: 'US' }],
    [{ ...stay().cities![0], longitude: 181 }],
    [{ ...stay().cities![0], latitude: NaN }],
  ];
  for (const cities of invalid)
    assert.equal(parseArchiveV2({ ...archive, stays: [{ ...stay(), cities }] }), null);
});
