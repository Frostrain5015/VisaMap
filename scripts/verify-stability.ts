import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir, readFile } from 'node:fs/promises';
import type { AppData } from '../src/domain';
import { seedData } from '../src/domain';
import { STORAGE_KEY, RECOVERY_PREFIX } from '../src/archiveStorage';

const frontend = await createServer({
  server: { port: 5198, host: '127.0.0.1', strictPort: true },
});
await frontend.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/stability', { recursive: true });
const fixture: AppData = seedData('2026-10-04');
fixture.passports.push({
  ...fixture.passports[0],
  id: 'hk-document',
  type: 'hksar',
  issuer: 'HK',
  name: '香港特区护照',
  identifier: 'H1234567',
  expiresOn: '2026-10-15',
});
fixture.selectedPassportIds = ['hk-document'];
fixture.trip = { startsOn: '2026-11-01', endsOn: '2026-11-07', purpose: 'tourism' };
const japan = {
  ...fixture.visas[0],
  isDemo: false,
  id: 'visa-jp',
  startsOn: '2026-01-01',
  expiresOn: '2031-01-01',
};
fixture.visas = [
  japan,
  { ...japan, id: 'future', startsOn: '2026-12-01' },
  { ...japan, id: 'incomplete', startsOn: '' },
  { ...japan, id: 'used', entries: 'used' },
  { ...japan, id: 'unknown', typeId: undefined, name: '未知类型旧记录' },
  { ...fixture.visas[1], id: 'expired', startsOn: '2025-01-01', expiresOn: '2026-09-01' },
];
try {
  for (const [width, height] of [
    [1440, 900],
    [1366, 520],
    [1920, 1080],
    [1024, 600],
    [390, 844],
    [320, 740],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      locale: 'zh-CN',
      isMobile: width < 500,
      hasTouch: width < 500,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-10-04T04:00:00Z'));
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({
        json: { authenticated: false, configured: false },
      }),
    );
    await page.addInitScript(
      ({ data, key }) => {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(data));
      },
      { data: fixture, key: STORAGE_KEY },
    );
    await page.goto('http://127.0.0.1:5198');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    if (width > 760) {
      const layout = await page.evaluate(() => ({
        viewport: innerHeight,
        scroll: document.scrollingElement?.scrollHeight ?? 0,
        mapBottom: document.querySelector('.map-stage')!.getBoundingClientRect().bottom,
      }));
      expect(layout.scroll).toBeLessThanOrEqual(layout.viewport + 1);
      expect(Math.abs(layout.mapBottom - layout.viewport)).toBeLessThanOrEqual(1);
      await page.mouse.wheel(0, 1200);
      expect(await page.evaluate(() => scrollY)).toBe(0);
    }
    const nav = page.getByRole('navigation', { name: width < 500 ? '手机导航' : '主导航' });
    await nav.getByRole('button', { name: width < 500 ? '证件' : '我的证件', exact: true }).click();
    await expect(page.getByRole('button', { name: /^有效/ })).toHaveText('有效1');
    await expect(page.locator('.pending-record-heading')).toContainText('其他记录');
    await expect(page.locator('.visa-card[data-visa-id="future"]')).toContainText('尚未生效');
    await expect(page.locator('.visa-card[data-visa-id="used"]')).toContainText('次数已用完');
    await page.locator('.visa-card[data-visa-id="visa-jp"] .visa-card-footer button').click();
    await expect(page.getByTestId('destination-detail')).toContainText('中国护照');
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await expect(
      page.getByRole('checkbox', { name: /^查询证件：中国护照/, includeHidden: true }),
    ).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: /^查询证件：香港特区护照/, includeHidden: true }),
    ).not.toBeChecked();
    if (width > 760) {
      const scrolling = await page.locator('.destination-detail').evaluate((element) => {
        element.scrollTop = 150;
        return {
          top: element.scrollTop,
          scroll: document.scrollingElement?.scrollHeight ?? 0,
          height: innerHeight,
        };
      });
      expect(scrolling.top).toBeGreaterThan(0);
      expect(scrolling.scroll).toBeLessThanOrEqual(scrolling.height + 1);
      await page.screenshot({ path: `artifacts/stability/map-${width}x${height}.png` });
    }
    await nav.getByRole('button', { name: width < 500 ? '我的' : '用户中心', exact: true }).click();
    await expect(page.locator('[data-reminder-id="document-expiry:hk-document"]')).toContainText(
      '旅行证件到期',
    );
    const calendarDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出日历提醒', exact: true }).click();
    const calendar = await calendarDownload;
    expect(await readFile((await calendar.path())!, 'utf8')).toContain('旅行证件到期');
    const before = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
    const incoming = structuredClone(fixture);
    incoming.passports[0].identifier = 'IMPORTED-PASSPORT';
    const upload = () =>
      page.locator('input[type="file"]').setInputFiles({
        name: 'backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(incoming)),
      });
    await upload();
    await expect(page.getByRole('dialog')).toContainText('当前浏览器本地档案');
    await page.getByRole('button', { name: '取消', exact: true }).click();
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(before);
    await upload();
    await page.getByRole('radio', { name: '替换全部记录和设置', exact: true }).check();
    const beforeImportDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: '确认导入', exact: true }).click();
    const previousArchive = await beforeImportDownload;
    expect(JSON.parse(await readFile((await previousArchive.path())!, 'utf8'))).toEqual(
      JSON.parse(before!),
    );
    const corrupt = '{broken private record\n原始内容';
    await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
      key: STORAGE_KEY,
      raw: corrupt,
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: '恢复本地档案', exact: true })).toBeVisible();
    await page.waitForTimeout(200);
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(corrupt);
    const originalDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出原始档案', exact: true }).click();
    const original = await originalDownload;
    expect(await readFile((await original.path())!, 'utf8')).toBe(corrupt);
    await upload();
    await expect(page.getByRole('radio', { name: /合并记录/ })).toBeDisabled();
    await page.getByRole('button', { name: '确认导入', exact: true }).click();
    await expect(page.getByRole('heading', { name: '恢复本地档案', exact: true })).toHaveCount(0);
    const copies = await page.evaluate(
      (prefix) =>
        Object.keys(localStorage)
          .filter((key) => key.startsWith(prefix))
          .map((key) => localStorage.getItem(key)),
      RECOVERY_PREFIX,
    );
    expect(copies).toContain(corrupt);
    expect(copies).toContain(before);
    await page.getByRole('button', { name: '本地数据管理', exact: true }).click();
    await page.getByRole('button', { name: '本地恢复副本', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('内容无法识别，可导出原始文件');
    await expect(
      page
        .getByRole('dialog')
        .locator('article')
        .filter({ hasText: '内容无法识别' })
        .getByRole('button', { name: '预览恢复', exact: true }),
    ).toBeDisabled();
    await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: '用户中心', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log(
    'Stability verified at 6 desktop/mobile viewports: no desktop page overflow, bound navigation, record states, passport reminders, import cancellation/replacement and lossless corrupt archive recovery.',
  );
} finally {
  await browser.close();
  await frontend.close();
}
