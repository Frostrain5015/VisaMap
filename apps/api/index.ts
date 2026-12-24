import { serve } from '@hono/node-server';
import { readConfig } from './config';
import { openDatabase } from './database';
import { createApp } from './app';

const config = readConfig();
const db = await openDatabase(config);
const app = createApp(db, config);
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port });
console.log(
  `VisaMap API listening on 127.0.0.1:${config.port}; database=${config.databaseUrl ? 'PostgreSQL' : 'local PGlite'}; Frost ID=${config.clientSecret ? 'configured' : 'unconfigured'}`,
);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    server.close(() => {
      void db.close().then(() => process.exit(0));
    });
  });
