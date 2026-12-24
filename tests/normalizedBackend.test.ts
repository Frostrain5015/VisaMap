import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import seedRaw from '../data/runtime/policy-bundle.json';
import { readConfig } from '../apps/api/config';
import { openDatabase } from '../apps/api/database';
import type { Database, SqlConnection } from '../apps/api/database';
import { PolicyRepository, policyHash } from '../apps/api/policies';
import {
  NormalizedArchiveRepository,
  NormalizedArchiveConflict,
  InvalidNormalizedArchive,
} from '../apps/api/normalizedArchive';
import { ArchiveRepository } from '../apps/api/archive';
import { evaluateBatch } from '../apps/api/eligibility';
import { createApp } from '../apps/api/app';
import { hash } from '../apps/api/auth';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { parsePolicyBundle } from '../src/engine/schema';
import { parseEligibilityResponse } from '../src/engine/response';
import type { ArchiveV2 } from '../src/model/v2';

test('normalized database, immutable publications and shared batch APIs', async (t) => {
  const config = readConfig({
    VISAMAP_DATA_DIR: 'memory://',
    VISAMAP_APP_URL: 'http://localhost:5197',
  });
  const db = await openDatabase(config),
    policies = new PolicyRepository(db),
    archive = new NormalizedArchiveRepository(db),
    legacy = new ArchiveRepository(db);
  try {
    const owner = randomUUID(),
      other = randomUUID();
    for (const [id, subject] of [
      [owner, 'owner'],
      [other, 'other'],
    ])
      await db.query('INSERT INTO vm_account(id,issuer,subject,display_name) VALUES($1,$2,$3,$3)', [
        id,
        'https://id.test',
        subject,
      ]);
    const token = 'test-token',
      csrf = 'test-csrf';
    await db.query(
      "INSERT INTO vm_session(token_hash,account_id,csrf_token,expires_at) VALUES($1,$2,$3,'2099-01-01')",
      [hash(token), owner, csrf],
    );
    const v1 = seedData('2026-10-04');
    v1.visas = [];
    v1.passports[0].issuedOn = '2024-01-01';
    let saved = await legacy.save(owner, 0, v1);
    let v2 = (await archive.load(owner)).data!;
    const initial = await policies.activeId();
    assert.ok(initial);
    const app = createApp(db, config);
    const accountHeaders = {
      'Content-Type': 'application/json',
      Origin: config.appOrigin,
      Cookie: `visamap_session=${token}`,
      'X-CSRF-Token': csrf,
    };
    await t.test(
      'one-time migration backup retains the original while canonical V2 dates survive V1 reload',
      async () => {
        const rows = await db.query<{ original_archive: unknown }>(
          'SELECT original_archive FROM vm_archive_migration_backup WHERE account_id=$1',
          [owner],
        );
        assert.equal(rows.length, 1);
        assert.deepEqual(rows[0].original_archive, v1);
        v2.documents[0].issuedOn = '2025-02-03';
        v2.stays = [
          {
            id: 'stay',
            travelerId: v2.travelers[0].id,
            jurisdictionId: 'FR',
            entryOn: '2026-01-01',
            exitOn: '2026-01-07',
          },
        ];
        const next = await archive.save(owner, saved.revision, v2);
        saved = await legacy.load(owner);
        assert.equal(saved.revision, next.revision);
        assert.equal(saved.data!.passports[0].issuedOn, '2025-02-03');
        assert.equal(saved.data!.normalized!.stays.length, 1);
        const oldClient = { ...saved.data!, normalized: undefined };
        saved = await legacy.save(owner, saved.revision, oldClient);
        v2 = (await archive.load(owner)).data!;
        assert.equal(v2.stays.length, 1);
        assert.equal(v2.documents[0].issuedOn, '2025-02-03');
        assert.equal(
          (
            await db.query(
              'SELECT account_id FROM vm_archive_migration_backup WHERE account_id=$1',
              [owner],
            )
          ).length,
          1,
        );
      },
    );
    await t.test(
      'ownership is resolved from the session and account requests ignore forged body credentials',
      async () => {
        const body = {
          mode: 'account',
          documentIds: [v2.documents[0].id],
          destinationIds: ['JP'],
          trip: v2.preferences.trip,
          includeAuthorizations: true,
          expectedRevision: saved.revision,
          purposeSelection: 'specific',
          accountId: other,
          archive: { ...v2, authorizations: [{ id: 'forged' }] },
        };
        const response = await app.request('/api/v1/eligibility/detail', {
          method: 'POST',
          headers: accountHeaders,
          body: JSON.stringify(body),
        });
        assert.equal(response.status, 200);
        const result = parseEligibilityResponse(await response.json());
        assert.ok(result);
        assert.equal(
          result.results[0].paths.some((p) => p.authorizationId === 'forged'),
          false,
        );
        const unavailable = await app.request('/api/v1/eligibility/detail', {
          method: 'POST',
          headers: accountHeaders,
          body: JSON.stringify({ ...body, documentIds: ['foreign'] }),
        });
        assert.equal(unavailable.status, 404);
        const anonymous = await app.request('/api/v1/eligibility/map', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        assert.equal(anonymous.status, 403);
        assert.equal((await archive.load(other)).data, null);
      },
    );
    await t.test(
      'stale revisions and attempts to rebind an authorization are rejected atomically',
      async () => {
        await assert.rejects(
          archive.save(owner, saved.revision - 1, v2),
          NormalizedArchiveConflict,
        );
        const sample = migrateArchiveV1(seedData('2026-10-04')).authorizations[0];
        v2.documents.push({ ...v2.documents[0], id: 'p-second', identifier: 'SECOND' });
        v2.authorizations = [
          {
            ...sample,
            travelerId: v2.travelers[0].id,
            boundDocumentId: v2.documents[0].id,
            state: 'active',
          },
        ];
        const next = await archive.save(owner, saved.revision, v2);
        saved = await legacy.load(owner);
        v2 = next.data!;
        const attempt = structuredClone(v2);
        attempt.authorizations[0].boundDocumentId = 'p-second';
        await assert.rejects(
          archive.save(owner, saved.revision, attempt),
          InvalidNormalizedArchive,
        );
        assert.equal(
          (await archive.load(owner)).data!.authorizations[0].boundDocumentId,
          v2.documents[0].id,
        );
      },
    );
    await t.test(
      'removed instances are archived and maintain their exact document binding',
      async () => {
        const id = v2.authorizations[0].id,
          doc = v2.authorizations[0].boundDocumentId;
        const next = await archive.save(owner, saved.revision, { ...v2, authorizations: [] });
        saved = await legacy.load(owner);
        v2 = next.data!;
        assert.equal(v2.authorizations.find((a) => a.id === id)?.state, 'archived');
        assert.equal(v2.authorizations.find((a) => a.id === id)?.boundDocumentId, doc);
      },
    );
    await t.test(
      'drafts are not public, content hashes ignore JSON key and catalog order, publication and rollback are atomic',
      async () => {
        const bundle = parsePolicyBundle(seedRaw)!;
        const changed = structuredClone(bundle);
        changed.sources[0].title += ' test revision';
        const draft = await policies.stage(changed);
        assert.notEqual(draft, initial);
        assert.equal(
          draft,
          await policies.stage({
            ...changed,
            documentTypes: [...changed.documentTypes].reverse(),
            routes: [...changed.routes].reverse(),
          }),
        );
        assert.equal(
          policyHash(changed),
          policyHash({ ...changed, sources: [...changed.sources].reverse() }),
        );
        await assert.rejects(policies.snapshot(draft));
        await assert.rejects(policies.activate(draft, 'attempt'));
        assert.equal(await policies.activeId(), initial);
        await policies.review(draft, 'Test source revision reviewed');
        await policies.activate(draft, 'Test publish');
        assert.equal((await policies.snapshot()).publicationId, draft);
        await policies.activate(initial!, 'Test rollback');
        assert.equal((await policies.snapshot()).publicationId, initial);
        const response = await app.request('/api/v1/policies/snapshot');
        assert.equal(response.status, 200);
        const cached = await app.request('/api/v1/policies/snapshot', {
          headers: { 'If-None-Match': response.headers.get('etag')! },
        });
        assert.equal(cached.status, 304);
      },
    );
    await t.test(
      'review and publication fail closed if stored data was altered outside the workflow',
      async () => {
        const changed = structuredClone(parsePolicyBundle(seedRaw)!);
        changed.sources[0].title += ' corrupt-test';
        const id = await policies.stage(changed);
        await db.query(
          "UPDATE vm_policy_catalog SET definition=jsonb_set(definition,'{title}','\"tampered\"'::jsonb) WHERE publication_id=$1 AND kind='source' AND id=$2",
          [id, changed.sources[0].id],
        );
        await assert.rejects(policies.review(id, 'Review corruption'), /checksum/);
        assert.equal(await policies.activeId(), initial);
      },
    );
    await t.test(
      'all three entry query endpoints share the same publication and condition outcomes',
      async () => {
        const body = {
          mode: 'ephemeral',
          archive: v2,
          destinationIds: ['JP', 'GL', 'SG'],
          documentIds: [v2.documents[0].id],
          purposeSelection: 'specific',
        };
        const results = [];
        for (const endpoint of ['map', 'detail', 'compare']) {
          const response = await app.request('/api/v1/eligibility/' + endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          assert.equal(response.status, 200);
          const result = parseEligibilityResponse(await response.json());
          assert.ok(result);
          assert.equal(result.publicationId, initial);
          results.push(result.results);
        }
        assert.deepEqual(results[0], results[1]);
        assert.deepEqual(results[1], results[2]);
        assert.equal((await archive.load(other)).data, null);
      },
    );
    await t.test(
      'recommendation catalogs and ranking are versioned and reject foreign account documents',
      async () => {
        const catalog = await app.request('/api/v1/catalog/discovery');
        assert.equal(catalog.status, 200);
        const data: unknown = await catalog.json();
        assert.ok(
          typeof data === 'object' &&
            data !== null &&
            'items' in data &&
            Array.isArray(data.items) &&
            data.items.length > 0,
        );
        const guest = await app.request('/api/v1/eligibility/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'ephemeral',
            archive: v2,
            destinationIds: ['JP', 'SI', 'GE'],
            documentIds: [v2.documents[0].id],
            purposeSelection: 'specific',
          }),
        });
        assert.equal(guest.status, 200);
        const result: unknown = await guest.json();
        assert.ok(
          typeof result === 'object' &&
            result !== null &&
            'publicationId' in result &&
            result.publicationId === initial,
        );
        const denied = await app.request('/api/v1/eligibility/recommendations', {
          method: 'POST',
          headers: accountHeaders,
          body: JSON.stringify({
            mode: 'account',
            documentIds: ['foreign'],
            destinationIds: ['JP'],
            trip: v2.preferences.trip,
            includeAuthorizations: true,
            expectedRevision: saved.revision,
            purposeSelection: 'specific',
          }),
        });
        assert.equal(denied.status, 404);
      },
    );

    await t.test(
      'a world query uses three pinned SQL reads instead of queries per destination',
      async () => {
        const queries: string[] = [];
        const count: Database = {
          ...db,
          transaction: async <T>(run: (tx: SqlConnection) => Promise<T>) =>
            db.transaction((tx) =>
              run({
                query: async <R extends object>(sql, values) => {
                  queries.push(sql);
                  return tx.query<R>(sql, values);
                },
              }),
            ),
        };
        const response = await evaluateBatch(
          new PolicyRepository(count),
          v2,
          parsePolicyBundle(seedRaw)!.destinations.map((d) => d.id),
          [v2.documents[0].id],
          'specific',
        );
        assert.equal(queries.length, 3);
        assert.equal(response.results.length, 255);
        assert.equal(response.publicationId, initial);
      },
    );
    await t.test(
      'a new nationality, issuer and document catalog type works without country-specific engine code',
      async () => {
        const changed = structuredClone(parsePolicyBundle(seedRaw)!);
        changed.documentTypes.push({
          id: 'xy-passport',
          issuerId: 'XY',
          name: 'XY passport',
          family: 'passport',
          applicableDestinationIds: null,
        });
        changed.routes.push({
          id: 'xy:SG',
          documentTypeId: 'xy-passport',
          destinationId: 'SG',
          nationalityIds: ['XY'],
          purposeIds: ['tourism'],
          kind: 'visa_free',
          mapStatus: 'free',
          authorizationTypeIds: [],
          coverage: 'reviewed',
          notes: [],
          sourceIds: [],
          expression: {
            op: 'all',
            rules: [
              { op: 'document.valid', from: 'exit' },
              { op: 'stay.limit', days: 30 },
            ],
          },
        });
        const id = await policies.stage(changed);
        await policies.review(id, 'Synthetic extension for generic engine test');
        await policies.activate(id, 'Test new catalog');
        const foreign: ArchiveV2 = {
          ...v2,
          travelers: [{ ...v2.travelers[0], nationalityIds: ['XY'] }],
          documents: [{ ...v2.documents[0], typeId: 'xy-passport', issuerId: 'XY' }],
          authorizations: [],
          preferences: { ...v2.preferences, selectedDocumentIds: [v2.documents[0].id] },
        };
        const response = await evaluateBatch(
          policies,
          foreign,
          ['SG'],
          [foreign.documents[0].id],
          'specific',
        );
        assert.equal(response.results[0].paths[0].state, 'eligible');
        await policies.activate(initial!, 'Restore baseline after test');
      },
    );
  } finally {
    await db.close();
  }
});
