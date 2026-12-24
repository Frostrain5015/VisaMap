const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const output = path.resolve('artifacts/georgia');
  await fs.mkdir(output, { recursive: true });
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        isMobile: width === 390,
        hasTouch: width === 390,
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date('2026-10-04T04:00:00Z'));
      await page.goto('http://127.0.0.1:5173/');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const detail = page.getByTestId('destination-detail');
      const select = async () => {
        await page.getByLabel('搜索国家或地区').fill('格鲁吉亚');
        if (width === 390) {
          const toggle = page.locator('.mobile-list-toggle');
          if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
        }
        await page.getByRole('button', { name: '查看格鲁吉亚详情', exact: true }).click();
      };
      const setTrip = async (end) => {
        if (await detail.count())
          await page.getByRole('button', { name: '关闭目的地详情' }).click();
        const conditions = page.getByRole('button', { name: /查询条件/ });
        if (width === 390 && (await conditions.getAttribute('aria-expanded')) !== 'true')
          await conditions.click();
        await page.getByLabel('预计离境日').fill(end);
        await page.getByLabel('预计入境日').fill('2026-11-01');
        if (width === 390) await conditions.click();
        await select();
      };
      await setTrip('2027-01-29');
      await expect(detail).toContainText('30000格鲁吉亚拉里');
      const schengen = detail
        .getByTestId('alternative-credential')
        .filter({ hasText: '申根成员国' });
      await expect(schengen.locator('img')).toHaveAttribute('src', '/flags/eu.svg');
      await detail
        .getByTestId('alternative-credential')
        .filter({ hasText: '美国' })
        .getByRole('button')
        .click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('US:B1/B2');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await page.getByLabel('签证到期日').fill('2026-11-01');
      await page.getByLabel('单次可停留天数').fill('7');
      await page.getByLabel('允许入境次数').selectOption('single');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('签证临近过期');
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '本次入境最多允许停留 90 天',
      );
      await expect(page.locator('.country-marker[data-country="GE"]')).toHaveAttribute(
        'data-status',
        'owned',
      );
      await page.screenshot({ path: path.join(output, `us-entry-date-${width}.png`) });
      await setTrip('2027-01-30');
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await expect(detail.locator('.credential-visa-block')).toContainText(
        '超过本条豁免允许的90天',
      );
      await expect(detail.locator('.credential-visa-block')).not.toContainText('签证有效');
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('GE:D3');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('90');
      await expect(page.getByLabel('允许入境次数')).toHaveValue('multiple');
      await page.getByRole('button', { name: '关闭弹窗' }).click();
      await context.close();
    }
    console.log(
      'Georgia desktop/mobile passed: alternative flags, entry-day expiry, ninety-day ceiling, failure reasons and local study defaults.',
    );
  } finally {
    await browser.close();
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
