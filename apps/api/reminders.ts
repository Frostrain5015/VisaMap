import type { ApiConfig } from './config';
import type { Database } from './database';
import type { ArchiveV2 } from '../../src/model/v2';
import { createMailer } from './mailer';
import type { Mailer } from './mailer';
import { renderReminderEmail, renderTestEmail } from './reminderEmail';
import { buildDueNotices, REMINDER_TIMEZONE, shanghaiDate } from './reminderLogic';
import type { ReminderNotice } from './reminderLogic';
import { readNormalized, writeNormalized } from './normalizedArchive';

interface AccountRow {
  id: string;
  display_name: string;
  email: string | null;
  reminder_email: string | null;
}

interface DeliveryRow {
  kind: string;
  recipient: string;
  subject: string;
  transport: string;
  providerId: string | null;
  status: string;
  eventKeys: string[];
  error: string | null;
  createdAt: string;
}

class ReminderClaimConflict extends Error {}

export class ReminderError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 502 | 503,
    message: string,
  ) {
    super(message);
    this.name = 'ReminderError';
  }
}

export interface ReminderServiceOptions {
  mailer?: Mailer;
  now?: () => Date;
}

export interface ReminderListItem extends ReminderNotice {
  sent: boolean;
}

export interface ReminderStatus {
  transport: string;
  configured: boolean;
  enabled: boolean;
  days: number[];
  timezone: string;
  today: string;
  email: string | null;
  emailSource: 'custom' | 'account' | null;
  accountEmail: string | null;
  customEmail: string | null;
  items: ReminderListItem[];
  pendingCount: number;
  recentDeliveries: DeliveryRow[];
}

export type ReminderSendResult =
  | {
      status: 'sent';
      recipient: string;
      count: number;
      eventKeys: string[];
      subject: string;
      transport: string;
      providerId: string;
    }
  | {
      status: 'failed';
      recipient: string;
      pendingCount: number;
      error: string;
    }
  | {
      status: 'dry-run';
      recipient: string;
      pending: ReminderNotice[];
    }
  | {
      status: 'disabled' | 'no-email' | 'nothing-due' | 'no-account' | 'no-archive';
    }
  | {
      status: 'not-configured';
      pendingCount: number;
    };

export interface ReminderRunSummary {
  checked: number;
  sent: number;
  notices: number;
  skipped: number;
  failed: number;
  results: Array<{
    accountId: string;
    status: ReminderSendResult['status'];
    count?: number;
    error?: string;
  }>;
}

function normalizeDays(value: unknown): number[] {
  if (!Array.isArray(value) || value.length > 10)
    throw new ReminderError(400, '提醒天数必须是 0 到 365 之间的整数数组');
  const days = value.map((item) => {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 365)
      throw new ReminderError(400, '提醒天数必须是 0 到 365 之间的整数');
    return item;
  });
  return Array.from(new Set(days)).sort((left, right) => right - left);
}

function normalizeEmail(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw new ReminderError(400, '邮箱格式无效');
  const email = value.trim();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new ReminderError(400, '邮箱格式无效');
  return email;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

export class ReminderService {
  private readonly mailer: Mailer;
  private readonly appOrigin: string;
  private readonly now: () => Date;

  constructor(
    private readonly db: Database,
    config: Pick<ApiConfig, 'appOrigin' | 'mail'>,
    options: ReminderServiceOptions = {},
  ) {
    this.mailer = options.mailer ?? createMailer(config.mail);
    this.appOrigin = config.appOrigin;
    this.now = options.now ?? (() => new Date());
  }

  get mailConfigured(): boolean {
    return this.mailer.configured;
  }

  today(): string {
    return shanghaiDate(this.now());
  }

  private async findAccount(accountId: string): Promise<AccountRow | null> {
    const [account] = await this.db.query<AccountRow>(
      'SELECT id,display_name,email,reminder_email FROM vm_account WHERE id=$1',
      [accountId],
    );
    return account ?? null;
  }

  private effectiveEmail(account: AccountRow): {
    email: string | null;
    source: 'custom' | 'account' | null;
  } {
    const custom = account.reminder_email?.trim();
    if (custom) return { email: custom, source: 'custom' };
    const accountEmail = account.email?.trim();
    if (accountEmail) return { email: accountEmail, source: 'account' };
    return { email: null, source: null };
  }

  private async loadArchive(
    accountId: string,
  ): Promise<{ data: ArchiveV2 | null; revision: number }> {
    return this.db.transaction((tx) => readNormalized(tx, accountId));
  }

  private async sentKeys(
    accountId: string,
    keys: string[],
    includeClaimed = false,
  ): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const rows = await this.db.query<{ event_key: string }>(
      includeClaimed
        ? 'SELECT event_key FROM vm_reminder_sent WHERE account_id=$1 AND event_key = ANY($2::text[])'
        : "SELECT event_key FROM vm_reminder_sent WHERE account_id=$1 AND status='sent' AND event_key = ANY($2::text[])",
      [accountId, keys],
    );
    return new Set(rows.map((row) => row.event_key));
  }

  private async releaseStaleClaims(accountId: string): Promise<void> {
    await this.db.query(
      "DELETE FROM vm_reminder_sent WHERE account_id=$1 AND status='claimed' AND claimed_at < now() - interval '15 minutes'",
      [accountId],
    );
  }

  private async logDelivery(
    accountId: string,
    input: {
      kind: 'digest' | 'test';
      recipient: string;
      subject: string;
      transport: string;
      providerId?: string;
      status: 'sent' | 'failed';
      eventKeys: string[];
      error?: string;
    },
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO vm_reminder_delivery_log(account_id,kind,recipient,subject,transport,provider_id,status,event_keys,error)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        accountId,
        input.kind,
        input.recipient,
        input.subject,
        input.transport,
        input.providerId ?? null,
        input.status,
        input.eventKeys,
        input.error ?? null,
      ],
    );
  }

  async getStatus(accountId: string): Promise<ReminderStatus> {
    const account = await this.findAccount(accountId);
    if (!account) throw new ReminderError(404, '账号不存在');
    const archive = await this.loadArchive(accountId);
    const enabled = archive.data?.preferences.reminders.enabled ?? false;
    const days = archive.data?.preferences.reminders.days ?? [];
    const today = this.today();
    const notices = archive.data ? buildDueNotices(archive.data, today) : [];
    const sent = await this.sentKeys(
      accountId,
      notices.map((notice) => notice.eventKey),
    );
    const items: ReminderListItem[] = notices.map((notice) => ({
      ...notice,
      sent: sent.has(notice.eventKey),
    }));
    const recentDeliveries = await this.db.query<DeliveryRow>(
      `SELECT kind,recipient,subject,transport,provider_id AS "providerId",status,event_keys AS "eventKeys",error,created_at::text AS "createdAt"
       FROM vm_reminder_delivery_log WHERE account_id=$1 ORDER BY created_at DESC,id DESC LIMIT 20`,
      [accountId],
    );
    const effective = this.effectiveEmail(account);
    return {
      transport: this.mailer.transport,
      configured: this.mailer.configured,
      enabled,
      days,
      timezone: REMINDER_TIMEZONE,
      today,
      email: effective.email,
      emailSource: effective.source,
      accountEmail: account.email,
      customEmail: account.reminder_email,
      items,
      pendingCount: items.filter((item) => !item.sent).length,
      recentDeliveries,
    };
  }

  async updateSettings(accountId: string, input: unknown): Promise<ReminderStatus> {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new ReminderError(400, '无效的提醒设置');
    const body = input as Record<string, unknown>;
    const enabled =
      body.enabled === undefined
        ? undefined
        : typeof body.enabled === 'boolean'
          ? body.enabled
          : (() => {
              throw new ReminderError(400, 'enabled 必须是布尔值');
            })();
    const days = body.days === undefined ? undefined : normalizeDays(body.days);
    const email = body.email === undefined ? undefined : normalizeEmail(body.email);

    await this.db.transaction(async (tx) => {
      const [account] = await tx.query<{ id: string }>(
        'SELECT id FROM vm_account WHERE id=$1 FOR UPDATE',
        [accountId],
      );
      if (!account) throw new ReminderError(404, '账号不存在');
      if (enabled !== undefined || days !== undefined) {
        const current = await readNormalized(tx, accountId);
        if (!current.data) throw new ReminderError(409, '账号还没有可更新的档案');
        const previous = current.data.preferences.reminders;
        const reminders = {
          enabled: enabled ?? previous.enabled,
          days: days ?? previous.days,
        };
        const revision = current.revision + 1;
        await writeNormalized(
          tx,
          accountId,
          {
            ...current.data,
            preferences: { ...current.data.preferences, reminders },
          },
          revision,
        );
        await tx.query(
          'UPDATE vm_archive SET reminders_enabled=$2, revision=$3, updated_at=now() WHERE account_id=$1',
          [accountId, reminders.enabled, revision],
        );
        await tx.query('DELETE FROM vm_reminder_day WHERE account_id=$1', [accountId]);
        for (const day of reminders.days)
          await tx.query(
            'INSERT INTO vm_reminder_day(account_id,days) VALUES($1,$2) ON CONFLICT(account_id,days) DO NOTHING',
            [accountId, day],
          );
      }
      if (email !== undefined)
        await tx.query('UPDATE vm_account SET reminder_email=$2 WHERE id=$1', [accountId, email]);
    });
    return this.getStatus(accountId);
  }

  async sendTest(accountId: string): Promise<{
    sent: true;
    to: string;
    transport: string;
    providerId: string;
    subject: string;
  }> {
    const account = await this.findAccount(accountId);
    if (!account) throw new ReminderError(404, '账号不存在');
    const effective = this.effectiveEmail(account);
    if (!effective.email) throw new ReminderError(400, '请先设置接收提醒的邮箱');
    if (!this.mailer.configured)
      throw new ReminderError(503, '邮件服务尚未配置，请设置 MAIL_TRANSPORT 及对应参数');
    const archive = await this.loadArchive(accountId);
    const notices = archive.data ? buildDueNotices(archive.data, this.today()).slice(0, 5) : [];
    const rendered = renderTestEmail({
      name: account.display_name,
      notices,
      appOrigin: this.appOrigin,
    });
    try {
      const result = await this.mailer.send({
        to: effective.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
      await this.logDelivery(accountId, {
        kind: 'test',
        recipient: effective.email,
        subject: rendered.subject,
        transport: this.mailer.transport,
        providerId: result.id,
        status: 'sent',
        eventKeys: [],
      });
      return {
        sent: true,
        to: effective.email,
        transport: this.mailer.transport,
        providerId: result.id,
        subject: rendered.subject,
      };
    } catch (error: unknown) {
      const message = errorMessage(error);
      await this.logDelivery(accountId, {
        kind: 'test',
        recipient: effective.email,
        subject: rendered.subject,
        transport: this.mailer.transport,
        status: 'failed',
        eventKeys: [],
        error: message,
      }).catch(() => undefined);
      throw new ReminderError(502, `邮件发送失败：${message}`);
    }
  }

  async sendDueForAccount(
    accountId: string,
    options: { dryRun?: boolean } = {},
  ): Promise<ReminderSendResult> {
    const account = await this.findAccount(accountId);
    if (!account) return { status: 'no-account' };
    const archive = await this.loadArchive(accountId);
    if (!archive.data) return { status: 'no-archive' };
    const settings = archive.data.preferences.reminders;
    if (!settings.enabled || settings.days.length === 0) return { status: 'disabled' };
    const effective = this.effectiveEmail(account);
    if (!effective.email) return { status: 'no-email' };
    const notices = buildDueNotices(archive.data, this.today());
    if (notices.length === 0) return { status: 'nothing-due' };
    await this.releaseStaleClaims(accountId);
    const sent = await this.sentKeys(
      accountId,
      notices.map((notice) => notice.eventKey),
      true,
    );
    const pending = notices.filter((notice) => !sent.has(notice.eventKey));
    if (pending.length === 0) return { status: 'nothing-due' };
    if (!this.mailer.configured) return { status: 'not-configured', pendingCount: pending.length };
    if (options.dryRun) return { status: 'dry-run', recipient: effective.email, pending };
    const rendered = renderReminderEmail({
      name: account.display_name,
      notices: pending,
      appOrigin: this.appOrigin,
    });
    const eventKeys = pending.map((notice) => notice.eventKey);
    try {
      await this.db.transaction(async (tx) => {
        for (const notice of pending) {
          const claimed = await tx.query<{ event_key: string }>(
            `INSERT INTO vm_reminder_sent(account_id,event_key,kind,recipient,subject,transport,status,claimed_at)
             VALUES($1,$2,$3,$4,$5,$6,'claimed',now())
             ON CONFLICT(account_id,event_key) DO NOTHING RETURNING event_key`,
            [
              accountId,
              notice.eventKey,
              notice.kind,
              effective.email,
              rendered.subject,
              this.mailer.transport,
            ],
          );
          if (claimed.length === 0) throw new ReminderClaimConflict();
        }
      });
    } catch (error: unknown) {
      if (error instanceof ReminderClaimConflict) return { status: 'nothing-due' };
      throw error;
    }
    try {
      const result = await this.mailer.send({
        to: effective.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
      await this.db.transaction(async (tx) => {
        await tx.query(
          `UPDATE vm_reminder_sent
           SET status='sent', provider_id=$3, subject=$4, transport=$5, recipient=$6
           WHERE account_id=$1 AND event_key = ANY($2::text[]) AND status='claimed'`,
          [
            accountId,
            eventKeys,
            result.id,
            rendered.subject,
            this.mailer.transport,
            effective.email,
          ],
        );
        await tx.query(
          `INSERT INTO vm_reminder_delivery_log(account_id,kind,recipient,subject,transport,provider_id,status,event_keys)
           VALUES($1,'digest',$2,$3,$4,$5,'sent',$6)`,
          [
            accountId,
            effective.email,
            rendered.subject,
            this.mailer.transport,
            result.id,
            eventKeys,
          ],
        );
      });
      return {
        status: 'sent',
        recipient: effective.email,
        count: pending.length,
        eventKeys,
        subject: rendered.subject,
        transport: this.mailer.transport,
        providerId: result.id,
      };
    } catch (error: unknown) {
      const message = errorMessage(error);
      await this.db
        .query(
          "DELETE FROM vm_reminder_sent WHERE account_id=$1 AND event_key = ANY($2::text[]) AND status='claimed'",
          [accountId, eventKeys],
        )
        .catch(() => undefined);
      await this.logDelivery(accountId, {
        kind: 'digest',
        recipient: effective.email,
        subject: rendered.subject,
        transport: this.mailer.transport,
        status: 'failed',
        eventKeys,
        error: message,
      }).catch(() => undefined);
      return {
        status: 'failed',
        recipient: effective.email,
        pendingCount: pending.length,
        error: message,
      };
    }
  }

  async runAllDue(options: { dryRun?: boolean } = {}): Promise<ReminderRunSummary> {
    const accounts = await this.db.query<{ id: string }>('SELECT id FROM vm_account ORDER BY id');
    const summary: ReminderRunSummary = {
      checked: accounts.length,
      sent: 0,
      notices: 0,
      skipped: 0,
      failed: 0,
      results: [],
    };
    for (const account of accounts) {
      const result = await this.sendDueForAccount(account.id, options);
      if (result.status === 'sent') {
        summary.sent += 1;
        summary.notices += result.count;
      } else if (result.status === 'failed') {
        summary.failed += 1;
      } else {
        summary.skipped += 1;
      }
      summary.results.push({
        accountId: account.id,
        status: result.status,
        ...(result.status === 'sent' ? { count: result.count } : {}),
        ...(result.status === 'failed' ? { error: result.error } : {}),
      });
    }
    return summary;
  }
}
