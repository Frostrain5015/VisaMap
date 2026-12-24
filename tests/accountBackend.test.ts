import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { openDatabase } from '../apps/api/database';
import type { ApiConfig } from '../apps/api/config';
import { readConfig } from '../apps/api/config';
import { createApp } from '../apps/api/app';
import { ArchiveRepository, ArchiveConflict, InvalidArchive } from '../apps/api/archive';
import { seedData } from '../src/domain';
import { hash } from '../apps/api/auth';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

test('query selection migration backfills existing accounts without moving documents or visas', async () => {
  const db = new PGlite();
  await db.waitReady;
  try {
    await db.exec(
      await readFile(new URL('../apps/api/migrations/001_accounts.sql', import.meta.url), 'utf8'),
    );
    const account = randomUUID();
    await db.query(
      `INSERT INTO vm_account(id,issuer,subject,display_name) VALUES ($1,'https://id.example','existing','Existing')`,
      [account],
    );
    await db.query(
      `INSERT INTO vm_archive(account_id,include_visas,trip_start,trip_end,trip_purpose,reminders_enabled) VALUES ($1,true,'2026-11-01','2026-11-07','tourism',true)`,
      [account],
    );
    await db.query(
      `INSERT INTO vm_travel_document(account_id,id,type_id,issuer,expires_on,ordinal) VALUES ($1,'first','ordinary','CN','2034-01-01',0),($1,'default','ordinary','CN','2035-01-01',1)`,
      [account],
    );
    await db.query(`UPDATE vm_archive SET default_document_id='default' WHERE account_id=$1`, [
      account,
    ]);
    await db.query(
      `INSERT INTO vm_authorization(account_id,id,document_id,destination,legacy_name,expires_on,entries,purpose,notes,ordinal) VALUES ($1,'visa','first','US','Legacy','2030-01-01','multiple','tourism','',0)`,
      [account],
    );
    await db.exec(
      await readFile(
        new URL('../apps/api/migrations/002_query_documents.sql', import.meta.url),
        'utf8',
      ),
    );
    const selected = await db.query<{ document_id: string }>(
      'SELECT document_id FROM vm_query_document WHERE account_id=$1',
      [account],
    );
    assert.deepEqual(selected.rows, [{ document_id: 'default' }]);
    const bindings = await db.query<{ document_id: string }>(
      'SELECT document_id FROM vm_authorization WHERE account_id=$1',
      [account],
    );
    assert.deepEqual(bindings.rows, [{ document_id: 'first' }]);
    // A removed account also removes its selection; no orphan query records remain.
    await db.query('DELETE FROM vm_account WHERE id=$1', [account]);
    assert.deepEqual((await db.query('SELECT * FROM vm_query_document')).rows, []);
  } finally {
    await db.close();
  }
});

test('Frost ID code flow, account ownership, CSRF and optimistic archive writes', async (t) => {
  const keys = await generateKeyPair('RS256');
  const forgedKeys = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  let nonce = '',
    challenge = '',
    redirect = '',
    subject = 'user-a',
    variant = 'valid';
  let exchanges = 0;
  const issuerServer = createServer(async (req, res) => {
    if (req.url === '/oauth/jwks') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (req.url !== '/oauth/token') {
      res.statusCode = 404;
      res.end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk.toString();
    const p = new URLSearchParams(body);
    assert.equal(p.get('client_secret'), 'test-secret');
    assert.equal(p.get('redirect_uri'), redirect);
    assert.equal(
      createHash('sha256')
        .update(p.get('code_verifier') ?? '')
        .digest('base64url'),
      challenge,
    );
    exchanges++;
    const accessToken = 'test-access-token';
    const now = Math.floor(Date.now() / 1000);
    const idToken = await new SignJWT({
      nonce: variant === 'nonce' ? 'wrong' : nonce,
      at_hash:
        variant === 'hash'
          ? 'wrong'
          : createHash('sha256').update(accessToken).digest().subarray(0, 16).toString('base64url'),
      preferred_username: subject,
      email: 'same@example.test',
      email_verified: true,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(variant === 'issuer' ? 'https://wrong.example' : issuer)
      .setAudience(variant === 'audience' ? 'wrong-client' : 'visamap-client')
      .setSubject(subject)
      .setIssuedAt(now)
      .setExpirationTime(variant === 'expired' ? now - 10 : now + 3600)
      .sign(variant === 'signature' ? forgedKeys.privateKey : keys.privateKey);
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        access_token: accessToken,
        ...(variant === 'missing' ? {} : { id_token: idToken }),
      }),
    );
  });
  await new Promise<void>((resolve) => issuerServer.listen(0, '127.0.0.1', resolve));
  const address = issuerServer.address();
  assert(address && typeof address !== 'string');
  const issuer = `http://127.0.0.1:${address.port}`;
  const config: ApiConfig = {
    production: false,
    port: 8787,
    appOrigin: 'http://localhost:5173',
    issuer,
    clientId: 'visamap-client',
    clientSecret: 'test-secret',
    dataDir: 'memory://',
  };
  const db = await openDatabase(config);
  const app = createApp(db, config);
  const cookie = (r: Response) =>
    (r.headers.get('set-cookie') ?? '')
      .split(/,(?=\s*visamap_session=)/)
      .find((v) => v.trim().startsWith('visamap_session='))
      ?.trim()
      .split(';')[0] ?? '';
  const begin = async () => {
    const r = await app.request('/api/auth/login');
    assert.equal(r.status, 302);
    const url = new URL(r.headers.get('location')!);
    nonce = url.searchParams.get('nonce')!;
    challenge = url.searchParams.get('code_challenge')!;
    redirect = url.searchParams.get('redirect_uri')!;
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    const browser = (r.headers.get('set-cookie') ?? '').split(';')[0];
    return { state: url.searchParams.get('state')!, browser };
  };
  const finish = (login: { state: string; browser: string }, state = login.state) =>
    app.request(`/api/auth/callback?state=${state}&code=test-code`, {
      headers: { Cookie: login.browser },
    });
  try {
    await t.test('guest cannot read or write archives', async () => {
      assert.equal((await app.request('/api/archive')).status, 401);
      assert.equal((await app.request('/api/archive', { method: 'PUT' })).status, 401);
      assert.equal(
        (await app.request('/api/auth/session')).headers.get('Cache-Control'),
        'no-store',
      );
    });
    await t.test('state and browser cookie reject before token exchange', async () => {
      const login = await begin(),
        before = exchanges;
      assert.match((await finish(login, 'wrong')).headers.get('location')!, /authError=1/);
      assert.match(
        (await finish({ ...login, browser: 'visamap_login=wrong' })).headers.get('location')!,
        /authError=1/,
      );
      assert.equal(exchanges, before);
    });
    for (const failure of [
      'nonce',
      'hash',
      'issuer',
      'audience',
      'expired',
      'missing',
      'signature',
    ])
      await t.test(`reject ${failure} identity token`, async () => {
        variant = failure;
        const r = await finish(await begin());
        assert.match(r.headers.get('location')!, /authError=1/);
        assert.equal(cookie(r), '');
      });
    variant = 'valid';
    const loginA = await begin();
    const resultA = await finish(loginA),
      cookieA = cookie(resultA);
    assert(cookieA);
    assert.match(resultA.headers.get('set-cookie')!, /HttpOnly/);
    assert.match(resultA.headers.get('set-cookie')!, /SameSite=Lax/);
    assert.match((await finish(loginA)).headers.get('location')!, /authError=1/);
    const a: { user: { id: string }; csrfToken: string } = await (
      await app.request('/api/auth/session', { headers: { Cookie: cookieA } })
    ).json();
    const headersA = {
      Cookie: cookieA,
      Origin: config.appOrigin,
      'X-CSRF-Token': a.csrfToken,
      'Content-Type': 'application/json',
    };
    const guest = seedData('2026-10-04');
    guest.passports[0].identifier = 'A-PRIVATE';
    guest.passports.push({ ...guest.passports[0], id: 'only-a', identifier: 'A-SECOND' });
    guest.passports.push({
      id: 'a-hksar',
      issuer: 'HK',
      type: 'hksar',
      name: '香港特区护照',
      identifier: 'K1234567',
      expiresOn: '2034-06-30',
    });
    guest.visas[0].passportId = 'only-a';
    guest.selectedPassportIds = ['a-hksar', guest.passports[0].id];
    guest.visas.push({
      id: 'a-eta',
      passportId: 'a-hksar',
      destination: 'GB',
      typeId: 'GB:ETA',
      name: '英国ETA电子旅行授权',
      startsOn: '2026-10-04',
      expiresOn: '2028-10-04',
      entries: 'multiple',
      purpose: 'tourism',
      maxStay: null,
      notes: '',
    });
    const put = (headers: Record<string, string>, revision = 0, data: unknown = guest) =>
      app.request('/api/archive', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ revision, data }),
      });
    await t.test('origin and CSRF both required', async () => {
      assert.equal((await put({ ...headersA, Origin: 'https://evil.test' })).status, 403);
      assert.equal((await put({ ...headersA, 'X-CSRF-Token': 'wrong' })).status, 403);
      assert.equal((await put({ ...headersA, Origin: '' })).status, 403);
    });
    await t.test('explicit import stores normalized document/visa/reminder records', async () => {
      const r = await put(headersA);
      assert.equal(r.status, 200);
      const v: { revision: number; data: typeof guest } = await r.json();
      assert.equal(v.revision, 1);
      assert.equal(v.data.passports[0].identifier, 'A-PRIVATE');
      assert.equal(v.data.passports[2].type, 'hksar');
      assert.equal(v.data.passports[2].issuer, 'HK');
      assert.equal(v.data.passports[2].name, '香港特区护照');
      assert.deepEqual(v.data.reminders, guest.reminders);
      assert.deepEqual(v.data.selectedPassportIds, guest.selectedPassportIds);
      const [count] = await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM vm_authorization WHERE account_id=$1',
        [a.user.id],
      );
      assert.equal(count.count, 3);
      assert.equal(v.data.visas[2].typeId, 'GB:ETA');
      assert.equal(v.data.visas[2].passportId, 'a-hksar');
      assert.equal((await put(headersA)).status, 409);
    });
    subject = 'user-b';
    const cookieB = cookie(await finish(await begin()));
    const b: { user: { id: string }; csrfToken: string } = await (
      await app.request('/api/auth/session', { headers: { Cookie: cookieB } })
    ).json();
    const headersB = { ...headersA, Cookie: cookieB, 'X-CSRF-Token': b.csrfToken };
    await t.test(
      'same email does not merge accounts; client cannot choose archive owner',
      async () => {
        assert.notEqual(a.user.id, b.user.id);
        const before: { data: unknown } = await (
          await app.request(`/api/archive?accountId=${a.user.id}`, { headers: { Cookie: cookieB } })
        ).json();
        assert.equal(before.data, null);
        const other = structuredClone(guest);
        other.passports[0].identifier = 'B-PRIVATE';
        other.passports = other.passports.slice(0, 1);
        other.selectedPassportIds = [];
        other.visas = [];
        assert.equal((await put(headersB, 0, other)).status, 200);
        const accountA: { data: typeof guest } = await (
          await app.request('/api/archive', { headers: { Cookie: cookieA } })
        ).json();
        assert.equal(accountA.data.passports[0].identifier, 'A-PRIVATE');
        assert.equal(accountA.data.visas.length, 3);
        assert.deepEqual(accountA.data.selectedPassportIds, guest.selectedPassportIds);
        const accountB: { data: typeof guest } = await (
          await app.request('/api/archive', { headers: { Cookie: cookieB } })
        ).json();
        assert.deepEqual(accountB.data.selectedPassportIds, []);
      },
    );
    await t.test('DB rejects visa bound to another account document', async () => {
      await assert.rejects(
        db.query(
          `UPDATE vm_query_document SET account_id=$2 WHERE account_id=$1 AND document_id='a-hksar'`,
          [a.user.id, b.user.id],
        ),
      );
      await assert.rejects(
        db.query(`UPDATE vm_authorization SET account_id=$2 WHERE account_id=$1`, [
          a.user.id,
          b.user.id,
        ]),
      );
      // Both accounts share legacy document IDs, which are safely scoped by account. Use an absent B ID.
      await assert.rejects(
        db.query(`UPDATE vm_authorization SET document_id='missing-document' WHERE account_id=$1`, [
          a.user.id,
        ]),
      );
    });
    await t.test('concurrent writes keep one revision and reject the stale write', async () => {
      const repo = new ArchiveRepository(db);
      const outcomes = await Promise.allSettled([
        repo.save(a.user.id, 1, guest),
        repo.save(a.user.id, 1, guest),
      ]);
      assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
      assert(outcomes.some((o) => o.status === 'rejected' && o.reason instanceof ArchiveConflict));
      const invalid = structuredClone(guest);
      invalid.visas[0].passportId = 'missing';
      await assert.rejects(repo.save(a.user.id, 2, invalid), InvalidArchive);
      assert.equal((await repo.load(a.user.id)).revision, 2);
    });
    await t.test('returning subject reuses account; logout revokes server session', async () => {
      subject = 'user-a';
      const again = cookie(await finish(await begin()));
      const session: { user: { id: string } } = await (
        await app.request('/api/auth/session', { headers: { Cookie: again } })
      ).json();
      assert.equal(session.user.id, a.user.id);
      const logout = await app.request('/api/auth/logout', { method: 'POST', headers: headersA });
      assert.equal(logout.status, 200);
      assert.equal(
        (await app.request('/api/archive', { headers: { Cookie: cookieA } })).status,
        401,
      );
      const rows = await db.query('SELECT token_hash FROM vm_session WHERE token_hash=$1', [
        hash(cookieA.split('=')[1]),
      ]);
      assert.equal(rows.length, 0);
    });
  } finally {
    await db.close();
    await new Promise<void>((resolve, reject) =>
      issuerServer.close((e) => (e ? reject(e) : resolve())),
    );
  }
});

test('production fails closed without PostgreSQL, confidential client and HTTPS', () => {
  assert.throws(() => readConfig({ NODE_ENV: 'production' }));
  assert.throws(() =>
    readConfig({
      NODE_ENV: 'production',
      VISAMAP_APP_URL: 'http://example.test',
      DATABASE_URL: 'postgres://localhost/test',
      FROST_ID_CLIENT_SECRET: 'secret',
    }),
  );
  assert.throws(() => readConfig({ FROST_ID_ISSUER: 'https://example.test/path' }));
  assert.equal(readConfig({}).clientId, 'visamap-client');
  assert(randomUUID());
});
