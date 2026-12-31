import { credentialRequirement } from '../src/credentialPresentation';
/** One-time compatibility compiler. The runtime engine imports no legacy country branches. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { allDestinations } from '../src/destinations';
import { destinationForDocument, HKMO_CODES } from '../src/regionalTravel';
import { TRAVEL_DOCUMENT_TYPES } from '../src/documentTypes';
import { VISA_TYPES } from '../src/visaTypes';
import type { VisaType } from '../src/visaTypes';
import { SCHENGEN_COUNTRIES } from '../src/schengen';
import { thirdCountryVisaRules } from '../src/thirdCountryVisas';
import constraintsRaw from '../data/route-constraints.json';
import discoveryRaw from '../data/discovery-seeds.json';
import type { PolicyBundle, RouteDefinition, Rule } from '../src/engine/contracts';
import { parsePolicyBundle } from '../src/engine/schema';
import type { Passport } from '../src/domain';

interface Constraints {
  quota?: Omit<Extract<Rule, { op: 'stay.quota' }>, 'op'>;
  facts?: { code: string; message: string; ifRecorded?: boolean }[];
  authorizationOnly?: boolean;
  prominentNote?: number;
  issuedWithinYears?: number;
  passportDaysAfterExit?: number;
  passportMonthsAfterExit?: number;
  exclusive?: boolean;
  maxStayDays?: number;
  explicitScope?: boolean;
  documentTypeIds?: string[];
}
const constraints = constraintsRaw as unknown as {
  routes: Record<string, Constraints>;
  destinations: Record<string, Constraints>;
  authorizations: Record<string, Constraints>;
  sharedSchengenExemption: Constraints;
};
const bundle: PolicyBundle = {
  schemaVersion: 1,
  engineVersion: '2.0',
  discovery: discoveryRaw,
  documentTypes: TRAVEL_DOCUMENT_TYPES.map((d) => ({
    id: d.type,
    issuerId: d.issuer,
    name: d.name,
    family: d.type === 'hkmo' ? 'travel_permit' : 'passport',
    applicableDestinationIds: d.type === 'hkmo' ? [...HKMO_CODES] : null,
  })),
  authorizationTypes: VISA_TYPES.map((type) => ({
    id: type.id,
    destination: type.destination,
    issuer: type.issuer,
    label: type.label,
    definition: { ...type },
  })),
  destinations: allDestinations.map((d) => ({
    id: d.code,
    name: d.name,
    english: d.english,
    flagCode: d.flagCode ?? d.code,
    parentId: d.parentCode ?? null,
  })),
  territorySets: [
    { id: 'SCHENGEN', members: [...SCHENGEN_COUNTRIES] },
    { id: 'DK-GL-FO', members: [...SCHENGEN_COUNTRIES, 'GL', 'FO'] },
    ...allDestinations.map((d) => ({ id: d.code, members: [d.code] })),
  ],
  sources: [],
  routes: [],
};
function sources(items: { title: string; url: string; kind?: string }[]): string[] {
  return items.map((item) => {
    const id = `source:${createHash('sha256').update(item.url).digest('hex').slice(0, 24)}`;
    if (!bundle.sources.some((source) => source.id === id))
      bundle.sources.push({ id, title: item.title, url: item.url, kind: item.kind ?? 'official' });
    return id;
  });
}
function extra(value: Constraints | undefined): Rule[] {
  if (!value) return [];
  return [
    ...(value.quota ? [{ op: 'stay.quota' as const, ...value.quota }] : []),
    ...(value.facts?.map((item): Rule => ({ op: 'fact.confirmed', ...item })) ?? []),
    ...(value.issuedWithinYears
      ? [{ op: 'document.issued' as const, years: value.issuedWithinYears }]
      : []),
    ...(value.passportDaysAfterExit || value.passportMonthsAfterExit
      ? [
          {
            op: 'document.valid' as const,
            days: value.passportDaysAfterExit,
            months: value.passportMonthsAfterExit,
            from: 'exit' as const,
            exclusive: value.exclusive,
          },
        ]
      : []),
  ];
}
function typeDestinations(type: VisaType): string[] {
  return [
    ...new Set([
      ...(type.shortVisitDestinations ?? []),
      ...(type.destination === 'SCH' && ['C', 'C-LTV'].includes(type.code)
        ? SCHENGEN_COUNTRIES
        : allDestinations
            .filter((d) => d.code === type.destination || d.parentCode === type.destination)
            .map((d) => d.code)),
    ]),
  ];
}
for (const documentType of bundle.documentTypes) {
  const document: Passport = {
    id: 'compile',
    issuer: documentType.issuerId,
    type: documentType.id as Passport['type'],
    name: documentType.name,
    expiresOn: '2099-01-01',
  };
  for (const destination of allDestinations) {
    const d = destinationForDocument(destination, document);
    const policy = d.policy;
    const nationalityIds = ['CN'];
    const common: Rule[] = [
      {
        op: 'document.applicable',
        destinations:
          policy?.travelDocumentApplicable === false ? [] : documentType.applicableDestinationIds,
      },
      { op: 'document.valid', from: 'exit' },
    ];
    const inherited = constraints.routes[`${documentType.id}:${d.code}`];
    const destinationRules = constraints.destinations[d.code];
    const sourceIds = sources(policy?.sources ?? []);
    const coverage =
      policy?.quality === 'official' || policy?.quality === 'special' || policy?.quality === 'home'
        ? 'reviewed'
        : policy?.quality === 'conflict'
          ? 'conflict'
          : policy?.quality === 'uncovered' || !policy
            ? 'uncovered'
            : 'partial';
    const notes = (policy?.tourismCredentialNotes ?? []).map((note) => ({
      text: note.text,
      target: note.target === 'passport' ? ('document' as const) : ('authorization' as const),
    }));
    const base: RouteDefinition = {
      id: `${documentType.id}:${d.code}:base`,
      destinationId: d.code,
      documentTypeId: documentType.id,
      nationalityIds,
      purposeIds: policy?.purposes ?? ['tourism'],
      kind:
        d.base === 'free' ? 'visa_free' : d.base === 'arrival' ? 'arrival' : 'advance_application',
      mapStatus: d.base,
      authorizationTypeIds: [],
      expression: { op: 'all', rules: common },
      sourceIds,
      coverage,
      notes: [
        ...notes,
        ...(policy?.arrivalNotes ?? []).map((text) => ({ text, target: 'document' as const })),
        ...(policy?.tourismReminders ?? policy?.conditions ?? [])
          .filter(
            (text) =>
              !notes.some((n) => n.text === text) && !(policy?.arrivalNotes ?? []).includes(text),
          )
          .map((text) => ({ text, target: 'path' as const })),
      ],
      credentialRequirement: credentialRequirement(d, 'tourism', document),
    };
    if (inherited?.prominentNote !== undefined) {
      const note = base.notes[inherited.prominentNote];
      if (!note) throw new Error('Missing prominent note for ' + base.id);
      note.prominent = true;
    }
    if (d.code === documentType.issuerId)
      bundle.routes.push({
        ...base,
        kind: 'domestic',
        mapStatus: 'home',
        coverage: 'reviewed',
        purposeIds: [
          'tourism',
          'business',
          'study',
          'work',
          'residence',
          'family',
          'transit',
          'other',
        ],
      });
    else {
      const rules: Rule[] = [
        ...common,
        ...extra(inherited),
        ...(destinationRules?.authorizationOnly ? [] : extra(destinationRules)),
      ];
      if (policy?.minPassportMonths || policy?.minPassportDays)
        rules.push({
          op: 'document.valid',
          months: policy.minPassportMonths ?? undefined,
          days: policy.minPassportDays,
          from: policy.passportValidityFrom,
        });
      if (policy)
        rules.push({
          op: 'policy.window',
          from: policy.validFrom,
          until: policy.validUntil,
          basis: 'full-trip',
        });
      // An arrival visa can have a discretionary stay. Never infer an unlimited visa waiver.
      if (
        d.base === 'free' ||
        (d.base === 'arrival' && (d.stay !== null || policy?.arrivalStayMonths))
      ) {
        rules.push({
          op: 'stay.limit',
          ...(policy?.stayMonths || policy?.arrivalStayMonths
            ? { months: policy.stayMonths ?? policy.arrivalStayMonths }
            : d.stay !== null
              ? { days: d.stay }
              : {}),
        });
        if (documentType.id === 'hksar' && SCHENGEN_COUNTRIES.includes(d.code))
          rules.push(...extra(constraints.sharedSchengenExemption));
      }
      bundle.routes.push({ ...base, expression: { op: 'all', rules } });
      for (const window of policy?.entryVisaFreeWindows ?? [])
        bundle.routes.push({
          ...base,
          id: `${base.id}:window:${window.startsOn}`,
          purposeIds: ['tourism'],
          kind: 'visa_free',
          mapStatus: 'free',
          expression: {
            op: 'all',
            rules: [
              ...common,
              { op: 'policy.window', from: window.startsOn, until: window.endsOn, basis: 'entry' },
              { op: 'stay.limit', days: window.stay },
              ...extra(inherited),
            ],
          },
        });
      const age = policy?.ageVisaFree;
      if (age)
        bundle.routes.push({
          ...base,
          id: `${base.id}:age:${age.minAge}`,
          purposeIds: ['tourism'],
          kind: 'visa_free',
          mapStatus: 'free',
          expression: {
            op: 'all',
            rules: [
              ...common,
              { op: 'age.minimum', years: age.minAge },
              { op: 'policy.window', from: age.validFrom, until: null, basis: 'entry' },
              { op: 'stay.limit', days: age.stay },
            ],
          },
        });
    }
    for (const type of VISA_TYPES.filter((t) => typeDestinations(t).includes(d.code))) {
      const overrides = constraints.authorizations[type.id];
      if (
        (type.documentTypes && !type.documentTypes.includes(document.type)) ||
        (overrides?.documentTypeIds && !overrides.documentTypeIds.includes(document.type))
      )
        continue;
      const rules: Rule[] = [
        ...common,
        { op: 'purpose.in', values: [...type.purposes] },
        {
          op: 'authorization.valid',
          basis: type.validityBasis ?? 'full-trip',
          requirePurpose: true,
          issuerChoices: type.issuerChoices ? [...type.issuerChoices] : undefined,
          scopeRequired: overrides?.explicitScope,
          initialEntryMonths: type.initialEntryMonths,
          qualifierCode:
            type.requiresEntryConfirmation || type.kind === 'residence'
              ? `authorization.qualifier:${type.id}`
              : undefined,
          qualifierMessage: type.requiresEntryConfirmation,
        },
        {
          op: 'authorization.entries',
          multiple: false,
          allowances: type.allowedEntries ? [...type.allowedEntries] : undefined,
        },
      ];
      if (!(type.electronicAuthorization && (type.maxStayLimit || type.maxStayMonths)))
        rules.push({ op: 'stay.limit', useGranted: true });
      const stayLimit = overrides?.maxStayDays ?? type.maxStayLimit;
      if (stayLimit || type.singleEntryStayLimit)
        rules.push({ op: 'stay.limit', days: stayLimit, singleDays: type.singleEntryStayLimit });
      if (type.maxStayMonths) rules.push({ op: 'stay.limit', months: type.maxStayMonths });
      if (type.minPassportMonths || type.minPassportDays)
        rules.push({
          op: 'document.valid',
          months: type.minPassportMonths,
          days: type.minPassportDays,
          from: type.passportValidityFrom ?? 'entry',
        });
      if (type.passportValidityAfterExpiry)
        rules.push({
          op: 'document.authorization-buffer',
          months: type.passportValidityAfterExpiry.months,
        });
      rules.push(...extra(overrides), ...extra(destinationRules));
      bundle.routes.push({
        ...base,
        id: `${documentType.id}:${d.code}:authorization:${type.id}`,
        kind: 'held_authorization',
        mapStatus: 'owned',
        authorizationTypeIds: [type.id],
        purposeIds: [...type.purposes],
        coverage: coverage === 'uncovered' ? 'uncovered' : 'reviewed',
        sourceIds: [
          ...new Set([...sourceIds, ...sources([{ title: type.label, url: type.source }])]),
        ],
        expression: { op: 'all', rules },
      });
    }
    for (const third of thirdCountryVisaRules.filter(
      (r) => documentType.id === 'ordinary' && r.destination === d.code,
    )) {
      const typeIds = VISA_TYPES.filter(
        (type) =>
          type.destination === third.issuer &&
          (third.allowedTypeIds
            ? third.allowedTypeIds.includes(type.id)
            : (type.kind === 'visa' || (type.kind === 'residence' && third.acceptResidence)) &&
              !third.excludedCodes.includes(type.code)),
      ).map((type) => type.id);
      const rules: Rule[] = [
        ...common,
        { op: 'policy.window', from: third.validFrom ?? null, until: null, basis: 'entry' },
        {
          op: 'document.valid',
          months: third.minPassportMonths,
          from: third.passportValidityFrom ?? 'entry',
        },
        {
          op: 'authorization.valid',
          basis: third.validityBasis ?? 'entry',
          requirePurpose: false,
          issuedValidityMonthsMustExceed: third.issuedVisaMonthsMustExceed,
          minRemainingMonths: third.minVisaMonths,
        },
        {
          op: 'authorization.entries',
          multiple: third.multiple,
          ignoreExhaustion: third.acceptResidence && !!third.allowedTypeIds,
        },
        { op: 'stay.limit', days: third.maxStay },
        ...extra(destinationRules),
      ];
      // Qualifiers differ by recognized type; each alternative gets its own data route.
      for (const typeId of typeIds) {
        const type = VISA_TYPES.find((t) => t.id === typeId)!;
        bundle.routes.push({
          ...base,
          id: `${documentType.id}:${d.code}:third:${typeId}`,
          purposeIds: [...third.purposes],
          kind: 'third_country',
          mapStatus: 'owned',
          coverage: 'reviewed',
          authorizationTypeIds: [typeId],
          sourceIds: sources([third.source]),
          notes: [{ text: third.note, target: 'authorization' }],
          expression: {
            op: 'all',
            rules: [
              ...rules.map((rule): Rule =>
                rule.op === 'authorization.valid'
                  ? {
                      ...rule,
                      issuerChoices: type.issuerChoices
                        ? type.issuerChoices.filter(
                            (id) =>
                              third.issuer !== 'SCH' ||
                              !!third.allowedTypeIds ||
                              SCHENGEN_COUNTRIES.includes(id),
                          )
                        : undefined,
                      qualifierCode:
                        third.requireEntryConfirmation || type.kind === 'residence'
                          ? `authorization.qualifier:${typeId}`
                          : undefined,
                      qualifierMessage: type.requiresEntryConfirmation,
                    }
                  : rule.op === 'authorization.entries'
                    ? { ...rule, ignoreExhaustion: type.kind === 'residence' }
                    : rule,
              ),
            ],
          },
        });
      }
    }
  }
}
if (!parsePolicyBundle(bundle))
  throw new Error('Compiled policy failed schema/reference validation');
const output = JSON.stringify(bundle, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if ((await readFile('data/runtime/policy-bundle.json', 'utf8')) !== output)
    throw new Error(
      'Policy snapshot is stale. Run npm run data:compile and review the data changes.',
    );
} else {
  await mkdir('data/runtime', { recursive: true });
  await writeFile('data/runtime/policy-bundle.json', output);
}
console.log(
  `Compiled ${bundle.routes.length} routes, ${bundle.authorizationTypes.length} authorization types and ${bundle.sources.length} sources. Runtime has no country-specific handlers.`,
);
