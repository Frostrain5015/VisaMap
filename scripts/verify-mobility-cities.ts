import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { readConfig } from '../apps/api/config';
import { openDatabase } from '../apps/api/database';
import { createApp } from '../apps/api/app';
const config = readConfig({
  VISAMAP_DATA_DIR: 'memory://',
  VISAMAP_APP_URL: 'http://127.0.0.1:5198',
});
const db = await openDatabase(config),
  app = createApp(db, config);
const server = await createServer({
  server: { host: '127.0.0.1', port: 5198, strictPort: true },
  logLevel: 'error',
});
await server.listen();
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
await mkdir('artifacts/mobility-cities', { recursive: true });
try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'zh-CN' }),
      page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const response = await app.request(req.url(), {
        method: req.method(),
        headers: req.headers(),
        body: req.postData() ?? undefined,
      });
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body: await response.text(),
      });
    });
    const data = seedData('2026-10-08');
    data.passports[0].issuedOn = '2024-01-01';
    data.defaultPassportId = data.passports[0].id;
    data.visas = [
      {
        ...data.visas[0],
        id: 'japan',
        typeId: 'JP:短期滞在-观光',
        startsOn: '2026-01-01',
        expiresOn: '2027-01-01',
        entries: 'multiple',
        maxStay: 30,
        isDemo: false,
      },
    ];
    data.trip = { purpose: 'tourism', startsOn: '2026-11-01', endsOn: '2026-11-07' };
    data.normalized = migrateArchiveV1(data);
    data.normalized.travelers[0].residenceDocumentId = data.passports[0].id;
    data.normalized.stays = [
      {
        id: 'city-trip',
        travelerId: 'traveler-primary',
        jurisdictionId: 'JP',
        documentId: data.passports[0].id,
        status: 'actual',
        kind: 'visit',
        entryOn: '2026-09-01',
        exitOn: '2026-09-07',
        title: '日本旅行',
        cities: [
          {
            id: 'geonames:1850147',
            name: '东京',
            english: 'Tokyo',
            countryId: 'JP',
            longitude: 139.6917,
            latitude: 35.6895,
          },
        ],
      },
    ];
    await page.addInitScript((archive) => {
      if (!localStorage.getItem('visamap:prototype:v1'))
        localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive));
    }, data);
    await page.goto(config.appOrigin);
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    const open = async (label: string) => {
      const button = page.getByRole('button', { name: label, exact: true });
      if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    };
    await open('查询条件');
    await expect(page.getByRole('region', { name: '证件组合可达性' })).toContainText('目的地可达');
    await page.locator('.mobility-breakdown button').click();
    await expect(page.locator('.mobility-destinations')).toContainText('日本');
    await page.screenshot({ path: `artifacts/mobility-cities/access-${width}.png` });
    await page
      .getByRole('group', { name: '地图模式' })
      .getByRole('button', { name: '我的旅迹', exact: true })
      .click();
    await open('目的地印记');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-journey-cities', '1');
    await page.locator('.journey-city-list button').filter({ hasText: '东京' }).click();
    await expect(page.locator('.journey-journal')).toContainText('东京的旅程');
    await expect(page.getByTestId('world-map')).toHaveAttribute(
      'data-selected-city',
      'geonames:1850147',
    );
    if (width === 1440) {
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: '查看全部', exact: true }).click();
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-selected-city', '');
      const canvas = page.locator('.map-canvas canvas');
      const box = await canvas.boundingBox();
      if (!box) throw new Error('Map canvas is missing');
      await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
      await expect(page.getByTestId('world-map')).toHaveAttribute(
        'data-selected-city',
        'geonames:1850147',
      );
    }
    await page.screenshot({ path: `artifacts/mobility-cities/city-${width}.png` });
    let allowCityLoad = false;
    if (width === 1440)
      await page.route('**/cities/JP.json', async (route) => {
        if (!allowCityLoad) {
          await route.fulfill({ status: 503, body: 'unavailable' });
        } else await route.continue();
      });
    await page.getByRole('button', { name: '编辑旅行日本旅行' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.city-selected')).toContainText('东京');
    if (width === 1440) {
      await expect(dialog.getByRole('alert')).toContainText('城市目录暂时无法加载');
      allowCityLoad = true;
      await dialog.getByRole('button', { name: '重试', exact: true }).click();
    }
    await dialog.getByLabel('搜索到访城市').fill('Osaka');
    await dialog.locator('.city-results button').filter({ hasText: 'Osaka' }).first().click();
    await expect(dialog.locator('.city-selected > span')).toHaveCount(2);
    await dialog.getByRole('button', { name: '保存旅行', exact: true }).click();
    await page.reload();
    await page
      .getByRole('group', { name: '地图模式' })
      .getByRole('button', { name: '我的旅迹', exact: true })
      .click();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-journey-cities', '2');
    await open('目的地印记');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
    console.log(`PASS ${width}px: mobility, city selection/edit/reload, map and overflow`);
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
  await db.close();
}
