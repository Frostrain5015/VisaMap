// End-to-end check with isolated stores. Exercises the live weather API when requested.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const env = {
  ...process.env,
  SPRING_PROFILES_ACTIVE: 'local',
  TROPIC_LOCAL_PASSWORD: randomUUID(),
  TROPIC_SMTP_HOST: '',
  TROPIC_COLLECTOR_SECRET: randomUUID(),
  TROPIC_NOTIFIER_SECRET: randomUUID(),
  SPRING_DATASOURCE_URL: 'jdbc:h2:mem:isolated;MODE=PostgreSQL',
  TROPIC_API_PORT: '18787',
  TROPIC_COLLECTOR_PORT: '18791',
  TROPIC_NOTIFIER_PORT: '18792',
  TROPIC_COLLECTOR_URL: 'http://127.0.0.1:18791',
  TROPIC_NOTIFIER_URL: 'http://127.0.0.1:18792',
  TROPIC_WEATHER_URL: 'https://api.open-meteo.com',
};
const api = 'http://127.0.0.1:18787';
const children = [];
async function start(name, base) {
  const path = 'services/tropic-' + name + '/target/';
  const jar = readdirSync(path).find((f) => f.endsWith('.jar'));
  const child = spawn('java', ['-jar', path + jar], { env, stdio: 'inherit', windowsHide: true });
  children.push(child);
  child.service = name;
  for (let n = 0; n < 150; n++) {
    assert.equal(child.exitCode, null, name + ' failed to start');
    const res = await fetch(base + '/actuator/health').catch(() => null);
    if (res?.ok) return;
    await delay(400);
  }
  throw Error('Timeout starting ' + name);
}
try {
  await Promise.all([
    start('collector', env.TROPIC_COLLECTOR_URL),
    start('notifier', env.TROPIC_NOTIFIER_URL),
    start('api', api),
  ]);
  for (const path of [
    '/api/v2/workspace',
    '/api/v2/atlas',
    '/api/v2/policies',
    '/api/v2/evaluations?revision=0',
    '/api/v2/briefings/1857910/weather',
    '/api/v2/tiles/14/14369/6482',
  ]) {
    assert.equal((await fetch(api + path)).status, 401, path);
  }
  assert.equal(
    (await fetch(env.TROPIC_COLLECTOR_URL + '/internal/v1/weather?lat=0&lon=0')).status,
    401,
  );
  assert.equal((await fetch(env.TROPIC_NOTIFIER_URL + '/internal/v1/reminders/abc')).status, 401);
  // 未配置 SMTP 时真实通知服务明确拒绝投递，绝不向外部地址发信。
  const internalMail = env.TROPIC_NOTIFIER_URL + '/internal/v1/mail';
  const gatewayHeaders = {
    Authorization:
      'Basic ' + Buffer.from('gateway:' + env.TROPIC_NOTIFIER_SECRET).toString('base64'),
  };
  assert.equal((await fetch(internalMail)).status, 401);
  assert.deepEqual(await (await fetch(internalMail, { headers: gatewayHeaders })).json(), {
    ready: false,
  });
  assert.equal(
    (
      await fetch(internalMail, {
        method: 'POST',
        headers: { ...gatewayHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: 'x'.repeat(43),
          address: 'test@example.invalid',
          subject: '未配置',
          content: '未配置',
        }),
      })
    ).status,
    503,
  );
  let cookie = '',
    token = '';
  async function request(path, opts = {}) {
    const res = await fetch(api + path, {
      ...opts,
      headers: { cookie, ...opts.headers },
      redirect: 'manual',
    });
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return res;
  }
  token = (await (await request('/api/auth/session')).json()).csrfToken;
  assert.equal(
    (
      await request('/api/auth/local', {
        method: 'POST',
        body: new URLSearchParams({
          username: 'traveler',
          password: env.TROPIC_LOCAL_PASSWORD,
          _csrf: token,
        }),
      })
    ).status,
    204,
  );
  token = (await (await request('/api/auth/session')).json()).csrfToken;
  const put = (state, revision = 0, csrf = token) =>
    request('/api/v2/workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
      body: JSON.stringify({ revision, state }),
    });
  const today = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const state = {
    query: {
      ids: ['passport-cn'],
      expires: { 'passport-cn': '2035-05-16' },
      include: false,
      trip: { startsOn: today, endsOn: today, purpose: 'tourism' },
    },
    facts: [],
    tools: [],
    line: [
      {
        id: '1',
        code: 'JP',
        start: today,
        end: today,
        city: '京都',
        cityId: 1857910,
        lng: 135,
        lat: 35,
      },
    ],
    trips: [],
    favs: [],
    reminders: true,
  };
  assert.equal((await put(state, 0, 'bad')).status, 403);
  assert.equal((await put({ ...state, query: null })).status, 400);
  assert.equal((await put(state)).status, 200);
  assert.equal((await put(state)).status, 409);
  assert.equal((await (await request('/api/v2/workspace')).json()).state.line[0].city, '京都');
  const policy = await (await request('/api/v2/policies')).json();
  assert.ok(policy.sources.length && policy.authorizationTypes.length && !policy.routes);
  assert.equal((await request('/api/v2/evaluations?revision=0')).status, 409);
  const evaluation = await (await request('/api/v2/evaluations?revision=1')).json();
  assert.equal(evaluation.revision, 1);
  assert.ok(evaluation.results.length > 200);
  assert.deepEqual(
    evaluation.itinerary['1'],
    evaluation.results.find((d) => d.destinationId === 'JP'),
  );
  assert.ok(evaluation.baselineIds.length > 0);
  if (process.argv.includes('--live') || process.argv.includes('--browser')) {
    const url = '/api/v2/briefings/1857910/weather';
    const weather = await request(url);
    assert.equal(weather.status, 200);
    const forecast = await weather.json();
    assert.equal(forecast.source, 'Open-Meteo');
    assert.equal(forecast.timezone, 'Asia/Tokyo');
    assert.ok(forecast.days.length > 0);
    assert.ok(
      forecast.days.every(
        (d) => Number.isFinite(d.high) && Number.isFinite(d.low) && d.high >= d.low,
      ),
    );
    assert.equal((await (await request(url)).json()).fetchedAt, forecast.fetchedAt);
    console.log(
      'PASS live forecast and cache',
      forecast.timezone,
      forecast.days.length,
      forecast.days[0],
    );
    const streetTile = await request('/api/v2/tiles/14/14369/6482');
    assert.equal(streetTile.status, 200);
    const tileBytes = await streetTile.arrayBuffer();
    assert.ok(tileBytes.byteLength > 100, 'street tile payload expected');
    console.log('PASS same-origin street vector tile relay', tileBytes.byteLength, 'bytes');
  }
  assert.equal((await request('/api/v2/briefings/1/weather')).status, 404);
  const atlas = await (await request('/api/v2/atlas')).json();
  assert.ok(atlas.points.length >= 67);
  const cnProvs = await (await request('/api/v2/atlas/cn/provinces')).json();
  assert.equal(cnProvs.items.length, 31);
  assert.ok(cnProvs.borders.length > 80);
  const cnCities = await (await request('/api/v2/atlas/cn/cities')).json();
  assert.ok(cnCities.items.length > 330);
  assert.ok(cnCities.borders.length > 500);
  const tile = await request('/api/v2/atlas/' + atlas.keys[0].replaceAll(',', '/'));
  assert.ok(Array.isArray(await tile.json()));
  assert.equal((await request('/api/v2/atlas/1/0/0')).status, 404);
  for (let i = 0; i < 25; i++) {
    if ((await (await request('/api/v2/inbox')).json()).due) break;
    assert.ok(i < 24, 'outbox delivery timed out');
    await delay(300);
  }
  if (!process.argv.includes('--browser')) {
    const worker = children.find((c) => c.service === 'collector');
    const exited = new Promise((resolve) => worker.once('exit', resolve));
    worker.kill();
    await exited;
    assert.equal((await request('/api/v2/briefings/1857910/weather')).status, 503);
    const { verifyMcp } = await import('./verify-mcp.mjs');
    await verifyMcp({ request, api, token, today });
    const group = { ...state.line[0], entryId: 'joint', tripId: 'trip-a' };
    const pastEnd = new Date(Date.now() - 86400000 * 5).toISOString().slice(0, 10);
    const pastStart = new Date(Date.now() - 86400000 * 14).toISOString().slice(0, 10);
    const next = {
      ...state,
      query: { ...state.query, include: true },
      journeys: [{ id: 'trip-a', name: '京都之旅' }],
      visas: [
        {
          id: 'visa-us',
          typeId: 'US:B1/B2',
          boundDocumentId: 'passport-cn',
          issuerId: 'US',
          validFrom: '2025-01-01',
          validUntil: '2035-01-01',
          entryAllowance: 'multiple',
          perEntryStayDays: 180,
          label: '美国 B1/B2 访客签证',
          issuedOn: '2025-01-01',
        },
      ],
      trips: [
        {
          id: 'hist-my',
          code: 'MY',
          start: pastStart,
          end: pastEnd,
          city: '吉隆坡',
          cityId: 1735161,
          lng: 101.69,
          lat: 3.14,
          doc: 'passport-cn',
        },
      ],
      line: [group, { ...group, id: '2', end: '2040-12-31' }],
    };
    assert.equal((await put(next, 1)).status, 200);
    const updated = await (await request('/api/v2/evaluations?revision=2')).json();
    assert.deepEqual(updated.itinerary['1'], updated.itinerary['2']);
    assert.notDeepEqual(updated.itinerary['1'], evaluation.itinerary['1']);
    assert.ok(updated.results.find((d) => d.destinationId === 'US')?.suggestedPathId);
    assert.ok(updated.results.find((d) => d.destinationId === 'MX')?.suggestedPathId);
    assert.ok(!updated.baselineIds.includes('MX'));
    assert.equal(updated.quotas.find((q) => q.setId === 'MY')?.usedDays, 10);
    const { verifyWrites } = await import('./verify-mcp.mjs');
    await verifyWrites({ request, api, token, today });
    console.log('PASS real collector outage isolated, visa boost and quota ledger verified');
  }
  assert.equal(
    (await request('/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-TOKEN': token } }))
      .status,
    204,
  );
  assert.equal((await request('/api/v2/workspace')).status, 401);
  console.log('PASS gateway, identity, workspace and reminder delivery');
  if (process.argv.includes('--connections'))
    await (
      await import('./verify-connections.mjs')
    ).verifyConnections(api, env.TROPIC_LOCAL_PASSWORD);
  if (process.argv.includes('--browser'))
    await (await import('./atlas-smoke.mjs')).verify(api, env.TROPIC_LOCAL_PASSWORD);
} finally {
  for (const child of children) child.kill();
}
