import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeMobility } from '../src/mobility';
import { calculateSnapshot } from '../src/useEntryPolicies';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parsePolicyBundle } from '../src/engine/schema';
import raw from '../data/runtime/policy-bundle.json';
test('mobility uses eligible routes, deduplicates destinations and respects visa overlay', () => {
  const bundle = parsePolicyBundle(raw)!;
  const data = seedData('2026-10-08');
  data.passports[0].issuedOn = '2024-01-01';
  data.visas = [
    {
      ...data.visas[0],
      id: 'japan',
      typeId: 'JP:短期滞在-观光',
      startsOn: '2026-01-01',
      expiresOn: '2027-01-01',
      entries: 'multiple',
      maxStay: 30,
      isDemo: false,
    },
  ];
  data.trip = { purpose: 'tourism', startsOn: '2026-11-01', endsOn: '2026-11-07' };
  const archive = migrateArchiveV1(data);
  const ids = bundle.destinations.map((d) => d.id);
  const docs = [data.passports[0].id];
  const baseline = calculateSnapshot(bundle, { ...archive, authorizations: [] }, ids, docs);
  const current = calculateSnapshot(bundle, archive, ids, docs);
  const summary = summarizeMobility(baseline, current, new Set(['CN']));
  assert.ok(summary.addedIds.includes('JP'));
  assert.ok(!summary.reachableIds.includes('CN'));
  assert.equal(new Set(summary.reachableIds).size, summary.reachableIds.length);
  assert.deepEqual(summarizeMobility(baseline, baseline, new Set()).addedIds, []);
  const invalid = {
    ...current,
    results: current.results.map((result) => ({
      ...result,
      paths: result.paths.map((path) => ({ ...path, state: 'conditionally_available' as const })),
    })),
  };
  assert.equal(summarizeMobility(baseline, invalid, new Set()).reachableIds.length, 0);
});
