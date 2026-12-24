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
      const conditions = page.getByRole('button', { name: /查询条件/ });
      const trip = async (startsOn, endsOn) => {
        if (width === 390 && (await conditions.getAttribute('aria-expanded')) !== 'true')
          await conditions.click();
        await page.getByLabel('预计入境日').fill(startsOn);
        await page.getByLabel('预计离境日').fill(endsOn);
        if (width === 390) await conditions.click();
      };
      await trip('2026-11-01', '2027-01-31');
      const openJordan = async () => {
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page.getByRole('button', { name: '查看约旦详情', exact: true }).click();
      };
      await page.getByLabel('搜索国家或地区').fill('约旦');
      if (width === 390) {
        const list = page.locator('.mobile-list-toggle');
        if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
      }
      await openJordan();
      const detail = page.getByTestId('destination-detail');
      await expect(detail).toContainText('通常允许逗留 3 个月');
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('JO:TOURIST-EVISA-3M');
      await expect(page.getByLabel('允许入境次数')).toHaveValue('single');
      await page.getByLabel('签证生效日').fill('2026-10-04');
      await expect(page.getByLabel('签证到期日')).toHaveValue('2027-01-04');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('');
      await page.getByLabel('签证类型', { exact: true }).selectOption('JO:TOURIST-EVISA-6M');
      await expect(page.getByLabel('允许入境次数')).toHaveValue('multiple');
      await expect(page.getByLabel('签证到期日')).toHaveValue('2027-04-04');
      await page.getByLabel('签证到期日').fill('2027-04-10');
      await page.getByLabel('签证生效日').fill('2026-10-05');
      await expect(page.getByLabel('签证到期日')).toHaveValue('2027-04-10');
      await page.getByLabel('签证生效日').fill('2026-10-04');
      await page.getByLabel('签证到期日').fill('2027-04-04');
      await page.getByLabel('单次可停留天数').fill('100');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '约旦旅游电子签证',
      );
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '本次入境最多允许停留 92 天',
      );
      await expect(detail).toContainText('不要求在签发后两个月内首次使用');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await trip('2026-11-01', '2027-02-02');
      await openJordan();
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await expect(detail).toContainText('超过此期限须取得延长临时居留许可');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await trip('2027-04-04', '2027-04-10');
      await openJordan();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('签证有效');
      const dimensions = await page.evaluate(() => ({
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
      console.log(
        `Jordan ${width}: fixed expiry defaults, editable override, calendar stay, last entry day and passport binding verified`,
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
