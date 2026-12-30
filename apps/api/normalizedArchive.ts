import { createHash } from 'node:crypto';
import type { Database, SqlConnection } from './database';
import type { ArchiveV2, CityLocation } from '../../src/model/v2';
import { parseArchiveV2 } from '../../src/model/v2';

export async function readNormalized(
  tx: SqlConnection,
  accountId: string,
): Promise<{ data: ArchiveV2 | null; revision: number }> {
  const [preferences] = await tx.query<{
    revision: number;
    attributes: unknown;
    migration: unknown;
  }>('SELECT revision,attributes,migration FROM vm_normalized_preferences WHERE account_id=$1', [
    accountId,
  ]);
  if (!preferences) return { data: null, revision: 0 };
  const travelers = await tx.query<{ attributes: unknown }>(
    'SELECT attributes FROM vm_traveler WHERE account_id=$1 ORDER BY id',
    [accountId],
  );
  const documents = await tx.query<{ attributes: unknown }>(
    "SELECT attributes || jsonb_build_object('state',state,'rowVersion',row_version) AS attributes FROM vm_document_instance WHERE account_id=$1 ORDER BY ordinal,id",
    [accountId],
  );
  const authorizations = await tx.query<{ attributes: unknown }>(
    "SELECT attributes || jsonb_build_object('state',state,'rowVersion',row_version) AS attributes FROM vm_authorization_instance WHERE account_id=$1 ORDER BY ordinal,id",
    [accountId],
  );
  const context = await tx.query<{ kind: string; attributes: unknown }>(
    'SELECT kind,attributes FROM vm_context_records WHERE account_id=$1 ORDER BY kind,id',
    [accountId],
  );
  const stays = await tx.query<{
    id: string;
    travelerId: string;
    jurisdictionId: string;
    documentId: string | null;
    authorizationId: string | null;
    entryOn: string;
    exitOn: string;
    status: string;
    kind: string;
    source: string | null;
    plannerTrip: string | null;
    usesAuthorizationEntry: boolean;
    title: string;
    notes: string;
  }>(
    'SELECT id,traveler_id AS "travelerId",jurisdiction_id AS "jurisdictionId",document_id AS "documentId",authorization_id AS "authorizationId",entry_on::text AS "entryOn",exit_on::text AS "exitOn",status,kind,source,planner_trip AS "plannerTrip",uses_authorization_entry AS "usesAuthorizationEntry",title,notes FROM vm_travel_history WHERE account_id=$1 ORDER BY entry_on,id',
    [accountId],
  );
  const cityRows = await tx.query<CityLocation & { stayId: string }>(
    'SELECT stay_id AS "stayId",city_id AS id,name,english,country_id AS "countryId",longitude,latitude FROM vm_city_visit WHERE account_id=$1 ORDER BY stay_id,ordinal',
    [accountId],
  );
  const citiesByStay = new Map<string, CityLocation[]>();
  for (const { stayId, ...city } of cityRows) {
    const group = citiesByStay.get(stayId) ?? [];
    group.push(city);
    citiesByStay.set(stayId, group);
  }
  const data = parseArchiveV2({
    version: 2,
    travelers: travelers.map((r) => r.attributes),
    documents: documents.map((r) => r.attributes),
    authorizations: authorizations.map((r) => r.attributes),
    preferences: preferences.attributes,
    migration: preferences.migration,
    facts: context.filter((r) => r.kind === 'fact').map((r) => r.attributes),
    stays: stays.map(({ source, plannerTrip, ...stay }) => ({
      ...stay,
      ...(source ? { source } : {}),
      ...(plannerTrip ? { plannerTrip } : {}),
      ...(citiesByStay.has(stay.id) ? { cities: citiesByStay.get(stay.id) } : {}),
    })),
    historyCoverage: context.filter((r) => r.kind === 'history_coverage').map((r) => r.attributes),
  });
  if (!data) throw new Error('Stored normalized archive failed validation');
  return { data, revision: preferences.revision };
}
export async function writeNormalized(
  tx: SqlConnection,
  accountId: string,
  input: ArchiveV2,
  revision: number,
  legacyOriginal?: unknown,
): Promise<void> {
  const data = parseArchiveV2(input);
  if (!data) throw new InvalidNormalizedArchive('Invalid normalized archive');
  const current = await readNormalized(tx, accountId);
  if (current.data) {
    for (const a of data.authorizations) {
      const prior = current.data.authorizations.find((p) => p.id === a.id);
      if (
        prior &&
        (prior.boundDocumentId !== a.boundDocumentId || prior.travelerId !== a.travelerId)
      )
        throw new InvalidNormalizedArchive('An authorization instance cannot be rebound');
    }
    for (const d of data.documents)
      if (current.data.documents.some((p) => p.id === d.id && p.travelerId !== d.travelerId))
        throw new InvalidNormalizedArchive('A document instance cannot move to another traveler');
  }
  if (legacyOriginal !== undefined) {
    const original = JSON.stringify(legacyOriginal);
    await tx.query(
      'INSERT INTO vm_archive_migration_backup(account_id,source_version,source_sha256,original_archive) VALUES($1,1,$2,$3::jsonb) ON CONFLICT(account_id) DO NOTHING',
      [accountId, createHash('sha256').update(original).digest('hex'), original],
    );
  }
  for (const traveler of data.travelers)
    await tx.query(
      'INSERT INTO vm_traveler(account_id,id,attributes) VALUES($1,$2,$3::jsonb) ON CONFLICT(account_id,id) DO UPDATE SET attributes=excluded.attributes',
      [accountId, traveler.id, JSON.stringify(traveler)],
    );
  // Removed instances are retained as archived; their original binding survives.
  await tx.query(
    'UPDATE vm_document_instance SET state=$2 WHERE account_id=$1 AND NOT(id=ANY($3::text[]))',
    [accountId, 'archived', data.documents.map((d) => d.id)],
  );
  await tx.query(
    'UPDATE vm_authorization_instance SET state=$2 WHERE account_id=$1 AND NOT(id=ANY($3::text[]))',
    [accountId, 'archived', data.authorizations.map((a) => a.id)],
  );
  for (const [ordinal, d] of data.documents.entries())
    await tx.query(
      'INSERT INTO vm_document_instance(account_id,traveler_id,id,type_id,issuer_id,state,row_version,attributes,ordinal) VALUES($1,$2,$3,$4,$5,$6,1,$7::jsonb,$8) ON CONFLICT(account_id,id) DO UPDATE SET type_id=excluded.type_id,issuer_id=excluded.issuer_id,state=excluded.state,row_version=vm_document_instance.row_version+1,attributes=excluded.attributes,ordinal=excluded.ordinal',
      [accountId, d.travelerId, d.id, d.typeId, d.issuerId, d.state, JSON.stringify(d), ordinal],
    );
  for (const [ordinal, a] of data.authorizations.entries())
    await tx.query(
      'INSERT INTO vm_authorization_instance(account_id,traveler_id,id,bound_document_id,type_id,state,row_version,attributes,ordinal) VALUES($1,$2,$3,$4,$5,$6,1,$7::jsonb,$8) ON CONFLICT(account_id,id) DO UPDATE SET type_id=excluded.type_id,state=excluded.state,row_version=vm_authorization_instance.row_version+1,attributes=excluded.attributes,ordinal=excluded.ordinal',
      [
        accountId,
        a.travelerId,
        a.id,
        a.boundDocumentId,
        a.typeId,
        a.state,
        JSON.stringify(a),
        ordinal,
      ],
    );
  await tx.query('DELETE FROM vm_context_records WHERE account_id=$1', [accountId]);
  const context = [
    ...data.facts.map((f) => ({ kind: 'fact', id: f.id, travelerId: f.travelerId, body: f })),

    ...data.historyCoverage.map((s, i) => ({
      kind: 'history_coverage',
      id: `coverage:${i}`,
      travelerId: s.travelerId,
      body: s,
    })),
  ];
  for (const record of context)
    await tx.query(
      'INSERT INTO vm_context_records(account_id,kind,id,traveler_id,attributes) VALUES($1,$2,$3,$4,$5::jsonb)',
      [accountId, record.kind, record.id, record.travelerId, JSON.stringify(record.body)],
    );
  await tx.query('DELETE FROM vm_travel_history WHERE account_id=$1', [accountId]);
  for (const stay of data.stays) {
    await tx.query(
      'INSERT INTO vm_travel_history(account_id,id,traveler_id,jurisdiction_id,document_id,authorization_id,entry_on,exit_on,status,kind,source,planner_trip,uses_authorization_entry,title,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
      [
        accountId,
        stay.id,
        stay.travelerId,
        stay.jurisdictionId,
        stay.documentId ?? null,
        stay.authorizationId ?? null,
        stay.entryOn,
        stay.exitOn,
        stay.status ?? 'actual',
        stay.kind ?? 'visit',
        stay.source ?? null,
        stay.plannerTrip ?? null,
        stay.usesAuthorizationEntry ?? false,
        stay.title ?? '',
        stay.notes ?? '',
      ],
    );
    for (const [ordinal, city] of (stay.cities ?? []).entries()) {
      await tx.query(
        'INSERT INTO vm_city_visit(account_id,stay_id,city_id,name,english,country_id,longitude,latitude,ordinal) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          accountId,
          stay.id,
          city.id,
          city.name,
          city.english,
          city.countryId,
          city.longitude,
          city.latitude,
          ordinal,
        ],
      );
    }
  }
  await tx.query(
    'INSERT INTO vm_normalized_preferences(account_id,revision,attributes,migration) VALUES($1,$2,$3::jsonb,$4::jsonb) ON CONFLICT(account_id) DO UPDATE SET revision=excluded.revision,attributes=excluded.attributes,migration=excluded.migration',
    [accountId, revision, JSON.stringify(data.preferences), JSON.stringify(data.migration)],
  );
}
export class NormalizedArchiveRepository {
  constructor(private readonly db: Database) {}
  load(accountId: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT id FROM vm_account WHERE id=$1 FOR UPDATE', [accountId]);
      return readNormalized(tx, accountId);
    });
  }
  async save(accountId: string, revision: number, input: unknown) {
    const data = parseArchiveV2(input);
    if (!data) throw new Error('Invalid normalized archive');
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT id FROM vm_account WHERE id=$1 FOR UPDATE', [accountId]);
      const current = await readNormalized(tx, accountId);
      if (current.revision !== revision) throw new NormalizedArchiveConflict();
      await writeNormalized(tx, accountId, data, revision + 1);
      await tx.query('UPDATE vm_archive SET revision=$2 WHERE account_id=$1', [
        accountId,
        revision + 1,
      ]);
      return readNormalized(tx, accountId);
    });
  }
}
export class NormalizedArchiveConflict extends Error {}
export class InvalidNormalizedArchive extends Error {}
