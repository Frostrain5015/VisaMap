import test from 'node:test';
import assert from 'node:assert/strict';
import { seedData } from '../src/domain';
import { planArchiveImport } from '../src/archiveImport';
import {
  readLocalArchive,
  replaceLocalArchive,
  listRecoveryCopies,
  STORAGE_KEY,
  RECOVERY_PREFIX,
} from '../src/archiveStorage';
import type { ArchiveStorage } from '../src/archiveStorage';

function memoryStorage(raw?: string): { storage: ArchiveStorage; values: Map<string, string> } {
  const values = new Map<string, string>(raw === undefined ? [] : [[STORAGE_KEY, raw]]);
  return {
    values,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
    },
  };
}
test('unreadable and unsupported archives preserve their exact original contents', () => {
  for (const raw of ['{broken', '', '{"version":999,"private":"record"}']) {
    const { storage, values } = memoryStorage(raw);
    const loaded = readLocalArchive(storage);
    assert.equal(loaded.status, 'unreadable');
    if (loaded.status === 'unreadable') assert.equal(loaded.raw, raw);
    assert.equal(values.get(STORAGE_KEY), raw);
    assert.equal(values.size, 1);
  }
});
test('a valid guest archive survives loading without replacement', () => {
  const data = seedData('2026-10-04');
  const { storage } = memoryStorage(JSON.stringify(data));
  const loaded = readLocalArchive(storage);
  assert.equal(loaded.status, 'ready');
  if (loaded.status === 'ready') assert.deepEqual(loaded.data, data);
  assert.equal(readLocalArchive(memoryStorage().storage).status, 'empty');
});
test('recovery copies original bytes before replacing them, and quota failure preserves the active archive', () => {
  const raw = '{original';
  const { storage, values } = memoryStorage(raw);
  replaceLocalArchive(storage, seedData('2026-10-04'), 'first');
  assert.equal(values.get(`${RECOVERY_PREFIX}first`), raw);
  assert.equal(readLocalArchive(storage).status, 'ready');
  const failing: ArchiveStorage = {
    getItem: () => raw,
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.throws(() => replaceLocalArchive(failing, seedData('2026-10-04'), 'second'), /quota/);
  assert.equal(failing.getItem(STORAGE_KEY), raw);
});
test('an inaccessible browser store is distinguished from an empty archive', () => {
  const result = readLocalArchive({
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {},
  });
  assert.equal(result.status, 'unavailable');
});
test('recovery copies can be discovered and exported even when their JSON is damaged', () => {
  const { storage, values } = memoryStorage();
  values.set(`${RECOVERY_PREFIX}2026-10-04T10:00:00.000Z:first`, '{broken');
  values.set(
    `${RECOVERY_PREFIX}2026-10-04T11:00:00.000Z:second`,
    JSON.stringify(seedData('2026-10-04')),
  );
  const copies = listRecoveryCopies({
    ...storage,
    length: values.size,
    key: (index) => [...values.keys()][index] ?? null,
  });
  assert.equal(copies.length, 2);
  assert.equal(copies[0].data?.passports.length, 1);
  assert.equal(copies[1].raw, '{broken');
  assert.equal(copies[1].data, null);
});
test('merge skips identical records and preserves current query and reminder preferences', () => {
  const current = seedData('2026-10-04');
  const incoming = {
    ...structuredClone(current),
    includeVisas: false,
    reminders: { enabled: false, days: [7] },
  };
  const result = planArchiveImport(current, incoming, 'merge');
  assert.equal(result.addedDocuments, 0);
  assert.equal(result.addedAuthorizations, 0);
  assert.deepEqual(result.data.reminders, current.reminders);
  assert.equal(result.data.includeVisas, current.includeVisas);
});
test('conflicting document IDs never move imported visas to the existing document', () => {
  const current = seedData('2026-10-04');
  const incoming = structuredClone(current);
  incoming.passports[0].expiresOn = '2035-12-31';
  let id = 0;
  const original = JSON.stringify({ current, incoming });
  const result = planArchiveImport(current, incoming, 'merge', () => `copy-${++id}`);
  assert.equal(result.addedDocuments, 1);
  assert.equal(result.addedAuthorizations, 2);
  const importedDocument = result.data.passports[1];
  assert.notEqual(importedDocument.id, current.passports[0].id);
  assert.notEqual(importedDocument.identifier, current.passports[0].identifier);
  assert.ok(result.data.visas.slice(2).every((visa) => visa.passportId === importedDocument.id));
  assert.ok(
    result.data.visas.slice(0, 2).every((visa) => visa.passportId === current.passports[0].id),
  );
  assert.equal(JSON.stringify({ current, incoming }), original);
});
test('conflicting authorization IDs retain both versions on the same exact document', () => {
  const current = seedData('2026-10-04'),
    incoming = structuredClone(current);
  incoming.visas[0].expiresOn = '2030-01-01';
  const result = planArchiveImport(current, incoming, 'merge', () => 'new-authorization');
  assert.equal(result.addedDocuments, 0);
  assert.equal(result.addedAuthorizations, 1);
  assert.equal(result.data.visas[2].passportId, current.passports[0].id);
  assert.equal(result.data.visas[0].expiresOn, current.visas[0].expiresOn);
});
test('merge respects archive limits and replacement uses the imported settings', () => {
  const current = seedData('2026-10-04'),
    incoming = seedData('2026-10-04');
  current.passports = Array.from({ length: 20 }, (_, i) => ({
    ...current.passports[0],
    id: i ? `doc-${i}` : current.passports[0].id,
  }));
  incoming.passports[0].expiresOn = '2036-01-01';
  assert.throws(() => planArchiveImport(current, incoming, 'merge'), /超过档案容量/);
  incoming.reminders.enabled = false;
  const result = planArchiveImport(current, incoming, 'replace');
  assert.deepEqual(result.data, incoming);
});
