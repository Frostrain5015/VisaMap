import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parseArchiveV2 } from '../src/model/v2';
import { buildFlightGraph } from '../src/referenceData';
import { seedData } from '../src/domain';
import type { Stay } from '../src/model/v2';
import {
  buildPlannerStays,
  detachedPlannerMarker,
  detachedPlannerStopCode,
  hasPlannerStaysInTrip,
  isPlannerStayInTripScope,
  isStayInPlannerScope,
  mergePlannerStays,
  nextStaySource,
  planFromPlannedStays,
  plannerStaysMatch,
  plannerTravelerId,
  plannerTripChangeSync,
  plannerTripKey,
  shouldDetachPlannerStop,
} from '../src/tripPlanStays';
import { loadTripPlan, removeStopFromTripPlan, saveTripPlan } from '../src/tripPlanStorage';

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

test('independent planned trips stay isolated when loading, saving and clearing', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const jpTrip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const thTrip = { startsOn: '2027-02-01', endsOn: '2027-02-07', purpose: 'tourism' as const };
  const jpPlan = { origin: 'PVG', stops: ['JP'], cities: { JP: 'Tokyo' } };
  const thPlan = { origin: 'PVG', stops: ['TH'], cities: { TH: 'Bangkok' } };
  const jpStays = buildPlannerStays(jpPlan, jpTrip, archive, graph)!;
  const thStays = buildPlannerStays(thPlan, thTrip, archive, graph)!;
  assert.ok(jpStays && thStays);
  let stays = mergePlannerStays(archive.stays, jpStays, { trip: jpTrip, travelerId });
  stays = mergePlannerStays(stays, thStays, { trip: thTrip, travelerId });
  const both = { ...archive, stays };
  assert.deepEqual(planFromPlannedStays(both, graph, 'PVG', jpTrip, travelerId), jpPlan);
  assert.deepEqual(planFromPlannedStays(both, graph, 'PVG', thTrip, travelerId), thPlan);
  assert.deepEqual(
    planFromPlannedStays(both, graph, 'PVG', { ...jpTrip, endsOn: '' }, travelerId),
    { origin: 'PVG', stops: [], cities: {} },
  );
  const jpNext = buildPlannerStays(jpPlan, jpTrip, both, graph)!;
  assert.deepEqual(
    jpNext.map((stay) => stay.id),
    jpStays.map((stay) => stay.id),
  );
  const afterSave = mergePlannerStays(both.stays, jpNext, { trip: jpTrip, travelerId });
  assert.deepEqual(
    afterSave.filter((stay) => stay.jurisdictionId === 'TH').map((stay) => stay.id),
    thStays.map((stay) => stay.id),
  );
  const cleared = mergePlannerStays(afterSave, [], { trip: jpTrip, travelerId });
  assert.deepEqual(
    cleared.map((stay) => stay.id),
    thStays.map((stay) => stay.id),
  );
  assert.deepEqual(
    planFromPlannedStays({ ...archive, stays: cleared }, graph, 'PVG', jpTrip, travelerId),
    { origin: 'PVG', stops: [], cities: {} },
  );
});

test('two independent trips to the same country keep separate planned stays', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const firstTrip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const secondTrip = { startsOn: '2027-05-01', endsOn: '2027-05-07', purpose: 'tourism' as const };
  const plan = { origin: 'PVG', stops: ['JP'], cities: { JP: 'Tokyo' } };
  const first = buildPlannerStays(plan, firstTrip, archive, graph)!;
  const withFirst = { ...archive, stays: first };
  const second = buildPlannerStays(plan, secondTrip, withFirst, graph)!;
  assert.notEqual(second[0].id, first[0].id);
  const merged = mergePlannerStays(withFirst.stays, second, {
    trip: secondTrip,
    travelerId,
  });
  assert.equal(merged.length, 2);
  assert.ok(merged.some((stay) => stay.id === first[0].id && stay.entryOn === first[0].entryOn));
  const cleared = mergePlannerStays(merged, [], { trip: secondTrip, travelerId });
  assert.deepEqual(
    cleared.map((stay) => stay.id),
    [first[0].id],
  );
});

test('another traveler keeps their own planned stay when the default traveler saves a plan', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  archive.travelers.push({
    id: 'traveler-b',
    label: '同行人',
    nationalityIds: ['CN'],
    birthOn: null,
  });
  const travelerA = plannerTravelerId(archive);
  const trip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const travelerBStay = {
    id: 'b-jp-plan',
    travelerId: 'traveler-b',
    jurisdictionId: 'JP',
    entryOn: '2027-01-01',
    exitOn: '2027-01-05',
    status: 'planned' as const,
    kind: 'visit' as const,
    source: 'trip-planner' as const,
    title: 'B 的日本行程',
    cities: [],
  };
  const withB = { ...archive, stays: [travelerBStay] };
  const plan = { origin: 'PVG', stops: ['JP'], cities: { JP: 'Tokyo' } };
  const planned = buildPlannerStays(plan, trip, withB, graph)!;
  assert.notEqual(planned[0].id, travelerBStay.id);
  assert.equal(planned[0].travelerId, travelerA);
  assert.equal(planned[0].title, '');
  const merged = mergePlannerStays(withB.stays, planned, { trip, travelerId: travelerA });
  const b = merged.find((stay) => stay.id === travelerBStay.id);
  assert.ok(b);
  assert.equal(b.title, 'B 的日本行程');
  assert.equal(b.entryOn, '2027-01-01');
  assert.equal(b.exitOn, '2027-01-05');
  assert.deepEqual(planFromPlannedStays(withB, graph, 'PVG', trip, travelerA), {
    origin: 'PVG',
    stops: [],
    cities: {},
  });
  const cleared = mergePlannerStays(merged, [], { trip, travelerId: travelerA });
  assert.deepEqual(
    cleared.map((stay) => stay.id),
    [travelerBStay.id],
  );
});

test('changing trip dates replaces old planner stays without touching independent trips', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const firstTrip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const secondTrip = { startsOn: '2027-05-01', endsOn: '2027-05-07', purpose: 'tourism' as const };
  const plan = {
    origin: 'PVG',
    stops: ['JP', 'TH'],
    cities: { JP: 'Tokyo', TH: 'Bangkok' },
  };
  const secondPlan = { origin: 'PVG', stops: ['JP'], cities: { JP: 'Tokyo' } };
  const first = buildPlannerStays(plan, firstTrip, archive, graph)!;
  let stays = mergePlannerStays(archive.stays, first, { trip: firstTrip, travelerId });
  const second = buildPlannerStays(secondPlan, secondTrip, { ...archive, stays }, graph)!;
  stays = mergePlannerStays(stays, second, { trip: secondTrip, travelerId });

  const shrunkTrip = { startsOn: '2027-01-01', endsOn: '2027-01-03', purpose: 'tourism' as const };
  const shrunk = buildPlannerStays(plan, shrunkTrip, { ...archive, stays }, graph, firstTrip)!;
  const afterShrink = mergePlannerStays(stays, shrunk, {
    trip: shrunkTrip,
    previousTrip: firstTrip,
    travelerId,
  });
  assert.equal(afterShrink.length, 3);
  assert.ok(afterShrink.some((stay) => stay.id === second[0].id && stay.entryOn === '2027-05-01'));
  assert.deepEqual(
    afterShrink
      .filter((stay) => stay.plannerTrip === shrunkTrip.startsOn + ':' + shrunkTrip.endsOn)
      .map((stay) => [stay.jurisdictionId, stay.entryOn, stay.exitOn]),
    [
      ['JP', '2027-01-01', '2027-01-01'],
      ['TH', '2027-01-02', '2027-01-03'],
    ],
  );
  assert.equal(
    afterShrink
      .filter((stay) => stay.id !== second[0].id)
      .some((stay) => stay.entryOn < shrunkTrip.startsOn || stay.exitOn > shrunkTrip.endsOn),
    false,
  );

  const expandedTrip = {
    startsOn: '2026-12-31',
    endsOn: '2027-05-10',
    purpose: 'tourism' as const,
  };
  const expanded = buildPlannerStays(
    plan,
    expandedTrip,
    { ...archive, stays: afterShrink },
    graph,
    shrunkTrip,
  )!;
  const afterExpand = mergePlannerStays(afterShrink, expanded, {
    trip: expandedTrip,
    previousTrip: shrunkTrip,
    travelerId,
  });
  assert.equal(afterExpand.length, 3);
  assert.ok(
    afterExpand.some(
      (stay) =>
        stay.id === second[0].id && stay.entryOn === '2027-05-01' && stay.exitOn === '2027-05-07',
    ),
  );
  const cleared = mergePlannerStays(afterExpand, [], {
    trip: expandedTrip,
    previousTrip: expandedTrip,
    travelerId,
  });
  assert.deepEqual(
    cleared.map((stay) => stay.id),
    [second[0].id],
  );
});

test('planner stay scope checks traveler, trip marker and transit records', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const trip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const base = {
    id: 'stay-jp',
    travelerId,
    jurisdictionId: 'JP',
    entryOn: '2027-01-01',
    exitOn: '2027-01-05',
    status: 'planned' as const,
    kind: 'visit' as const,
    cities: [],
  };
  const legacyPlanner = { ...base, source: 'trip-planner' as const };
  assert.equal(isPlannerStayInTripScope(legacyPlanner, trip, travelerId), true);
  assert.equal(
    isPlannerStayInTripScope(
      { ...legacyPlanner, entryOn: '2027-02-01', exitOn: '2027-02-05' },
      trip,
      travelerId,
    ),
    false,
  );
  assert.equal(isPlannerStayInTripScope(legacyPlanner, trip, 'traveler-b'), false);
  assert.equal(
    isPlannerStayInTripScope({ ...legacyPlanner, kind: 'transit' }, trip, travelerId),
    false,
  );
  const otherTripPlanner = {
    ...legacyPlanner,
    plannerTrip: '2027-05-01:2027-05-07',
  };
  assert.equal(isPlannerStayInTripScope(otherTripPlanner, trip, travelerId), false);
  const expandedTrip = {
    startsOn: '2026-12-31',
    endsOn: '2027-05-10',
    purpose: 'tourism' as const,
  };
  assert.equal(isPlannerStayInTripScope(otherTripPlanner, expandedTrip, travelerId), false);
  assert.equal(isStayInPlannerScope({ ...base, cities: [] }, trip, travelerId), true);
  assert.equal(isStayInPlannerScope(otherTripPlanner, expandedTrip, travelerId), false);
  assert.equal(isStayInPlannerScope({ ...base, kind: 'transit' }, trip, travelerId), false);
  assert.equal(isStayInPlannerScope(base, trip, 'traveler-b'), false);
});

test('manual edits to planner-managed fields detach ownership without being overwritten', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const trip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const plan = { origin: 'PVG', stops: ['JP', 'TH'], cities: { JP: 'Tokyo', TH: 'Bangkok' } };
  const stays = buildPlannerStays(plan, trip, archive, graph)!;
  const jp = stays.find((stay) => stay.jurisdictionId === 'JP')!;
  const th = stays.find((stay) => stay.jurisdictionId === 'TH')!;
  assert.equal(nextStaySource(jp, { ...jp, title: '新标题', notes: '新笔记' }), 'trip-planner');
  const jpFields: Stay = { ...jp };
  delete jpFields.source;
  const edited: Stay = { ...jpFields, entryOn: '2027-01-01', exitOn: '2027-01-01' };
  assert.equal(nextStaySource(jp, edited), undefined);
  assert.equal(nextStaySource(jp, { ...jp, kind: 'transit' }), undefined);
  assert.equal(
    nextStaySource(jp, { ...jp, cities: [{ ...jp.cities![0], id: 'other-city' }] }),
    undefined,
  );
  assert.equal(nextStaySource(jp, { ...jp, travelerId: 'traveler-b' }), undefined);
  assert.equal(nextStaySource(jp, { ...jp, jurisdictionId: 'TH' }), undefined);
  const detached: Stay = { ...edited, plannerTrip: jp.plannerTrip };
  assert.equal(shouldDetachPlannerStop(jp, detached), true);
  assert.equal(shouldDetachPlannerStop(jp, { ...detached, jurisdictionId: 'TH' }), false);
  assert.equal(shouldDetachPlannerStop(jp, { ...detached, travelerId: 'traveler-b' }), false);
  assert.equal(shouldDetachPlannerStop(jp, { ...detached, source: 'trip-planner' }), false);

  const archiveWithDetached = { ...archive, stays: [detached, th] };
  const rebuiltSamePlan = buildPlannerStays(plan, trip, archiveWithDetached, graph, trip)!;
  const rebuiltJp = rebuiltSamePlan.find((stay) => stay.jurisdictionId === 'JP')!;
  assert.notEqual(rebuiltJp.id, jp.id);
  assert.equal(rebuiltJp.entryOn, '2026-12-31');
  const merged = mergePlannerStays(archiveWithDetached.stays, rebuiltSamePlan, {
    trip,
    previousTrip: trip,
    travelerId,
  });
  assert.ok(
    merged.some(
      (stay) =>
        stay.id === jp.id &&
        stay.source === undefined &&
        stay.entryOn === '2027-01-01' &&
        stay.exitOn === '2027-01-01',
    ),
  );
  const reducedPlan = { origin: 'PVG', stops: ['TH'], cities: { TH: 'Bangkok' } };
  const rebuiltReduced = buildPlannerStays(reducedPlan, trip, archiveWithDetached, graph, trip)!;
  const mergedReduced = mergePlannerStays(archiveWithDetached.stays, rebuiltReduced, {
    trip,
    previousTrip: trip,
    travelerId,
  });
  assert.deepEqual(mergedReduced.map((stay) => stay.id).sort(), [jp.id, th.id].sort());
  assert.equal(mergedReduced.find((stay) => stay.id === jp.id)?.entryOn, '2027-01-01');
});

test('changing global trip dates migrates current planner stays and keeps independent trips', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const tripA = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const tripB = { startsOn: '2027-03-01', endsOn: '2027-03-07', purpose: 'tourism' as const };
  const independentTrip = {
    startsOn: '2027-05-01',
    endsOn: '2027-05-07',
    purpose: 'tourism' as const,
  };
  const plan = { origin: 'PVG', stops: ['JP', 'TH'], cities: { JP: 'Tokyo', TH: 'Bangkok' } };
  const independentPlan = { origin: 'PVG', stops: ['FR'], cities: { FR: 'Paris' } };
  const staysA = buildPlannerStays(plan, tripA, archive, graph)!;
  let stays = mergePlannerStays(archive.stays, staysA, { trip: tripA, travelerId });
  const independent = buildPlannerStays(
    independentPlan,
    independentTrip,
    { ...archive, stays },
    graph,
  )!;
  stays = mergePlannerStays(stays, independent, { trip: independentTrip, travelerId });
  const before = { ...archive, stays };
  assert.equal(hasPlannerStaysInTrip(before, tripA, travelerId), true);

  assert.equal(plannerTripChangeSync(before, plan, null, tripA, tripB, travelerId), null);
  const sync = plannerTripChangeSync(before, plan, graph, tripA, tripB, travelerId);
  assert.ok(sync);
  assert.equal(sync.scope.trip, tripB);
  assert.equal(sync.scope.previousTrip, tripA);
  const after = mergePlannerStays(before.stays, sync.stays, sync.scope);
  const migrated = { ...archive, stays: after };
  assert.equal(hasPlannerStaysInTrip(migrated, tripA, travelerId), false);
  assert.equal(hasPlannerStaysInTrip(migrated, tripB, travelerId), true);
  assert.deepEqual(
    after
      .filter((stay) => stay.plannerTrip === plannerTripKey(tripB))
      .map((stay) => [stay.jurisdictionId, stay.entryOn, stay.exitOn]),
    [
      ['JP', '2027-03-01', '2027-03-03'],
      ['TH', '2027-03-04', '2027-03-07'],
    ],
  );
  assert.deepEqual(
    after
      .filter((stay) => stay.id === independent[0].id)
      .map((stay) => [stay.jurisdictionId, stay.entryOn, stay.exitOn]),
    [['FR', '2027-05-01', '2027-05-07']],
  );
  assert.equal(plannerTripChangeSync(before, plan, graph, tripA, tripA, travelerId), null);
  const onlyIndependent = { ...archive, stays: independent };
  assert.equal(plannerTripChangeSync(onlyIndependent, plan, graph, tripA, tripB, travelerId), null);
  const cleared = plannerTripChangeSync(
    before,
    { origin: 'PVG', stops: [], cities: {} },
    graph,
    tripA,
    tripB,
    travelerId,
  );
  assert.ok(cleared);
  const afterClear = mergePlannerStays(before.stays, cleared.stays, cleared.scope);
  assert.equal(hasPlannerStaysInTrip({ ...archive, stays: afterClear }, tripA, travelerId), false);
  assert.ok(afterClear.some((stay) => stay.id === independent[0].id));
});

test('detached planner stays stay out of planner scope and imports', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const trip = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const plan = { origin: 'PVG', stops: ['JP', 'TH'], cities: { JP: 'Tokyo', TH: 'Bangkok' } };
  const stays = buildPlannerStays(plan, trip, archive, graph)!;
  const jp = stays.find((stay) => stay.jurisdictionId === 'JP')!;
  const th = stays.find((stay) => stay.jurisdictionId === 'TH')!;
  const detached: Stay = { ...jp, entryOn: '2027-01-01', exitOn: '2027-01-01' };
  delete detached.source;
  assert.equal(isStayInPlannerScope(detached, trip, travelerId), false);
  assert.equal(isPlannerStayInTripScope(detached, trip, travelerId), false);
  const archiveWithDetached = { ...archive, stays: [detached, th] };
  assert.deepEqual(planFromPlannedStays(archiveWithDetached, graph, 'PVG', trip, travelerId), {
    origin: 'PVG',
    stops: ['TH'],
    cities: { TH: 'Bangkok' },
  });

  const legacyJp = { ...jp };
  delete legacyJp.plannerTrip;
  const detachedLegacy: Stay = { ...legacyJp, entryOn: '2027-01-01', exitOn: '2027-01-01' };
  delete detachedLegacy.source;
  const marker = detachedPlannerMarker(legacyJp, trip);
  assert.equal(marker, plannerTripKey(trip));
  const savedLegacy: Stay = marker ? { ...detachedLegacy, plannerTrip: marker } : detachedLegacy;
  assert.equal(isStayInPlannerScope(savedLegacy, trip, travelerId), false);
  const archiveWithLegacy = { ...archive, stays: [savedLegacy, th] };
  assert.deepEqual(planFromPlannedStays(archiveWithLegacy, graph, 'PVG', trip, travelerId), {
    origin: 'PVG',
    stops: ['TH'],
    cities: { TH: 'Bangkok' },
  });
  const rebuilt = buildPlannerStays(plan, trip, archiveWithLegacy, graph, trip)!;
  assert.notEqual(rebuilt.find((stay) => stay.jurisdictionId === 'JP')!.id, legacyJp.id);
  const merged = mergePlannerStays(archiveWithLegacy.stays, rebuilt, {
    trip,
    previousTrip: trip,
    travelerId,
  });
  assert.ok(
    merged.some(
      (stay) =>
        stay.id === legacyJp.id &&
        stay.source === undefined &&
        stay.entryOn === '2027-01-01' &&
        stay.exitOn === '2027-01-01',
    ),
  );
});

test('detaching a stay from another trip leaves the current local plan untouched', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = plannerTravelerId(archive);
  const tripA = { startsOn: '2026-12-31', endsOn: '2027-01-06', purpose: 'tourism' as const };
  const tripB = { startsOn: '2027-05-01', endsOn: '2027-05-07', purpose: 'tourism' as const };
  const planA = { origin: 'PVG', stops: ['JP'], cities: { JP: 'Tokyo' } };
  const [jpA] = buildPlannerStays(planA, tripA, archive, graph)!;
  const edited: Stay = { ...jpA, entryOn: '2027-01-01', exitOn: '2027-01-01' };
  delete edited.source;
  const store = new Map<string, string>();
  const previousStorage = (globalThis as { localStorage?: unknown }).localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  });
  try {
    saveTripPlan({ origin: 'PVG', stops: ['JP'], cities: { JP: 'Tokyo' } });
    const foreignCode = detachedPlannerStopCode(jpA, edited, tripB, travelerId);
    assert.equal(foreignCode, undefined);
    if (foreignCode) removeStopFromTripPlan(foreignCode);
    assert.deepEqual(loadTripPlan().stops, ['JP']);
    assert.equal(detachedPlannerStopCode(jpA, edited, tripA, travelerId), 'JP');
    removeStopFromTripPlan('JP');
    assert.deepEqual(loadTripPlan().stops, []);
  } finally {
    if (previousStorage === undefined)
      delete (globalThis as { localStorage?: unknown }).localStorage;
    else
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: previousStorage,
      });
  }
});

test('removing a planner stop preserves a trip that was converted to an actual stay', () => {
  const archive = migrateArchiveV1(seedData('2026-10-04'));
  const travelerId = archive.travelers[0].id;
  const convertedActual = {
    id: 'actual-jp',
    travelerId,
    jurisdictionId: 'JP',
    entryOn: '2026-12-31',
    exitOn: '2027-01-02',
    status: 'actual' as const,
    kind: 'visit' as const,
    source: 'trip-planner' as const,
    title: '已完成的日本行程',
    cities: [],
  };
  const plannedTh = {
    id: 'plan-th',
    travelerId,
    jurisdictionId: 'TH',
    entryOn: '2027-01-03',
    exitOn: '2027-01-06',
    status: 'planned' as const,
    kind: 'visit' as const,
    source: 'trip-planner' as const,
    title: '',
    cities: [],
  };
  const merged = mergePlannerStays([convertedActual, plannedTh], []);
  assert.deepEqual(
    merged.map((stay) => stay.id),
    ['actual-jp'],
  );
  assert.equal(merged[0].status, 'actual');
  assert.equal(merged[0].title, '已完成的日本行程');
  assert.equal(plannerStaysMatch(merged, []), true);
});
