const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const output = path.resolve('artifacts/mobile');
  await fs.mkdir(output, { recursive: true });
  const errors = [];
  const results = [];
  try {
    for (const [width, height] of [
      [320, 568],
      [360, 780],
      [390, 844],
      [430, 932],
      [740, 390],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        locale: 'zh-CN',
        timezoneId: 'Asia/Shanghai',
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
      await page.goto('http://127.0.0.1:5173/');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const nav = page.getByRole('navigation', { name: '手机导航' });
      const checkLayout = async (name) => {
        const dimensions = await page.evaluate(() => ({
          viewport: innerWidth,
          content: document.documentElement.scrollWidth,
        }));
        if (dimensions.content > width)
          throw new Error(
            `${name}: horizontal overflow at ${width}: ${JSON.stringify(dimensions)}`,
          );
        results.push({ width, height, name, ...dimensions });
      };
      const checkTarget = async (locator) => {
        const box = await locator.boundingBox();
        if (!box || box.width < 43.5 || box.height < 43.5)
          throw new Error(
            `Small touch target ${await locator.getAttribute('aria-label')} ${JSON.stringify(box)}`,
          );
      };
      const conditions = page.getByRole('button', { name: /查询条件/ });
      await expect(conditions).toHaveAttribute('aria-expanded', 'false');
      await checkTarget(conditions);
      await checkLayout('map');
      const mapBox = await page.getByTestId('world-map').boundingBox();
      if (mapBox.height < (height < 500 ? 110 : height * 0.35))
        throw new Error(`Map too small at ${width}: ${mapBox.height}`);
      if (width === 390) await page.screenshot({ path: path.join(output, 'map-390.png') });
      await conditions.tap();
      await checkTarget(page.locator('.query-document-choice').first());
      await page.getByLabel('旅行目的', { exact: true }).selectOption('other');
      await expect(page.getByRole('checkbox', { name: '叠加所选证件绑定的签证' })).toHaveCount(0);
      await page.getByLabel('旅行目的', { exact: true }).selectOption('tourism');
      await page.getByLabel('预计入境日').fill('2026-11-01');
      await page.getByLabel('预计离境日').fill('2026-11-07');
      await checkLayout('expanded conditions');
      if (width === 390) await page.screenshot({ path: path.join(output, 'conditions-390.png') });
      await conditions.tap();
      await page.getByLabel('搜索国家或地区').fill('香港');
      await page.getByRole('button', { name: '查看香港特别行政区详情', exact: true }).tap();
      const detail = page.getByTestId('destination-detail');
      await expect(detail.locator('h2')).toHaveText('香港特别行政区');
      const titleSize = await detail.locator('h2').evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        line: parseFloat(getComputedStyle(element).lineHeight),
      }));
      if (titleSize.height > titleSize.line + 2) throw new Error(`Wrapped SAR title at ${width}`);
      await checkLayout('destination detail');
      if (width === 390) await page.screenshot({ path: path.join(output, 'detail-390.png') });
      await detail.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await checkTarget(page.getByRole('button', { name: '关闭目的地详情' }));
      await page.getByRole('button', { name: '关闭目的地详情' }).tap();
      await nav.getByRole('button', { name: '证件', exact: true }).tap();
      await checkLayout('documents');
      if (width === 390)
        await page.screenshot({ path: path.join(output, 'documents-390.png'), fullPage: true });
      await page.getByRole('button', { name: '添加证件', exact: true }).tap();
      const dialog = page.getByRole('dialog');
      await page.getByLabel('旅行证件类型').selectOption('hkmo');
      await page.getByLabel('证件识别名称').fill('HKMO-12345678901234567890');
      await page.getByLabel('证件到期日').fill('2035-01-01');
      const inputFont = await page
        .getByLabel('证件识别名称')
        .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      if (inputFont < 16) throw new Error('Input font causes iOS focus zoom');
      await checkLayout('document form');
      await page.getByRole('button', { name: '保存证件', exact: true }).tap();
      await expect(dialog).toHaveCount(0);
      const permitFolder = page
        .locator('.passport-folder')
        .filter({ hasText: 'HKMO-12345678901234567890' });
      await expect(permitFolder).toContainText('港澳通行证');
      await checkLayout('long document identifier');
      await permitFolder.getByRole('button', { name: '添加签证', exact: true }).tap();
      await page.getByLabel('签证类型', { exact: true }).selectOption('HK:G');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await page.getByLabel('签证到期日').fill('2027-10-01');
      await checkLayout('visa form');
      if (width === 390) {
        await page.screenshot({ path: path.join(output, 'visa-form-390.png') });
        await page.setViewportSize({ width, height: 420 });
        await page.getByLabel('签证备注').focus();
        await checkLayout('keyboard-sized viewport');
        await page.getByRole('button', { name: '保存签证', exact: true }).tap();
        await page.setViewportSize({ width, height });
      } else {
        await page.getByRole('button', { name: '保存签证', exact: true }).tap();
      }
      await expect(
        page.locator('.passport-folder').filter({ hasText: 'HKMO-12345678901234567890' }),
      ).toContainText('香港');
      await nav.getByRole('button', { name: '我的', exact: true }).tap();
      await checkLayout('reminders');
      if (width === 390) await page.evaluate(() => window.scrollTo(0, 0));
      if (width === 390)
        await page.screenshot({ path: path.join(output, 'reminders-390.png'), fullPage: true });
      await page.getByLabel('启用到期提醒').uncheck();
      await expect(page.getByRole('heading', { name: '提醒已关闭' })).toBeVisible();
      await page.getByRole('button', { name: '重新开启' }).tap();
      await page.getByRole('button', { name: '本地数据管理' }).tap();
      await checkLayout('data menu');
      await page.getByRole('button', { name: '关于这个原型' }).tap();
      await checkLayout('about dialog');
      await page.getByRole('button', { name: '关闭弹窗' }).tap();
      await context.close();
    }
    if (errors.length) throw new Error(errors.join('\n'));
    await fs.writeFile(path.join(output, 'verification.json'), JSON.stringify(results, null, 2));
    console.log(
      `Mobile verification passed: ${results.length} layout checks across 5 touch viewports, document/visa CRUD, conditions, details, reminders and reduced-height forms.`,
    );
  } finally {
    await browser.close();
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
