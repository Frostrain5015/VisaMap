import { serve } from '@hono/node-server';
import { readConfig } from './config';
import { openDatabase } from './database';
import { createApp } from './app';
import { ReminderService } from './reminders';
import { startReminderScheduler } from './reminderScheduler';

const config = readConfig();
const db = await openDatabase(config);
const reminders = new ReminderService(db, config);
const app = createApp(db, config, { reminders });
const stopReminderScheduler = startReminderScheduler(reminders, config);
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port });
console.log(
  `VisaMap API listening on 127.0.0.1:${config.port}; database=${config.databaseUrl ? 'PostgreSQL' : 'local PGlite'}; Frost ID=${config.clientSecret ? 'configured' : 'unconfigured'}; mail=${config.mail?.transport ?? 'disabled'}; reminderScheduler=${config.reminderScheduler === false || !reminders.mailConfigured ? 'off' : 'on'}`,
);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    stopReminderScheduler();
    server.close(() => {
      void db.close().then(() => process.exit(0));
    });
  });
