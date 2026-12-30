import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readConfig } from '../apps/api/config';
import { openDatabase } from '../apps/api/database';
import { createApp } from '../apps/api/app';
import { ArchiveRepository } from '../apps/api/archive';
import { NormalizedArchiveRepository } from '../apps/api/normalizedArchive';
import { ReminderService } from '../apps/api/reminders';
import type { MailResult, Mailer, OutgoingEmail } from '../apps/api/mailer';
import { seedData } from '../src/domain';
import { hash } from '../apps/api/auth';
import type { ArchiveV2 } from '../src/model/v2';

class FakeMailer implements Mailer {
  readonly transport = 'fake';
  readonly configured = true;
  sent: OutgoingEmail[] = [];
  failNext = false;
  block = false;
  waiting: (() => void)[] = [];
  async send(email: OutgoingEmail): Promise<MailResult> {
    if (this.block) await new Promise<void>((resolve) => this.waiting.push(resolve));
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated delivery failure');
    }
    this.sent.push(email);
    return { id: `fake-${this.sent.length}`, transport: this.transport };
  }
  release() {
    this.block = false;
    for (const resolve of this.waiting.splice(0)) resolve();
  }
}

const fixedNow = () => new Date('2026-10-04T02:00:00Z');

async function setup() {
  const config = readConfig({
    VISAMAP_DATA_DIR: 'memory://',
    VISAMAP_APP_URL: 'http://localhost:5197',
    REMINDER_CRON_SECRET: 'cron-secret',
    REMINDER_SCHEDULER: 'true',
  });
  const db = await openDatabase(config);
  const owner = randomUUID();
  await db.query(
    `INSERT INTO vm_account(id,issuer,subject,display_name,email)
     VALUES($1,'https://id.test','reminder-owner','旅行者','login@example.test')`,
    [owner],
  );
  const token = 'reminder-token';
  const csrf = 'reminder-csrf';
  await db.query(
    "INSERT INTO vm_session(token_hash,account_id,csrf_token,expires_at) VALUES($1,$2,$3,'2099-01-01')",
    [hash(token), owner, csrf],
  );
  const legacy = new ArchiveRepository(db);
  const normalized = new NormalizedArchiveRepository(db);
  const seed = seedData('2026-10-04');
  seed.passports[0].name = '我的护照';
  seed.passports[0].identifier = 'E12345678';
  seed.passports[0].expiresOn = '2026-11-03';
  await legacy.save(owner, 0, seed);
  const loaded = await normalized.load(owner);
  const data: ArchiveV2 = loaded.data!;
  const passport = data.documents.find((document) => document.typeId === 'ordinary')!;
  passport.label = '我的护照';
  passport.identifier = 'E12345678';
  passport.validUntil = '2026-11-03';
  passport.state = 'active';
  data.preferences.reminders = { enabled: true, days: [30, 7] };
  const travelerId = data.travelers[0].id;
  data.stays = [
    {
      id: 'stay-jp',
      travelerId,
      jurisdictionId: 'JP',
      entryOn: '2026-10-11',
      exitOn: '2026-10-15',
      status: 'planned',
      kind: 'visit',
      source: 'trip-planner',
      title: '',
      notes: '',
    },
    {
      id: 'stay-th',
      travelerId,
      jurisdictionId: 'TH',
      entryOn: '2026-10-16',
      exitOn: '2026-10-20',
      status: 'planned',
      kind: 'visit',
      source: 'trip-planner',
      title: '',
      notes: '',
    },
  ];
  const saved = await normalized.save(owner, loaded.revision, data);
  const mailer = new FakeMailer();
  const reminders = new ReminderService(db, config, { mailer, now: fixedNow });
  const app = createApp(db, config, { reminders });
  const cookie = `visamap_session=${token}`;
  const headers = {
    Cookie: cookie,
    Origin: config.appOrigin,
    'X-CSRF-Token': csrf,
    'Content-Type': 'application/json',
  };
  return {
    config,
    db,
    app,
    owner,
    normalized,
    mailer,
    reminders,
    headers,
    cookie,
    revision: saved.revision,
  };
}

test('reminder settings API, email status, sending and deduplication', async (t) => {
  const ctx = await setup();
  const { app, db, mailer, headers, cookie, owner } = ctx;
  try {
    await t.test('guest requests are rejected', async () => {
      assert.equal((await app.request('/api/v1/reminders')).status, 401);
      assert.equal(
        (
          await app.request('/api/v1/reminders', {
            method: 'PUT',
            headers: { Origin: ctx.config.appOrigin },
            body: '{}',
          })
        ).status,
        401,
      );
      assert.equal(
        (await app.request('/api/v1/reminders', { method: 'PUT', body: '{}' })).status,
        403,
      );
    });
    await t.test('source field and reminder settings persist on the server', async () => {
      const rows = await db.query<{ source: string | null }>(
        'SELECT source FROM vm_travel_history WHERE account_id=$1 ORDER BY id',
        [owner],
      );
      assert.deepEqual(
        rows.map((row) => row.source),
        ['trip-planner', 'trip-planner'],
      );
      const response = await app.request('/api/v1/reminders', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ enabled: true, days: [30, 7], email: 'alerts@example.test' }),
      });
      assert.equal(response.status, 200);
      const status = await response.json();
      assert.equal(status.email, 'alerts@example.test');
      assert.equal(status.emailSource, 'custom');
      assert.deepEqual(status.days, [30, 7]);
      const account = await db.query<{ reminder_email: string }>(
        'SELECT reminder_email FROM vm_account WHERE id=$1',
        [owner],
      );
      assert.equal(account[0].reminder_email, 'alerts@example.test');
      const legacyDays = await db.query<{ days: number }>(
        'SELECT days FROM vm_reminder_day WHERE account_id=$1 ORDER BY days DESC',
        [owner],
      );
      assert.deepEqual(
        legacyDays.map((row) => row.days),
        [30, 7],
      );
    });
    await t.test('reminder status lists due passport and grouped trip notices', async () => {
      const status = await (
        await app.request('/api/v1/reminders', { headers: { Cookie: cookie } })
      ).json();
      assert.equal(status.configured, true);
      assert.equal(status.transport, 'fake');
      assert.equal(status.today, '2026-10-04');
      assert.equal(status.items.length, 2);
      const passportItem = status.items.find(
        (item: { kind: string }) => item.kind === 'passport-expiry',
      );
      assert.match(passportItem.title, /我的护照/);
      assert.doesNotMatch(passportItem.title, /E12345678/);
      assert.equal(passportItem.daysLeft, 30);
      assert.equal(passportItem.thresholdDays, 30);
      const tripItem = status.items.find((item: { kind: string }) => item.kind === 'trip-upcoming');
      assert.equal(tripItem.title, '日本 → 泰国');
      assert.equal(tripItem.daysLeft, 7);
      assert.equal(tripItem.items.length, 2);
      assert.equal(status.pendingCount, 2);
      assert.ok(status.items.every((item: { sent: boolean }) => !item.sent));
    });
    await t.test('test email and digest are sent and never duplicated', async () => {
      const badOrigin = await app.request('/api/v1/reminders/test', {
        method: 'POST',
        headers: { ...headers, Origin: 'https://evil.example' },
      });
      assert.equal(badOrigin.status, 403);
      const testResponse = await app.request('/api/v1/reminders/test', {
        method: 'POST',
        headers,
      });
      assert.equal(testResponse.status, 200);
      const testResult = await testResponse.json();
      assert.equal(testResult.sent, true);
      assert.equal(testResult.to, 'alerts@example.test');
      assert.equal(mailer.sent.length, 1);
      assert.match(mailer.sent[0].subject, /邮件提醒测试/);

      const runResponse = await app.request('/api/v1/reminders/run', {
        method: 'POST',
        headers,
      });
      assert.equal(runResponse.status, 200);
      const runResult = await runResponse.json();
      assert.equal(runResult.status, 'sent');
      assert.equal(runResult.count, 2);
      assert.equal(mailer.sent.length, 2);
      assert.equal(mailer.sent[1].to, 'alerts@example.test');
      assert.match(mailer.sent[1].subject, /护照到期提醒|行程提醒/);
      assert.match(mailer.sent[1].text, /我的护照/);
      assert.match(mailer.sent[1].text, /日本 → 泰国/);
      assert.match(mailer.sent[1].html, /行程与证件提醒/);

      const secondRun = await (
        await app.request('/api/v1/reminders/run', { method: 'POST', headers })
      ).json();
      assert.equal(secondRun.status, 'nothing-due');
      assert.equal(mailer.sent.length, 2);
      const status = await (
        await app.request('/api/v1/reminders', { headers: { Cookie: cookie } })
      ).json();
      assert.equal(status.pendingCount, 0);
      assert.ok(status.items.every((item: { sent: boolean }) => item.sent));
      assert.equal(status.recentDeliveries.length, 2);
      assert.equal(status.recentDeliveries[0].kind, 'digest');
    });
    await t.test('internal cron endpoint requires the secret and supports dry-run', async () => {
      assert.equal(
        (await app.request('/api/internal/reminders/run', { method: 'POST' })).status,
        401,
      );
      assert.equal(
        (
          await app.request('/api/internal/reminders/run', {
            method: 'POST',
            headers: { Authorization: 'Bearer wrong' },
          })
        ).status,
        401,
      );
      const response = await app.request('/api/internal/reminders/run', {
        method: 'POST',
        headers: { Authorization: 'Bearer cron-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      });
      assert.equal(response.status, 200);
      const summary = await response.json();
      assert.equal(summary.checked, 1);
      assert.equal(summary.sent, 0);
      assert.equal(summary.skipped, 1);
    });
    await t.test('failed delivery is logged and retried on the next run', async () => {
      await db.query('DELETE FROM vm_reminder_sent WHERE account_id=$1', [owner]);
      mailer.failNext = true;
      const failed = await ctx.reminders.sendDueForAccount(owner);
      assert.equal(failed.status, 'failed');
      assert.match(failed.status === 'failed' ? failed.error : '', /simulated/);
      const retried = await ctx.reminders.sendDueForAccount(owner);
      assert.equal(retried.status, 'sent');
      const status = await ctx.reminders.getStatus(owner);
      assert.equal(status.recentDeliveries[0].status, 'sent');
      assert.ok(
        status.recentDeliveries.some((entry: { status: string }) => entry.status === 'failed'),
      );
    });
    await t.test('concurrent runs never deliver the same reminder twice', async () => {
      await db.query('DELETE FROM vm_reminder_sent WHERE account_id=$1', [owner]);
      mailer.block = true;
      const before = mailer.sent.length;
      const first = ctx.reminders.sendDueForAccount(owner);
      const deadline = Date.now() + 3000;
      while (mailer.waiting.length === 0 && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(mailer.waiting.length, 1);
      const second = await ctx.reminders.sendDueForAccount(owner);
      assert.equal(second.status, 'nothing-due');
      mailer.release();
      const firstResult = await first;
      assert.equal(firstResult.status, 'sent');
      assert.equal(mailer.sent.length, before + 1);
      const rows = await db.query<{ status: string }>(
        'SELECT status FROM vm_reminder_sent WHERE account_id=$1',
        [owner],
      );
      assert.equal(rows.length, 2);
      assert.ok(rows.every((row) => row.status === 'sent'));
    });
  } finally {
    await db.close();
  }
});

test('saved reminder day values outside legacy presets remain readable through the legacy archive API', async () => {
  const ctx = await setup();
  try {
    const put = await ctx.app.request('/api/v1/reminders', {
      method: 'PUT',
      headers: ctx.headers,
      body: JSON.stringify({ enabled: true, days: [1] }),
    });
    assert.equal(put.status, 200);
    assert.deepEqual((await put.json()).days, [1]);
    const archive = await ctx.app.request('/api/archive', {
      headers: { Cookie: ctx.cookie },
    });
    assert.equal(archive.status, 200);
    const body = await archive.json();
    assert.deepEqual(body.data.reminders.days, [1]);
  } finally {
    await ctx.db.close();
  }
});

test('email settings validation and disabled mail transport status', async () => {
  const config = readConfig({
    VISAMAP_DATA_DIR: 'memory://',
    VISAMAP_APP_URL: 'http://localhost:5197',
  });
  assert.equal(config.mail?.transport, 'disabled');
  assert.throws(() => readConfig({ MAIL_TRANSPORT: 'smtp' }), /SMTP_HOST/);
  assert.throws(() => readConfig({ MAIL_TRANSPORT: 'resend' }), /RESEND_API_KEY/);
  const smtp = readConfig({
    MAIL_TRANSPORT: 'smtp',
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'user@example.test',
    SMTP_PASS: 'secret',
  });
  assert.deepEqual(smtp.mail?.smtp, {
    host: 'smtp.example.test',
    port: 465,
    secure: true,
    rejectUnauthorized: true,
    user: 'user@example.test',
    pass: 'secret',
  });

  const db = await openDatabase(config);
  const owner = randomUUID();
  await db.query(
    "INSERT INTO vm_account(id,issuer,subject,display_name,email) VALUES($1,'https://id.test','no-mail','旅行者','no-mail@example.test')",
    [owner],
  );
  try {
    const service = new ReminderService(db, config);
    const status = await service.getStatus(owner);
    assert.equal(status.configured, false);
    assert.equal(status.transport, 'disabled');
    await assert.rejects(() => service.updateSettings(owner, { days: [999] }), /提醒天数/);
  } finally {
    await db.close();
  }
});
