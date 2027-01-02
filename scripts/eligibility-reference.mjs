// Executed by EngineParityTest. Stream one scenario at a time, never persist personal data.
import { readFileSync } from 'node:fs';
import { calculateSnapshot } from '../tests/reference/snapshot.ts';
import { evaluateRoutes } from '../tests/reference/evaluate.ts';
import { once } from 'node:events';

async function evaluateBatch(repository, archive, destinationIds, documentIds, purposeSelection) {
  const purposes =
    purposeSelection === 'non-tourism'
      ? ['business', 'study', 'work', 'residence', 'family', 'transit', 'other']
      : [archive.preferences.trip.purposeId];
  const selected = archive.documents.filter((d) => documentIds.includes(d.id));
  if (selected.length !== documentIds.length) throw new Error('Document ownership mismatch');
  const { publicationId, bundle } = await repository.scoped(
    destinationIds,
    [...new Set(selected.map((d) => d.typeId))],
    purposes,
  );
  const paths = purposes.flatMap((purposeId) =>
    evaluateRoutes(
      bundle,
      {
        ...archive,
        preferences: { ...archive.preferences, trip: { ...archive.preferences.trip, purposeId } },
      },
      destinationIds,
      documentIds,
    ).map((path) => ({ ...path, id: `${path.id}:${purposeId}`, purposeId })),
  );
  return {
    publicationId,
    engineVersion: '2.0',
    evaluatedAt: new Date().toISOString(),
    results: destinationIds.map((destinationId) => {
      const candidates = paths.filter((p) => p.destinationId === destinationId);
      return {
        destinationId,
        paths: candidates,
        suggestedPathId:
          candidates.find((p) => p.state === 'eligible' && p.enabled)?.id ??
          candidates[0]?.id ??
          null,
      };
    }),
  };
}
const bundle = JSON.parse(readFileSync('data/runtime/policy-bundle.json', 'utf8'));
const documents = bundle.documentTypes.map(({ id, issuerId }) => ({
  id,
  typeId: id,
  issuerId,
  travelerId: 't',
  state: 'active',
  validFrom: null,
  validUntil: '2031-06-01',
  issuedOn: '2023-02-28',
}));
const ids = documents.map((d) => d.id);
const targets = bundle.destinations.map((d) => d.id);
const archive = {
  travelers: [{ id: 't', birthOn: '2008-02-29', nationalityIds: ['CN'] }],
  documents,
  authorizations: [],
  facts: [],
  stays: [],
  preferences: {
    includeAuthorizations: false,
    trip: { purposeId: 'tourism', entryOn: '2028-02-29', exitOn: '2028-03-07' },
  },
};
async function send(value) {
  if (!process.stdout.write(JSON.stringify(value) + '\n')) await once(process.stdout, 'drain');
}
// PostgreSQL en_US.UTF-8 ORDER BY id, verified against all published route IDs.
const ordered = [...bundle.routes].sort((a, b) =>
  a.id.localeCompare(b.id, 'en-US', { ignorePunctuation: true }),
);
await send({ order: ordered.map((r) => r.id) });
async function run(mode = 'MAP', destinations = targets) {
  const repository = {
    scoped: async (places, types, purposes) => ({
      publicationId: 'test',
      bundle: {
        ...bundle,
        routes: ordered.filter(
          (r) =>
            places.includes(r.destinationId) &&
            types.includes(r.documentTypeId) &&
            (r.kind === 'held_authorization' || r.purposeIds.some((p) => purposes.includes(p))),
        ),
      },
    }),
  };
  const result =
    mode === 'MAP'
      ? calculateSnapshot(bundle, archive, destinations, ids)
      : await evaluateBatch(
          repository,
          archive,
          destinations,
          ids,
          mode === 'NON_TOURISM' ? 'non-tourism' : 'specific',
        );
  await send({
    mode,
    archive,
    targets: destinations,
    ids,
    expected: result.results,
    today: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }),
  });
}
await run();
await run('SPECIFIC');
archive.facts = [
  {
    travelerId: 't',
    documentId: 'ordinary',
    routeId: null,
    authorizationId: null,
    entryOn: null,
    exitOn: null,
    code: 'document.no-israel-record',
    value: false,
  },
];
await run('MAP', ['IR', 'LB', 'GE', 'TN', 'TW', 'GL']);
archive.facts = [];
const stay = {
  travelerId: 't',
  documentId: 'ordinary',
  jurisdictionId: 'FR',
  status: 'actual',
  entryOn: '2027-12-01',
  exitOn: '2028-02-25',
};
archive.stays = [
  stay,
  { ...stay, entryOn: '2028-01-01' },
  { ...stay, status: 'planned', entryOn: '2027-09-01' },
];
const auth = {
  travelerId: 't',
  state: 'active',
  purposeIds: ['tourism'],
  issuerId: 'JP',
  scopeIds: null,
  issuedOn: '2025-01-31',
  validFrom: '2025-02-01',
  validUntil: '2029-02-01',
  firstEnteredOn: null,
  initialEntryDeadlineOn: null,
  perEntryStayDays: 10,
  entryAllowance: 'multiple',
  usageState: 'available',
};
archive.authorizations = ids.flatMap((doc) =>
  bundle.authorizationTypes.map((t) => ({
    ...auth,
    boundDocumentId: doc,
    typeId: t.id,
    id: doc + '-' + t.id,
  })),
);
await run();
archive.preferences.includeAuthorizations = true;
await run();
documents[0].issuedOn = null;
documents[1].state = 'archived';
archive.preferences.trip.purposeId = 'other';
archive.preferences.includeAuthorizations = false;
await run('MAP', ['JP', 'US', 'FR', 'HK', 'SG']);
await run('NON_TOURISM', ['JP', 'US', 'FR', 'HK', 'SG']);
archive.authorizations = [];
await run();
await run('NON_TOURISM', ['JP', 'US', 'FR', 'HK', 'SG']);
const rule = (op, options = {}) => ({ op, ...options });
const quota = (window) => rule('stay.quota', { setId: 'SCHENGEN', maxDays: 90, window });
const expression = rule('all', {
  rules: [
    rule('any', {
      rules: [
        rule('not', { rule: rule('fact.confirmed', { code: 'test', message: 'test' }) }),
        rule('age.minimum', { years: 18 }),
      ],
    }),
    rule('document.valid', { from: 'entry', exclusive: true, months: 12, days: 1 }),
    rule('authorization.valid', {
      issuerChoices: ['JP'],
      scopeRequired: true,
      requirePurpose: true,
      minRemainingMonths: 2,
      issuedValidityMonthsMustExceed: 12,
      initialEntryMonths: 2,
      qualifierCode: 'test',
    }),
    rule('authorization.entries', { allowances: ['single'] }),
    rule('document.authorization-buffer', { months: 3 }),
    rule('stay.limit', { useGranted: true }),
    rule('stay.limit', { months: 1 }),
    ...[
      { kind: 'rolling', days: 180 },
      { kind: 'rolling-months', months: 6 },
      { kind: 'calendar-year' },
      { kind: 'anchored', months: 3 },
    ].map(quota),
  ],
});
const custom = {
  ...bundle.routes[0],
  id: 'edge',
  expression,
  authorizationTypeIds: ['test'],
  coverage: 'partial',
};
bundle.routes.push(custom);
await send({ extra: custom });
archive.preferences.trip.purposeId = 'tourism';
archive.authorizations = ['active', 'unverified', 'demo', 'archived'].map((state) => ({
  ...auth,
  id: state,
  state,
  typeId: 'test',
  boundDocumentId: 'ordinary',
  entryAllowance: 'single',
  initialEntryDeadlineOn: '2025-04-01',
  firstEnteredOn: '2025-02-02',
}));
archive.stays.push({
  ...stay,
  authorizationId: 'active',
  usesAuthorizationEntry: true,
  entryOn: '2020-01-01',
  exitOn: '2020-01-03',
});
const fact = {
  code: 'test',
  travelerId: 't',
  documentId: null,
  authorizationId: null,
  routeId: null,
  entryOn: null,
  exitOn: null,
  value: true,
};
archive.facts = [fact, { ...fact, routeId: 'edge', value: false }];
await run('MAP', ['JP']);
archive.facts.push(
  { ...fact, routeId: 'edge' },
  { ...fact, code: 'quota.anchor:SCHENGEN', value: 'invalid' },
);
await run('MAP', ['JP']);
archive.preferences.trip.exitOn = '2039-01-01';
await run('MAP', ['JP']);
