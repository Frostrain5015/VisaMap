import { spawnSync } from 'node:child_process';

const checks = ['data:compile:check', 'test', 'typecheck:api', 'build', 'build:api'];
const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error('Run this script through npm run check.');
  process.exit(1);
}
for (const check of checks) {
  const result = spawnSync(process.execPath, [npmCli, 'run', check], { stdio: 'inherit' });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}
