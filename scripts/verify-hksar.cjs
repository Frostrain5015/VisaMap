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
      if (width === 390) await conditions.click();
      await page.getByLabel('添加旅行证件', { exact: true }).selectOption('hksar');
      await expect(page.getByLabel('旅行证件类型')).toHaveValue('hksar');
      await page.getByLabel('证件识别名称').fill('K1234567');
      await page.getByLabel('证件到期日').fill('2034-06-30');
      await page.getByRole('button', { name: '保存证件', exact: true }).click();
      await page.getByRole('checkbox', { name: /^查询证件：中国护照/ }).uncheck();
      await page.getByLabel('预计入境日').fill('2026-11-01');
      await page.getByLabel('预计离境日').fill('2026-11-07');
      if (width === 390) await conditions.click();
      const open = async (name) => {
        await page.getByLabel('搜索国家或地区').fill(name);
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page.getByRole('button', { name: '查看' + name + '详情', exact: true }).click();
      };
      const detail = page.getByTestId('destination-detail');
      await open('日本');
      await expect(detail.locator('.credential-document-block.usable')).toHaveCount(1);
      await expect(detail).toContainText('香港特区护照');
      await expect(detail).toContainText('90');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await open('泰国');
      await expect(detail.locator('.credential-document-block.usable')).toHaveCount(1);
      await expect(detail).toContainText('最多允许停留 30 天');
      await expect(detail).not.toContainText('政策细节待核对');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await open('毛里求斯');
      await expect(detail.locator('.credential-document-block.usable')).toHaveCount(1);
      await expect(detail).toContainText('最多允许停留 90 天');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await open('韩国');
      await expect(detail.locator('.credential-document-block.usable')).toHaveCount(1);
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      if (width === 390) await conditions.click();
      await page.getByLabel('预计入境日').fill('2027-01-01');
      await page.getByLabel('预计离境日').fill('2027-01-07');
      if (width === 390) await conditions.click();
      await open('韩国');
      await expect(detail.locator('.credential-document-block.usable')).toHaveCount(0);
      await expect(detail).toContainText('需电子旅行授权');
      await detail.getByRole('button', { name: '录入电子旅行授权', exact: true }).click();
      await expect(
        page.getByLabel('授权类型', { exact: true }).locator('option[value="KR:K-ETA"]'),
      ).toHaveCount(1);
      await page.getByRole('button', { name: '取消', exact: true }).click();
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      if (width === 390) await conditions.click();
      await page.getByRole('checkbox', { name: /^查询证件：中国护照/ }).check();
      await page.getByRole('checkbox', { name: /^查询证件：香港特区护照/ }).uncheck();
      if (width === 390) await conditions.click();
      await open('日本');
      await expect(detail.locator('.credential-document-block.usable')).toHaveCount(0);
      await expect(detail).toContainText('中国护照');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      console.log(
        'HKSAR ' +
          width +
          ': add/save, passport switch, reviewed Thai/Mauritian caps, Japanese exemption, Korean ETA deadline and form passed',
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
