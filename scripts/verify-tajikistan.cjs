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
      const detail = page.getByTestId('destination-detail');
      const select = async () => {
        await page.getByLabel('搜索国家或地区').fill('塔吉克斯坦');
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page.getByRole('button', { name: '查看塔吉克斯坦详情', exact: true }).click();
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
      await setTrip('2026-11-14');
      await expect(detail.getByTestId('missing-credential')).toContainText('在线申请电子签证');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await page
        .getByRole('button', { name: width === 390 ? '证件' : '我的证件', exact: true })
        .click();
      await page.getByRole('button', { name: '编辑证件', exact: true }).click();
      await page.getByLabel('持有人出生日期').fill('1971-11-01');
      await page.getByRole('button', { name: '保存证件', exact: true }).click();
      await page
        .getByRole('button', { name: width === 390 ? '地图' : '探索地图', exact: true })
        .click();
      await select();
      await expect(detail).toContainText('本次入境最多允许停留 14 天');
      await expect(detail.getByTestId('missing-credential')).toHaveCount(0);
      await expect(detail.locator('.credential-policy-list')).toContainText('55周岁');
      await setTrip('2026-11-15');
      await expect(detail.getByTestId('missing-credential')).toHaveCount(1);
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('TJ:EVISA');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('60');
      await page.getByLabel('签证生效日').fill('2026-11-01');
      await page.getByLabel('签证到期日').fill('2027-01-29');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('签证有效');
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('GBAO');
      console.log(
        `Tajikistan ${width}: optional birth date, senior exemption and electronic visa verified`,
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
