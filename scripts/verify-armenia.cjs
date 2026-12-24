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
      await page.goto('http://127.0.0.1:5173/');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      if (width === 390) {
        const conditions = page.getByRole('button', { name: /查询条件/ });
        if ((await conditions.getAttribute('aria-expanded')) !== 'true') await conditions.click();
      }
      await page.getByLabel('预计离境日').fill('2027-01-29');
      await page.getByLabel('预计入境日').fill('2026-11-01');
      if (width === 390) {
        await page.getByRole('button', { name: /查询条件/ }).click();
      }
      await page.getByLabel('搜索国家或地区').fill('亚美尼亚');
      if (width === 390) {
        const list = page.locator('.mobile-list-toggle');
        if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
      }
      await page.getByRole('button', { name: '查看亚美尼亚详情', exact: true }).click();
      const detail = page.getByTestId('destination-detail');
      await expect(detail).toContainText('本次入境最多允许停留 90 天');
      await expect(detail.locator('.credential-policy-list')).toContainText(
        '每180天累计停留不超过90天',
      );
      await expect(detail).not.toContainText('注意事项');
      await expect(detail).toContainText('参考外部链接');
      console.log(`Armenia ${width}: treaty stay and passport-owned notes verified`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
