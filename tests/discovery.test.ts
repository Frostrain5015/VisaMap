import assert from 'node:assert/strict';
import test from 'node:test';
import seedRaw from '../data/runtime/policy-bundle.json';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parsePolicyBundle } from '../src/engine/schema';
import { evaluateRoutes } from '../src/engine/evaluate';
import { recommendDestinations } from '../src/discovery';
import { hasVisaFreePath } from '../src/entryPresentation';
const bundle = parsePolicyBundle(seedRaw)!;
function sample() {
  const archive = migrateArchiveV1(seedData('2026-10-05'));
  archive.authorizations = [];
  return archive;
}
test('recommendations retain popular places and visa-required destinations while scenic recommendations are disabled', () => {
  const a = sample(),
    ids = a.documents.map((d) => d.id),
    paths = evaluateRoutes(
      bundle,
      a,
      bundle.destinations.map((d) => d.id),
      ids,
    );
  const rows = recommendDestinations(bundle, a, ids, paths, '2026-10-05');
  assert.ok(rows.every((r) => r.category !== 'scenic'));
  assert.ok(bundle.discovery?.some((seed) => seed.category === 'scenic'));
  assert.ok(rows.some((r) => r.destinationId === 'JP' && r.category === 'popular'));
  assert.equal(new Set(rows.map((r) => r.destinationId)).size, rows.length);
  assert.equal(
    rows.some((r) => r.destinationId === 'CN'),
    false,
  );
  assert.deepEqual(recommendDestinations(bundle, a, [], paths, '2026-10-05'), []);
});
test('repeat visits belong to selected travelers and ignore plans, transit, future travel and duplicate arrivals', () => {
  const a = sample(),
    doc = a.documents[0];
  a.stays = [
    {
      id: 'one',
      travelerId: doc.travelerId,
      jurisdictionId: 'JP',
      entryOn: '2026-01-01',
      exitOn: '2026-01-07',
    },
    {
      id: 'copy',
      travelerId: doc.travelerId,
      jurisdictionId: 'JP',
      entryOn: '2026-01-01',
      exitOn: '2026-01-07',
    },
    {
      id: 'two',
      travelerId: doc.travelerId,
      jurisdictionId: 'JP',
      entryOn: '2026-05-01',
      exitOn: '2026-05-07',
    },
    {
      id: 'plan',
      travelerId: doc.travelerId,
      jurisdictionId: 'JP',
      entryOn: '2026-07-01',
      exitOn: '2026-07-07',
      status: 'planned',
    },
    {
      id: 'transit',
      travelerId: doc.travelerId,
      jurisdictionId: 'JP',
      entryOn: '2026-08-01',
      exitOn: '2026-08-01',
      kind: 'transit',
    },
    {
      id: 'foreign',
      travelerId: 'another-person',
      jurisdictionId: 'JP',
      entryOn: '2026-09-01',
      exitOn: '2026-09-07',
    },
  ];
  const paths = evaluateRoutes(
    bundle,
    a,
    bundle.destinations.map((d) => d.id),
    [doc.id],
  );
  const rows = recommendDestinations(bundle, a, [doc.id], paths, '2026-10-05');
  assert.equal(rows[0].category, 'repeat');
  assert.equal(rows[0].visits, 2);
});
test('restricted travel documents and non-tourism mode never receive inapplicable tourism suggestions', () => {
  const a = sample(),
    d = a.documents[0];
  d.typeId = 'hkmo';
  const paths = evaluateRoutes(
    bundle,
    a,
    bundle.destinations.map((d) => d.id),
    [d.id],
  );
  assert.deepEqual(
    recommendDestinations(bundle, a, [d.id], paths, '2026-10-05')
      .map((r) => r.destinationId)
      .sort(),
    ['HK', 'MO'],
  );
  a.preferences.trip.purposeId = 'work';
  const nonTour = evaluateRoutes(
    bundle,
    a,
    bundle.destinations.map((d) => d.id),
    [d.id],
  );
  assert.deepEqual(recommendDestinations(bundle, a, [d.id], nonTour, '2026-10-05'), []);
});
test('discovery catalog schema rejects unknown passports, dangling destinations and unsafe source URLs', () => {
  for (const patch of [
    { destinationId: 'INVALID' },
    { documentTypeIds: ['made-up'] },
    { sourceUrl: 'javascript:alert(1)' },
    { weight: Infinity },
  ]) {
    assert.equal(
      parsePolicyBundle({ ...bundle, discovery: [{ ...bundle.discovery![0], ...patch }] }),
      null,
    );
  }
});

test('visa-free ribbon includes conditional visa-free routes but excludes unknown, failed, disabled and visa-required paths', () => {
  const archive = sample();
  const paths = evaluateRoutes(
    bundle,
    archive,
    ['TH', 'JP'],
    archive.documents.map((d) => d.id),
  );
  const free = paths.find((path) => path.kind === 'visa_free');
  assert.ok(free);
  assert.equal(hasVisaFreePath([{ ...free, enabled: true, state: 'eligible' }]), true);
  assert.equal(
    hasVisaFreePath([{ ...free, enabled: true, state: 'conditionally_available' }]),
    true,
  );
  assert.equal(hasVisaFreePath([{ ...free, enabled: true, state: 'unknown' }]), false);
  assert.equal(hasVisaFreePath([{ ...free, enabled: true, state: 'not_applicable' }]), false);
  assert.equal(hasVisaFreePath([{ ...free, enabled: true, state: 'required_action' }]), false);
  assert.equal(hasVisaFreePath([{ ...free, enabled: false, state: 'eligible' }]), false);
  assert.equal(hasVisaFreePath(paths.filter((path) => path.destinationId === 'JP')), false);
});
