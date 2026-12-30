import assert from 'node:assert/strict';
import test from 'node:test';
import seedRaw from '../data/runtime/policy-bundle.json';
import { parsePolicyBundle } from '../src/engine/schema';
import { evaluateRoutes } from '../src/engine/evaluate';
import type { PolicyBundle, Rule } from '../src/engine/contracts';
import type { ArchiveV2 } from '../src/model/v2';
import { parseEligibilityRequest } from '../apps/api/eligibility';
import { entryNeedsAction, summarizePaths } from '../src/entryPresentation';
import { seedData } from '../src/domain';
import { plannerStopDateOverrides, plannerStopDates } from '../src/tripPlanStays';

const seed = parsePolicyBundle(seedRaw)!;

function fixture(): ArchiveV2 {
  return {
    version: 2,
    travelers: [{ id: 'person', label: '本人', nationalityIds: ['CN'], birthOn: '1990-01-01' }],
    documents: [
      {
        id: 'p1',
        travelerId: 'person',
        typeId: 'ordinary',
        issuerId: 'CN',
        label: '中国护照',
        identifier: 'E0000001',
        issuedOn: '2024-01-01',
        validFrom: null,
        validUntil: '2034-01-01',
        state: 'active',
        rowVersion: 1,
      },
    ],
    authorizations: [],
    facts: [],
    stays: [],
    historyCoverage: [],
    preferences: {
      defaultDocumentId: 'p1',
      selectedDocumentIds: ['p1'],
      includeAuthorizations: true,
      trip: { entryOn: '2026-11-01', exitOn: '2026-12-10', purposeId: 'tourism' },
      reminders: { enabled: true, days: [30] },
    },
    migration: { sourceVersion: 2, warnings: [] },
  };
}

function bundleWith(
  rule: Rule,
  kind: 'visa_free' | 'arrival' = 'visa_free',
  mapStatus = 'free',
): PolicyBundle {
  return {
    ...seed,
    routes: [
      {
        id: 'test-route',
        destinationId: 'SG',
        documentTypeId: 'ordinary',
        nationalityIds: ['CN'],
        purposeIds: ['tourism'],
        kind,
        mapStatus,
        authorizationTypeIds: [],
        sourceIds: [],
        coverage: 'reviewed',
        notes: [],
        expression: rule,
      },
    ],
  };
}

test('each planner stop is checked against its own allocated stay dates, not the whole trip', () => {
  const dates = plannerStopDates(
    { startsOn: '2026-11-01', endsOn: '2026-12-10', purpose: 'tourism' },
    2,
  );
  assert.deepEqual(dates, [
    { entryOn: '2026-11-01', exitOn: '2026-11-20' },
    { entryOn: '2026-11-21', exitOn: '2026-12-10' },
  ]);
  const bundle = bundleWith({ op: 'stay.limit', days: 30 });
  const archive = fixture();
  const wholeTrip = evaluateRoutes(bundle, archive, ['SG'], ['p1'])[0];
  assert.equal(wholeTrip.state, 'not_applicable');
  const perStop = evaluateRoutes(bundle, archive, ['SG'], ['p1'], { SG: dates[0] })[0];
  assert.equal(perStop.state, 'eligible');
  assert.equal(
    perStop.conditions.some((condition) => condition.state === 'fail'),
    false,
  );
});

test('regional policy details reuse their parent stop dates for consistent evaluation', () => {
  const trip = { startsOn: '2026-11-01', endsOn: '2026-12-10', purpose: 'tourism' as const };
  const overrides = plannerStopDateOverrides(['KR', 'JP'], trip)!;
  assert.deepEqual(overrides.KR, { entryOn: '2026-11-01', exitOn: '2026-11-20' });
  assert.deepEqual(overrides['KR-49'], overrides.KR);
  const vnOverrides = plannerStopDateOverrides(['VN'], trip)!;
  assert.deepEqual(vnOverrides['VN-PQ'], vnOverrides.VN);
  const rule: Rule = { op: 'stay.limit', days: 30 };
  const bundle: PolicyBundle = {
    ...seed,
    territorySets: [],
    routes: ['KR', 'KR-49'].map((destinationId) => ({
      id: `regional-${destinationId}`,
      destinationId,
      documentTypeId: 'ordinary',
      nationalityIds: ['CN'],
      purposeIds: ['tourism'],
      kind: 'visa_free' as const,
      mapStatus: 'free',
      authorizationTypeIds: [],
      sourceIds: [],
      coverage: 'reviewed' as const,
      notes: [],
      expression: rule,
    })),
  };
  const archive = fixture();
  assert.equal(evaluateRoutes(bundle, archive, ['KR'], ['p1'])[0].state, 'not_applicable');
  const paths = evaluateRoutes(bundle, archive, ['KR', 'KR-49'], ['p1'], overrides);
  const overview = paths.find((path) => path.destinationId === 'KR')!;
  const detail = paths.find((path) => path.destinationId === 'KR-49')!;
  assert.equal(overview.state, 'eligible');
  assert.equal(detail.state, overview.state);
  const fallback = evaluateRoutes(bundle, archive, ['KR-49'], ['p1'], { KR: overrides.KR })[0];
  assert.equal(fallback.state, 'eligible');
});

test('set-wide stay quotas count all stops of the same planned trip', () => {
  const quotaRule: Rule = {
    op: 'stay.quota',
    setId: 'SCHENGEN',
    maxDays: 90,
    window: { kind: 'rolling', days: 180 },
  };
  const bundle: PolicyBundle = {
    ...seed,
    territorySets: [{ id: 'SCHENGEN', members: ['FR', 'DE'] }],
    routes: ['FR', 'DE'].map((destinationId) => ({
      id: `quota-${destinationId}`,
      destinationId,
      documentTypeId: 'ordinary',
      nationalityIds: ['CN'],
      purposeIds: ['tourism'],
      kind: 'visa_free' as const,
      mapStatus: 'free',
      authorizationTypeIds: [],
      sourceIds: [],
      coverage: 'reviewed' as const,
      notes: [],
      expression: quotaRule,
    })),
  };
  const archive = fixture();
  const overrides = {
    FR: { entryOn: '2026-11-01', exitOn: '2026-12-20' },
    DE: { entryOn: '2026-12-21', exitOn: '2027-02-08' },
  };
  assert.equal(
    evaluateRoutes(bundle, archive, ['FR'], ['p1'], { FR: overrides.FR })[0].state,
    'eligible',
  );
  const combined = evaluateRoutes(bundle, archive, ['FR', 'DE'], ['p1'], overrides);
  assert.equal(combined.length, 2);
  const de = combined.find((path) => path.destinationId === 'DE');
  assert.ok(de);
  assert.equal(de.state, 'not_applicable');
  assert.ok(
    de.conditions.some(
      (condition) => condition.code === 'stay.quota' && condition.state === 'fail',
    ),
  );
});

test('visa on arrival is shown as actionable, not as already passed', () => {
  const bundle = bundleWith({ op: 'stay.limit', days: 30 }, 'arrival', 'arrival');
  const archive = fixture();
  archive.preferences.trip = {
    entryOn: '2026-11-01',
    exitOn: '2026-11-07',
    purposeId: 'tourism',
  };
  const paths = evaluateRoutes(bundle, archive, ['SG'], ['p1']);
  assert.equal(paths[0].state, 'required_action');
  assert.equal(paths[0].mapStatus, 'arrival');
  const summary = summarizePaths(paths, seedData('2026-11-01'));
  assert.equal(summary.status, 'arrival');
  assert.equal(summary.label, '可办理落地签');
  assert.equal(entryNeedsAction(summary.status), true);
});

test('eligibility request validates per-destination trip dates', () => {
  const base = {
    mode: 'ephemeral' as const,
    archive: fixture(),
    destinationIds: ['SG'],
    documentIds: ['p1'],
    purposeSelection: 'specific' as const,
  };
  const valid = parseEligibilityRequest({
    ...base,
    destinationTrips: { SG: { entryOn: '2026-11-01', exitOn: '2026-11-20' } },
  });
  assert.ok(valid && 'destinationTrips' in valid);
  assert.deepEqual(valid.destinationTrips, {
    SG: { entryOn: '2026-11-01', exitOn: '2026-11-20' },
  });
  assert.equal(
    parseEligibilityRequest({
      ...base,
      destinationTrips: { JP: { entryOn: '2026-11-01', exitOn: '2026-11-20' } },
    }),
    null,
  );
  assert.equal(
    parseEligibilityRequest({
      ...base,
      destinationTrips: { SG: { entryOn: '2026-11-20', exitOn: '2026-11-01' } },
    }),
    null,
  );
});
