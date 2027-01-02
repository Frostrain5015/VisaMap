/** 策略包编译 Schema 与默认规则构造辅助函数 */
import { dateOnly, object } from '../model/v2';
import type { PolicyBundle, Rule } from './contracts';
const strings = (v: unknown, max = 1000): v is string[] =>
  Array.isArray(v) &&
  v.length <= max &&
  v.every((s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 300);
const integer = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const optionalInteger = (v: unknown, min: number, max: number) =>
  v === undefined || integer(v, min, max);
const optionalBoolean = (v: unknown) => v === undefined || typeof v === 'boolean';
const nullableDate = (v: unknown) => v === null || dateOnly(v);
export function isRule(value: unknown, depth = 0): value is Rule {
  if (!object(value) || depth > 12) return false;
  switch (value.op) {
    case 'all':
    case 'any':
      return (
        Array.isArray(value.rules) &&
        value.rules.length > 0 &&
        value.rules.length <= 100 &&
        value.rules.every((rule: unknown) => isRule(rule, depth + 1))
      );
    case 'not':
      return isRule(value.rule, depth + 1);
    case 'document.applicable':
      return value.destinations === null || strings(value.destinations);
    case 'document.valid':
      return (
        optionalInteger(value.months, 0, 120) &&
        optionalInteger(value.days, 0, 3650) &&
        (value.from === undefined || ['entry', 'exit'].includes(String(value.from))) &&
        optionalBoolean(value.exclusive)
      );
    case 'document.issued':
    case 'age.minimum':
      return integer(value.years, 1, 150);
    case 'document.authorization-buffer':
      return integer(value.months, 1, 120);
    case 'purpose.in':
      return strings(value.values, 20) && value.values.length > 0;
    case 'policy.window':
      return (
        nullableDate(value.from) &&
        nullableDate(value.until) &&
        (value.from === null ||
          value.until === null ||
          String(value.from) <= String(value.until)) &&
        ['entry', 'full-trip'].includes(String(value.basis))
      );
    case 'fact.confirmed':
      return (
        (value.ifRecorded === undefined || typeof value.ifRecorded === 'boolean') &&
        typeof value.code === 'string' &&
        value.code.length > 0 &&
        value.code.length <= 128 &&
        typeof value.message === 'string' &&
        value.message.length > 0 &&
        value.message.length <= 1000
      );
    case 'stay.limit':
      return (
        optionalInteger(value.days, 1, 3650) &&
        optionalInteger(value.months, 1, 120) &&
        optionalInteger(value.singleDays, 1, 3650) &&
        optionalBoolean(value.useGranted)
      );
    case 'stay.quota':
      return (
        typeof value.setId === 'string' &&
        integer(value.maxDays, 1, 3650) &&
        object(value.window) &&
        (value.window.kind === 'rolling'
          ? integer(value.window.days, 1, 3650)
          : value.window.kind === 'calendar-year'
            ? true
            : ['anchored', 'rolling-months'].includes(String(value.window.kind)) &&
              integer(value.window.months, 1, 120))
      );
    case 'authorization.entries':
      return (
        typeof value.multiple === 'boolean' &&
        optionalBoolean(value.ignoreExhaustion) &&
        (value.allowances === undefined ||
          (strings(value.allowances, 2) &&
            value.allowances.every((allowance) => ['single', 'multiple'].includes(allowance))))
      );
    case 'authorization.valid':
      return (
        ['entry', 'full-trip'].includes(String(value.basis)) &&
        typeof value.requirePurpose === 'boolean' &&
        (value.issuerChoices === undefined || strings(value.issuerChoices, 300)) &&
        optionalInteger(value.initialEntryMonths, 1, 120) &&
        optionalInteger(value.issuedValidityMonthsMustExceed, 0, 120) &&
        optionalInteger(value.minRemainingMonths, 0, 120) &&
        optionalBoolean(value.scopeRequired) &&
        (value.qualifierCode === undefined ||
          (typeof value.qualifierCode === 'string' && value.qualifierCode.length <= 128)) &&
        (value.qualifierMessage === undefined ||
          (typeof value.qualifierMessage === 'string' && value.qualifierMessage.length <= 1000))
      );
    default:
      return false;
  }
}
export function parsePolicyBundle(value: unknown): PolicyBundle | null {
  if (
    !object(value) ||
    value.schemaVersion !== 1 ||
    value.engineVersion !== '2.0' ||
    !Array.isArray(value.documentTypes) ||
    !Array.isArray(value.authorizationTypes) ||
    !Array.isArray(value.destinations) ||
    !Array.isArray(value.territorySets) ||
    !Array.isArray(value.sources) ||
    !Array.isArray(value.routes) ||
    value.routes.length > 100000
  )
    return null;
  if (
    !value.documentTypes.every(
      (t: unknown) =>
        object(t) &&
        typeof t.id === 'string' &&
        typeof t.issuerId === 'string' &&
        typeof t.name === 'string' &&
        typeof t.family === 'string' &&
        (t.applicableDestinationIds === null || strings(t.applicableDestinationIds)),
    ) ||
    !value.authorizationTypes.every(
      (t: unknown) =>
        object(t) &&
        typeof t.id === 'string' &&
        typeof t.destination === 'string' &&
        typeof t.issuer === 'string' &&
        typeof t.label === 'string' &&
        object(t.definition),
    ) ||
    !value.destinations.every(
      (d: unknown) =>
        object(d) &&
        typeof d.id === 'string' &&
        typeof d.name === 'string' &&
        typeof d.english === 'string' &&
        typeof d.flagCode === 'string' &&
        (d.parentId === null || typeof d.parentId === 'string'),
    ) ||
    !value.territorySets.every(
      (s: unknown) => object(s) && typeof s.id === 'string' && strings(s.members),
    ) ||
    !value.sources.every(
      (s: unknown) =>
        object(s) &&
        typeof s.id === 'string' &&
        typeof s.title === 'string' &&
        typeof s.url === 'string' &&
        /^https?:\/\//.test(s.url) &&
        ['official', 'dataset', 'upstream'].includes(String(s.kind)),
    )
  )
    return null;
  const bundle = value as unknown as PolicyBundle;
  const docs = new Set(bundle.documentTypes.map((t) => t.id)),
    auths = new Set(bundle.authorizationTypes.map((t) => t.id)),
    destinations = new Set(bundle.destinations.map((d) => d.id)),
    sources = new Set(bundle.sources.map((s) => s.id));
  if (
    value.discovery !== undefined &&
    (!Array.isArray(value.discovery) ||
      value.discovery.length > 10000 ||
      !value.discovery.every(
        (d: unknown) =>
          object(d) &&
          typeof d.id === 'string' &&
          typeof d.destinationId === 'string' &&
          destinations.has(d.destinationId) &&
          strings(d.documentTypeIds) &&
          d.documentTypeIds.every((id) => docs.has(id)) &&
          ['popular', 'scenic'].includes(String(d.category)) &&
          integer(d.weight, 0, 1000) &&
          typeof d.description === 'string' &&
          d.description.length <= 500 &&
          typeof d.sourceTitle === 'string' &&
          typeof d.sourceUrl === 'string' &&
          /^https:\/\//.test(d.sourceUrl) &&
          dateOnly(d.reviewedOn),
      ) ||
      new Set(value.discovery.map((d: unknown) => (object(d) ? d.id : null))).size !==
        value.discovery.length)
  )
    return null;
  if (
    docs.size !== bundle.documentTypes.length ||
    auths.size !== bundle.authorizationTypes.length ||
    destinations.size !== bundle.destinations.length ||
    sources.size !== bundle.sources.length ||
    new Set(bundle.territorySets.map((s) => s.id)).size !== bundle.territorySets.length ||
    new Set(bundle.routes.map((r) => (object(r) ? r.id : ''))).size !== bundle.routes.length ||
    bundle.territorySets.some((s) => !s.members.every((id) => destinations.has(id)))
  )
    return null;
  if (
    !bundle.routes.every(
      (r: unknown) =>
        object(r) &&
        typeof r.id === 'string' &&
        r.id.length <= 200 &&
        (r.credentialRequirement === undefined ||
          (object(r.credentialRequirement) &&
            typeof r.credentialRequirement.name === 'string' &&
            typeof r.credentialRequirement.description === 'string' &&
            (r.credentialRequirement.flagCode === undefined ||
              typeof r.credentialRequirement.flagCode === 'string') &&
            (r.credentialRequirement.applicationMethod === undefined ||
              typeof r.credentialRequirement.applicationMethod === 'string'))) &&
        typeof r.destinationId === 'string' &&
        destinations.has(r.destinationId) &&
        typeof r.documentTypeId === 'string' &&
        docs.has(r.documentTypeId) &&
        strings(r.nationalityIds, 300) &&
        strings(r.purposeIds, 20) &&
        r.purposeIds.length > 0 &&
        [
          'visa_free',
          'held_authorization',
          'third_country',
          'arrival',
          'advance_application',
          'domestic',
        ].includes(String(r.kind)) &&
        [
          'free',
          'owned',
          'arrival',
          'required',
          'eta',
          'evisa',
          'permit',
          'unknown',
          'home',
        ].includes(String(r.mapStatus)) &&
        strings(r.authorizationTypeIds) &&
        r.authorizationTypeIds.every((id) => auths.has(id)) &&
        strings(r.sourceIds) &&
        r.sourceIds.every((id) => sources.has(id)) &&
        ['reviewed', 'partial', 'conflict', 'uncovered'].includes(String(r.coverage)) &&
        Array.isArray(r.notes) &&
        r.notes.length <= 100 &&
        r.notes.every(
          (note: unknown) =>
            object(note) &&
            typeof note.text === 'string' &&
            note.text.length <= 2000 &&
            ['document', 'authorization', 'path'].includes(String(note.target)),
        ) &&
        isRule(r.expression),
    )
  )
    return null;
  const sets = new Set(bundle.territorySets.map((s) => s.id));
  const validReferences = (rule: Rule): boolean =>
    rule.op === 'all' || rule.op === 'any'
      ? rule.rules.every(validReferences)
      : rule.op === 'not'
        ? validReferences(rule.rule)
        : rule.op !== 'stay.quota' || sets.has(rule.setId);
  return bundle.routes.every((r) => validReferences(r.expression)) ? bundle : null;
}
