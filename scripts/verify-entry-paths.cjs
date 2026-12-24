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
      const conditions = async (action) => {
        if (
          width === 390 &&
          (await page.getByRole('button', { name: /查询条件/ }).getAttribute('aria-expanded')) !==
            'true'
        )
          await page.getByRole('button', { name: /查询条件/ }).click();
        await action();
        if (width === 390) await page.getByRole('button', { name: /查询条件/ }).click();
      };
      await conditions(async () => {
        await page.getByLabel('预计离境日').fill('2026-11-07');
        await page.getByLabel('预计入境日').fill('2026-11-01');
      });
      const detail = page.getByTestId('destination-detail');
      const select = async (name, fullName = name) => {
        if (await detail.count())
          await page.getByRole('button', { name: '关闭目的地详情' }).click();
        await page.getByLabel('搜索国家或地区').fill(name);
        if (
          width === 390 &&
          (await page.locator('.mobile-list-toggle').getAttribute('aria-expanded')) === 'false'
        )
          await page.locator('.mobile-list-toggle').click();
        await page.getByRole('button', { name: `查看${fullName}详情`, exact: true }).click();
      };
      await select('新加坡');
      await expect(detail.getByTestId('travel-document-path')).toHaveClass(/usable/);
      await select('日本');
      await expect(detail.getByTestId('travel-document-path')).not.toHaveClass(/usable/);
      await select('阿联酋', '阿拉伯联合酋长国');
      for (const type of ['AE:TOURIST-30', 'AE:TOURIST-60']) {
        await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
        await page.getByLabel('签证类型', { exact: true }).selectOption(type);
        await page.getByLabel('签证生效日').fill('2026-10-01');
        await page.getByLabel('签证到期日').fill('2027-06-01');
        await page.getByRole('button', { name: '保存签证', exact: true }).click();
      }
      await expect(detail.getByTestId('travel-document-path')).toHaveClass(/usable/);
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(2);
      await expect(detail.getByTestId('travel-document-path')).toContainText('90 天');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await conditions(async () => {
        await page.getByRole('checkbox', { name: '叠加该证件绑定的签证' }).uncheck();
      });
      await select('阿联酋', '阿拉伯联合酋长国');
      await expect(detail.getByTestId('travel-document-path')).toHaveClass(/usable/);
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await conditions(async () => {
        await page.getByRole('checkbox', { name: '叠加该证件绑定的签证' }).check();
      });
      await select('阿曼');
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('OM:26B');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await expect(page.getByLabel('签证到期日')).toHaveValue('2026-11-01');
      await page.getByLabel('签证类型', { exact: true }).selectOption('OM:36B');
      await expect(page.getByLabel('首次入境截止日')).toHaveValue('2026-11-01');
      await page.getByLabel('签证到期日').fill('2027-10-01');
      await page.getByLabel('首次入境截止日').fill('2026-10-25');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await expect(detail).toContainText('已超过首次入境截止日');
      await detail.getByRole('button', { name: /阿曼36B类一年多次旅游电子签证/ }).click();
      await expect(page.getByLabel('首次入境截止日')).toHaveValue('2026-10-25');
      await page.getByLabel('已首次入境日期').fill('2026-10-02');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(1);
      await page.reload();
      await select('阿曼');
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(1);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
      console.log(
        `Entry paths ${width}: visa-free frame, parallel visa paths, overlay and first-entry dates verified`,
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
