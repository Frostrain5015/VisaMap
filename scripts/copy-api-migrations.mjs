import { cp, mkdir, rename } from 'node:fs/promises';
await rename('dist-api/apps/api/index.js', 'dist-api/index.js');
await rename('dist-api/scripts/manage-policy.js', 'dist-api/manage-policy.js');
await mkdir('dist-api/migrations', { recursive: true });
await cp('apps/api/migrations', 'dist-api/migrations', { recursive: true });
