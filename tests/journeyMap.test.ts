import assert from 'node:assert/strict';
import test from 'node:test';
import { journeyRoutes, journeyCountryColor } from '../src/journeyMap';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parseArchiveV2 } from '../src/model/v2';
import { planArchiveImport } from '../src/archiveImport';
import { findDestination } from '../src/destinations';

test('every journey route starts at residence; duplicate visits and residence itself have no extra line', () => {
  const anchors = new Map<string, [number, number]>([
    ['CN', [105, 33]],
    ['JP', [137, 37]],
  ]);
  const anchored = journeyRoutes({ residenceId: 'CN', visitedIds: ['JP'] }, anchors).features[0]
    .geometry.coordinates;
  assert.deepEqual(anchored[0][0], anchors.get('CN'));
  assert.deepEqual(anchored.at(-1)!.at(-1), anchors.get('JP'));
  const routes = journeyRoutes({ residenceId: 'CN', visitedIds: ['JP', 'US', 'JP', 'CN'] });
  assert.deepEqual(
    routes.features.map((f) => f.properties),
    [
      { originId: 'CN', destinationId: 'JP' },
      { originId: 'CN', destinationId: 'US' },
    ],
  );
  for (const feature of routes.features) {
    const lines = feature.geometry.coordinates;
    assert.deepEqual(lines[0][0], findDestination('CN')!.center);
    assert.deepEqual(
      lines.at(-1)!.at(-1),
      findDestination(feature.properties.destinationId)!.center,
    );
    for (const line of lines) {
      assert.ok(
        line.every(
          ([lon, lat]) =>
            Number.isFinite(lon) &&
            Number.isFinite(lat) &&
            Math.abs(lon) <= 180 &&
            Math.abs(lat) <= 90,
        ),
      );
      assert.ok(line.slice(1).every((point, i) => Math.abs(point[0] - line[i][0]) <= 180));
    }
  }
});
test('no residence or invalid coordinates do not fabricate journey origins', () => {
  assert.deepEqual(journeyRoutes({ residenceId: null, visitedIds: ['JP'] }).features, []);
  assert.deepEqual(journeyRoutes({ residenceId: 'nonexistent', visitedIds: ['JP'] }).features, []);
  assert.equal(
    journeyRoutes({ residenceId: 'CN', visitedIds: ['nonexistent'] }).features.length,
    0,
  );
});
test('parchment colors highlight visited countries, their regions, and residence independently of entry eligibility', () => {
  const view = { residenceId: 'CN', visitedIds: ['KR'] };
  assert.equal(journeyCountryColor('KR-49', view), journeyCountryColor('KR', view));
  assert.notEqual(journeyCountryColor('CN', view), journeyCountryColor('KR', view));
  assert.notEqual(journeyCountryColor('KR', view), journeyCountryColor('JP', view));
});
test('residence passport belongs to the traveler and survives compatibility edits and backup parsing', () => {
  const data = seedData('2026-10-05');
  data.normalized = migrateArchiveV1(data);
  data.normalized.travelers[0].residenceDocumentId = data.passports[0].id;
  data.passports[0].identifier = 'UPDATED';
  const archive = migrateArchiveV1(data);
  assert.equal(archive.travelers[0].residenceDocumentId, data.passports[0].id);
  assert.ok(parseArchiveV2(JSON.parse(JSON.stringify(archive))));
  archive.travelers[0].residenceDocumentId = 'foreign-or-missing';
  assert.equal(parseArchiveV2(archive), null);
  archive.documents.push({ ...archive.documents[0], id: 'other-doc', travelerId: 'other-person' });
  archive.travelers.push({
    ...archive.travelers[0],
    id: 'other-person',
    residenceDocumentId: null,
  });
  archive.travelers[0].residenceDocumentId = 'other-doc';
  assert.equal(parseArchiveV2(archive), null);
});
test('backup merge preserves the current primary residence and copied documents', () => {
  const current = seedData('2026-10-05');
  current.normalized = migrateArchiveV1(current);
  const incoming = structuredClone(current);
  incoming.passports[0].expiresOn = '2038-01-01';
  incoming.normalized!.travelers[0].residenceDocumentId = incoming.passports[0].id;
  let seq = 0;
  const result = planArchiveImport(current, incoming, 'merge', () => `copy-${++seq}`).data
    .normalized!;
  const resident = result.travelers.find((t) => t.residenceDocumentId);
  assert.ok(resident);
  assert.equal(resident.residenceDocumentId, current.passports[0].id);
  assert.ok(
    result.documents.some(
      (document) => document.id !== current.passports[0].id && document.validUntil === '2038-01-01',
    ),
  );
  assert.equal(
    result.documents.find((d) => d.id === resident.residenceDocumentId)?.travelerId,
    resident.id,
  );
  assert.ok(parseArchiveV2(result));
});
