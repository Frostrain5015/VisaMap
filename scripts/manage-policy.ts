import { readFile, writeFile } from 'node:fs/promises';
import { openDatabase } from '../apps/api/database';
import { readConfig } from '../apps/api/config';
import { PolicyRepository } from '../apps/api/policies';
const [action, value, note] = process.argv.slice(2);
const allowed = ['migrate', 'stage', 'review', 'publish', 'rollback', 'export', 'status'];
if (!action || !allowed.includes(action))
  throw new Error(
    'Usage: policy <migrate|stage file|review id note|publish id note|rollback id note|export file|status>',
  );
const db = await openDatabase(readConfig(), { migrate: true });
try {
  const repository = new PolicyRepository(db);
  if (action === 'migrate') console.log('Database migrations applied');
  else if (action === 'stage')
    console.log(await repository.stage(JSON.parse(await readFile(value!, 'utf8')) as unknown));
  else if (action === 'review') await repository.review(value!, note ?? '');
  else if (action === 'publish' || action === 'rollback')
    await repository.activate(value!, note ?? '');
  else if (action === 'export')
    await writeFile(value!, `${JSON.stringify(await repository.snapshot(), null, 2)}\n`);
  else
    console.log(
      JSON.stringify(
        await db.query(
          'SELECT id,status,reviewed_at FROM vm_policy_publication ORDER BY created_at DESC',
        ),
      ),
    );
} finally {
  await db.close();
}
