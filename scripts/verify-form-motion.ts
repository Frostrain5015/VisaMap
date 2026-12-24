import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';
const origin = process.env.VISAMAP_URL ?? 'http://127.0.0.1:5173';
const data = seedData('2026-10-07');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/form-motion', { recursive: true });
try {
  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'zh-CN' });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(
      (archive) => localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive)),
      data,
    );
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { authenticated: false, configured: false } }),
    );
    await page.goto(origin + '/#account');
    await page
      .locator('.document-page-actions')
      .getByRole('button', { name: '添加签证', exact: true })
      .click();
    await page.getByLabel('签证类型', { exact: true }).selectOption('JP:短期滞在-观光');
    await page.getByLabel('允许入境次数').selectOption('single');
    await page.getByLabel('签证生效日', { exact: true }).fill('2026-10-01');
    const expiry = page.getByLabel('签证到期日', { exact: true });
    await expect(expiry).toHaveValue('2027-01-01');
    expect(await expiry.evaluate((element) => element.getAnimations().length)).toBeGreaterThan(0);
    await expiry.fill('2027-02-01');
    await page.getByLabel('签证生效日', { exact: true }).fill('2026-11-01');
    await expect(expiry).toHaveValue('2027-02-01');
    const destination = page.getByLabel('签证目的地', { exact: true });
    await destination.selectOption('SCH');
    await page.getByLabel('签证类型', { exact: true }).selectOption('SCH:RESIDENCE-CARD');
    await expect(page.getByLabel('实际签发国家')).toBeVisible();
    await page.getByLabel('签证类型', { exact: true }).selectOption('SCH:C-LTV');
    await expect(page.locator('[data-motion-key=".$issuer"][data-exiting="true"]')).toHaveAttribute(
      'inert',
      '',
    );
    await expect(
      page.locator('[data-motion-key=".$issuer"][data-exiting="true"] select'),
    ).toBeDisabled();
    await expect(page.getByLabel('实际签发国家')).toHaveCount(0);
    await expect(page.locator('.schengen-country-picker')).toBeVisible();
    await destination.selectOption('OM');
    await page.getByLabel('签证类型', { exact: true }).selectOption('OM:36B');
    await expect(page.getByLabel('首次入境截止日', { exact: true })).toHaveValue('2026-12-01');
    await destination.selectOption('JP');
    await expect(page.getByLabel('首次入境截止日', { exact: true })).toHaveCount(0);
    await page.getByLabel('签证类型', { exact: true }).selectOption('JP:短期滞在-观光');
    await expiry.fill('2026-10-01');
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(page.locator('dialog .inline-error')).toBeVisible();
    await expiry.fill('2027-02-01');
    await expect(page.locator('dialog .inline-error')).toHaveCount(0);
    await page.screenshot({ path: `artifacts/form-motion/${width}-form.png` });
    await page.getByRole('button', { name: '关闭弹窗' }).click();
    await expect(page.locator('dialog')).toHaveCount(0);
    await page.getByRole('tab', { name: '通知提醒' }).click();
    const enabled = page.getByLabel('启用到期提醒');
    await enabled.uncheck();
    await expect(page.locator('.reminder-timeline .empty-state')).toBeVisible();
    await enabled.check();
    await expect(page.locator('.timeline-item').first()).toBeVisible();
    const days = page.locator('.reminder-options input');
    for (const checkbox of await days.all()) await checkbox.uncheck();
    await expect(page.locator('.reminder-settings .inline-error')).toBeVisible();
    await days.first().check();
    await expect(page.locator('.reminder-settings .inline-error')).toHaveCount(0);
    await page.getByRole('tab', { name: '档案设置' }).click();
    await page.getByRole('button', { name: '导入记录备份', exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'motion-test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
    await expect(page.locator('.import-record-summary')).toContainText('导入后');
    await page.getByRole('radio', { name: '替换全部记录和设置' }).check();
    await expect(page.locator('.import-record-summary')).toContainText('确认前会导出');
    await page.getByRole('radio', { name: '合并记录，保留当前查询与提醒设置' }).check();
    await expect(page.locator('.import-record-summary')).toContainText('相同记录跳过');
    await page.screenshot({ path: `artifacts/form-motion/${width}-preview.png` });
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.locator('dialog')).toHaveCount(0);
    await page.route('**/src/importPreview.worker.ts*', (route) => route.abort());
    await page.getByRole('button', { name: '导入记录备份', exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'motion-test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
    await expect(page.getByRole('button', { name: '重试预览' })).toBeVisible();
    await expect(page.getByRole('button', { name: '确认导入' })).toBeDisabled();
    await page.unroute('**/src/importPreview.worker.ts*');
    await page.getByRole('button', { name: '重试预览' }).click();
    await expect(page.locator('.import-record-summary')).toContainText('导入后');
    await expect(page.getByRole('button', { name: '确认导入' })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
    await page.close();
    console.log(`Form motion acceptance: ${width}px passed.`);
  }
} finally {
  await browser.close();
}
