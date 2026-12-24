import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';
import type { Visa } from '../src/domain';

const frontend = await createServer({
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
  logLevel: 'error',
});
await frontend.listen();
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
await mkdir('artifacts/greenland', { recursive: true });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: width < 500,
      hasTouch: width < 500,
      locale: 'zh-CN',
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { authenticated: false, configured: false } }),
    );
    await page.clock.setFixedTime(new Date('2026-10-04T04:00:00Z'));
    const data = seedData('2026-10-04');
    const ordinary: Visa = {
      ...data.visas[0],
      id: 'sch',
      destination: 'SCH',
      name: '申根C类短期签证',
      typeId: 'SCH:C',
      startsOn: '2026-01-01',
      expiresOn: '2028-01-01',
      maxStay: 90,
      isDemo: false,
    };
    data.visas = [ordinary];
    await page.addInitScript((archive) => {
      if (localStorage.getItem('visamap:prototype:v1') === null)
        localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive));
    }, data);
    await page.goto('http://127.0.0.1:5199');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    const select = async (name: string) => {
      if (width < 500 && (await page.getByTestId('destination-detail').count()))
        await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await page.getByLabel('搜索国家或地区').fill(name);
      await page.getByRole('button', { name: `查看${name}详情`, exact: true }).click();
    };
    await select('格陵兰');
    const detail = page.getByTestId('destination-detail');
    await expect(detail.getByTestId('missing-credential')).toContainText('明确注明适用于格陵兰');
    await expect(detail.locator('.credential-visa-block')).toContainText(
      '普通申根C类签证或D类签证不适用',
    );
    await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
    await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
    await expect(page.getByLabel('签证目的地')).toHaveValue('GL');
    await page.getByLabel('签证类型', { exact: true }).selectOption('GL:SHORT-STAY');
    await page.getByLabel('签证生效日').fill('2026-10-01');
    await page.getByLabel('签证到期日').fill('2027-01-01');
    await page.getByLabel('单次可停留天数').fill('7');
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(detail.locator('.credential-visa-block.usable')).toContainText(
      '格陵兰短期访问签证',
    );
    await expect(detail.locator('.credential-visa-block.usable img')).toHaveAttribute(
      'src',
      '/flags/dk.svg',
    );
    const card: Visa = {
      ...ordinary,
      id: 'card',
      typeId: 'SCH:RESIDENCE-CARD',
      name: '申根国家居留许可',
      issuer: 'FR',
      entryPermission: false,
    };
    data.visas = [card];
    await page.evaluate(
      (archive) => localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive)),
      data,
    );
    await page.reload();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await select('格陵兰');
    await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
    await expect(detail.locator('.credential-visa-block')).toContainText('请确认');
    await detail.locator('.credential-visa-row').click();
    await expect(page.getByLabel('实际签发国家')).toHaveValue('FR');
    await page
      .getByRole('checkbox', {
        name: '已持有有效实体居留卡，且该许可允许进入丹麦（不是D类签证或延期受理凭证）',
      })
      .check();
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(detail.locator('.credential-visa-block.usable')).toContainText('申根国家居留许可');
    await expect(detail.locator('.credential-visa-block.usable img')).toHaveAttribute(
      'src',
      '/flags/fr.svg',
    );
    await expect(detail.locator('.credential-visa-block.usable')).toContainText('90 天');
    await expect(detail.locator('.credential-visa-block.usable')).toContainText('居留证件有效');
    await page.screenshot({ path: `artifacts/greenland/detail-${width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log(
    'Greenland verification passed at 1440/390 px: Schengen exclusion, dedicated visa entry, actual issuer flags, resident-card confirmation and usable styling.',
  );
} finally {
  await browser.close();
  await frontend.close();
}
