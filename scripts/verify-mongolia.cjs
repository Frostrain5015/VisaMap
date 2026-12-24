const { chromium, expect } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        isMobile: width === 390,
        hasTouch: width === 390,
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date('2026-10-04T04:00:00Z'));
      await page.goto('http://127.0.0.1:5173');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const conditions = page.getByRole('button', { name: /查询条件/ });
      const trip = async (end, nonTourism = false) => {
        if (width === 390 && (await conditions.getAttribute('aria-expanded')) !== 'true')
          await conditions.click();
        await page.getByLabel('预计入境日').fill('2026-11-01');
        await page.getByLabel('预计离境日').fill(end);
        await page.getByLabel('旅行目的').selectOption(nonTourism ? 'other' : 'tourism');
        if (width === 390) await conditions.click();
      };
      const open = async () => {
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page.getByRole('button', { name: '查看蒙古详情', exact: true }).click();
      };
      await trip('2026-11-30');
      await page.getByLabel('搜索国家或地区').fill('蒙古');
      await open();
      const detail = page.getByTestId('destination-detail');
      const add = async (type, days) => {
        await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
        await page.getByLabel('签证类型', { exact: true }).selectOption(type);
        await expect(page.getByLabel('允许入境次数')).toHaveValue('single');
        await expect(page.getByLabel('单次可停留天数')).toHaveValue('');
        await page.getByLabel('签证生效日').fill('2026-06-04');
        await expect(page.getByLabel('签证到期日')).toHaveValue('2026-11-01');
        await page.getByLabel('签证到期日').fill('2026-11-02');
        await page.getByLabel('签证生效日').fill('2026-06-05');
        await expect(page.getByLabel('签证到期日')).toHaveValue('2026-11-02');
        await page.getByLabel('签证到期日').fill('2026-11-01');
        await page.getByLabel('单次可停留天数').fill(String(days));
        await page.getByRole('button', { name: '保存签证', exact: true }).click();
      };
      await add('MN:K2-EVISA-SINGLE', 30);
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('K2');
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('48小时');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await trip('2026-12-01');
      await open();
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await expect(detail).toContainText('最多允许停留30天');
      await add('MN:K1-EVISA-SINGLE', 10);
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await trip('2026-11-10', true);
      await open();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('K1');
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('无须邀请方');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      console.log(
        `Mongolia ${width}: editable 150-day entry deadline, thirty-day cap and ten-day business path passed`,
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
