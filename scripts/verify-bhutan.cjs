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
      const setTrip = async (endsOn) => {
        if (width === 390 && (await conditions.getAttribute('aria-expanded')) !== 'true')
          await conditions.click();
        await page.getByLabel('预计入境日').fill('2026-11-01');
        await page.getByLabel('预计离境日').fill(endsOn);
        if (width === 390) await conditions.click();
      };
      const open = async () => {
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page.getByRole('button', { name: '查看不丹详情', exact: true }).click();
      };
      await setTrip('2026-11-08');
      await page.getByLabel('搜索国家或地区').fill('不丹');
      await open();
      const detail = page.getByTestId('destination-detail');
      await expect(detail).toContainText('计划离境不丹后至少仍有效6个月');
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      const types = page.getByLabel('签证类型', { exact: true });
      await types.selectOption('BT:TOURIST');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('');
      await page.getByLabel('签证生效日').fill('2026-11-01');
      await page.getByLabel('签证到期日').fill('2027-02-28');
      await page.getByLabel('单次可停留天数').fill('120');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '不丹旅游电子签证',
      );
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('导游');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2027-01-30');
      await open();
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await expect(detail).toContainText('最多允许停留90天');
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await types.selectOption('BT:STUDY');
      await page.getByLabel('签证生效日').fill('2026-11-01');
      await page.getByLabel('签证到期日').fill('2027-02-28');
      await page.getByLabel('单次可停留天数').fill('120');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      if (width === 390) await conditions.click();
      await page.getByLabel('旅行目的').selectOption('other');
      if (width === 390) await conditions.click();
      await open();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '不丹课程学习签证',
      );
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('学生卡');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      console.log(
        `Bhutan ${width}: advance visa, note ownership, tourist cap and study path verified`,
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
