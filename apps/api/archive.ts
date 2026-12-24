import { projectArchiveV1 } from '../../src/model/compatibility';
import { parseAppData } from '../../src/domain';
import type { AppData, Passport, Visa, Trip } from '../../src/domain';
import type { AccountArchive } from '../../src/accountTypes';
import type { Database, SqlConnection, SqlValue } from './database';
import { migrateArchiveV1 } from '../../src/model/migrate';
import { readNormalized, writeNormalized } from './normalizedArchive';

interface ArchiveRow {
  revision: number;
  default_document_id: string;
  include_visas: boolean;
  trip_start: string;
  trip_end: string;
  trip_purpose: Trip['purpose'];
  reminders_enabled: boolean;
}
interface DocumentRow {
  id: string;
  issuer: string;
  type_id: Passport['type'];
  display_name: string;
  identifier: string;
  birth_on: string | null;
  expires_on: string;
}
interface VisaRow {
  id: string;
  document_id: string;
  type_id: string | null;
  destination: string;
  legacy_name: string;
  starts_on: string | null;
  expires_on: string;
  entries: Visa['entries'];
  purpose: Visa['purpose'];
  max_stay: number | null;
  notes: string;
  is_demo: boolean;
  kind: Visa['kind'] | null;
  category: string | null;
  entry_permission: boolean | null;
  issuer: string | null;
  schengen_countries: string[] | null;
  initial_entry_deadline: string | null;
  first_entered_on: string | null;
}

export async function readLegacy(tx: SqlConnection, accountId: string): Promise<AccountArchive> {
  const [row] = await tx.query<ArchiveRow>(
    `SELECT revision,default_document_id,include_visas,
    trip_start::text,trip_end::text,trip_purpose,reminders_enabled FROM vm_archive WHERE account_id=$1`,
    [accountId],
  );
  if (!row) return { data: null, revision: 0 };
  const docs = await tx.query<DocumentRow>(
    `SELECT d.id,d.issuer,d.type_id,t.display_name,
    d.identifier,d.birth_on::text,d.expires_on::text FROM vm_travel_document d
    JOIN vm_document_type t ON t.id=d.type_id WHERE account_id=$1 ORDER BY ordinal`,
    [accountId],
  );
  const authorizations = await tx.query<VisaRow>(
    `SELECT id,document_id,type_id,destination,
    legacy_name,starts_on::text,expires_on::text,entries,purpose,max_stay,notes,is_demo,kind,category,
    entry_permission,issuer,schengen_countries,initial_entry_deadline::text,first_entered_on::text
    FROM vm_authorization WHERE account_id=$1 ORDER BY ordinal`,
    [accountId],
  );
  const days = await tx.query<{ days: number }>(
    'SELECT days FROM vm_reminder_day WHERE account_id=$1 ORDER BY days DESC',
    [accountId],
  );
  const data: AppData = {
    version: 1,
    defaultPassportId: row.default_document_id,
    selectedPassportIds: (
      await tx.query<{ document_id: string }>(
        'SELECT document_id FROM vm_query_document WHERE account_id=$1 ORDER BY ordinal',
        [accountId],
      )
    ).map((document) => document.document_id),
    includeVisas: row.include_visas,
    trip: { startsOn: row.trip_start, endsOn: row.trip_end, purpose: row.trip_purpose },
    reminders: { enabled: row.reminders_enabled, days: days.map((day) => day.days) },
    passports: docs.map((d) => ({
      id: d.id,
      issuer: d.issuer,
      type: d.type_id,
      name: d.display_name,
      identifier: d.identifier,
      expiresOn: d.expires_on,
      ...(d.birth_on ? { birthOn: d.birth_on } : {}),
    })),
    visas: authorizations.map((v) => ({
      id: v.id,
      passportId: v.document_id,
      destination: v.destination,
      name: v.legacy_name,
      startsOn: v.starts_on ?? '',
      expiresOn: v.expires_on,
      entries: v.entries,
      purpose: v.purpose,
      maxStay: v.max_stay,
      notes: v.notes,
      isDemo: v.is_demo,
      ...(v.type_id ? { typeId: v.type_id } : {}),
      ...(v.kind ? { kind: v.kind } : {}),
      ...(v.category ? { category: v.category } : {}),
      ...(v.entry_permission !== null ? { entryPermission: v.entry_permission } : {}),
      ...(v.issuer ? { issuer: v.issuer } : {}),
      ...(v.schengen_countries ? { schengenCountries: v.schengen_countries } : {}),
      ...(v.initial_entry_deadline ? { initialEntryDeadlineOn: v.initial_entry_deadline } : {}),
      ...(v.first_entered_on ? { firstEnteredOn: v.first_entered_on } : {}),
    })),
  };
  const validated = parseAppData(data);
  if (!validated) throw new Error('Stored archive is invalid');
  return { data: validated, revision: row.revision };
}

export class ArchiveConflict extends Error {}
export class InvalidArchive extends Error {}
export class ArchiveRepository {
  constructor(private readonly db: Database) {}
  load(accountId: string): Promise<AccountArchive> {
    // Prevent a replacement write from interleaving the component reads.
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT id FROM vm_account WHERE id=$1 FOR UPDATE', [accountId]);
      const stored = await readNormalized(tx, accountId);
      if (stored.data) {
        const data = projectArchiveV1(stored.data);
        if (!data) throw new Error('This archive requires the normalized client');
        return { data, revision: stored.revision };
      }
      return readLegacy(tx, accountId);
    });
  }
  async save(accountId: string, revision: number, input: unknown): Promise<AccountArchive> {
    const data = parseAppData(input);
    if (
      !data ||
      data.passports.some((d) => !d.id || d.id.length > 128) ||
      data.visas.some(
        (v) => !v.id || v.id.length > 128 || v.notes.length > 10000 || v.name.length > 300,
      )
    )
      throw new InvalidArchive();
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT id FROM vm_account WHERE id=$1 FOR UPDATE', [accountId]);
      const [current] = await tx.query<{ revision: number }>(
        'SELECT revision FROM vm_archive WHERE account_id=$1',
        [accountId],
      );
      const canonical = await readNormalized(tx, accountId);
      if ((canonical.data ? canonical.revision : (current?.revision ?? 0)) !== revision)
        throw new ArchiveConflict();
      await tx.query(
        `INSERT INTO vm_archive(account_id,revision,default_document_id,include_visas,
        trip_start,trip_end,trip_purpose,reminders_enabled) VALUES ($1,$2,NULL,$3,$4,$5,$6,$7)
        ON CONFLICT(account_id) DO UPDATE SET revision=excluded.revision,default_document_id=NULL,
        include_visas=excluded.include_visas,trip_start=excluded.trip_start,trip_end=excluded.trip_end,
        trip_purpose=excluded.trip_purpose,reminders_enabled=excluded.reminders_enabled,updated_at=now()`,
        [
          accountId,
          revision + 1,
          data.includeVisas,
          data.trip.startsOn,
          data.trip.endsOn,
          data.trip.purpose,
          data.reminders.enabled,
        ],
      );
      await tx.query('DELETE FROM vm_authorization WHERE account_id=$1', [accountId]);
      await tx.query('DELETE FROM vm_travel_document WHERE account_id=$1', [accountId]);
      await tx.query('DELETE FROM vm_reminder_day WHERE account_id=$1', [accountId]);
      for (const [ordinal, d] of data.passports.entries())
        await tx.query(
          `INSERT INTO vm_travel_document(account_id,id,type_id,issuer,identifier,birth_on,expires_on,ordinal)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            accountId,
            d.id,
            d.type,
            d.issuer,
            d.identifier ?? '',
            d.birthOn ?? null,
            d.expiresOn,
            ordinal,
          ],
        );
      for (const [ordinal, v] of data.visas.entries()) {
        const values: SqlValue[] = [
          accountId,
          v.id,
          v.passportId,
          v.typeId ?? null,
          v.destination,
          v.name,
          v.startsOn || null,
          v.expiresOn,
          v.entries,
          v.purpose,
          v.maxStay,
          v.notes,
          v.isDemo ?? false,
          v.kind ?? null,
          v.category ?? null,
          v.entryPermission ?? null,
          v.issuer ?? null,
          v.schengenCountries ?? null,
          v.initialEntryDeadlineOn ?? null,
          v.firstEnteredOn ?? null,
          ordinal,
        ];
        await tx.query(
          `INSERT INTO vm_authorization(account_id,id,document_id,type_id,destination,legacy_name,
          starts_on,expires_on,entries,purpose,max_stay,notes,is_demo,kind,category,entry_permission,issuer,
          schengen_countries,initial_entry_deadline,first_entered_on,ordinal)
          VALUES (${values.map((_, i) => `$${i + 1}`).join(',')})`,
          values,
        );
      }
      for (const [ordinal, id] of (data.selectedPassportIds ?? [data.defaultPassportId]).entries())
        await tx.query(
          'INSERT INTO vm_query_document(account_id,document_id,ordinal) VALUES ($1,$2,$3)',
          [accountId, id, ordinal],
        );
      for (const day of new Set(data.reminders.days))
        await tx.query('INSERT INTO vm_reminder_day(account_id,days) VALUES($1,$2)', [
          accountId,
          day,
        ]);
      await tx.query('UPDATE vm_archive SET default_document_id=$2 WHERE account_id=$1', [
        accountId,
        data.defaultPassportId,
      ]);
      const prior = await readNormalized(tx, accountId);
      // A stale compatibility client must retain V2 records even if it omits the extension.
      const migrated = migrateArchiveV1({
        ...data,
        normalized: data.normalized ?? prior.data ?? undefined,
      });
      await writeNormalized(tx, accountId, migrated, revision + 1, data);
      const saved = await readNormalized(tx, accountId);
      return { data: projectArchiveV1(saved.data!), revision: saved.revision };
    });
  }
}
