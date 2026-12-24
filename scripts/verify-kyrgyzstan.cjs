const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const output = path.resolve('artifacts/kyrgyzstan');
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
        await page.getByLabel('搜索国家或地区').fill('吉尔吉斯斯坦');
        if (width === 390) {
          const toggle = page.locator('.mobile-list-toggle');
          if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
        }
        await page.getByRole('button', { name: '查看吉尔吉斯斯坦详情', exact: true }).click();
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
      await setTrip('2026-11-30');
      await expect(detail.getByTestId('missing-credential')).toContainText('TS类');
      await expect(detail.getByTestId('missing-credential')).toContainText(
        '出发前在线申请电子签证',
      );
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('KG:J');
      await expect(page.getByRole('dialog')).toContainText('不适用于普通旅游');
      await page.getByLabel('签证类型', { exact: true }).selectOption('KG:TS');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('30');
      await page.getByLabel('签证生效日').fill('2026-11-01');
      await page.getByLabel('签证到期日').fill('2026-11-30');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('TS类旅游签证');
      await expect(page.locator('.country-marker[data-country="KG"]')).toHaveAttribute(
        'data-status',
        'owned',
      );
      await setTrip('2026-12-01');
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await expect(detail.locator('.credential-visa-block')).toContainText('最多允许停留30天');
      await setTrip('2026-11-07');
      await detail
        .getByTestId('alternative-credential')
        .filter({ hasText: '美国' })
        .getByRole('button')
        .click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('US:B1/B2');
      await page.getByLabel('签证生效日').fill('2016-11-01');
      await page.getByLabel('签证到期日').fill('2026-11-01');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      const foreign = detail.locator('.credential-visa-block').filter({ hasText: '美国B1/B2' });
      await expect(foreign).toContainText('玛纳斯国际机场');
      await expect(foreign).toContainText('间隔21天');
      await expect(foreign).toContainText('本次入境最多允许停留 7 天');
      await foreign.getByRole('button').click();
      await page.getByLabel('签证生效日').fill('2024-11-01');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(foreign).toContainText('原始签发期限超过3年');
      await expect(foreign).not.toContainText('签证有效');
      await page.screenshot({ path: path.join(output, `original-term-${width}.png`) });
      await context.close();
    }
    console.log(
      'Kyrgyzstan desktop/mobile passed: TS/J distinction, tourism duration, application ownership, foreign visa original term and failure reasons.',
    );
  } finally {
    await browser.close();
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
