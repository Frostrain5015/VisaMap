import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAppData, seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';

test('legacy residence selection becomes the default document without changing visa bindings', () => {
  const data = seedData('2026-10-07');
  data.passports.push({
    ...data.passports[0],
    id: 'hk',
    type: 'hksar',
    issuer: 'HK',
    identifier: 'HK123',
  });
  data.normalized = migrateArchiveV1(data);
  data.normalized.travelers[0].residenceDocumentId = 'hk';
  const parsed = parseAppData(data);
  assert.ok(parsed);
  assert.equal(parsed.defaultPassportId, 'hk');
  const archive = migrateArchiveV1(parsed);
  assert.equal(archive.preferences.defaultDocumentId, 'hk');
  assert.equal(archive.travelers[0].residenceDocumentId, 'hk');
  assert.deepEqual(parsed.visas, data.visas);
});

test('an existing default passport supplies the common residence anchor', () => {
  const data = seedData('2026-10-07');
  const archive = migrateArchiveV1(data);
  assert.equal(archive.travelers[0].residenceDocumentId, data.defaultPassportId);
  assert.equal(archive.preferences.defaultDocumentId, data.defaultPassportId);
});
