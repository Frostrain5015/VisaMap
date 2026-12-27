import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { MailConfig } from './config';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailResult {
  id: string;
  transport: string;
}

export class MailNotConfiguredError extends Error {
  constructor() {
    super('邮件服务尚未配置');
    this.name = 'MailNotConfiguredError';
  }
}

export class MailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailDeliveryError';
  }
}

export interface Mailer {
  readonly transport: string;
  readonly configured: boolean;
  send(email: OutgoingEmail): Promise<MailResult>;
}

class DisabledMailer implements Mailer {
  readonly transport = 'disabled';
  readonly configured = false;
  async send(): Promise<MailResult> {
    throw new MailNotConfiguredError();
  }
}

class LogMailer implements Mailer {
  readonly transport = 'log';
  readonly configured = true;
  async send(email: OutgoingEmail): Promise<MailResult> {
    const id = `log-${randomUUID()}`;
    console.info(
      `[VisaMap mail:log] id=${id} to=${email.to} subject=${JSON.stringify(email.subject)} chars=${email.text.length}`,
    );
    return { id, transport: this.transport };
  }
}

class WebhookMailer implements Mailer {
  readonly transport = 'webhook';
  readonly configured = true;
  constructor(
    private readonly url: string,
    private readonly from: string,
    private readonly replyTo: string | undefined,
    private readonly secret: string | undefined,
  ) {}
  async send(email: OutgoingEmail): Promise<MailResult> {
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(this.secret ? { Authorization: `Bearer ${this.secret}` } : {}),
        },
        body: JSON.stringify({
          from: this.from,
          ...(this.replyTo ? { replyTo: this.replyTo } : {}),
          to: email.to,
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
      });
    } catch (error: unknown) {
      throw new MailDeliveryError(
        `邮件 webhook 请求失败：${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      throw new MailDeliveryError(
        `邮件 webhook 返回 ${response.status}${detail ? `：${detail}` : ''}`,
      );
    }
    let id = `webhook-${randomUUID()}`;
    try {
      const result: unknown = await response.json();
      if (result && typeof result === 'object' && 'id' in result && typeof result.id === 'string')
        id = result.id;
    } catch {
      // Some webhook relays return an empty body; the request itself succeeded.
    }
    return { id, transport: this.transport };
  }
}

class ResendMailer implements Mailer {
  readonly transport = 'resend';
  readonly configured = true;
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly replyTo: string | undefined,
  ) {}
  async send(email: OutgoingEmail): Promise<MailResult> {
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          from: this.from,
          ...(this.replyTo ? { reply_to: this.replyTo } : {}),
          to: [email.to],
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
      });
    } catch (error: unknown) {
      throw new MailDeliveryError(
        `Resend 请求失败：${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
    const raw = await response.text().catch(() => '');
    if (!response.ok)
      throw new MailDeliveryError(
        `Resend 返回 ${response.status}${raw ? `：${raw.slice(0, 300)}` : ''}`,
      );
    let id = `resend-${randomUUID()}`;
    try {
      const result = JSON.parse(raw) as unknown;
      if (result && typeof result === 'object' && 'id' in result && typeof result.id === 'string')
        id = result.id;
    } catch {
      // Resend normally returns JSON; keep the local id if parsing fails.
    }
    return { id, transport: this.transport };
  }
}

class SmtpMailer implements Mailer {
  readonly transport = 'smtp';
  readonly configured = true;
  private readonly transporter: Transporter;
  constructor(
    smtp: NonNullable<MailConfig['smtp']>,
    private readonly from: string,
    private readonly replyTo?: string,
  ) {
    this.transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass ?? '' } } : {}),
      tls: { rejectUnauthorized: smtp.rejectUnauthorized },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  }
  async send(email: OutgoingEmail): Promise<MailResult> {
    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to: email.to,
        ...(this.replyTo ? { replyTo: this.replyTo } : {}),
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
      return { id: String(info.messageId ?? `smtp-${randomUUID()}`), transport: this.transport };
    } catch (error: unknown) {
      throw new MailDeliveryError(
        `SMTP 发送失败：${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}

export function createMailer(config?: MailConfig): Mailer {
  if (!config || config.transport === 'disabled') return new DisabledMailer();
  if (config.transport === 'log') return new LogMailer();
  if (config.transport === 'webhook') {
    if (!config.webhookUrl) throw new Error('Mail webhook URL is missing');
    return new WebhookMailer(config.webhookUrl, config.from, config.replyTo, config.webhookSecret);
  }
  if (config.transport === 'resend') {
    if (!config.resendApiKey) throw new Error('Resend API key is missing');
    return new ResendMailer(config.resendApiKey, config.from, config.replyTo);
  }
  if (!config.smtp) throw new Error('SMTP configuration is missing');
  return new SmtpMailer(config.smtp, config.from, config.replyTo);
}
