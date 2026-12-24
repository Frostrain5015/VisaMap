import { chromium, expect } from '@playwright/test';
import { serve } from '@hono/node-server';
import { createServer as createViteServer } from 'vite';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../apps/api/app';
import { openDatabase } from '../apps/api/database';
import type { ApiConfig } from '../apps/api/config';
import { seedData } from '../src/domain';
import { object, parseArchiveV2 } from '../src/model/v2';

const appOrigin = 'http://127.0.0.1:5197';
const keys = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'ui-key', alg: 'RS256', use: 'sig' };
let subject = 'mobile-user',
  nonce = '',
  challenge = '';
const frost = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', issuer);
  if (url.pathname === '/oauth/jwks') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
    return;
  }
  if (url.pathname === '/oauth/authorize') {
    nonce = url.searchParams.get('nonce')!;
    challenge = url.searchParams.get('code_challenge')!;
    const callback = new URL(url.searchParams.get('redirect_uri')!);
    callback.search = new URLSearchParams({
      state: url.searchParams.get('state')!,
      code: 'ui-code',
    }).toString();
    res.writeHead(302, { Location: callback.toString() });
    res.end();
    return;
  }
  if (url.pathname === '/oauth/token') {
    let body = '';
    for await (const chunk of req) body += chunk.toString();
    const p = new URLSearchParams(body);
    if (
      p.get('client_secret') !== 'ui-secret' ||
      createHash('sha256')
        .update(p.get('code_verifier') ?? '')
        .digest('base64url') !== challenge
    ) {
      res.writeHead(400);
      res.end();
      return;
    }
    const now = Math.floor(Date.now() / 1000),
      access = 'ui-access';
    const id = await new SignJWT({
      nonce,
      at_hash: createHash('sha256').update(access).digest().subarray(0, 16).toString('base64url'),
      preferred_username: subject,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'ui-key' })
      .setIssuer(issuer)
      .setAudience('visamap-client')
      .setSubject(subject)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(keys.privateKey);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id_token: id, access_token: access }));
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise<void>((resolve) => frost.listen(0, '127.0.0.1', resolve));
const address = frost.address();
if (!address || typeof address === 'string') throw new Error('Missing mock issuer port');
const issuer = `http://127.0.0.1:${address.port}`;
const config: ApiConfig = {
  production: false,
  port: 0,
  appOrigin,
  issuer,
  clientId: 'visamap-client',
  clientSecret: 'ui-secret',
  dataDir: 'memory://',
};
const db = await openDatabase(config),
  app = createApp(db, config);
const api = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
await new Promise<void>((resolve) => (api.listening ? resolve() : api.once('listening', resolve)));
const apiAddress = api.address();
if (!apiAddress || typeof apiAddress === 'string') throw new Error('Missing API port');
const apiOrigin = `http://127.0.0.1:${apiAddress.port}`;
const frontend = await createViteServer({
  server: { host: '127.0.0.1', port: 5197, strictPort: true, proxy: { '/api': apiOrigin } },
  logLevel: 'error',
});
await frontend.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/account', { recursive: true });
try {
  for (const width of [1440, 390, 320]) {
    subject = `user-${width}`;
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      hasTouch: width < 500,
      isMobile: width < 500,
      locale: 'zh-CN',
    });
    const errors: string[] = [];
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${appOrigin}/#reminders`);
    await expect(page.getByRole('heading', { name: '我的', exact: true })).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/#account/reminders`);
    await expect(page.getByRole('heading', { name: '通知与到期提醒' })).toBeVisible();
    await expect(page.getByRole('tab', { name: '通知提醒' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const guest = seedData('2026-10-04');
    guest.passports[0].identifier = `GUEST-${width}`;
    await page.evaluate(
      (data) => localStorage.setItem('visamap:prototype:v1', JSON.stringify(data)),
      guest,
    );
    await page.reload();
    await page.getByRole('link', { name: '登录 Frost ID' }).click();
    await expect(page.getByRole('heading', { name: subject, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '导入当前本地记录' })).toBeVisible();
    const initial = await context.request.get(`${apiOrigin}/api/archive`);
    expect(await initial.json()).toEqual({ data: null, revision: 0 });
    await page.getByRole('button', { name: '导入当前本地记录' }).click();
    await expect(page.getByText('账号档案已同步', { exact: true })).toBeVisible();
    const navigation = page.getByRole('group', { name: '地图模式' });
    await page.getByRole('button', { name: '返回地图', exact: true }).click();
    await expect(page.locator('.sidebar-footnote')).toContainText('档案保存至 Frost ID 账号');
    await expect(page.locator('[data-policy-publication]')).not.toHaveAttribute(
      'data-policy-publication',
      'local-preview',
    );
    await navigation.getByRole('button', { name: '我的旅迹', exact: true }).click();
    await expect(page.locator('.journey-number')).toHaveText('00');
    await page
      .getByRole('complementary', { name: '地图侧栏' })
      .getByRole('button', { name: '旅行时间线', exact: true })
      .click();
    await page.getByRole('button', { name: '记录一次旅行', exact: true }).click();
    await page.getByLabel('旅行入境日').fill('2026-09-01');
    await page.getByLabel('旅行离境日').fill('2026-09-07');
    await page.getByLabel('旅行名称').fill(`账号旅行-${width}`);
    await page.getByRole('button', { name: '保存旅行', exact: true }).click();
    await expect
      .poll(async () => (await context.request.get(`${apiOrigin}/api/v1/history`)).json())
      .toMatchObject({
        items: [{ title: `账号旅行-${width}`, jurisdictionId: 'JP' }],
      });
    await page.reload();
    await expect(page.locator('.journey-number')).toHaveText('01');
    await page.getByRole('button', { name: '我的', exact: true }).click();
    await page.getByRole('tab', { name: '证件与签证', exact: true }).click();
    await page.getByRole('button', { name: /设为常驻地护照/ }).click();
    await expect
      .poll(async () => {
        const response = await context.request.get(`${apiOrigin}/api/v1/archive`);
        const body: unknown = await response.json();
        return object(body) ? parseArchiveV2(body.data)?.travelers[0]?.residenceDocumentId : null;
      })
      .toBe(guest.passports[0].id);
    await page.reload();
    await expect(page.locator('.residence-ribbon')).toContainText('常驻地');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `artifacts/account/documents-${width}.png`, fullPage: true });
    await page.getByRole('button', { name: '编辑日本短期滞在旅游签证', exact: true }).click();
    await expect(page.getByRole('dialog').locator('.form-footer')).toContainText(
      '保存至 Frost ID 账号',
    );
    await expect(page.getByRole('dialog')).not.toContainText('仅保存到当前浏览器');
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('tab', { name: '档案设置', exact: true }).click();
    await expect(page.getByRole('button', { name: '导出记录备份', exact: true })).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'account-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(guest)),
    });
    await expect(page.getByRole('dialog')).toContainText(`Frost ID 账号：${subject}`);
    const beforeCancel = await context.request.get(`${apiOrigin}/api/archive`);
    const cancelRevision = ((await beforeCancel.json()) as { revision: number }).revision;
    await page.getByRole('button', { name: '取消', exact: true }).click();
    const afterCancel = await context.request.get(`${apiOrigin}/api/archive`);
    expect(((await afterCancel.json()) as { revision: number }).revision).toBe(cancelRevision);
    await page.getByRole('tab', { name: '通知提醒', exact: true }).click();
    const reminder = page.getByRole('checkbox', { name: '启用到期提醒' });
    await reminder.uncheck();
    await expect(page.getByText('账号档案已同步', { exact: true })).toBeVisible();
    await page.reload();
    await expect(reminder).not.toBeChecked();
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('visamap:prototype:v1')!),
    );
    expect(stored.reminders.enabled).toBe(true);
    expect(stored.passports[0].identifier).toBe(`GUEST-${width}`);
    expect(stored.normalized?.stays?.length ?? 0).toBe(0);
    const dimensions = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
    await page.screenshot({ path: `artifacts/account/user-center-${width}.png`, fullPage: true });
    if (width === 390 || width === 1440) {
      await page.route('**/api/archive', (route) =>
        route.request().method() === 'PUT'
          ? route.fulfill({ status: 503, json: { error: '测试同步中断' } })
          : route.continue(),
      );
      await reminder.check();
      await expect(page.getByText('存在未同步记录', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '退出登录' })).toBeDisabled();
      if (width === 1440) {
        await page.setViewportSize({ width, height: 520 });
        await page.getByRole('button', { name: '返回地图', exact: true }).click();
        await navigation.getByRole('button', { name: '探索地图', exact: true }).click();
        await expect(page.locator('.account-sync-banner.error')).toBeVisible();
        await expect(page.locator('.map-stage')).toBeVisible();
        const layout = await page.evaluate(() => ({
          scroll: document.scrollingElement?.scrollHeight ?? 0,
          height: innerHeight,
          bottom: document.querySelector('.map-stage')!.getBoundingClientRect().bottom,
        }));
        expect(layout.scroll).toBeLessThanOrEqual(layout.height + 1);
        expect(Math.abs(layout.bottom - layout.height)).toBeLessThanOrEqual(1);
        await page.getByRole('button', { name: '我的', exact: true }).click();
        await page.getByRole('tab', { name: '通知提醒', exact: true }).click();
        await page.setViewportSize({ width, height: 900 });
      }
      await page.unroute('**/api/archive');
      await page.getByRole('button', { name: '重试同步' }).click();
      await expect(page.getByText('账号档案已同步', { exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: '退出登录' }).click();
    await expect(page.getByRole('heading', { name: '尚未登录' })).toBeVisible();
    await page.getByRole('tab', { name: '通知提醒', exact: true }).click();
    await expect(reminder).toBeChecked();
    // Another subject gets an empty account even with the same browser guest archive.
    subject = `second-${width}`;
    await page.getByRole('link', { name: '登录 Frost ID' }).click();
    await expect(page.getByRole('heading', { name: subject, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '导入当前本地记录' })).toBeVisible();
    const second = await context.request.get(`${apiOrigin}/api/archive`);
    expect(await second.json()).toEqual({ data: null, revision: 0 });
    if (width === 390) {
      await page.route('**/api/archive', (route) =>
        route.fulfill({ status: 503, json: { error: '测试加载中断' } }),
      );
      await page.reload();
      await expect(page.getByRole('button', { name: '重新加载账号档案' })).toBeVisible();
      await expect(page.getByRole('button', { name: '导入当前本地记录' })).toHaveCount(0);
      await page.unroute('**/api/archive');
      await page.getByRole('button', { name: '重新加载账号档案' }).click();
      await expect(page.getByRole('button', { name: '导入当前本地记录' })).toBeVisible();
    }
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log(
    'Account verification passed: real local OIDC/PKCE round trip, explicit migration, versioned policy service, account travel history persistence and reload, reminder sync, guest preservation, logout and account isolation at 1440/390/320 px.',
  );
} finally {
  await browser.close();
  await frontend.close();
  await db.close();
  await new Promise<void>((resolve) => api.close(() => resolve()));
  await new Promise<void>((resolve) => frost.close(() => resolve()));
}
