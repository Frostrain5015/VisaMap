import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { migrateArchiveV1 } from '../src/model/migrate';
import { seedData } from '../src/domain';
const origin = process.env.VISAMAP_URL ?? 'http://127.0.0.1:5173';
const data = seedData('2026-10-07');
for (const [type, name, issuer] of [
  ['hksar', '香港特区护照', 'HK'],
  ['hkmo', '港澳通行证', 'CN'],
] as const) {
  data.passports.push({ ...data.passports[0], id: type, type, name, issuer, identifier: type });
}
delete data.normalized;
data.normalized = migrateArchiveV1(data);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/document-covers', { recursive: true });
try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { authenticated: false, configured: false } }),
    );
    await page.addInitScript(
      (archive) => localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive)),
      data,
    );
    await page.goto(origin + '/#account');

    const choices = page.locator('.document-cover-choice');
    await expect(choices)
      .toHaveCount(3, { timeout: 30000 })
      .catch(async (error) => {
        console.log(await page.locator('body').innerText(), errors);
        throw error;
      });
    await expect(page.locator('.document-cover-stage[data-state="ready"]')).toHaveCount(3, {
      timeout: 30000,
    });
    await expect(page.locator('.passport-folder')).toHaveCount(1);
    await choices.nth(1).click();
    await expect(page.locator('.passport-folder')).toHaveAttribute('data-passport-id', 'hksar');
    await expect(page.locator('.visa-card')).toHaveCount(0);
    await page
      .locator('.document-page-actions')
      .getByRole('button', { name: '添加签证', exact: true })
      .click();
    await expect(page.locator('dialog')).toContainText('香港特区护照');
    await page.getByRole('button', { name: '关闭弹窗' }).click();
    await choices.nth(1).click();
    await expect(page.locator('.passport-folder')).toHaveCount(0);
    await page.screenshot({
      path: `artifacts/document-covers/${width}-before-reopen.png`,
      fullPage: true,
    });
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const gallery = document.querySelector('.document-cover-gallery');
      if (gallery) gallery.scrollLeft = 0;
    });
    await choices.first().click();
    await expect(page.locator('.passport-folder')).toHaveCount(1);
    await expect(page.locator('.passport-default')).toHaveCount(0);
    await expect(page.locator('.passport-residence')).toBeDisabled();
    await choices.nth(1).click();
    await expect(page.locator('.passport-folder')).toHaveAttribute('data-passport-id', 'hksar');
    const header = page.locator('.folder-header');
    const before = await header.boundingBox();
    await page.locator('.passport-residence').click();
    await expect(choices.nth(1).locator('.residence-ribbon')).toBeVisible();
    await expect(page.locator('.passport-residence')).toBeDisabled();
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem('visamap:prototype:v1') ?? '{}')
              .defaultPassportId as string,
        ),
      )
      .toBe('hksar');
    await expect(header).toBeVisible();
    await expect.poll(async () => (await header.boundingBox())?.height ?? 0).toBeGreaterThan(0);
    const after = await header.boundingBox();
    expect(Math.abs((after?.height ?? 0) - (before?.height ?? 0))).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `artifacts/document-covers/${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
    await page.close();
  }
  const page = await browser.newPage();
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: false, configured: false } }),
  );
  await page.addInitScript(
    (archive) => localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive)),
    data,
  );
  await page.route('**/document-covers/ordinary.webp', (route) => route.abort());
  await page.goto(origin + '/#account');
  await expect(page.locator('.document-cover-stage[data-state="failed"]')).toHaveCount(1);
  await expect(page.locator('.document-cover-stage[data-state="failed"]')).toContainText(
    '中国护照',
  );
  await page.close();
  console.log(
    'Document cover gallery passed desktop/mobile, independent binding, collapse, residence and failed-image checks.',
  );
} finally {
  await browser.close();
}
