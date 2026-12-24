const { chromium, expect } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs/promises');

async function verify() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const output = path.resolve('artifacts/schengen');
  await fs.mkdir(output, { recursive: true });
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        hasTouch: width === 390,
        isMobile: width === 390,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
      await page.goto('http://127.0.0.1:5173/');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const select = async (name) => {
        if (width === 390 && (await page.getByTestId('destination-detail').count()))
          await page.getByRole('button', { name: '关闭目的地详情' }).click();
        await page.getByLabel('搜索国家或地区').fill(name);
        await page.getByRole('button', { name: `查看${name}详情`, exact: true }).click();
      };
      await select('法国');
      const detail = page.getByTestId('destination-detail');
      await expect(detail.getByTestId('missing-credential')).toContainText('申根C类短期签证');
      await expect(detail.getByTestId('missing-credential').locator('img')).toHaveAttribute(
        'src',
        '/flags/eu.svg',
      );
      await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
      await expect(page.getByLabel('签证目的地')).toHaveValue('SCH');
      await page.getByLabel('签证类型', { exact: true }).selectOption('SCH:C');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('90');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await page.getByLabel('签证到期日').fill('2027-10-01');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '申根C类短期签证',
      );
      await expect(detail.locator('.credential-visa-block.usable img')).toHaveAttribute(
        'src',
        '/flags/eu.svg',
      );
      for (const code of ['FR', 'DE', 'IT', 'IS', 'NO', 'CH', 'BG', 'RO'])
        await expect(page.locator(`.country-marker[data-country="${code}"]`)).toHaveAttribute(
          'data-status',
          'owned',
        );
      for (const code of ['IE', 'CY', 'GB'])
        await expect(page.locator(`.country-marker[data-country="${code}"]`)).not.toHaveAttribute(
          'data-status',
          'owned',
        );
      await select('德国');
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '申根C类短期签证',
      );
      await page.screenshot({ path: path.join(output, `uniform-${width}.png`) });
      await page.reload();
      await select('法国');
      await detail.getByRole('button', { name: /申根C类短期签证/ }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('SCH:C-LTV');
      await page.getByRole('checkbox', { name: '法国', exact: true }).check();
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(page.locator('.country-marker[data-country="FR"]')).toHaveAttribute(
        'data-status',
        'owned',
      );
      await expect(page.locator('.country-marker[data-country="DE"]')).not.toHaveAttribute(
        'data-status',
        'owned',
      );
      await select('德国');
      await expect(detail.locator('.credential-visa-block')).toContainText(
        '限定地区不包含当前目的地',
      );
      await expect(detail.locator('.credential-visa-block.usable')).toHaveCount(0);
      await context.close();
    }
    console.log(
      'Schengen desktop/mobile verification passed: recommendation, EU flags, shared coverage, exclusions, persistence and limited territorial validity.',
    );
  } finally {
    await browser.close();
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
