export interface ApiConfig {
  production: boolean;
  port: number;
  appOrigin: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  databaseUrl?: string;
  dataDir: string;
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
  return {
    production,
    port,
    appOrigin,
    issuer,
    clientId: env.FROST_ID_CLIENT_ID ?? 'visamap-client',
    clientSecret: env.FROST_ID_CLIENT_SECRET ?? '',
    databaseUrl: env.DATABASE_URL,
    dataDir: env.VISAMAP_DATA_DIR ?? '.local/visamap-db',
  };
}
