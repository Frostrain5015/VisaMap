export type MailTransportName = 'disabled' | 'log' | 'resend' | 'webhook' | 'smtp';

export interface MailConfig {
  transport: MailTransportName;
  from: string;
  replyTo?: string;
  resendApiKey?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    rejectUnauthorized: boolean;
  };
}

export interface ApiConfig {
  production: boolean;
  port: number;
  appOrigin: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  databaseUrl?: string;
  dataDir: string;
  mail?: MailConfig;
  cronSecret?: string;
  reminderScheduler?: boolean;
  reminderHour?: number;
}

const MAIL_TRANSPORTS: readonly MailTransportName[] = [
  'disabled',
  'log',
  'resend',
  'webhook',
  'smtp',
];

function readMailConfig(env: NodeJS.ProcessEnv): MailConfig {
  const rawTransport = (env.MAIL_TRANSPORT ?? 'disabled').trim().toLowerCase();
  if (!MAIL_TRANSPORTS.includes(rawTransport as MailTransportName))
    throw new Error('MAIL_TRANSPORT must be one of disabled, log, resend, webhook, smtp');
  const transport = rawTransport as MailTransportName;
  const mail: MailConfig = {
    transport,
    from: (env.MAIL_FROM ?? 'VisaMap <no-reply@visamap.local>').trim(),
    ...(env.MAIL_REPLY_TO?.trim() ? { replyTo: env.MAIL_REPLY_TO.trim() } : {}),
  };
  if (!mail.from) throw new Error('MAIL_FROM cannot be empty');
  if (transport === 'resend') {
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) throw new Error('MAIL_TRANSPORT=resend requires RESEND_API_KEY');
    mail.resendApiKey = apiKey;
  }
  if (transport === 'webhook') {
    const webhookUrl = env.MAIL_WEBHOOK_URL?.trim();
    if (!webhookUrl) throw new Error('MAIL_TRANSPORT=webhook requires MAIL_WEBHOOK_URL');
    const parsed = new URL(webhookUrl);
    if (!['http:', 'https:'].includes(parsed.protocol))
      throw new Error('MAIL_WEBHOOK_URL must use http or https');
    mail.webhookUrl = webhookUrl;
    if (env.MAIL_WEBHOOK_SECRET?.trim()) mail.webhookSecret = env.MAIL_WEBHOOK_SECRET.trim();
  }
  if (transport === 'smtp') {
    const host = env.SMTP_HOST?.trim();
    if (!host) throw new Error('MAIL_TRANSPORT=smtp requires SMTP_HOST');
    const secureRaw = env.SMTP_SECURE?.trim().toLowerCase();
    const secure = secureRaw === 'true' || secureRaw === '1';
    const port = Number(env.SMTP_PORT ?? (secure ? 465 : 587));
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error('SMTP_PORT must be a valid port');
    const rejectRaw = env.SMTP_REJECT_UNAUTHORIZED?.trim().toLowerCase();
    const user = env.SMTP_USER?.trim();
    const pass = env.SMTP_PASS;
    if ((user && !pass) || (!user && pass))
      throw new Error('SMTP_USER and SMTP_PASS must be configured together');
    mail.smtp = {
      host,
      port,
      secure,
      rejectUnauthorized: !(rejectRaw === 'false' || rejectRaw === '0'),
      ...(user ? { user } : {}),
      ...(pass ? { pass } : {}),
    };
  }
  return mail;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const production = env.NODE_ENV === 'production';
  const appOrigin = new URL(env.VISAMAP_APP_URL ?? 'http://localhost:5173').origin;
  const issuer = env.FROST_ID_ISSUER ?? 'https://frostrain.tech';
  if (new URL(issuer).origin !== issuer) throw new Error('FROST_ID_ISSUER must be an origin');
  if (production && (!appOrigin.startsWith('https:') || !issuer.startsWith('https:')))
    throw new Error('Production authentication requires HTTPS');
  if (production && (!env.DATABASE_URL || !env.FROST_ID_CLIENT_SECRET))
    throw new Error('Production requires DATABASE_URL and FROST_ID_CLIENT_SECRET');
  const port = Number(env.VISAMAP_API_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API port');
  const reminderHour = Number(env.REMINDER_HOUR ?? 9);
  if (!Number.isInteger(reminderHour) || reminderHour < 0 || reminderHour > 23)
    throw new Error('REMINDER_HOUR must be an integer between 0 and 23');
  const mail = readMailConfig(env);
  return {
    production,
    port,
    appOrigin,
    issuer,
    clientId: env.FROST_ID_CLIENT_ID ?? 'visamap-client',
    clientSecret: env.FROST_ID_CLIENT_SECRET ?? '',
    databaseUrl: env.DATABASE_URL,
    dataDir: env.VISAMAP_DATA_DIR ?? '.local/visamap-db',
    mail,
    cronSecret: env.REMINDER_CRON_SECRET?.trim() ?? '',
    reminderScheduler: !['false', '0'].includes(
      (env.REMINDER_SCHEDULER ?? '').trim().toLowerCase(),
    ),
    reminderHour,
  };
}
