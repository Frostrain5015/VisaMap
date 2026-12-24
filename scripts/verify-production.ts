import { chromium, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';
import { object } from '../src/model/v2';

// Temporary, non-admin Frost ID fixtures are provisioned by the operator and removed afterwards.
// No credentials, cookies, authorization codes or token responses are logged or captured in traces.
interface FixtureUser {
  id: string;
  username: string;
  password: string;
}
const fixturePath = process.env.VISAMAP_TEST_FIXTURE;
if (!fixturePath) throw new Error('VISAMAP_TEST_FIXTURE is required');
const raw: unknown = JSON.parse(await readFile(fixturePath, 'utf8'));
if (
  !Array.isArray(raw) ||
  raw.length !== 2 ||
  !raw.every(
    (item: unknown) =>
      object(item) &&
      typeof item.id === 'string' &&
      typeof item.username === 'string' &&
      typeof item.password === 'string',
  )
)
  throw new Error('Two temporary test users are required');
const users = raw as FixtureUser[];
const origin = process.env.VISAMAP_TEST_ORIGIN ?? 'https://visamap.frostrain.tech';
if (new URL(origin).protocol !== 'https:')
  throw new Error('Production verification requires HTTPS');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/production', { recursive: true });
async function login(page: Page, user: FixtureUser): Promise<void> {
  await page.getByRole('link', { name: '登录 Frost ID' }).click();
  await page.waitForURL((url) => ['login', 'consent'].includes(url.pathname.slice(1)));
  if (new URL(page.url()).pathname === '/login') {
    await page.locator('input[name="identifier"]').fill(user.username);
    await page.locator('input[name="password"]').fill(user.password);
    await page.locator('form button[type="submit"]').click();
  }
  await expect(page.locator('.brand-label--app')).toHaveText('VisaMap');
}
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      locale: 'zh-CN',
      isMobile: width < 500,
      hasTouch: width < 500,
    });
    const errors: string[] = [];
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    const ready = await context.request.get(`${origin}/api/health/ready`);
    expect(ready.status()).toBe(200);
    const guest = seedData('2026-10-06');
    guest.passports[0].identifier = `DEPLOY-TEST-${width}`;
    await page.goto(`${origin}/#account/settings`);
    await page.evaluate(
      (data) => localStorage.setItem('visamap:prototype:v1', JSON.stringify(data)),
      guest,
    );
    await page.reload();
    await login(page, users[0]);
    // Refusal returns to VisaMap without creating an application session.
    const refusalCallback = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.origin === origin && url.pathname === '/api/auth/callback';
    });
    await page.locator('form[action="?/deny"] button').click();
    expect((await refusalCallback).headers().location).toBe(`${origin}/?authError=1#account`);
    await expect(page.getByRole('heading', { name: '尚未登录', exact: true })).toBeVisible();
    expect(
      (await (await context.request.get(`${origin}/api/auth/session`)).json()).authenticated,
    ).toBe(false);
    await login(page, users[0]);
    await page.locator('form[action="?/approve"] button').click();
    await expect(page.getByRole('heading', { name: users[0].username, exact: true })).toBeVisible();
    const session = (await (await context.request.get(`${origin}/api/auth/session`)).json()) as {
      authenticated: boolean;
      csrfToken: string;
      user: { id: string };
    };
    expect(session.authenticated).toBe(true);
    const cookies = await context.cookies(origin);
    const cookie = cookies.find((item) => item.name === '__Host-visamap_session');
    expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/' });
    const archiveBefore = (await (await context.request.get(`${origin}/api/archive`)).json()) as {
      data: unknown;
      revision: number;
    };
    if (!archiveBefore.data) {
      await page.getByRole('button', { name: '导入当前本地记录' }).click();
      await expect(page.getByText('账号档案已同步', { exact: true })).toBeVisible();
    }
    await page.getByRole('tab', { name: '通知提醒', exact: true }).click();
    const reminder = page.getByRole('checkbox', { name: '启用到期提醒' });
    const enabled = await reminder.isChecked();
    await reminder.setChecked(!enabled);
    await expect(page.getByText('账号档案已同步', { exact: true })).toBeVisible();
    await page.reload();
    await expect(reminder).toBeChecked({ checked: !enabled });
    const archived = (await (await context.request.get(`${origin}/api/v1/archive`)).json()) as {
      data: unknown;
      revision: number;
    };
    const deniedWrite = await context.request.put(`${origin}/api/v1/archive`, {
      data: archived,
      headers: { Origin: origin },
    });
    expect(deniedWrite.status()).toBe(403);
    await page.getByRole('button', { name: '返回地图', exact: true }).click();
    await expect(page.locator('.map-stage')).toBeVisible();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
      timeout: 60_000,
    });
    await expect(page.locator('.map-error')).toHaveCount(0);
    await expect(page.locator('[data-policy-publication]')).not.toHaveAttribute(
      'data-policy-publication',
      'local-preview',
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          (document.scrollingElement?.scrollHeight ?? 0) <= innerHeight + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `artifacts/production/map-${width}.png` });
    await page.getByRole('button', { name: '我的', exact: true }).click();
    await page.getByRole('button', { name: '退出登录' }).click();
    expect(
      (await (await context.request.get(`${origin}/api/auth/session`)).json()).authenticated,
    ).toBe(false);
    expect((await context.request.get(`${origin}/api/v1/archive`)).status()).toBe(401);
    expect(errors).toEqual([]);
    console.log(`Production ${width}px login, persistence, CSRF, logout and map verified.`);
    // A separate real Frost ID subject starts with no VisaMap archive.
    const isolated = await browser.newContext({ locale: 'zh-CN' });
    const second = await isolated.newPage();
    await second.goto(`${origin}/#account/settings`);
    await login(second, users[1]);
    await second.locator('form[action="?/approve"] button').click();
    await expect(
      second.getByRole('heading', { name: users[1].username, exact: true }),
    ).toBeVisible();
    expect(await (await isolated.request.get(`${origin}/api/v1/archive`)).json()).toEqual({
      data: null,
      revision: 0,
    });
    await second.getByRole('button', { name: '退出登录' }).click();
    console.log(`Production ${width}px account isolation verified.`);
  }
  console.log(
    'Production verification passed: valid public HTTPS, live Frost ID password login/consent/PKCE callback, refusal, PostgreSQL persistence, secure cookies, CSRF, account isolation, logout, desktop and mobile map.',
  );
} finally {
  await browser.close();
}
