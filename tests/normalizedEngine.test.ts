import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import seedRaw from '../data/runtime/policy-bundle.json';
import { parsePolicyBundle, isRule } from '../src/engine/schema';
import { evaluateRoutes, combine, calendarMonths } from '../src/engine/evaluate';
import type { Rule, PolicyBundle } from '../src/engine/contracts';
import type { ArchiveV2 } from '../src/model/v2';
import { parseArchiveV2 } from '../src/model/v2';
import { migrateArchiveV1 } from '../src/model/migrate';
import { projectArchiveV1 } from '../src/model/compatibility';
import { pathPriority, hasVisaFreePath } from '../src/entryPresentation';
import { seedData } from '../src/domain';
import { parseEligibilityResponse } from '../src/engine/response';
export const bundle = parsePolicyBundle(seedRaw)!;
export function fixture(): ArchiveV2 {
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
      trip: { entryOn: '2026-11-01', exitOn: '2026-11-07', purposeId: 'tourism' },
      reminders: { enabled: true, days: [30] },
    },
    migration: { sourceVersion: 2, warnings: [] },
  };
}
test('ordinary tourism routes cover the full map with official references and finite exemptions', () => {
  const routes = bundle.routes.filter(
    (r) => r.documentTypeId === 'ordinary' && r.id.endsWith(':base'),
  );
  const sources = new Set(bundle.sources.filter((s) => s.kind === 'official').map((s) => s.id));
  assert.equal(routes.length, bundle.destinations.length);
  assert.deepEqual(
    new Set(routes.map((r) => r.destinationId)),
    new Set(bundle.destinations.map((d) => d.id)),
  );
  for (const r of routes) {
    assert.equal(r.coverage, 'reviewed', r.id);
    assert.notEqual(r.mapStatus, 'unknown', r.id);
    assert.ok(r.purposeIds.includes('tourism'), r.id);
    if (r.kind !== 'domestic')
      assert.ok(
        r.sourceIds.some((id) => sources.has(id)),
        r.id,
      );
    if (r.kind === 'visa_free') {
      assert.ok(
        r.expression.op === 'all' &&
          r.expression.rules.some(
            (rule) => rule.op === 'stay.limit' && ((rule.days ?? 0) > 0 || (rule.months ?? 0) > 0),
          ),
        r.id,
      );
    }
  }
});
test('conditional exemptions require the right port, document and effective dates', () => {
  const a = fixture();
  const result = (id: string) =>
    evaluateRoutes(bundle, a, [id], ['p1']).find((p) => p.routeId === 'ordinary:' + id + ':base')!;
  const trip = a.preferences.trip;
  trip.entryOn = trip.exitOn = '2026-12-31';
  assert.equal(result('UY').conditions.find((c) => c.code === 'policy.window')?.state, 'unknown');
  trip.entryOn = '2027-01-01';
  trip.exitOn = '2027-03-31';
  assert.equal(result('UY').state, 'conditionally_available');
  a.facts.push({
    id: 'chip-port',
    travelerId: 'person',
    documentId: 'p1',
    authorizationId: null,
    routeId: 'ordinary:UY:base',
    entryOn: trip.entryOn,
    exitOn: trip.exitOn,
    code: 'journey.uy-entry',
    value: true,
  });
  assert.equal(result('UY').state, 'eligible');
  trip.exitOn = '2027-04-01';
  assert.equal(result('UY').state, 'not_applicable');
  trip.exitOn = '2027-01-05';
  for (const code of ['PH', 'PN'])
    assert.equal(result(code).state, 'conditionally_available', code);
  for (const code of ['KAS', 'CYN', 'IO', 'BI', 'CV', 'SOL', 'SN', 'ME'])
    assert.equal(result(code).state, 'required_action', code);
});
test('ordinary passport quotas enforce both per-entry limits and cumulative stays', () => {
  const a = fixture();
  const result = () =>
    evaluateRoutes(bundle, a, ['AL'], ['p1']).find((p) => p.routeId === 'ordinary:AL:base')!;
  a.stays.push({
    id: 'a',
    travelerId: 'person',
    jurisdictionId: 'AL',
    entryOn: '2026-07-01',
    exitOn: '2026-09-21',
  });
  assert.equal(result().state, 'eligible');
  a.stays[0].exitOn = '2026-09-22';
  assert.equal(result().state, 'not_applicable');
});
test('missing routine documents do not trigger confirmations, negative and conflicting facts still matter', () => {
  const a = fixture();
  a.travelers[0].birthOn = null;
  a.documents[0].issuedOn = null;
  a.preferences.trip.entryOn = '2027-01-01';
  a.preferences.trip.exitOn = '2027-01-07';
  const routes = (id: string) =>
    evaluateRoutes(bundle, a, [id], ['p1'])
      .filter((p) => p.enabled)
      .sort((x, y) => pathPriority(x) - pathPriority(y));
  for (const [id, status] of Object.entries({
    IR: 'free',
    GE: 'free',
    TN: 'free',
    LB: 'arrival',
    TW: 'permit',
    GL: 'required',
    KH: 'arrival',
    TJ: 'evisa',
  })) {
    const rows = routes(id);
    assert.equal(rows[0].mapStatus, status, id);
    assert.equal(rows[0].state, status === 'free' ? 'eligible' : 'required_action', id);
    assert.ok(!rows[0].conditions.some((c) => c.input?.kind === 'confirmation'), id);
    assert.equal(hasVisaFreePath(rows), status === 'free', id);
  }
  a.facts.push({
    id: 'f',
    travelerId: 'person',
    documentId: 'p1',
    authorizationId: null,
    routeId: null,
    entryOn: null,
    exitOn: null,
    code: 'document.no-israel-record',
    value: false,
  });
  const iran = () => routes('IR').find((p) => p.routeId === 'ordinary:IR:base')!;
  assert.equal(iran().state, 'not_applicable');
  a.facts.push({ ...a.facts[0], id: 'f2', value: true });
  assert.equal(iran().state, 'conditionally_available');
  a.travelers[0].birthOn = '1972-01-01';
  assert.equal(routes('TJ')[0].state, 'eligible');
});
function custom(rule: Rule): PolicyBundle {
  return {
    ...bundle,
    routes: [
      {
        id: 'test',
        destinationId: 'SG',
        documentTypeId: 'ordinary',
        nationalityIds: ['CN'],
        purposeIds: ['tourism'],
        kind: 'visa_free',
        mapStatus: 'free',
        authorizationTypeIds: [],
        sourceIds: [],
        coverage: 'reviewed',
        notes: [],
        expression: rule,
      },
    ],
  };
}
const path = (b: PolicyBundle, a: ArchiveV2) => evaluateRoutes(b, a, ['SG'], ['p1'])[0];
test('a document cannot use another issuing authority by claiming a catalog type ID', () => {
  const a = fixture();
  a.documents[0].issuerId = 'US';
  const result = path(custom({ op: 'stay.limit', days: 30 }), a);
  assert.equal(result.state, 'not_applicable');
  assert.equal(result.conditions.find((c) => c.code === 'document.identity')?.state, 'fail');
});
test('three-value logic never turns a missing fact, negation or inapplicable document into a pass', () => {
  assert.equal(combine(['pass', 'unknown'], 'all'), 'unknown');
  assert.equal(combine(['pass', 'not_applicable'], 'all'), 'not_applicable');
  assert.equal(combine(['unknown', 'fail'], 'any'), 'unknown');
  assert.equal(
    path(
      custom({ op: 'not', rule: { op: 'fact.confirmed', code: 'missing', message: 'required' } }),
      fixture(),
    ).state,
    'conditionally_available',
  );
  assert.equal(
    path(
      custom({
        op: 'all',
        rules: [
          { op: 'document.applicable', destinations: [] },
          { op: 'fact.confirmed', code: 'missing', message: 'required' },
        ],
      }),
      fixture(),
    ).state,
    'not_applicable',
  );
});
test('rule schemas reject executable strings, unregistered operators and dangling references', () => {
  assert.equal(isRule({ op: 'eval', code: 'true' }), false);
  assert.equal(
    parsePolicyBundle({ ...bundle, routes: [{ ...bundle.routes[0], sourceIds: ['missing'] }] }),
    null,
  );
  assert.equal(parsePolicyBundle(bundle), bundle);
});
test('facts are scoped to the exact document, route and trip; conflicting equally specific evidence remains unknown', () => {
  const a = fixture(),
    b = custom({ op: 'fact.confirmed', code: 'ticket', message: 'ticket required' });
  a.documents.push({ ...a.documents[0], id: 'p2' });
  a.facts.push({
    id: 'f',
    travelerId: 'person',
    documentId: 'p2',
    authorizationId: null,
    routeId: 'test',
    entryOn: '2026-11-01',
    exitOn: '2026-11-07',
    code: 'ticket',
    value: true,
  });
  assert.equal(path(b, a).state, 'conditionally_available');
  a.facts[0].documentId = 'p1';
  assert.equal(path(b, a).state, 'eligible');
  a.facts.push({ ...a.facts[0], id: 'f2', value: false });
  assert.equal(path(b, a).state, 'conditionally_available');
  a.preferences.trip.entryOn = '2026-11-02';
  assert.equal(path(b, a).state, 'conditionally_available');
});
test('empty history defaults to no previous stays, merges overlapping stays across passports and enforces rolling 90/180 limits', () => {
  const a = fixture(),
    b = custom({
      op: 'stay.quota',
      setId: 'SCHENGEN',
      maxDays: 90,
      window: { kind: 'rolling', days: 180 },
    });
  assert.equal(path(b, a).state, 'eligible');
  a.historyCoverage = [
    { travelerId: 'person', territorySetId: 'SCHENGEN', from: '2026-05-06', until: '2026-11-07' },
  ];
  a.stays = [
    {
      id: 'a',
      travelerId: 'person',
      jurisdictionId: 'FR',
      entryOn: '2026-07-01',
      exitOn: '2026-09-21',
    },
    {
      id: 'b',
      travelerId: 'person',
      jurisdictionId: 'DE',
      entryOn: '2026-08-01',
      exitOn: '2026-08-31',
    },
  ];
  assert.equal(path(b, a).state, 'eligible'); // 83 historic + 7 planned = 90, duplicates are not counted twice.
  a.stays[0].exitOn = '2026-09-22';
  assert.equal(path(b, a).state, 'not_applicable');
  a.stays[0].status = 'planned';
  assert.equal(path(b, a).state, 'eligible'); // Unexecuted plans are not historical stays.
});
test('calendar-month and anchored quotas do not invent a fresh cycle or require unknown future history', () => {
  assert.equal(calendarMonths('2024-01-31', 1), '2024-02-29');
  const a = fixture(),
    b = custom({
      op: 'stay.quota',
      setId: 'BR',
      maxDays: 30,
      window: { kind: 'anchored', months: 12 },
    });
  assert.equal(path(b, a).state, 'eligible');
  a.facts = [
    {
      id: 'anchor',
      code: 'quota.anchor:BR',
      travelerId: 'person',
      documentId: null,
      authorizationId: null,
      routeId: null,
      entryOn: null,
      exitOn: null,
      value: '2026-07-01',
    },
  ];
  a.historyCoverage = [
    { travelerId: 'person', territorySetId: 'BR', from: '2026-07-01', until: '2026-11-07' },
  ];
  assert.equal(path(b, a).state, 'eligible');
  a.preferences.trip = { entryOn: '2027-07-01', exitOn: '2027-07-07', purposeId: 'tourism' };
  assert.equal(path(b, a).state, 'conditionally_available');
});
test('authorization dates, purpose, consumption and binding have separate actionable outcomes', () => {
  const a = fixture(),
    type =
      bundle.authorizationTypes.find((t) => t.id === 'US:B1-B2') ??
      bundle.authorizationTypes.find(
        (t) => t.destination === 'US' && t.definition.code === 'B1/B2',
      )!;
  assert.ok(type);
  a.authorizations = [
    {
      id: 'v',
      travelerId: 'person',
      boundDocumentId: 'p1',
      typeId: type.id,
      issuerId: 'US',
      destinationId: 'US',
      label: 'US',
      issuedOn: '2024-01-01',
      validFrom: '2024-01-01',
      validUntil: '2030-01-01',
      entryAllowance: 'single',
      usageState: 'exhausted',
      perEntryStayDays: 30,
      purposeIds: ['tourism'],
      scopeIds: null,
      initialEntryDeadlineOn: null,
      firstEnteredOn: null,
      state: 'active',
      rowVersion: 1,
      notes: '',
      legacy: null,
    },
  ];
  const b = custom({
    op: 'all',
    rules: [
      { op: 'authorization.valid', basis: 'full-trip', requirePurpose: true },
      { op: 'authorization.entries', multiple: false },
    ],
  });
  b.routes[0].authorizationTypeIds = [type.id];
  b.routes[0].kind = 'held_authorization';
  let p = path(b, a);
  assert.equal(p.state, 'not_applicable');
  assert.ok(p.conditions.some((c) => c.code === 'authorization.entries' && c.state === 'fail'));
  assert.ok(p.conditions.some((c) => c.code === 'authorization.dates' && c.state === 'pass'));
  a.authorizations[0].usageState = 'available';
  a.authorizations[0].purposeIds = ['work'];
  p = path(b, a);
  assert.equal(p.state, 'not_applicable');
  assert.ok(
    p.conditions.some((c) => c.code === 'authorization.purpose' && c.state === 'not_applicable'),
  );
  a.documents.push({ ...a.documents[0], id: 'p2' });
  a.authorizations[0].boundDocumentId = 'p2';
  p = path(b, a);
  assert.equal(p.state, 'required_action');
  assert.equal(p.authorizationId, null);
});
test('Greenland accepts qualifying physical residence cards, not a generic Schengen C visa', () => {
  const a = fixture();
  a.authorizations = [
    {
      id: 'card',
      travelerId: 'person',
      boundDocumentId: 'p1',
      typeId: 'SCH:RESIDENCE-CARD',
      issuerId: 'DE',
      destinationId: 'SCH',
      label: 'card',
      issuedOn: '2024-01-01',
      validFrom: '2024-01-01',
      validUntil: '2030-01-01',
      entryAllowance: 'multiple',
      usageState: 'available',
      perEntryStayDays: null,
      purposeIds: ['tourism'],
      scopeIds: null,
      initialEntryDeadlineOn: null,
      firstEnteredOn: null,
      state: 'active',
      rowVersion: 1,
      notes: '',
      legacy: null,
    },
  ];
  a.historyCoverage = [
    { travelerId: 'person', territorySetId: 'DK-GL-FO', from: '2026-05-06', until: '2026-11-07' },
  ];
  const route = bundle.routes.find(
    (r) =>
      r.destinationId === 'GL' &&
      r.documentTypeId === 'ordinary' &&
      r.kind === 'third_country' &&
      r.authorizationTypeIds.includes('SCH:RESIDENCE-CARD'),
  )!;
  assert.ok(route);
  for (const code of ['authorization.qualifier:SCH:RESIDENCE-CARD', 'journey.schengen-return'])
    a.facts.push({
      id: code,
      code,
      travelerId: 'person',
      documentId: 'p1',
      authorizationId: 'card',
      routeId: route.id,
      entryOn: '2026-11-01',
      exitOn: '2026-11-07',
      value: true,
    });
  assert.equal(
    evaluateRoutes(bundle, a, ['GL'], ['p1']).find((p) => p.authorizationId === 'card')?.state,
    'eligible',
  );
  a.authorizations[0].typeId = 'SCH:C';
  assert.equal(
    evaluateRoutes(bundle, a, ['GL'], ['p1']).some(
      (p) => p.authorizationId === 'card' && p.state === 'eligible',
    ),
    false,
  );
});
test('migration preserves old IDs, consumed single entries, unknown types, dates and normalized future records', () => {
  const old = seedData('2026-10-04');
  old.visas[0].entries = 'used';
  old.passports[0].issuedOn = '2024-01-01';
  old.visas.push({
    ...old.visas[0],
    id: 'unknown',
    typeId: undefined,
    name: 'unrecognized custom',
  });
  const a = migrateArchiveV1(old);
  assert.deepEqual(
    a.documents.map((d) => d.id),
    old.passports.map((d) => d.id),
  );
  assert.equal(a.authorizations[0].entryAllowance, 'single');
  assert.equal(a.authorizations[0].usageState, 'exhausted');
  assert.equal(a.documents[0].issuedOn, '2024-01-01');
  assert.ok(a.authorizations.some((v) => v.id === 'unknown'));
  a.documents.push({
    ...a.documents[0],
    id: 'future-doc',
    typeId: 'passport.future',
    issuerId: 'XY',
  });
  a.authorizations.push({
    ...a.authorizations[0],
    id: 'future-auth',
    boundDocumentId: 'future-doc',
    typeId: 'XY:new',
    state: 'active',
  });
  const v1 = projectArchiveV1(a)!;
  const back = migrateArchiveV1(v1);
  assert.ok(back.documents.some((d) => d.id === 'future-doc' && d.state === 'active'));
  assert.ok(
    back.authorizations.some((d) => d.id === 'future-auth' && d.boundDocumentId === 'future-doc'),
  );
  assert.ok(back.authorizations.some((v) => v.id === 'unknown'));
});
test('the archive rejects cross-person binding and facts tied to another document of the same person', () => {
  const a = fixture();
  a.documents.push({ ...a.documents[0], id: 'p2' });
  const base = migrateArchiveV1(seedData('2026-10-04')).authorizations[0];
  a.authorizations = [{ ...base, id: 'a', travelerId: 'person', boundDocumentId: 'p1' }];
  a.facts = [
    {
      id: 'f',
      code: 'confirmed',
      travelerId: 'person',
      documentId: 'p2',
      authorizationId: 'a',
      routeId: null,
      entryOn: null,
      exitOn: null,
      value: true,
    },
  ];
  assert.equal(parseArchiveV2(a), null);
  a.facts = [];
  a.authorizations[0].travelerId = 'someone-else';
  assert.equal(parseArchiveV2(a), null);
});
test('batch response parser rejects malformed targets and bounded history evaluation handles long intervals efficiently', () => {
  assert.equal(
    parseEligibilityResponse({
      publicationId: 'x',
      engineVersion: '2.0',
      evaluatedAt: 'now',
      results: [{ destinationId: 'SG', suggestedPathId: null, paths: [{}] }],
    }),
    null,
  );
  const a = fixture();
  a.historyCoverage = [
    { travelerId: 'person', territorySetId: 'SCHENGEN', from: '0001-01-01', until: '9999-12-31' },
  ];
  a.stays = Array.from({ length: 2000 }, (_, i) => ({
    id: String(i),
    travelerId: 'person',
    jurisdictionId: 'FR',
    entryOn: '0001-01-01',
    exitOn: '9999-12-31',
  }));
  const before = performance.now();
  assert.equal(
    path(
      custom({
        op: 'stay.quota',
        setId: 'SCHENGEN',
        maxDays: 90,
        window: { kind: 'rolling', days: 180 },
      }),
      a,
    ).state,
    'not_applicable',
  );
  assert.ok(performance.now() - before < 1000);
});

test('visa-free and non-advance routes never attach visa credentialRequirement (SG regression)', () => {
  for (const route of bundle.routes) {
    if (route.kind !== 'advance_application') {
      assert.equal(
        route.credentialRequirement,
        undefined,
        `Unexpected credentialRequirement on ${route.kind} route ${route.id}`,
      );
    }
  }
  const a = fixture();
  a.preferences.trip = { entryOn: '2027-01-10', exitOn: '2027-01-15', purposeId: 'tourism' };
  const freePath = evaluateRoutes(bundle, a, ['SG'], a.preferences.selectedDocumentIds).find(
    (p) => p.destinationId === 'SG' && p.kind === 'visa_free',
  );
  assert.ok(freePath);
  assert.equal(freePath.state, 'eligible');
  assert.equal(freePath.credentialRequirement, undefined);
});
