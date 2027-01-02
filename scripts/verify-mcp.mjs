// 通过真实 Spring Security 会话、OAuth 授权码与 HTTP MCP 传输验证权限和跨服务降级。
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
let access, client, grant, site;
const redirect = 'http://127.0.0.1:48651/callback';
const json = { 'Content-Type': 'application/json' };
function web({ request, token }) {
  return async (path, body) => {
    const r = await request(
      '/api/v2/' + path,
      body
        ? {
            method: 'POST',
            headers: { ...json, 'X-CSRF-TOKEN': token },
            body: JSON.stringify(body),
          }
        : {},
    );
    assert.equal(r.status, 200, path + ' ' + r.status);
    return r.json();
  };
}
async function rpc(api, method, params = {}) {
  const r = await fetch(api + '/mcp', {
    method: 'POST',
    headers: {
      ...json,
      Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + access,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method, params }),
  });
  const body = await r.text();
  assert.equal(r.status, 200, method + ' ' + body.slice(0, 100));
  const out = JSON.parse(body);
  assert.ok(!out.error, JSON.stringify(out.error));
  return out.result;
}
function caller(api) {
  return async (name, args = {}, fail = false) => {
    const out = await rpc(api, 'tools/call', { name, arguments: args });
    assert.equal(!!out.isError, fail, name + ' ' + out.content[0].text.slice(0, 150));
    assert.equal(out.structuredContent?.reviewUrl, undefined);
    return out.structuredContent?.result;
  };
}
export async function verifyMcp(context) {
  const { api, request, today } = context;
  const get = web(context),
    call = caller(api);
  const resource = api + '/mcp';
  assert.equal((await request('/mcp')).status, 401);
  const discovery = await (await fetch(api + '/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(discovery.resource, resource);
  assert.equal(discovery.resource_name, 'Tropic 回归线');
  assert.deepEqual(discovery.scopes_supported, ['tropic', 'tropic:read', 'tropic:write']);
  const metadata = await (await fetch(api + '/.well-known/oauth-authorization-server')).json();
  const r = await fetch(metadata.registration_endpoint, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({
      client_name: 'ChatGPT Tropic MCP local test',
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
    }),
  });
  assert.equal(r.status, 201);
  client = (await r.json()).client_id;
  const verifier = randomBytes(32).toString('base64url');
  const params = {
    client_id: client,
    redirect_uri: redirect,
    response_type: 'code',
    state: 'a+b&c',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    resource,
  };
  const authorize = (extra) =>
    request('/oauth/authorize?' + new URLSearchParams({ ...params, ...extra }));
  assert.equal((await authorize({ redirect_uri: redirect + '/wrong' })).status, 400);
  assert.equal((await authorize({ resource: api + '/wrong' })).status, 400);
  assert.equal((await authorize({ scope: 'unrelated' })).status, 400);
  for (const mode of ['deny', 'read']) {
    assert.equal((await authorize({})).status, 302);
    const { nonce } = await get('connections/request');
    const result = await get('connections/decision', { nonce, mode });
    const url = new URL(result.redirect);
    assert.equal(url.searchParams.get('state'), params.state);
    if (mode === 'deny') {
      assert.equal(url.searchParams.get('error'), 'access_denied');
      continue;
    }
    const code = url.searchParams.get('code');
    const exchange = (extra) =>
      fetch(metadata.token_endpoint, {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: client,
          redirect_uri: redirect,
          code_verifier: verifier,
          grant_type: 'authorization_code',
          resource,
          ...extra,
        }),
      });
    assert.equal((await exchange({ code_verifier: 'x'.repeat(43) })).status, 400);
    const pair = await (await exchange({})).json();
    assert.ok(pair.access_token);
    assert.equal(pair.scope, 'tropic');
    assert.equal((await exchange({})).status, 400);
    const refresh = { grant_type: 'refresh_token', refresh_token: pair.refresh_token };
    access = (await (await exchange(refresh)).json()).access_token;
    assert.ok(access);
    assert.equal((await exchange(refresh)).status, 400);
  }
  grant = (await get('connections'))[0].id;
  for (const scope of ['tropic:read', 'tropic:read tropic:write']) {
    assert.equal((await authorize({ scope })).status, 302);
    const pending = await get('connections/request');
    assert.equal(pending.readOnly, scope === 'tropic:read');
    const decision = await get('connections/decision', {
      nonce: pending.nonce,
      mode: pending.readOnly ? 'read' : 'full',
    });
    const code = new URL(decision.redirect).searchParams.get('code');
    const pair = await (
      await fetch(metadata.token_endpoint, {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: client,
          redirect_uri: redirect,
          code_verifier: verifier,
          grant_type: 'authorization_code',
          resource,
        }),
      })
    ).json();
    assert.equal(pair.scope, scope);
    const other = (await get('connections')).find((c) => c.id !== grant);
    if (!pending.readOnly) await get('connections/' + other.id, { mode: 'read' });
    const denied = await fetch(resource, {
      method: 'POST',
      headers: { ...json, Authorization: 'Bearer ' + pair.access_token },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'record_visit', arguments: { stops: [] } },
      }),
    });
    assert.equal(denied.status, 403);
    assert.match(denied.headers.get('www-authenticate'), /insufficient_scope.*tropic:write/);
    assert.equal((await denied.json()).actual, 'read');
    await get('connections/' + other.id, { mode: 'deny' });
  }
  assert.equal(
    (
      await fetch(resource, {
        headers: { Origin: 'https://other.test', Authorization: 'Bearer ' + access },
      })
    ).status,
    403,
  );
  const init = await rpc(api, 'initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'tropic-test', version: '1' },
  });
  assert.equal(init.serverInfo.name, 'tropic');
  assert.equal(init.serverInfo.title, 'Tropic 回归线');
  assert.equal(init.serverInfo.websiteUrl, api + '/');
  assert.equal(init.serverInfo.icons[0].src, api + '/favicon.svg');
  assert.match(init.instructions, /read.*replaceStopId.*detail:true/);
  assert.deepEqual(init.capabilities.events, {});
  const discovered = await rpc(api, 'events/list');
  assert.deepEqual(
    discovered.events.map((event) => event.name),
    ['trip.checklist_changed', 'trip.departure_approaching'],
  );
  const departure = discovered.events[1];
  assert.deepEqual(departure.inputSchema.required, ['minimumPriority', 'leadDays']);
  const refusal = await fetch(resource, {
    method: 'POST',
    headers: {
      ...json,
      Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + access,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 9,
      method: 'events/subscribe',
      params: {
        name: 'trip.departure_approaching',
        arguments: { minimumPriority: 'red', leadDays: [7, 3, 1] },
        delivery: {
          mode: 'webhook',
          url: 'https://127.0.0.1/callback',
          secret: 'whsec_' + Buffer.alloc(32).toString('base64'),
        },
      },
    }),
  });
  assert.equal(refusal.status, 200);
  assert.equal((await refusal.json()).error.code, -32602);
  const { tools } = await rpc(api, 'tools/list');
  assert.equal(tools.length, 31);
  const inputs = {
    create_trip_draft: { stops: [{ cityId: 1850147, start: today, end: today }] },
    propose_trip_changes: { replaceStopId: '1', stops: [] },
    record_visit: { stops: [{ cityId: 1850147, start: '2026-01-01', end: '2026-01-03' }] },
    add_favorite: { siteId: 'site-1850147-浅草寺' },
    complete_task: { stopId: '1', title: '雨具' },
    schedule_reminder: { stopId: '1', daysBefore: 3 },
    cancel_reminder: { stopId: '1' },
    subscribe_changes: { enabled: true },
  };
  for (const tool of tools.filter((v) => !v.annotations.readOnlyHint)) {
    const out = await rpc(api, 'tools/call', { name: tool.name, arguments: inputs[tool.name] });
    assert.equal(out.isError, true);
    assert.equal(out.structuredContent.code, 'insufficient_scope');
    assert.equal(out.structuredContent.required, 'full');
    assert.match(out.content[0].text, /无写入权限/);
  }
  const old = await get('workspace');
  const visits = [{ cityId: 1850147, start: today, end: today }];
  await call('create_trip_draft', { stops: visits }, true);
  assert.equal((await get('drafts')).length, 0);
  assert.equal((await call('get_travel_profile')).mode, 'read');
  for (const name of [
    'list_visas',
    'get_travel_history',
    'get_travel_stats',
    'list_favorites',
    'list_trips',
    'get_trip',
    'list_reminders',
    'get_stay_quota',
    'find_destinations',
  ])
    await call(name);
  const hk = (await call('check_entry', { code: 'HK' })).destinations.items[0];
  assert.equal(hk.recommended.documentId, 'permit');
  assert.equal(hk.state, 'unknown');
  assert.ok(hk.gaps.some((g) => g.code === 'document.not_recorded'));
  assert.equal(hk.alternatives[0].state, 'not_applicable');
  assert.equal(hk.paths, undefined);
  const { paths, ...same } = (await call('check_entry', { code: 'HK', detail: true })).destinations
    .items[0];
  assert.ok(paths.length);
  assert.deepEqual(same, hk);
  assert.equal(
    (await call('get_payment_guide', { cityId: 1796236 })).assessment.severity,
    'domestic',
  );
  const matches = await call('search_places', { query: '浅草寺' });
  assert.ok(matches.some((m) => m.kind === 'site'));
  site = matches.find((m) => m.cityId === 1850147).site.siteId;
  assert.equal((await call('get_destination', { cityId: 1846266 })).code, 'KR-49');
  assert.equal(
    (await call('check_entry', { cityId: 8531735 })).destinations.items[0].code,
    'VN-PQ',
  );
  assert.equal((await call('compare_destinations', { codes: ['SG', 'JP'] })).destinations.total, 2);
  assert.equal((await call('get_payment_guide', { code: 'JP' })).assessment.severity, 'red');
  await call('get_travel_advisory', { code: 'JP' });
  await call('get_exchange_rate', {}, true);
  assert.equal((await call('get_weather', { cityId: 1850147 })).coverage, 'unavailable');
  const report = await call('get_trip_briefing');
  assert.equal(report.stops[0].weather.coverage, 'unavailable');
  await call('get_trip_checklist');
  assert.deepEqual((await call('get_trip_changes', { cursor: report.cursor })).stops, []);
  assert.deepEqual((await call('get_trip_changes', { previous: report.versions })).stops, []);
  assert.ok((await call('simulate_trip', { stops: visits })).impact.length > 0);
  assert.ok(
    (
      await call('simulate_visa', {
        typeId: 'US:B1/B2',
        validFrom: today,
        validUntil: '2034-01-01',
        allowance: 'multiple',
      })
    ).destinations.total > 0,
  );
  assert.deepEqual(await get('workspace'), old);
  assert.equal((await get('mail')).preference.enabled, false);
  console.log(
    'PASS OAuth discovery, PKCE, denial, token rotation, read-only isolation and real MCP tools',
  );
}
export async function verifyWrites(context) {
  const { api, today } = context;
  const get = web(context),
    call = caller(api);
  const path = 'connections/' + grant;
  await get(path, { mode: 'full' });
  const stops = [{ cityId: 1850147, siteId: site, start: today, end: today }];
  const newTrip = { name: '浅草', stops };
  const [applied, simultaneous] = await Promise.all([
    call('create_trip_draft', newTrip),
    call('create_trip_draft', newTrip),
  ]);
  assert.deepEqual(simultaneous, applied);
  assert.equal(applied.status, 'applied');
  assert.equal(applied.revision, 3);
  assert.equal(applied.draftId, undefined);
  assert.deepEqual(await call('create_trip_draft', newTrip), applied);
  assert.deepEqual(await get('drafts'), []);
  const snapshot = await get('workspace');
  assert.equal(snapshot.revision, 3);
  assert.equal(snapshot.state.line.length, 3);
  const stopId = snapshot.state.line.at(-1).id;
  assert.equal(applied.applied.after[0].id, stopId);
  assert.equal(snapshot.state.line.at(-1).city, applied.applied.after[0].city);
  const edit = await call('propose_trip_changes', {
    replaceStopId: stopId,
    stops: [{ cityId: 1850147, start: today, end: today }],
  });
  assert.equal(edit.status, 'applied');
  assert.equal(edit.revision, 4);
  assert.equal((await get('workspace')).state.line.at(-1).id, stopId);
  const history = await call('record_visit', {
    stops: [{ cityId: 1850147, start: '2026-01-01', end: '2026-01-03' }],
  });
  assert.equal(history.status, 'applied');
  assert.equal(history.revision, 5);
  assert.ok((await get('workspace')).state.trips.some((v) => v.id === history.applied.after[0].id));
  const beforeInvalid = await get('workspace');
  await call(
    'create_trip_draft',
    { stops: [{ cityId: 1850147, start: '1900-01-02', end: '1900-01-01' }] },
    true,
  );
  assert.deepEqual(await get('workspace'), beforeInvalid);
  await call('complete_task', { stopId, title: '准备雨具' });
  await call('add_favorite', { siteId: site });
  await call('schedule_reminder', { stopId, daysBefore: 3 });
  assert.equal((await get('workspace')).state.line.at(-1).reminderDays, 3);
  await call('cancel_reminder', { stopId });
  assert.equal((await get('workspace')).state.line.at(-1).reminderDays, 0);
  await call('subscribe_changes', { enabled: true }, true);
  const cursor = (await call('get_trip_briefing')).cursor;
  const removed = await call('propose_trip_changes', { replaceStopId: stopId, stops: [] });
  assert.equal(removed.status, 'applied');
  assert.deepEqual((await call('get_trip_changes', { cursor })).removed, [stopId]);
  const tripId = applied.applied.after[0].tripId;
  const conflict = await rpc(api, 'tools/call', {
    name: 'propose_trip_changes',
    arguments: { tripId, replaceStopId: stopId, stops: [] },
  });
  assert.match(conflict.content[0].text, /不可同时传/);
  await call('propose_trip_changes', { tripId, stops: [] });
  assert.ok(!(await get('workspace')).state.journeys.some((t) => t.id === tripId));
  assert.ok(!(await get('workspace')).state.line.some((v) => v.id === stopId));
  assert.deepEqual(await get('drafts'), []);
  // 同一份真实工作区贯穿查询、直写、简报和签注履历，日期跨越 7 天但每次入境都在限期内。
  const day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const patch = async (update) => {
    const { revision, state } = await get('workspace');
    const response = await context.request('/api/v2/workspace', {
      method: 'PUT',
      headers: { ...json, 'X-CSRF-TOKEN': context.token },
      body: JSON.stringify({ revision, state: { ...state, ...update } }),
    });
    assert.equal(response.status, 200);
  };
  const query = {
    ids: ['id-cn', 'passport-cn', 'permit'],
    include: true,
    expires: { 'id-cn': day(100), 'passport-cn': day(400), permit: day(100) },
    trip: { startsOn: today, endsOn: day(11), purpose: 'tourism' },
  };
  const check = async (code, extra = {}) =>
    (await call('check_entry', { code, start: today, end: day(3), ...extra })).destinations
      .items[0];
  await patch({ query: { ...query, ids: ['id-cn'] }, visas: [], line: [], journeys: [] });
  assert.equal((await check('HK')).state, 'unknown');
  await patch({ query });
  const before = (await call('get_trip_briefing')).cursor;
  const route = await call('create_trip_draft', {
    name: '三地游',
    stops: [
      { cityId: 1796236, start: today, end: day(2) },
      { cityId: 1819729, start: day(3), end: day(6) },
      { cityId: 1821274, start: day(7), end: day(11) },
    ],
  });
  assert.equal(route.impact[0].after.status, 'domestic');
  assert.equal((await call('get_trip_changes', { cursor: before })).stops.length, 3);
  assert.equal((await call('get_travel_profile')).endorsementStatus, 'not_recorded');
  const brief = await call('get_trip_briefing');
  for (const i of [1, 2]) {
    const entry = route.impact[i].after;
    assert.deepEqual(brief.stops[i].entry, entry);
    const byStop = await call('check_entry', { stopId: brief.stops[i].stop.id });
    assert.deepEqual(byStop.destinations.items[0].stay, entry.stay);
    assert.ok(byStop.sources.some((s) => s.url));
    assert.equal(entry.state, 'required_action');
    assert.equal(entry.recommended.documentId, 'permit');
    assert.equal(entry.alternatives[0].state, 'not_applicable');
    assert.deepEqual(entry.stay, { actual: i + 3, max: 7, exceeded: false });
  }
  const visas = ['HK', 'MO'].map((code) => ({
    id: 'test-' + code,
    typeId: code + ':G',
    boundDocumentId: 'permit',
    validFrom: today,
    validUntil: day(30),
    entryAllowance: 'single',
    perEntryStayDays: 7,
  }));
  await patch({ visas });
  assert.equal((await call('get_travel_profile')).endorsements.length, 2);
  const changed = await call('get_trip_changes', { cursor: brief.cursor });
  assert.equal(changed.stops.length, 2);
  for (const { entry } of changed.stops) {
    assert.equal(entry.state, 'eligible');
    assert.equal(entry.kind, 'held_authorization');
    assert.equal(entry.credentialRequirement, undefined);
  }
  await patch({ visas: [{ ...visas[0], perEntryStayDays: 3 }] });
  assert.deepEqual((await check('HK')).stay, { actual: 4, max: 3, exceeded: true });
  await patch({ visas });
  const over = await check('HK', { end: day(7) });
  assert.equal(over.stay.exceeded, true);
  assert.equal(over.state, 'not_applicable');
  await patch({ visas: [{ ...visas[0], validUntil: day(1) }] });
  assert.ok((await check('HK')).gaps.some((g) => g.code === 'authorization.dates'));
  for (const code of ['HK', 'MO']) {
    const fact = {
      id: 'fact',
      code: 'journey.' + code.toLowerCase() + '-transit',
      routeId: 'ordinary:' + code + ':base',
      documentId: 'passport-cn',
      travelerId: 'traveler-primary',
      entryOn: today,
      exitOn: day(3),
      value: true,
    };
    await patch({ facts: [fact], visas: [] });
    assert.equal((await check(code)).state, 'required_action');
    assert.equal((await check(code, { purpose: 'transit' })).state, 'eligible');
    await patch({ facts: [{ ...fact, value: false }] });
    assert.equal((await check(code, { purpose: 'transit' })).state, 'not_applicable');
  }
  console.log(
    'PASS CN/HK/MO tourism, permits, endorsements, transit, per-entry days and cursor changes',
  );
  await get(path, { mode: 'read' });
  await call('schedule_reminder', { stopId, daysBefore: 7 }, true);
  await call('create_trip_draft', newTrip, true);
  await call(
    'record_visit',
    { stops: [{ cityId: 1850147, start: '2026-01-01', end: '2026-01-03' }] },
    true,
  );
  await get(path, { mode: 'deny' });
  const revoked = await fetch(api + '/mcp', { headers: { Authorization: 'Bearer ' + access } });
  assert.equal((await revoked.json()).code, 'invalid_token');
  assert.equal(
    (await fetch(api + '/mcp', { headers: { Authorization: 'Bearer ' + access } })).status,
    401,
  );
  assert.deepEqual(await get('drafts'), []);
  console.log(
    'PASS full-access direct writes, retry protection, validation, reminders, downgrade and revocation',
  );
}
