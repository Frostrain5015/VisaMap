import { singleEntryUsed } from '../model/historyUsage';
import { dateOnly } from '../model/v2';
import type { ArchiveV2 } from '../model/v2';
import type {
  CheckState,
  ConditionResult,
  EngineContext,
  EvaluatedPath,
  PolicyBundle,
  Rule,
} from './contracts';

const epoch = (date: string) => Date.parse(`${date}T00:00:00Z`);
const day = (date: string, offset: number) =>
  new Date(epoch(date) + offset * 86400000).toISOString().slice(0, 10);
const days = (start: string, end: string) => (epoch(end) - epoch(start)) / 86400000 + 1;
export function calendarMonths(date: string, months: number): string {
  const result = new Date(epoch(date));
  const originalDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(originalDay, last));
  return result.toISOString().slice(0, 10);
}
export function combine(states: readonly CheckState[], mode: 'all' | 'any'): CheckState {
  const relevant = states.filter((state) => state !== 'not_applicable');
  if (!relevant.length) return 'not_applicable';
  if (mode === 'all')
    return relevant.includes('fail')
      ? 'fail'
      : states.includes('not_applicable')
        ? 'not_applicable'
        : relevant.includes('unknown')
          ? 'unknown'
          : 'pass';
  return relevant.includes('pass') ? 'pass' : relevant.includes('unknown') ? 'unknown' : 'fail';
}
const negate = (state: CheckState): CheckState =>
  state === 'pass' ? 'fail' : state === 'fail' ? 'pass' : state;
function fact(context: EngineContext, code: string): boolean | string | number | undefined {
  const matches = context.archive.facts.filter(
    (item) =>
      item.code === code &&
      item.travelerId === context.traveler.id &&
      (item.documentId === null || item.documentId === context.document.id) &&
      (item.authorizationId === null || item.authorizationId === context.authorization?.id) &&
      (item.routeId === null || item.routeId === context.route.id) &&
      (item.entryOn === null || item.entryOn === context.entryOn) &&
      (item.exitOn === null || item.exitOn === context.exitOn),
  );
  const score = (item: import('../model/v2').TravelFact) =>
    [item.documentId, item.authorizationId, item.routeId, item.entryOn, item.exitOn].filter(
      (x) => x !== null,
    ).length;
  const specificity = Math.max(-1, ...matches.map(score));
  const values = matches.filter((item) => score(item) === specificity).map((item) => item.value);
  if (!values.length || values.some((value) => value !== values[0])) return undefined;
  return values[0];
}
function quotaWindow(
  rule: Extract<Rule, { op: 'stay.quota' }>,
  context: EngineContext,
  on: string,
): { from: string; end: string } | null {
  const w = rule.window;
  if (w.kind === 'rolling') return { from: day(on, 1 - w.days), end: on };
  if (w.kind === 'rolling-months') return { from: day(calendarMonths(on, -w.months), 1), end: on };
  if (w.kind === 'calendar-year') return { from: on.slice(0, 4) + '-01-01', end: on };
  const recordedAnchor = fact(context, 'quota.anchor:' + rule.setId);
  const earliest = context.archive.stays
    .filter(
      (s) =>
        s.status !== 'planned' &&
        s.travelerId === context.traveler.id &&
        context.territorySets.get(rule.setId)?.includes(s.jurisdictionId) &&
        s.entryOn <= context.entryOn,
    )
    .map((s) => s.entryOn)
    .sort()[0];
  const anchor = recordedAnchor ?? earliest ?? context.entryOn;
  if (!dateOnly(anchor)) return null;
  const end = day(calendarMonths(anchor, w.months), -1);
  return on < anchor || on > end ? null : { from: anchor, end: on };
}
function quota(rule: Extract<Rule, { op: 'stay.quota' }>, context: EngineContext): CheckState {
  const members = context.territorySets.get(rule.setId);
  if (!members) return 'unknown';
  // Merge overlapping history once. Count numeric intersections rather than materializing every day.
  const intervals = context.archive.stays
    .filter(
      (s) =>
        s.status !== 'planned' &&
        s.travelerId === context.traveler.id &&
        members.includes(s.jurisdictionId),
    )
    .map((s) => [epoch(s.entryOn), epoch(s.exitOn)] as [number, number]);
  for (const segment of context.tripSegments ?? []) {
    if (members.includes(segment.jurisdictionId))
      intervals.push([epoch(segment.entryOn), epoch(segment.exitOn)]);
  }
  intervals.push([epoch(context.entryOn), epoch(context.exitOn)]);
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const interval of intervals) {
    const previous = merged.at(-1);
    if (previous && interval[0] <= previous[1] + 86400000)
      previous[1] = Math.max(previous[1], interval[1]);
    else merged.push([...interval]);
  }
  if (days(context.entryOn, context.exitOn) > 3651) return 'unknown';
  for (let offset = 0; offset < days(context.entryOn, context.exitOn); offset++) {
    const on = day(context.entryOn, offset),
      window = quotaWindow(rule, context, on);
    if (!window) return 'unknown';
    const from = epoch(window.from),
      until = epoch(on);
    const occupied = merged.reduce(
      (count, [start, end]) =>
        count + Math.max(0, (Math.min(end, until) - Math.max(start, from)) / 86400000 + 1),
      0,
    );
    if (occupied > rule.maxDays) return 'fail';
  }
  return 'pass';
}
export function evaluateRule(
  rule: Rule,
  context: EngineContext,
): { state: CheckState; conditions: ConditionResult[] } {
  if (rule.op === 'all' || rule.op === 'any') {
    const children = rule.rules.map((child) => evaluateRule(child, context));
    const state = combine(
      children.map((child) => child.state),
      rule.op,
    );
    // Failed branches of a satisfied ANY are explanations, not outstanding requirements.
    return {
      state,
      conditions: children.flatMap((child) =>
        rule.op === 'any' && state === 'pass' && child.state !== 'pass'
          ? child.conditions.map((check) => ({ ...check, state: 'not_applicable' as const }))
          : child.conditions,
      ),
    };
  }
  if (rule.op === 'not') {
    const result = evaluateRule(rule.rule, context);
    return {
      state: negate(result.state),
      conditions: result.conditions.map((check) => ({ ...check, state: negate(check.state) })),
    };
  }
  const d = context.document,
    a = context.authorization;
  let state: CheckState = 'unknown',
    message = '';
  const target: ConditionResult['target'] =
    rule.op.startsWith('authorization.') || (rule.op === 'stay.limit' && rule.useGranted)
      ? { kind: 'authorization', id: a?.id ?? context.route.id }
      : rule.op.startsWith('document.')
        ? { kind: 'document', id: d.id }
        : { kind: 'path', id: context.route.id };
  switch (rule.op) {
    case 'document.applicable':
      state =
        rule.destinations === null || rule.destinations.includes(context.route.destinationId)
          ? 'pass'
          : 'not_applicable';
      message = '该旅行证件须适用于当前目的地。';
      break;
    case 'document.valid': {
      const from = rule.from === 'entry' ? context.entryOn : context.exitOn;
      const required = day(calendarMonths(from, rule.months ?? 0), rule.days ?? 0);
      state =
        d.state !== 'active'
          ? 'fail'
          : (d.validFrom !== null && d.validFrom > context.entryOn) ||
              (rule.exclusive ? d.validUntil <= required : d.validUntil < required)
            ? 'fail'
            : 'pass';
      message = `旅行证件须至少有效至${required}${rule.exclusive ? '之后' : ''}。`;
      break;
    }
    case 'document.issued':
      state =
        d.issuedOn === null
          ? 'unknown'
          : d.issuedOn > context.entryOn ||
              d.issuedOn < calendarMonths(context.entryOn, -rule.years * 12)
            ? 'fail'
            : 'pass';
      message = `旅行证件须在过去${rule.years}年内签发。`;
      break;
    case 'document.authorization-buffer':
      state = !a
        ? 'unknown'
        : d.validUntil >= calendarMonths(a.validUntil, rule.months)
          ? 'pass'
          : 'fail';
      message = `旅行证件须在授权到期后至少仍有效${rule.months}个月。`;
      break;
    case 'purpose.in':
      state = rule.values.includes(context.purposeId) ? 'pass' : 'not_applicable';
      message = '此路径的适用入境目的。';
      break;
    case 'policy.window':
      state =
        (rule.from !== null && context.entryOn < rule.from) ||
        (rule.until !== null &&
          (rule.basis === 'entry' ? context.entryOn : context.exitOn) > rule.until)
          ? 'unknown'
          : 'pass';
      message = '旅行须处于该条政策已确认的生效期限内。';
      break;
    case 'age.minimum': {
      const born = context.traveler.birthOn;
      state =
        born === null
          ? 'unknown'
          : context.entryOn >= calendarMonths(born, rule.years * 12)
            ? 'pass'
            : 'not_applicable';
      message = `入境时须年满${rule.years}岁。`;
      break;
    }
    case 'fact.confirmed': {
      const answer = fact(context, rule.code);
      state = answer === true ? 'pass' : answer === false ? 'fail' : 'unknown';
      message = rule.message;
      break;
    }
    case 'stay.limit': {
      const limit = rule.useGranted
        ? a?.perEntryStayDays
        : a?.entryAllowance === 'single' && rule.singleDays
          ? rule.singleDays
          : (rule.days ??
            (rule.months
              ? days(context.entryOn, calendarMonths(context.entryOn, rule.months)) - 1
              : undefined));
      state =
        limit === null || limit === undefined
          ? 'unknown'
          : days(context.entryOn, context.exitOn) <= limit
            ? 'pass'
            : 'fail';
      message =
        limit === null || limit === undefined
          ? '请补充实际获准单次停留天数。'
          : `本次入境最多允许停留${limit}天。`;
      break;
    }
    case 'stay.quota':
      state = quota(rule, context);
      message = `按已录入旅行历史及本次行程计算，累计停留不得超过${rule.maxDays}天。`;
      break;
    case 'authorization.entries': {
      const consumed =
        a?.entryAllowance === 'single' &&
        singleEntryUsed(
          context.archive.stays,
          a.id,
          d.id,
          new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }),
          context.entryOn,
          {
            destinationId: a.destinationId,
            typeId: a.typeId,
            scopeIds: a.scopeIds,
            documentTypeId: d.typeId,
          },
        );
      state = !a
        ? 'unknown'
        : (!rule.ignoreExhaustion && (a.usageState === 'exhausted' || consumed)) ||
            (rule.multiple && a.entryAllowance !== 'multiple') ||
            (rule.allowances && !rule.allowances.includes(a.entryAllowance))
          ? 'fail'
          : !rule.ignoreExhaustion && a.usageState === 'unknown'
            ? 'unknown'
            : 'pass';
      message =
        consumed && !rule.ignoreExhaustion
          ? '旅行历史显示这张单次签证已用于此前入境，不能用于再次入境。'
          : rule.multiple
            ? '需要有效多次入境授权。'
            : '须有可用入境次数。';
      break;
    }
    case 'authorization.valid': {
      const conditions: ConditionResult[] = [];
      const add = (
        code: string,
        result: CheckState,
        text: string,
        input?: ConditionResult['input'],
      ) =>
        conditions.push({
          code,
          state: result,
          message: text,
          target,
          sourceIds: context.route.sourceIds,
          ...(input ? { input } : {}),
        });
      if (!a) add('authorization.present', 'unknown', '请录入所需类型的授权。');
      else {
        add(
          'authorization.lifecycle',
          a.state === 'active' ? 'pass' : a.state === 'unverified' ? 'unknown' : 'fail',
          '授权记录须处于可用状态。',
        );
        const required = rule.basis === 'entry' ? context.entryOn : context.exitOn;
        add(
          'authorization.dates',
          !a.typeId || a.validFrom === null
            ? 'unknown'
            : a.validFrom > context.entryOn || a.validUntil < required
              ? 'fail'
              : 'pass',
          '授权须已生效且有效至' + required + '。',
        );
        add(
          'authorization.binding',
          a.boundDocumentId === d.id && a.travelerId === d.travelerId ? 'pass' : 'fail',
          '授权必须绑定当前这张旅行证件。',
        );
        if (rule.requirePurpose)
          add(
            'authorization.purpose',
            a.purposeIds.includes(context.purposeId) ? 'pass' : 'not_applicable',
            '该授权须适用于本次入境目的。',
          );
        if (rule.issuerChoices)
          add(
            'authorization.issuer',
            a.issuerId === null
              ? 'unknown'
              : rule.issuerChoices.includes(a.issuerId)
                ? 'pass'
                : 'fail',
            '签发地须符合此条入境路径的要求。',
          );
        if (rule.scopeRequired)
          add(
            'authorization.scope',
            a.scopeIds === null
              ? 'unknown'
              : a.scopeIds.includes(context.route.destinationId)
                ? 'pass'
                : 'not_applicable',
            '授权适用地区必须包含当前目的地。',
          );
        if (rule.minRemainingMonths)
          add(
            'authorization.remaining',
            a.validUntil >= calendarMonths(context.entryOn, rule.minRemainingMonths)
              ? 'pass'
              : 'fail',
            '入境时授权剩余有效期须不少于' + rule.minRemainingMonths + '个月。',
          );
        if (rule.issuedValidityMonthsMustExceed !== undefined)
          add(
            'authorization.issued-validity',
            a.issuedOn === null
              ? 'unknown'
              : a.validUntil > calendarMonths(a.issuedOn, rule.issuedValidityMonthsMustExceed)
                ? 'pass'
                : 'fail',
            '授权自签发日起的总有效期须超过' + rule.issuedValidityMonthsMustExceed + '个月。',
            { kind: 'date', field: 'issuedOn' },
          );
        if (rule.initialEntryMonths)
          add(
            'authorization.first-entry',
            a.initialEntryDeadlineOn === null
              ? 'unknown'
              : a.initialEntryDeadlineOn > a.validUntil ||
                  a.initialEntryDeadlineOn < (a.validFrom ?? '')
                ? 'fail'
                : a.firstEnteredOn
                  ? a.firstEnteredOn >= (a.validFrom ?? '') &&
                    a.firstEnteredOn <= a.initialEntryDeadlineOn &&
                    a.firstEnteredOn <= context.entryOn
                    ? 'pass'
                    : 'fail'
                  : context.entryOn <= a.initialEntryDeadlineOn
                    ? 'pass'
                    : 'unknown',
            '首次入境须在规定截止日期前完成。',
          );
        if (rule.qualifierCode) {
          const answer = fact(context, rule.qualifierCode);
          add(
            rule.qualifierCode,
            answer === true ? 'pass' : answer === false ? 'fail' : 'unknown',
            rule.qualifierMessage ?? '需确认该授权满足此路径的特定资格条件。',
            { kind: 'confirmation', code: rule.qualifierCode },
          );
        }
      }
      return {
        state: combine(
          conditions.map((c) => c.state),
          'all',
        ),
        conditions,
      };
    }
  }
  return {
    state,
    conditions: [
      {
        code: rule.op === 'fact.confirmed' ? rule.code : rule.op,
        state,
        message,
        target,
        sourceIds: context.route.sourceIds,
        ...(rule.op === 'fact.confirmed'
          ? { input: { kind: 'confirmation' as const, code: rule.code } }
          : rule.op === 'document.issued'
            ? { input: { kind: 'date' as const, field: 'issuedOn' } }
            : rule.op === 'stay.quota' && quotaWindow(rule, context, context.entryOn)
              ? {
                  input: {
                    kind: 'history' as const,
                    setId: rule.setId,
                    from: quotaWindow(rule, context, context.entryOn)!.from,
                    until: context.exitOn,
                  },
                }
              : rule.op === 'stay.quota' && rule.window.kind === 'anchored'
                ? { input: { kind: 'date' as const, field: 'quota.anchor:' + rule.setId } }
                : {}),
      },
    ],
  };
}

export function evaluateRoutes(
  bundle: PolicyBundle,
  archive: ArchiveV2,
  destinationIds: readonly string[],
  documentIds: readonly string[],
  tripOverrides?: Readonly<Record<string, { entryOn: string; exitOn: string }>>,
): EvaluatedPath[] {
  const sets = new Map(bundle.territorySets.map((set) => [set.id, set.members]));
  const documentTypes = new Map(bundle.documentTypes.map((type) => [type.id, type]));
  const tripSegments = tripOverrides
    ? Object.entries(tripOverrides).map(([jurisdictionId, range]) => ({
        jurisdictionId,
        entryOn: range.entryOn,
        exitOn: range.exitOn,
      }))
    : undefined;
  const routeIndex = new Map<string, typeof bundle.routes>();
  for (const route of bundle.routes) {
    const key = `${route.documentTypeId}:${route.destinationId}`;
    const list = routeIndex.get(key) ?? [];
    list.push(route);
    routeIndex.set(key, list);
  }
  const paths: EvaluatedPath[] = [];
  for (const document of archive.documents.filter((d) => documentIds.includes(d.id))) {
    const traveler = archive.travelers.find((t) => t.id === document.travelerId);
    if (!traveler) continue;
    for (const destinationId of destinationIds) {
      const override =
        tripOverrides?.[destinationId] ??
        (destinationId.includes('-') ? tripOverrides?.[destinationId.split('-')[0]] : undefined);
      const trip = {
        ...archive.preferences.trip,
        ...(override ?? {}),
      };
      const routes = routeIndex.get(`${document.typeId}:${destinationId}`) ?? [];
      const applicable = routes.filter(
        (route) =>
          (route.nationalityIds.length === 0 ||
            route.nationalityIds.some((id) => traveler.nationalityIds.includes(id))) &&
          (route.purposeIds.includes(archive.preferences.trip.purposeId) ||
            (route.kind === 'held_authorization' &&
              archive.authorizations.some(
                (a) =>
                  a.boundDocumentId === document.id &&
                  a.typeId !== null &&
                  route.authorizationTypeIds.includes(a.typeId) &&
                  a.state !== 'demo' &&
                  a.state !== 'archived',
              ))),
      );
      for (const route of applicable) {
        const authorizations = route.authorizationTypeIds.length
          ? archive.authorizations.filter(
              (a) =>
                a.boundDocumentId === document.id &&
                a.travelerId === document.travelerId &&
                a.typeId !== null &&
                route.authorizationTypeIds.includes(a.typeId) &&
                a.state !== 'archived' &&
                a.state !== 'demo',
            )
          : [];
        const candidates = route.authorizationTypeIds.length
          ? authorizations.length
            ? authorizations
            : [null]
          : [null];
        for (const authorization of candidates) {
          const evaluated = evaluateRule(route.expression, {
            archive,
            traveler,
            document,
            authorization,
            route,
            purposeId: trip.purposeId,
            entryOn: trip.entryOn,
            exitOn: trip.exitOn,
            territorySets: sets,
            ...(tripSegments ? { tripSegments } : {}),
          });
          if (documentTypes.get(document.typeId)?.issuerId !== document.issuerId) {
            evaluated.state = 'fail';
            evaluated.conditions.unshift({
              code: 'document.identity',
              state: 'fail',
              message: '旅行证件类型与签发方不匹配，请修正证件记录。',
              target: { kind: 'document', id: document.id },
              sourceIds: [],
            });
          }
          const state =
            evaluated.state === 'not_applicable'
              ? 'not_applicable'
              : route.coverage === 'uncovered' || route.coverage === 'conflict'
                ? 'unknown'
                : route.authorizationTypeIds.length && !authorization
                  ? 'required_action'
                  : evaluated.state === 'pass'
                    ? route.kind === 'arrival' || route.kind === 'advance_application'
                      ? 'required_action'
                      : route.coverage === 'partial'
                        ? 'conditionally_available'
                        : 'eligible'
                    : evaluated.state === 'unknown'
                      ? 'conditionally_available'
                      : 'not_applicable';
          if (route.coverage === 'partial')
            evaluated.conditions.push({
              code: 'policy.coverage',
              state: 'unknown',
              message: '该地区入境细则尚未完成核对。',
              target: { kind: 'path', id: route.id },
              sourceIds: route.sourceIds,
            });
          paths.push({
            id: `${route.id}:${document.id}:${authorization?.id ?? 'document'}`,
            destinationId,
            routeId: route.id,
            documentId: document.id,
            authorizationId: authorization?.id ?? null,
            requiredAuthorizationTypeIds: authorization === null ? route.authorizationTypeIds : [],
            kind: route.kind,
            state,
            mapStatus: route.mapStatus,
            enabled: authorization === null || archive.preferences.includeAuthorizations,
            conditions: evaluated.conditions,
            notes: route.notes,
            ...(route.credentialRequirement
              ? { credentialRequirement: route.credentialRequirement }
              : {}),
            coverage: route.coverage,
            sourceIds: route.sourceIds,
          });
        }
      }
      if (!applicable.length)
        paths.push({
          id: `uncovered:${document.id}:${destinationId}`,
          destinationId,
          routeId: `uncovered:${destinationId}`,
          documentId: document.id,
          authorizationId: null,
          requiredAuthorizationTypeIds: [],
          kind: 'advance_application',
          state: 'unknown',
          mapStatus: 'unknown',
          enabled: true,
          conditions: [],
          notes: [{ text: '暂无该证件与入境目的的规则数据。', target: 'path' }],
          coverage: 'uncovered',
          sourceIds: [],
        });
    }
  }
  return paths;
}
