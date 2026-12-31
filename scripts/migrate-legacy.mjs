// Run on the database host. Source and destination must be different databases.
// Default is a rollback-only rehearsal. An identical rerun never overwrites a workspace.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { readNormalized } from '../apps/api/normalizedArchive.ts';
import { calculateSnapshot } from '../src/engine/snapshot.ts';
import { policyHash } from '../apps/api/policies.ts';
const requireFromApp = createRequire(process.env.VM_OLD_PACKAGE || import.meta.url);
const { Client } = requireFromApp('pg');
const source = new Client({ database: process.env.VM_SOURCE_DB, host: process.env.PGHOST });
const target = new Client({ database: process.env.VM_TARGET_DB, host: process.env.PGHOST });
const apply = process.argv.includes('--apply');
const bundle = JSON.parse(readFileSync('data/runtime/policy-bundle.json', 'utf8'));
const world = new Map(
  JSON.parse(readFileSync('data/atlas/directory.json', 'utf8')).world.map(([code, point]) => [
    code,
    point,
  ]),
);
const destinations = new Map(bundle.destinations.map((d) => [d.id, d]));
const requireValue = (value, label) => {
  if (!value) throw Error(label);
};
const known = new Map([
  ['passport-cn', 'ordinary'],
  ['passport-hk', 'hksar'],
  ['permit', 'hkmo'],
]);
function workspace(data) {
  const pref = data.preferences;
  requireValue(
    pref.trip.purposeId === 'tourism' &&
      data.travelers.length === 1 &&
      data.travelers[0].id === 'traveler-primary',
    'Unsupported profile, review mapping',
  );
  const ids = pref.selectedDocumentIds;
  const expires = {};
  for (const d of data.documents) {
    requireValue(
      known.get(d.id) === d.typeId && d.state === 'active',
      'Unsupported document, review mapping',
    );
    expires[d.id] = d.validUntil;
  }
  requireValue(ids.length > 0 && ids.every((id) => expires[id]), 'Invalid selection');
  const state = {
    query: {
      ids,
      expires,
      include: pref.includeAuthorizations,
      trip: { purpose: 'tourism', startsOn: pref.trip.entryOn, endsOn: pref.trip.exitOn },
    },
    facts: [],
    tools: [],
    line: [],
    trips: [],
    favs: [],
    reminders: pref.reminders.enabled,
  };
  for (const s of data.stays) {
    const code = s.jurisdictionId;
    const place = destinations.get(code),
      point = world.get(code);
    requireValue(place && point && s.id.length <= 80, 'Unmapped history');
    const visits = s.cities?.length
      ? s.cities
      : [{ name: place.name, english: place.english, longitude: point[0], latitude: point[1] }];
    for (const [i, city] of visits.entries()) {
      const stop = {
        id: i ? s.id + '-' + i : s.id,
        entryId: s.id,
        code,
        start: s.entryOn,
        end: s.exitOn,
        city: city.name,
        en: city.english,
        lng: city.longitude,
        lat: city.latitude,
        doc: s.documentId,
      };
      if (city.id) stop.cityId = city.id;
      (s.status === 'planned' ? state.line : state.trips).push(stop);
    }
  }
  state.trips.reverse();
  return state;
}
async function migrate() {
  requireValue(
    process.env.VM_SOURCE_DB &&
      process.env.VM_TARGET_DB &&
      process.env.VM_SOURCE_DB !== process.env.VM_TARGET_DB,
    'Set distinct source and target databases',
  );
  await source.connect();
  await target.connect();
  await source.query('begin isolation level repeatable read read only');
  await target.query('begin');
  await target.query('lock table workspace, legacy_archive in share row exclusive mode');
  const cities = (await source.query("select to_regclass('vm_city_visit') as table_name")).rows[0]
    .table_name;
  const tx = {
    query: async (sql, args) =>
      !cities && sql.includes(' FROM vm_city_visit ') ? [] : (await source.query(sql, args)).rows,
  };
  const accounts = (
    await source.query(
      'select a.id,a.issuer,a.subject,b.revision from vm_account a left join vm_archive b on a.id=b.account_id',
    )
  ).rows;
  let count = 0,
    paths = 0;
  for (const account of accounts) {
    requireValue(
      account.issuer === process.env.FROST_ID_ISSUER && account.subject,
      'Issuer mismatch',
    );
    const { revision, data } = await readNormalized(tx, account.id);
    if (!data && account.revision === null) continue;
    requireValue(
      data && Number(account.revision) === Number(revision) && Number(revision) > 0,
      'Legacy revisions diverged',
    );
    const state = workspace(data),
      subject = account.issuer + '|' + account.subject;
    const expected = calculateSnapshot(
      bundle,
      data,
      bundle.destinations.map((d) => d.id),
      state.query.ids,
    );
    paths += expected.results.reduce((n, r) => n + r.paths.length, 0);
    const prior = (await target.query('select * from workspace where subject=$1', [subject]))
      .rows[0];
    if (!prior) {
      await target.query(
        'insert into workspace(subject,owner_id,revision,payload) values ($1,$2,$3,$4)',
        [subject, randomUUID(), revision, JSON.stringify(state)],
      );
      await target.query(
        'insert into legacy_archive(subject,source_id,source_revision,archive) values ($1,$2,$3,$4)',
        [subject, account.id, revision, JSON.stringify(data)],
      );
    }
    const saved = (
      await target.query(
        'select * from workspace join legacy_archive using(subject) where subject=$1',
        [subject],
      )
    ).rows[0];
    requireValue(
      saved &&
        saved.source_id === account.id &&
        Number(saved.revision) === Number(revision) &&
        Number(saved.source_revision) === Number(revision) &&
        isDeepStrictEqual(JSON.parse(saved.archive), JSON.parse(JSON.stringify(data))) &&
        isDeepStrictEqual(JSON.parse(saved.payload), JSON.parse(JSON.stringify(state))),
      'Existing workspace differs, no overwrite',
    );
    count++;
  }
  requireValue(
    Number((await target.query('select count(*) from legacy_archive')).rows[0].count) === count,
    'Unmatched destination archive',
  );
  await source.query('rollback');
  await target.query(apply ? 'commit' : 'rollback');
  console.log({ committed: apply, verified: count, paths, policy: policyHash(bundle) });
}
try {
  await migrate();
} catch (e) {
  console.error(
    'Migration aborted',
    e.code || (e.constructor === Error ? e.message : 'invalid input'),
  );
  process.exitCode = 1;
} finally {
  await Promise.allSettled([source.end(), target.end()]);
}
