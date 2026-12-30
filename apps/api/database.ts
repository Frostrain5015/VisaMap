import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { ApiConfig } from './config';
import { VISA_TYPES } from '../../src/visaTypes';
import { TRAVEL_DOCUMENT_TYPES } from '../../src/documentTypes';
import seedBundle from '../../data/runtime/policy-bundle.json';
import { PolicyRepository } from './policies';
import { readLegacy } from './archive';
import { migrateArchiveV1 } from '../../src/model/migrate';
import { readNormalized, writeNormalized } from './normalizedArchive';

export type SqlValue = string | number | boolean | null | string[] | number[];
export interface SqlConnection {
  query<T extends object>(sql: string, values?: SqlValue[]): Promise<T[]>;
}
export interface Database extends SqlConnection {
  transaction<T>(run: (connection: SqlConnection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function openDatabase(
  config: ApiConfig,
  options: { migrate?: boolean } = {},
): Promise<Database> {
  let db: Database;
  if (config.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });
    db = {
      query: async <T extends object>(sql: string, values: SqlValue[] = []) =>
        (await pool.query<T>(sql, values)).rows,
      transaction: async <T>(run: (connection: SqlConnection) => Promise<T>) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const value = await run({
            query: async <R extends object>(sql: string, values: SqlValue[] = []) =>
              (await client.query<R>(sql, values)).rows,
          });
          await client.query('COMMIT');
          return value;
        } catch (error: unknown) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    if (config.production) throw new Error('Embedded database is development only');
    if (!config.dataDir.startsWith('memory://'))
      await mkdir(dirname(resolve(config.dataDir)), { recursive: true });
    const lite = new PGlite(config.dataDir);
    await lite.waitReady;
    db = {
      query: async <T extends object>(sql: string, values: SqlValue[] = []) =>
        (await lite.query<T>(sql, values)).rows,
      transaction: <T>(run: (connection: SqlConnection) => Promise<T>) =>
        lite.transaction((tx) =>
          run({
            query: async <R extends object>(sql: string, values: SqlValue[] = []) =>
              (await tx.query<R>(sql, values)).rows,
          }),
        ),
      close: () => lite.close(),
    };
  }
  try {
    // Production runtime credentials cannot create tables or publish policy data.
    // Deployment commands explicitly migrate using a separate database owner.
    if (!(options.migrate ?? !config.production)) {
      const applied = await db.query<{ id: string }>('SELECT id FROM vm_migration');
      if (
        !['001', '002', '003', '004', '005', '006', '007', '008', '009', '010', '011'].every((id) =>
          applied.some((m) => m.id === id),
        )
      )
        throw new Error('Database migrations must be applied before starting production');
      return db;
    }
    // Runtime migrations are separate from the larger, unexecuted design schema.
    await db.transaction(async (tx) => {
      await tx.query('CREATE TABLE IF NOT EXISTS vm_migration (id text PRIMARY KEY)');
      await tx.query('SELECT pg_advisory_xact_lock(873184)');
      for (const id of [
        '001_accounts',
        '002_query_documents',
        '003_normalized_policy',
        '004_instance_order',
        '005_travel_history',
        '006_discovery_catalog',
        '007_city_visits',
        '008_reminders',
        '009_reminder_claims',
        '010_reminder_days',
        '011_planner_trip',
      ]) {
        const migrationId = id.split('_')[0];
        const applied = await tx.query<{ id: string }>('SELECT id FROM vm_migration WHERE id=$1', [
          migrationId,
        ]);
        if (applied.length) continue;
        const sql = await readFile(new URL(`./migrations/${id}.sql`, import.meta.url), 'utf8');
        for (const statement of sql.split(';').filter((part) => part.trim()))
          await tx.query(statement);
        await tx.query('INSERT INTO vm_migration(id) VALUES ($1)', [migrationId]);
      }
      for (const document of TRAVEL_DOCUMENT_TYPES) {
        await tx.query(
          `INSERT INTO vm_document_type(id,issuer,display_name) VALUES ($1,$2,$3)
          ON CONFLICT(id) DO UPDATE SET issuer=excluded.issuer,display_name=excluded.display_name`,
          [document.type, document.issuer, document.name],
        );
      }
      for (const type of VISA_TYPES) {
        await tx.query(
          `INSERT INTO vm_authorization_type(id,destination,definition) VALUES ($1,$2,$3::jsonb)
          ON CONFLICT(id) DO UPDATE SET destination=excluded.destination,definition=excluded.definition`,
          [type.id, type.destination, JSON.stringify(type)],
        );
      }
      const accounts = await tx.query<{ account_id: string }>('SELECT account_id FROM vm_archive');
      for (const account of accounts) {
        await tx.query('SELECT id FROM vm_account WHERE id=$1 FOR UPDATE', [account.account_id]);
        if ((await readNormalized(tx, account.account_id)).data) continue;
        const legacy = await readLegacy(tx, account.account_id);
        if (legacy.data)
          await writeNormalized(
            tx,
            account.account_id,
            migrateArchiveV1(legacy.data),
            legacy.revision,
            legacy.data,
          );
      }
    });
    const policies = new PolicyRepository(db);
    if (!config.production && (await policies.activeId()) === null) {
      const id = await policies.stage(seedBundle);
      await policies.review(
        id,
        'Development migration baseline: source quality preserved; structured checks and missing facts exposed. Not a production policy approval.',
      );
      await policies.activate(id, 'Initialize local development policy publication');
    }
    return db;
  } catch (error: unknown) {
    await db.close();
    throw error;
  }
}
