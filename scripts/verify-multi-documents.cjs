const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  fs.mkdirSync('artifacts', { recursive: true });
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        isMobile: width === 390,
        hasTouch: width === 390,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-10-04T04:00:00Z'));
      await page.goto('http://127.0.0.1:5173');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const toggleConditions = () => page.getByRole('button', { name: /查询条件/ }).click();
      if (width === 390) await toggleConditions();
      const cn = page.getByRole('checkbox', { name: /^查询证件：中国护照/ });
      const hk = page.getByRole('checkbox', { name: /^查询证件：香港特区护照/ });
      await page.getByLabel('添加旅行证件', { exact: true }).selectOption('hksar');
      await page.getByLabel('证件识别名称').fill('K1234567');
      await page.getByLabel('证件到期日').fill('2034-06-30');
      await page.getByRole('button', { name: '保存证件', exact: true }).click();
      await expect(cn).toBeChecked();
      await expect(hk).toBeChecked();
      await page.getByLabel('预计入境日').fill('2026-11-01');
      await page.getByLabel('预计离境日').fill('2026-11-07');
      if (width === 390) await toggleConditions();
      const open = async (name) => {
        await page.getByLabel('搜索国家或地区').fill(name);
        if (width === 390) {
          const list = page.locator('.mobile-list-toggle');
          if ((await list.getAttribute('aria-expanded')) === 'false') await list.click();
        }
        await page.getByRole('button', { name: `查看${name}详情`, exact: true }).click();
      };
      const detail = page.getByTestId('destination-detail');
      const cnFolder = detail.locator('.document-policy-folder').filter({ hasText: '中国护照' });
      const hkFolder = detail
        .locator('.document-policy-folder')
        .filter({ hasText: '香港特区护照' });
      const assertFrames = async () => {
        const styles = await detail
          .locator('.credential-document-block, .credential-placeholder, .credential-visa-block')
          .evaluateAll((elements) =>
            elements.map((element) => getComputedStyle(element).borderTopStyle),
          );
        expect(styles.length).toBeGreaterThan(0);
        expect(styles.every((style) => style === 'dashed')).toBe(true);
      };
      await open('日本');
      await expect(detail.locator('.document-policy-folder')).toHaveCount(2);
      await expect(detail.locator('.document-policy-folder').first()).toContainText('香港特区护照');
      await expect(detail.locator('.document-policy-folder h3')).toHaveCount(0);
      await expect(cnFolder.locator('.status-badge')).toContainText('需提前办理签证');
      await expect(hkFolder.locator('.credential-document-block.usable')).toHaveCount(1);
      const colors = await detail
        .locator('.document-policy-folder > .status-badge')
        .evaluateAll((headers) =>
          headers.map((header) => getComputedStyle(header).backgroundColor),
        );
      expect(colors[0]).not.toBe(colors[1]);
      await assertFrames();
      await page.waitForTimeout(350);
      await page.screenshot({ path: `artifacts/multi-documents-${width}.png` });
      const addJapaneseVisa = async (start, end) => {
        await cnFolder.getByRole('button', { name: '录入这个目的地的签证', exact: true }).click();
        await page.getByLabel('签证类型', { exact: true }).selectOption('JP:短期滞在-观光');
        await page.getByLabel('签证生效日').fill(start);
        await page.getByLabel('签证到期日').fill(end);
        await page.getByLabel('单次可停留天数').fill('30');
        await page.getByRole('button', { name: '保存签证', exact: true }).click();
      };
      await addJapaneseVisa('2025-01-01', '2026-09-01');
      await addJapaneseVisa('2026-10-01', '2027-10-01');
      await expect(detail.locator('.document-policy-folder').first()).toContainText('中国护照');
      await expect(cnFolder.locator('.credential-visa-block').first()).toHaveClass(/usable/);
      await expect(cnFolder.locator('.credential-visa-block').last()).not.toHaveClass(/usable/);
      await cnFolder
        .locator('.credential-visa-block')
        .first()
        .locator('.credential-visa-row')
        .click();
      await page.getByLabel('签证到期日').fill('2026-10-30');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.document-policy-folder').first()).toContainText('香港特区护照');
      await expect(cnFolder.locator('.credential-visa-block.usable')).toHaveCount(0);
      await cnFolder
        .locator('.credential-visa-block')
        .last()
        .locator('.credential-visa-row')
        .click();
      await page.getByLabel('签证到期日').fill('2027-10-01');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.document-policy-folder').first()).toContainText('中国护照');
      await expect(cnFolder.locator('.credential-visa-block').first()).toHaveClass(/usable/);
      await assertFrames();
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await open('英国');
      await expect(hkFolder).toContainText('需电子旅行授权');
      await expect(
        cnFolder.getByRole('button', { name: '录入电子旅行授权', exact: true }),
      ).toHaveCount(0);
      await hkFolder.getByRole('button', { name: '录入电子旅行授权', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('录入电子旅行授权');
      await expect(page.getByLabel('授权类型', { exact: true })).toHaveValue('GB:ETA');
      await expect(dialog).toContainText('香港特区护照');
      await page.getByLabel('授权生效日').fill('2026-10-04');
      await expect(page.getByLabel('授权到期日')).toHaveValue('2028-10-04');
      // An actual printed expiry may override the prefilled value.
      await page.getByLabel('授权到期日').fill('2027-12-31');
      await page.getByRole('button', { name: '保存授权', exact: true }).click();
      await expect(hkFolder).toContainText('授权有效');
      await expect(hkFolder.locator('.credential-visa-block.usable')).toHaveCount(1);
      await expect(cnFolder).not.toContainText('授权有效');
      await assertFrames();
      await page.screenshot({ path: `artifacts/eta-documents-${width}.png` });
      await page.reload();
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      if (width === 390) await toggleConditions();
      await expect(cn).toBeChecked();
      await expect(hk).toBeChecked();
      await hk.uncheck();
      if (width === 390) await toggleConditions();
      await open('英国');
      await expect(detail.locator('.document-policy-folder')).toHaveCount(1);
      await expect(detail).not.toContainText('授权有效');
      await assertFrames();
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      if (width === 390) await toggleConditions();
      await hk.check();
      await cn.uncheck();
      await hk.uncheck();
      await expect(page.locator('.query-document-empty')).toBeVisible();
      if (width === 390) await toggleConditions();
      await open('日本');
      await expect(detail.locator('.document-policy-folder')).toHaveCount(0);
      await expect(detail).toContainText('请选择左侧旅行证件');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      expect(errors).toEqual([]);
      console.log(
        `Multi-document ${width}: independent sections/colors/frames, dynamic section+visa ordering, ETA add+expiry+binding, persisted selection, deselection and empty state passed`,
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
