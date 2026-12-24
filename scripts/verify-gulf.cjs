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
      if (width === 390) await page.getByRole('button', { name: /查询条件/ }).click();
      await page.getByLabel('预计离境日').fill('2026-11-07');
      await page.getByLabel('预计入境日').fill('2026-11-01');
      if (width === 390) await page.getByRole('button', { name: /查询条件/ }).click();
      const detail = page.getByTestId('destination-detail');
      const select = async (name) => {
        if (await detail.count())
          await page.getByRole('button', { name: '关闭目的地详情' }).click();
        await page.getByLabel('搜索国家或地区').fill(name);
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page
          .getByRole('button', {
            name: `查看${name === '阿联酋' ? '阿拉伯联合酋长国' : name}详情`,
            exact: true,
          })
          .click();
      };
      await select('卡塔尔');
      await expect(detail).toContainText('本次入境最多允许停留 30 天');
      await expect(detail.locator('.credential-policy-list')).toContainText('认可保险');
      await expect(detail).not.toContainText('办理落地签');
      await select('阿联酋');
      await expect(detail).toContainText('本次入境最多允许停留 90 天');
      await expect(detail.locator('.credential-policy-list')).toContainText('首次入境');
      await expect(detail).not.toContainText('期限尚未确认');
      await detail.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('AE:TOURIST-30');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('30');
      await page.getByLabel('签证类型', { exact: true }).selectOption('AE:TOURIST-60');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('60');
      await page.getByLabel('签证类型', { exact: true }).selectOption('AE:STUDY-TRAINING');
      await expect(page.getByLabel('签证旅行用途')).toHaveValue('study');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('');
      await expect(page.getByLabel('允许入境次数')).toHaveValue('single');
      await expect(
        page.getByLabel('允许入境次数').locator('option[value="multiple"]'),
      ).toHaveAttribute('disabled', '');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await page.getByLabel('签证到期日').fill('2027-05-01');
      await page.getByLabel('单次可停留天数').fill('180');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      if (width === 390) {
        const conditions = page.getByRole('button', { name: /查询条件/ });
        if ((await conditions.getAttribute('aria-expanded')) !== 'true') await conditions.click();
      }
      await page.getByLabel('旅行目的', { exact: true }).selectOption('other');
      if (width === 390) await page.getByRole('button', { name: /查询条件/ }).click();
      await select('阿联酋');
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '学习 / 培训访问签证',
      );
      await expect(detail.locator('.credential-visa-block.usable')).toContainText('签证有效');
      console.log(`Gulf ${width}: exemption details, visa defaults and study eligibility verified`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
