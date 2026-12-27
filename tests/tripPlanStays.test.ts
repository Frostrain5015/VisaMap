import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parseArchiveV2 } from '../src/model/v2';
import { buildFlightGraph } from '../src/referenceData';
import { seedData } from '../src/domain';
import { buildPlannerStays, planFromPlannedStays, plannerStaysMatch } from '../src/tripPlanStays';

const flights = JSON.parse(fs.readFileSync('public/data/flights.json', 'utf8'));
const graph = buildFlightGraph(flights);

test('planner stays allocate trip dates, reuse ids, and round-trip back to a draft', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const trip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const plan = {
    origin: 'PVG',
    stops: ['JP', 'TH'],
    cities: { JP: 'Tokyo', TH: 'Bangkok' },
  };
  const first = buildPlannerStays(plan, trip, archive, graph);
  assert.ok(first);
  assert.deepEqual(
    first.map((stay) => [stay.jurisdictionId, stay.entryOn, stay.exitOn]),
    [
      ['JP', '2026-12-31', '2027-01-02'],
      ['TH', '2027-01-03', '2027-01-06'],
    ],
  );
  assert.ok(first.every((stay) => stay.status === 'planned' && stay.source === 'trip-planner'));
  assert.deepEqual(
    first[0].cities?.map((city) => city.english),
    ['Tokyo'],
  );
  const withStays = { ...archive, stays: first };
  assert.ok(parseArchiveV2(withStays));

  assert.deepEqual(planFromPlannedStays(withStays, graph, 'PVG'), plan);
  const rebuilt = buildPlannerStays(plan, trip, withStays, graph);
  assert.ok(rebuilt);
  assert.deepEqual(
    rebuilt.map((stay) => stay.id),
    first.map((stay) => stay.id),
  );
  assert.equal(plannerStaysMatch(first, rebuilt), true);
  assert.equal(
    plannerStaysMatch(
      first,
      buildPlannerStays(plan, { ...trip, endsOn: '2027-01-07' }, withStays, graph)!,
    ),
    false,
  );
  assert.equal(buildPlannerStays(plan, { ...trip, endsOn: '2026-12-01' }, withStays, graph), null);
  assert.deepEqual(
    buildPlannerStays({ origin: 'PVG', stops: [], cities: {} }, trip, withStays, graph),
    [],
  );
});

test('saving a planner plan takes over an existing manual planned stay for the same destination', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = archive.travelers[0].id;
  const manualPlanned = {
    id: 'manual-th-plan',
    travelerId,
    jurisdictionId: 'TH',
    entryOn: '2027-01-03',
    exitOn: '2027-01-06',
    status: 'planned' as const,
    kind: 'visit' as const,
    title: '泰国跨年',
    cities: [],
  };
  const withManual = { ...archive, stays: [manualPlanned] };
  const plan = { origin: 'PVG', stops: ['TH'], cities: { TH: 'Bangkok' } };
  const trip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const next = buildPlannerStays(plan, trip, withManual, graph);
  assert.ok(next);
  assert.equal(next[0].id, 'manual-th-plan');
  assert.equal(next[0].title, '泰国跨年');
  assert.equal(next[0].source, 'trip-planner');
});
