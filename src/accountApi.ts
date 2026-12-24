import type { AccountSession, AccountArchive } from './accountTypes';
import type { AppData } from './domain';
import { parseAppData } from './domain';

export class AccountApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
    ...init,
  });
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new AccountApiError('账号服务暂时不可用', response.status);
  }
  if (!response.ok)
    throw new AccountApiError(
      object(value) && typeof value.error === 'string' ? value.error : '账号请求失败',
      response.status,
    );
  return value;
}
export async function fetchSession(): Promise<AccountSession> {
  const v = await request('/auth/session');
  if (object(v) && v.authenticated === false && typeof v.configured === 'boolean')
    return { authenticated: false, configured: v.configured };
  if (
    object(v) &&
    v.authenticated === true &&
    object(v.user) &&
    typeof v.user.id === 'string' &&
    typeof v.user.displayName === 'string' &&
    typeof v.csrfToken === 'string'
  )
    return {
      authenticated: true,
      configured: true,
      csrfToken: v.csrfToken,
      user: {
        id: v.user.id,
        displayName: v.user.displayName,
        ...(typeof v.user.email === 'string' ? { email: v.user.email } : {}),
      },
    };
  throw new Error('账号响应格式无效');
}
function archive(v: unknown): AccountArchive {
  if (
    !object(v) ||
    typeof v.revision !== 'number' ||
    !Number.isSafeInteger(v.revision) ||
    v.revision < 0
  )
    throw new Error('账号档案响应格式无效');
  const data = v.data === null ? null : parseAppData(v.data);
  if (v.data !== null && !data) throw new Error('账号档案格式无效');
  return { data, revision: v.revision };
}
export async function loadArchive(): Promise<AccountArchive> {
  return archive(await request('/archive'));
}
export async function saveArchive(
  data: AppData,
  revision: number,
  csrfToken: string,
): Promise<AccountArchive> {
  return archive(
    await request('/archive', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ data, revision }),
    }),
  );
}
export async function endSession(csrfToken: string): Promise<void> {
  await request('/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } });
}
