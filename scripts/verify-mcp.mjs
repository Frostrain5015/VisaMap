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
    assert.equal((await exchange({})).status, 400);
    const refresh = { grant_type: 'refresh_token', refresh_token: pair.refresh_token };
    access = (await (await exchange(refresh)).json()).access_token;
    assert.ok(access);
    assert.equal((await exchange(refresh)).status, 400);
  }
  grant = (await get('connections'))[0].id;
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
  assert.deepEqual(init.capabilities.events, {});
  const discovered = await rpc(api, 'events/list');
  assert.deepEqual(discovered.events.map((event) => event.name), [
    'trip.checklist_changed',
    'trip.departure_approaching',
  ]);
  const departure = discovered.events[1];
  assert.deepEqual(departure.inputSchema.required, ['minimumPriority', 'leadDays']);
  const refusal = await fetch(resource, {
    method: 'POST',
    headers: { ...json, Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + access },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 9, method: 'events/subscribe', params: {
        name: 'trip.departure_approaching', arguments: { minimumPriority: 'red', leadDays: [7, 3, 1] },
        delivery: { mode: 'webhook', url: 'https://127.0.0.1/callback', secret: 'whsec_' + Buffer.alloc(32).toString('base64') },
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
  const matches = await call('search_places', { query: '浅草寺' });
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
  const draft = await call('create_trip_draft', newTrip);
  assert.equal((await call('create_trip_draft', newTrip)).draftId, draft.draftId);
  assert.equal((await get('workspace')).revision, 2);
  assert.equal((await get('drafts'))[0].after[0].city, '浅草寺');
  await get('drafts/' + draft.draftId + '/approve', {});
  const snapshot = await get('workspace');
  assert.equal(snapshot.revision, 3);
  assert.equal(snapshot.state.line.length, 3);
  const stopId = snapshot.state.line.at(-1).id;
  const edit = await call('propose_trip_changes', { replaceStopId: stopId, stops: [] });
  await get('drafts/' + edit.draftId + '/reject', {});
  await call('record_visit', {
    stops: [{ cityId: 1850147, start: '2026-01-01', end: '2026-01-03' }],
  });
  await call('complete_task', { stopId, title: '准备雨具' });
  await call('add_favorite', { siteId: site });
  await call('schedule_reminder', { stopId, daysBefore: 3 });
  assert.equal((await get('workspace')).state.line.at(-1).reminderDays, 3);
  await call('cancel_reminder', { stopId });
  assert.equal((await get('workspace')).state.line.at(-1).reminderDays, 0);
  await call('subscribe_changes', { enabled: true }, true);
  assert.equal((await get('drafts'))[0].stale, true);
  await get(path, { mode: 'read' });
  await call('schedule_reminder', { stopId, daysBefore: 7 }, true);
  await get(path, { mode: 'deny' });
  assert.equal(
    (await fetch(api + '/mcp', { headers: { Authorization: 'Bearer ' + access } })).status,
    401,
  );
  assert.deepEqual(await get('drafts'), []);
  console.log('PASS full-access drafts, approval, reminders, downgrade and revocation');
}
