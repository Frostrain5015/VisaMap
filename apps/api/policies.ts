import { createHash } from 'node:crypto';
import type { Database, SqlConnection } from './database';
import type { PolicyBundle } from '../../src/engine/contracts';
import { parsePolicyBundle } from '../../src/engine/schema';

type CatalogKind =
  'document' | 'authorization' | 'destination' | 'territory_set' | 'source' | 'discovery';
const collections: readonly [
  CatalogKind,
  keyof Pick<
    PolicyBundle,
    | 'documentTypes'
    | 'authorizationTypes'
    | 'destinations'
    | 'territorySets'
    | 'sources'
    | 'discovery'
  >,
][] = [
  ['document', 'documentTypes'],
  ['authorization', 'authorizationTypes'],
  ['destination', 'destinations'],
  ['territory_set', 'territorySets'],
  ['source', 'sources'],
  ['discovery', 'discovery'],
];
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, v]) => JSON.stringify(key) + ':' + canonical(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}
export function policyHash(bundle: PolicyBundle): string {
  const normalized: Record<string, unknown> = { ...bundle };
  if (!bundle.discovery?.length) delete normalized.discovery;
  for (const key of [...collections.map(([, key]) => key), 'routes'] as const)
    if (bundle[key] !== undefined && (key !== 'discovery' || bundle[key]!.length))
      normalized[key] = [...bundle[key]!].sort((a, b) => a.id.localeCompare(b.id));
  return createHash('sha256').update(canonical(normalized)).digest('hex');
}
export class PolicyRepository {
  constructor(private readonly db: Database) {}
  async stage(input: unknown): Promise<string> {
    const bundle = parsePolicyBundle(input);
    if (!bundle) throw new Error('Invalid policy bundle schema or references');
    const hash = policyHash(bundle);
    const id = `publication:${hash}`;
    await this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(873185)');
      if (
        (await tx.query<{ id: string }>('SELECT id FROM vm_policy_publication WHERE id=$1', [id]))
          .length
      )
        return;
      await tx.query(
        'INSERT INTO vm_policy_publication(id,content_sha256,engine_version,status) VALUES($1,$2,$3,$4)',
        [id, hash, bundle.engineVersion, 'draft'],
      );
      for (const [kind, key] of collections)
        for (const item of bundle[key] ?? [])
          await tx.query(
            'INSERT INTO vm_policy_catalog(publication_id,kind,id,definition) VALUES($1,$2,$3,$4::jsonb)',
            [id, kind, item.id, JSON.stringify(item)],
          );
      for (const route of bundle.routes)
        await tx.query(
          'INSERT INTO vm_policy_route(publication_id,id,destination_id,document_type_id,purpose_ids,nationality_ids,definition) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
          [
            id,
            route.id,
            route.destinationId,
            route.documentTypeId,
            route.purposeIds,
            route.nationalityIds,
            JSON.stringify(route),
          ],
        );
      await tx.query('INSERT INTO vm_policy_audit(action,publication_id,note) VALUES($1,$2,$3)', [
        'stage',
        id,
        'Validated immutable bundle',
      ]);
    });
    return id;
  }
  async review(id: string, note: string): Promise<void> {
    if (!note.trim() || note.length > 2000) throw new Error('A concrete review note is required');
    await this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(873185)');
      const [row] = await tx.query<{ status: string }>(
        'SELECT status FROM vm_policy_publication WHERE id=$1 FOR UPDATE',
        [id],
      );
      if (!row || row.status !== 'draft') throw new Error('Only an existing draft can be reviewed');
      await load(tx, id); // Schema checked again from DB, not the supplied filename.
      await tx.query(
        'UPDATE vm_policy_publication SET status=$2,review_note=$3,reviewed_at=now() WHERE id=$1',
        [id, 'reviewed', note],
      );
      await tx.query('INSERT INTO vm_policy_audit(action,publication_id,note) VALUES($1,$2,$3)', [
        'review',
        id,
        note,
      ]);
    });
  }
  async activate(id: string, note: string): Promise<void> {
    if (!note.trim() || note.length > 2000)
      throw new Error('Publication/rollback note is required');
    await this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(873185)');
      const [row] = await tx.query<{ status: string }>(
        'SELECT status FROM vm_policy_publication WHERE id=$1 FOR UPDATE',
        [id],
      );
      if (!row || !['reviewed', 'published'].includes(row.status))
        throw new Error('Drafts cannot be activated');
      await load(tx, id);
      await tx.query(
        'INSERT INTO vm_policy_active(singleton,publication_id) VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET publication_id=excluded.publication_id',
        [id],
      );
      await tx.query('UPDATE vm_policy_publication SET status=$2 WHERE id=$1', [id, 'published']);
      await tx.query('INSERT INTO vm_policy_audit(action,publication_id,note) VALUES($1,$2,$3)', [
        'activate',
        id,
        note,
      ]);
    });
  }
  async activeId(): Promise<string | null> {
    return (
      (
        await this.db.query<{ publication_id: string }>(
          'SELECT publication_id FROM vm_policy_active WHERE singleton=true',
        )
      )[0]?.publication_id ?? null
    );
  }
  async snapshot(publicationId?: string): Promise<{ publicationId: string; bundle: PolicyBundle }> {
    return this.db.transaction(async (tx) => {
      const id =
        publicationId ??
        (
          await tx.query<{ publication_id: string }>(
            'SELECT publication_id FROM vm_policy_active WHERE singleton=true',
          )
        )[0]?.publication_id;
      if (!id) throw new Error('No active policy publication');
      const [publication] = await tx.query<{ status: string }>(
        'SELECT status FROM vm_policy_publication WHERE id=$1',
        [id],
      );
      if (!publication || publication.status !== 'published')
        throw new Error('Publication is not public');
      return { publicationId: id, bundle: await load(tx, id) };
    });
  }
  async scoped(
    destinationIds: string[],
    documentTypeIds: string[],
    purposeIds: string[],
  ): Promise<{ publicationId: string; bundle: PolicyBundle }> {
    return this.db.transaction(async (tx) => {
      const id = (
        await tx.query<{ publication_id: string }>(
          'SELECT publication_id FROM vm_policy_active WHERE singleton=true',
        )
      )[0]?.publication_id;
      if (!id) throw new Error('No active policy publication');
      // Two batch reads pinned to one immutable publication; no per-country queries.
      return {
        publicationId: id,
        bundle: await load(tx, id, { destinationIds, documentTypeIds, purposeIds }),
      };
    });
  }
}
async function load(
  tx: SqlConnection,
  id: string,
  scope?: { destinationIds: string[]; documentTypeIds: string[]; purposeIds: string[] },
): Promise<PolicyBundle> {
  const catalog = await tx.query<{ kind: CatalogKind; definition: unknown }>(
    'SELECT kind,definition FROM vm_policy_catalog WHERE publication_id=$1 ORDER BY kind,id',
    [id],
  );
  const routes = scope
    ? await tx.query<{ definition: unknown }>(
        "SELECT definition FROM vm_policy_route WHERE publication_id=$1 AND destination_id=ANY($2::text[]) AND document_type_id=ANY($3::text[]) AND (purpose_ids && $4::text[] OR definition->>'kind'='held_authorization') ORDER BY id",
        [id, scope.destinationIds, scope.documentTypeIds, scope.purposeIds],
      )
    : await tx.query<{ definition: unknown }>(
        'SELECT definition FROM vm_policy_route WHERE publication_id=$1 ORDER BY id',
        [id],
      );
  const input: Record<string, unknown> = {
    schemaVersion: 1,
    engineVersion: '2.0',
    routes: routes.map((r) => r.definition),
  };
  for (const [kind, key] of collections) {
    const items = catalog.filter((item) => item.kind === kind).map((item) => item.definition);
    if (key !== 'discovery' || items.length) input[key] = items;
  }
  const validated = parsePolicyBundle(input);
  if (!validated) throw new Error('Stored policy bundle failed validation');
  if (!scope) {
    const [publication] = await tx.query<{ content_sha256: string }>(
      'SELECT content_sha256 FROM vm_policy_publication WHERE id=$1',
      [id],
    );
    if (!publication || policyHash(validated) !== publication.content_sha256)
      throw new Error('Stored policy checksum mismatch');
  }
  return validated;
}
