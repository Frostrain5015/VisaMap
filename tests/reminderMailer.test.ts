import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { createMailer } from '../apps/api/mailer';
import { buildDueNotices } from '../apps/api/reminderLogic';
import { renderReminderEmail, renderTestEmail } from '../apps/api/reminderEmail';
import type { ArchiveV2 } from '../src/model/v2';

function archive(overrides: Partial<ArchiveV2> = {}): ArchiveV2 {
  return {
    version: 2,
    travelers: [{ id: 'traveler-1', label: '我', nationalityIds: ['CN'], birthOn: null }],
    documents: [
      {
        id: 'passport-1',
        travelerId: 'traveler-1',
        typeId: 'ordinary',
        issuerId: 'CN',
        label: '中国护照',
        identifier: 'E12345678',
        issuedOn: null,
        validFrom: null,
        validUntil: '2026-11-03',
        state: 'active',
        rowVersion: 1,
      },
    ],
    authorizations: [],
    facts: [],
    stays: [
      {
        id: 'jp',
        travelerId: 'traveler-1',
        jurisdictionId: 'JP',
        entryOn: '2026-10-11',
        exitOn: '2026-10-15',
        status: 'planned',
        kind: 'visit',
      },
      {
        id: 'th',
        travelerId: 'traveler-1',
        jurisdictionId: 'TH',
        entryOn: '2026-10-16',
        exitOn: '2026-10-20',
        status: 'planned',
        kind: 'visit',
      },
    ],
    historyCoverage: [],
    preferences: {
      defaultDocumentId: 'passport-1',
      selectedDocumentIds: ['passport-1'],
      includeAuthorizations: true,
      trip: { entryOn: '2026-10-11', exitOn: '2026-10-20', purposeId: 'tourism' },
      reminders: { enabled: true, days: [30, 7] },
    },
    migration: { sourceVersion: 2, warnings: [] },
    ...overrides,
  };
}

test('due reminder logic selects the closest threshold and groups one planned trip', () => {
  const notices = buildDueNotices(archive(), '2026-10-04');
  assert.equal(notices.length, 2);
  const passport = notices.find((notice) => notice.kind === 'passport-expiry')!;
  assert.equal(passport.daysLeft, 30);
  assert.equal(passport.thresholdDays, 30);
  assert.match(passport.title, /E1\*\*\*78/);
  const trip = notices.find((notice) => notice.kind === 'trip-upcoming')!;
  assert.equal(trip.title, '日本 → 泰国');
  assert.equal(trip.daysLeft, 7);
  assert.equal(trip.thresholdDays, 7);
  assert.deepEqual(trip.items, [
    '日本：2026-10-11 至 2026-10-15',
    '泰国：2026-10-16 至 2026-10-20',
  ]);

  const later = buildDueNotices(archive(), '2026-10-27');
  assert.equal(later.length, 1);
  assert.equal(later[0].kind, 'passport-expiry');
  assert.equal(later[0].thresholdDays, 7);
  assert.equal(buildDueNotices(archive(), '2026-11-04').length, 0);
  assert.equal(
    buildDueNotices(
      archive({
        preferences: {
          ...archive().preferences,
          reminders: { enabled: false, days: [30, 7] },
        },
      }),
      '2026-10-04',
    ).length,
    0,
  );
});

test('trip reminder event keys stay stable when planner stops are reordered', () => {
  const base = archive();
  const swapped = archive({
    stays: [
      { ...base.stays[1], entryOn: '2026-10-11', exitOn: '2026-10-15' },
      { ...base.stays[0], entryOn: '2026-10-16', exitOn: '2026-10-20' },
    ],
  });
  const before = buildDueNotices(base, '2026-09-21');
  const after = buildDueNotices(swapped, '2026-09-21');
  assert.equal(before.length, 1);
  assert.equal(after.length, 1);
  assert.equal(before[0].daysLeft, 20);
  assert.equal(before[0].thresholdDays, 30);
  assert.equal(after[0].eventKey, before[0].eventKey);
});

test('only active passports and planned visits trigger reminders', () => {
  const notices = buildDueNotices(
    archive({
      documents: [
        { ...archive().documents[0], id: 'demo', state: 'demo' },
        { ...archive().documents[0], id: 'hkmo', typeId: 'hkmo' },
      ],
      stays: [
        { ...archive().stays[0], id: 'actual', status: 'actual' },
        { ...archive().stays[0], id: 'transit', kind: 'transit' },
      ],
    }),
    '2026-10-04',
  );
  assert.equal(notices.length, 0);
});

test('email rendering escapes HTML, cleans subjects and includes reminders', () => {
  const notices = buildDueNotices(
    archive({
      documents: [
        {
          ...archive().documents[0],
          label: '<script>alert(1)</script>',
        },
      ],
    }),
    '2026-10-04',
  );
  const rendered = renderReminderEmail({
    name: '旅行者<script>',
    notices,
    appOrigin: 'https://visamap.example',
  });
  assert.match(rendered.subject, /护照提醒/);
  assert.doesNotMatch(rendered.subject, /<script>/);
  assert.match(rendered.text, /护照有效期至/);
  assert.doesNotMatch(rendered.html, /<script>alert/);
  assert.match(rendered.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(rendered.html, /https:\/\/visamap\.example\/#account\/documents/);
  const testEmail = renderTestEmail({
    name: '旅行者',
    notices: [],
    appOrigin: 'https://visamap.example',
  });
  assert.equal(testEmail.subject, '【VisaMap】邮件提醒测试');
  assert.match(testEmail.text, /当前没有/);
});

test('webhook mailer sends JSON with bearer secret and parses provider id', async () => {
  let received: { headers: Record<string, string | string[] | undefined>; body: unknown } | null =
    null;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk.toString();
    received = { headers: req.headers, body: JSON.parse(body) as unknown };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: 'provider-message-1' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  try {
    const mailer = createMailer({
      transport: 'webhook',
      from: 'VisaMap <no-reply@visamap.test>',
      replyTo: 'support@visamap.test',
      webhookUrl: `http://127.0.0.1:${address.port}/send`,
      webhookSecret: 'hook-secret',
    });
    assert.equal(mailer.configured, true);
    const result = await mailer.send({
      to: 'user@example.test',
      subject: '测试提醒',
      text: '正文',
      html: '<p>正文</p>',
    });
    assert.deepEqual(result, { id: 'provider-message-1', transport: 'webhook' });
    assert.equal(received?.headers.authorization, 'Bearer hook-secret');
    assert.deepEqual(received?.body, {
      from: 'VisaMap <no-reply@visamap.test>',
      replyTo: 'support@visamap.test',
      to: 'user@example.test',
      subject: '测试提醒',
      text: '正文',
      html: '<p>正文</p>',
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('disabled mailer reports not configured and refuses sending', async () => {
  const mailer = createMailer(undefined);
  assert.equal(mailer.transport, 'disabled');
  assert.equal(mailer.configured, false);
  await assert.rejects(
    () =>
      mailer.send({
        to: 'user@example.test',
        subject: '测试',
        text: '正文',
        html: '<p>正文</p>',
      }),
    /邮件服务尚未配置/,
  );
});
