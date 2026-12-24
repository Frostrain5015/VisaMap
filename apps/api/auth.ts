import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { ApiConfig } from './config';
import type { Database } from './database';
import type { AccountUser } from '../../src/accountTypes';

export const token = (): string => randomBytes(32).toString('base64url');
export const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
export function matches(a: string, b: string): boolean {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
interface LoginTransaction {
  verifier: string;
  nonce: string;
}
interface SessionRow {
  account_id: string;
  csrf_token: string;
  display_name: string;
  email: string | null;
}
export interface AuthSession {
  user: AccountUser;
  csrfToken: string;
}

export class Authentication {
  private readonly jwks;
  readonly callbackUrl: string;
  constructor(
    private readonly db: Database,
    private readonly config: ApiConfig,
  ) {
    this.jwks = createRemoteJWKSet(new URL('/oauth/jwks', config.issuer), {
      timeoutDuration: 10_000,
    });
    this.callbackUrl = `${config.appOrigin}/api/auth/callback`;
  }
  async begin(): Promise<{ url: string; browserToken: string }> {
    if (!this.config.clientSecret) throw new Error('Authentication is not configured');
    const state = token(),
      browserToken = token(),
      verifier = token(),
      nonce = token();
    await this.db.transaction(async (tx) => {
      await tx.query('DELETE FROM vm_oidc_transaction WHERE expires_at <= now()');
      await tx.query('DELETE FROM vm_session WHERE expires_at <= now()');
      await tx.query(
        `INSERT INTO vm_oidc_transaction(state_hash,browser_hash,verifier,nonce,expires_at)
        VALUES($1,$2,$3,$4,now()+interval '10 minutes')`,
        [hash(state), hash(browserToken), verifier, nonce],
      );
    });
    const url = new URL('/oauth/authorize', this.config.issuer);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      response_type: 'code',
      scope: 'openid profile email',
      redirect_uri: this.callbackUrl,
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString();
    return { url: url.toString(), browserToken };
  }
  async finish(
    state: string,
    browserToken: string,
    code: string,
  ): Promise<{ sessionToken: string; expiresAt: number }> {
    if (!state || state.length > 256 || !browserToken || !code || code.length > 1024)
      throw new Error('Invalid callback');
    const [transaction] = await this.db.query<LoginTransaction>(
      `DELETE FROM vm_oidc_transaction
      WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING verifier,nonce`,
      [hash(state), hash(browserToken)],
    );
    if (!transaction) throw new Error('Expired or mismatched login');
    const response = await fetch(`${this.config.issuer}/oauth/token`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.callbackUrl,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code_verifier: transaction.verifier,
      }),
    });
    if (!response.ok) throw new Error('Token exchange failed');
    const result: unknown = await response.json();
    if (
      !result ||
      typeof result !== 'object' ||
      !('id_token' in result) ||
      typeof result.id_token !== 'string' ||
      !('access_token' in result) ||
      typeof result.access_token !== 'string'
    )
      throw new Error('Missing identity token');
    const { payload } = await jwtVerify(result.id_token, this.jwks, {
      issuer: this.config.issuer,
      audience: this.config.clientId,
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp', 'iat', 'nonce', 'at_hash'],
      maxTokenAge: '5 minutes',
    });
    const now = Math.floor(Date.now() / 1000);
    if (
      !payload.sub ||
      payload.sub.length > 255 ||
      payload.nonce !== transaction.nonce ||
      !payload.exp ||
      !payload.iat ||
      payload.iat > now + 30 ||
      (payload.azp !== undefined && payload.azp !== this.config.clientId) ||
      (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== this.config.clientId)
    )
      throw new Error('Invalid identity claims');
    const atHash = createHash('sha256')
      .update(result.access_token)
      .digest()
      .subarray(0, 16)
      .toString('base64url');
    if (typeof payload.at_hash !== 'string' || !matches(payload.at_hash, atHash))
      throw new Error('Invalid access token binding');
    const subject = payload.sub;
    const displayName =
      typeof payload.preferred_username === 'string'
        ? payload.preferred_username.slice(0, 160)
        : 'Frost ID 用户';
    const email =
      payload.email_verified === true && typeof payload.email === 'string'
        ? payload.email.slice(0, 320)
        : null;
    const sessionToken = token(),
      expiresAt = Math.min(payload.exp, now + 3600);
    await this.db.transaction(async (tx) => {
      const [account] = await tx.query<{ id: string }>(
        `INSERT INTO vm_account(id,issuer,subject,display_name,email)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(issuer,subject) DO UPDATE SET
        display_name=excluded.display_name,email=excluded.email RETURNING id`,
        [randomUUID(), this.config.issuer, subject, displayName, email],
      );
      await tx.query(
        `INSERT INTO vm_session(token_hash,account_id,csrf_token,expires_at)
        VALUES($1,$2,$3,to_timestamp($4))`,
        [hash(sessionToken), account.id, token(), expiresAt],
      );
    });
    return { sessionToken, expiresAt };
  }
  async session(raw: string | undefined): Promise<AuthSession | null> {
    if (!raw || raw.length > 256) return null;
    const [row] = await this.db.query<SessionRow>(
      `SELECT s.account_id,s.csrf_token,a.display_name,a.email
      FROM vm_session s JOIN vm_account a ON a.id=s.account_id WHERE token_hash=$1 AND expires_at>now()`,
      [hash(raw)],
    );
    return row
      ? {
          user: {
            id: row.account_id,
            displayName: row.display_name,
            ...(row.email ? { email: row.email } : {}),
          },
          csrfToken: row.csrf_token,
        }
      : null;
  }
  async logout(raw: string | undefined): Promise<void> {
    if (raw) await this.db.query('DELETE FROM vm_session WHERE token_hash=$1', [hash(raw)]);
  }
}
