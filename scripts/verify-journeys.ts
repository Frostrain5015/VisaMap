import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';
import { readConfig } from '../apps/api/config';
import { openDatabase } from '../apps/api/database';
import { createApp } from '../apps/api/app';

const config = readConfig({
  VISAMAP_DATA_DIR: 'memory://',
  VISAMAP_APP_URL: 'http://127.0.0.1:5197',
});
const db = await openDatabase(config),
  app = createApp(db, config);
const frontend = await createServer({
  server: { host: '127.0.0.1', port: 5197, strictPort: true },
  logLevel: 'error',
});
await frontend.listen();
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
await mkdir('artifacts/journeys', { recursive: true });
try {
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [390, 844],
    [320, 740],
    [1440, 520],
  ].filter(
    ([w, h]) =>
      (!process.argv.includes('--mobile-only') || w < 500) &&
      (!process.argv.includes('--smoke') || (w === 1440 && h === 900)),
  )) {
    const context = await browser.newContext({
        viewport: { width, height },
        isMobile: width < 500,
        hasTouch: width < 500,
        locale: 'zh-CN',
      }),
      page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const response = await app.request(request.url(), {
        method: request.method(),
        headers: request.headers(),
        body: request.postData() ?? undefined,
      });
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body: await response.text(),
      });
    });
    await page.clock.setFixedTime(new Date('2026-10-05T04:00:00Z'));
    const data = seedData('2026-10-05');
    data.passports[0].issuedOn = '2024-01-01';
    data.visas = [
      {
        ...data.visas[0],
        id: 'jp-single',
        typeId: 'JP:短期滞在-观光',
        entries: 'single',
        startsOn: '2026-01-01',
        expiresOn: '2027-01-01',
        maxStay: 30,
        isDemo: false,
      },
    ];
    data.trip = { purpose: 'tourism', startsOn: '2026-11-01', endsOn: '2026-11-07' };
    await page.addInitScript((archive) => {
      if (!localStorage.getItem('visamap:prototype:v1'))
        localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive));
    }, data);
    const openPanel = async (label: string) => {
      const header = page
        .getByRole('complementary', { name: '地图侧栏' })
        .getByRole('button', { name: label, exact: true });
      if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
      await expect(page.locator('.map-panel-card[data-expanded=true]')).toHaveCount(1);
    };
    await page.goto(config.appOrigin);
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('[data-policy-publication]')).not.toHaveAttribute(
      'data-policy-publication',
      'local-preview',
    );
    await expect(page.locator('header.app-header')).toHaveCount(0);
    const surface = await page.getByTestId('world-map').boundingBox();
    expect(surface).toMatchObject({ x: 0, y: 0, width, height });
    await openPanel('查询条件');
    await expect(page.locator('.map-panel-card-body').first()).toBeVisible();
    await expect(page.locator('.map-panel-card-body').last()).toBeHidden();
    await page.getByRole('button', { name: '查询条件', exact: true }).click();
    await expect(page.locator('.map-panel-card[data-expanded=true]')).toHaveCount(0);
    await expect(page.locator('.map-panel-toggle')).toHaveCount(2);
    await page.screenshot({ path: `artifacts/journeys/immersive-${width}x${height}.png` });
    await openPanel('推荐目的地');
    await expect(page.getByTestId('destination-discovery')).toBeVisible();
    await expect(page.getByTestId('destination-detail')).toHaveCount(0);
    expect(await page.locator('.explore-sidebar').getByLabel('目的地列表').count()).toBe(0);
    await expect(page.getByTestId('destination-discovery')).toContainText('小众风景精选');
    expect(
      await page
        .locator('.discovery-card')
        .first()
        .evaluate((el) => el.clientHeight > 100),
    ).toBe(true);
    await page.screenshot({ path: `artifacts/journeys/home-${width}x${height}.png` });
    await page.getByRole('button', { name: '查看日本详情', exact: true }).click();
    const detail = page.getByTestId('destination-detail');
    await expect(detail.locator('.credential-visa-block.usable')).toContainText('签证有效');
    await expect(
      detail.getByRole('button', { name: '录入签证 / 许可', exact: true }),
    ).toBeVisible();
    expect(
      await detail
        .locator('.policy-sources a')
        .evaluateAll((links) =>
          links.every(
            (link) =>
              parseFloat(getComputedStyle(link).fontSize) <= 12 &&
              getComputedStyle(link).display === 'flex',
          ),
        ),
    ).toBe(true);
    await detail.getByRole('button', { name: '记录旅行', exact: true }).click();
    await expect(page.getByLabel('旅行目的地')).toHaveValue('JP');
    await page.getByLabel('旅行入境日').fill('2026-09-01');
    await page.getByLabel('旅行离境日').fill('2026-09-07');
    await page.getByLabel('旅行使用签证').selectOption('jp-single');
    await page.getByLabel('旅行名称').fill('初次遇见东京');
    await page.getByLabel('旅行笔记').fill('秋日街巷，记住这一刻。');
    const textarea = page.getByLabel('旅行笔记');
    expect(
      await textarea.evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          style.display === 'block' && parseFloat(style.borderRadius) >= 7 && el.clientWidth > 200
        );
      }),
    ).toBe(true);
    await page.screenshot({ path: `artifacts/journeys/form-${width}x${height}.png` });
    await page.getByRole('button', { name: '保存旅行', exact: true }).click();
    await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
    await expect(detail.locator('.credential-visa-block')).toContainText(
      '旅行历史显示这张单次签证已用于此前入境',
    );
    await page.getByRole('button', { name: '关闭目的地详情' }).click();
    const nav = page.getByRole('group', { name: '地图模式' });
    await nav.getByRole('button', { name: /旅迹/ }).click();
    await expect(page.locator('.journey-stamp')).toHaveCount(1);
    await expect(page.locator('.journey-number')).toHaveText('01');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-map-mode', 'journeys');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-initial-region', 'asia');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-journey-routes', '0');
    await expect(page.locator('.journey-map-stage .country-marker[data-country=JP]')).toBeVisible();
    await page.getByRole('button', { name: '我的', exact: true }).click();
    await expect(page.getByRole('tab', { name: '证件与签证' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('button', { name: /设为常驻地护照/ }).click();
    await expect(page.locator('.residence-ribbon')).toContainText('常驻地');
    await page.reload();
    await expect(page.locator('.residence-ribbon')).toContainText('常驻地');
    await page.getByRole('button', { name: '返回地图' }).click();
    // Reload restores the account URL; the mode control still opens the integrated atlas.
    await nav.getByRole('button', { name: '我的旅迹', exact: true }).click();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-journey-routes', '1');
    await expect(page.locator('.journey-map-stage .journey-home[data-country=CN]')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `artifacts/journeys/atlas-${width}x${height}.png`,
      fullPage: true,
    });
    await openPanel('目的地印记');
    await page.locator('.journey-stamp').click();
    await expect(page.locator('.journey-journal')).toContainText('日本的旅程');
    await page.getByRole('button', { name: '查看全部', exact: true }).click();
    await expect(page.locator('.journey-note')).toContainText('秋日街巷');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (width >= 761)
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
      ).toBe(true);

    await page.getByRole('button', { name: '删除旅行初次遇见东京' }).click();
    const dialog = page.getByRole('dialog');
    expect(
      await dialog
        .locator('.confirmation-body')
        .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft) >= 18),
    ).toBe(true);
    await dialog.getByRole('button', { name: '删除旅行', exact: true }).click();
    await expect(page.locator('.journey-number')).toHaveText('00');
    await expect(page.locator('.journey-empty-line')).toHaveText('暂无旅行历史。');
    await nav.getByRole('button', { name: /地图/ }).click();
    await openPanel('推荐目的地');
    await page.getByRole('button', { name: '查看日本详情', exact: true }).click();
    await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(1);
    await page.getByRole('button', { name: '关闭目的地详情' }).click();
    await openPanel('查询条件');
    await page.getByLabel('搜索国家或地区').fill('台湾');
    await page.getByRole('button', { name: /查看搜索结果/ }).click();
    await page.getByRole('button', { name: '查看台湾详情', exact: true }).click();
    await detail.getByRole('button', { name: '确认条件', exact: true }).first().click();
    await expect(page.getByRole('dialog').locator('.confirmation-body')).toContainText(
      '必须从中国大陆境外飞往台湾',
    );
    const body = page.getByRole('dialog').locator('.confirmation-body');
    expect(
      await body.evaluate((el) => {
        const s = getComputedStyle(el);
        return (
          parseFloat(s.paddingLeft) >= 18 &&
          parseFloat(getComputedStyle(el.querySelector('p')!).fontSize) <= 14
        );
      }),
    ).toBe(true);
    await page.screenshot({ path: `artifacts/journeys/condition-${width}x${height}.png` });
    await page.getByRole('button', { name: '确认满足', exact: true }).click();
    await page.getByRole('button', { name: '关闭目的地详情' }).click();
    await openPanel('查询条件');
    await page.getByLabel('搜索国家或地区').fill('韩国');
    await page.getByRole('button', { name: /查看搜索结果/ }).click();
    await page.getByRole('button', { name: '查看韩国详情', exact: true }).click();
    const regions = detail.getByRole('region', { name: '分区政策' });
    expect(
      await regions.locator('p').evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeLessThanOrEqual(12);
    expect(
      await regions
        .locator('button')
        .evaluateAll((elements) =>
          elements.every(
            (el) =>
              getComputedStyle(el).display === 'grid' &&
              el.clientHeight >= 44 &&
              el.scrollWidth <= el.clientWidth,
          ),
        ),
    ).toBe(true);
    await regions.getByRole('button', { name: /济州岛/ }).click();
    await expect(detail.getByTestId('missing-credential')).not.toContainText('济州岛旅游签证');
    await detail.getByRole('button', { name: '确认条件', exact: true }).first().click();
    await page.getByRole('button', { name: '确认满足', exact: true }).click();
    await expect(detail.getByTestId('travel-document-path')).toHaveClass(/usable/);
    await expect(detail.getByTestId('missing-credential')).toHaveCount(0);
    await regions.screenshot({ path: `artifacts/journeys/regions-${width}x${height}.png` });
    await expect(
      detail.getByRole('button', { name: '录入签证 / 许可', exact: true }),
    ).toBeVisible();
    await regions.getByRole('button', { name: /韩国其他地区/ }).click();
    await expect(detail.getByTestId('missing-credential')).toHaveCount(1);
    await expect(detail.getByTestId('travel-document-path')).not.toHaveClass(/usable/);
    await page.getByRole('button', { name: '关闭目的地详情' }).click();
    await openPanel('查询条件');
    await page.getByLabel('清空搜索').click();
    await openPanel('推荐目的地');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (width >= 761)
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
      ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `artifacts/journeys/discovery-${width}x${height}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
    await context.close();
    console.log(
      `Passed ${width}x${height}: exclusive floating panels, pinned policy service, history CRUD, derived visa use, styled notes and condition dialog, viewport bounds.`,
    );
  }
} finally {
  await browser.close();
  await frontend.close();
  await db.close();
}
