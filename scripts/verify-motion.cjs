const { chromium, expect } = require('@playwright/test');

const origin = process.env.VISAMAP_URL || 'http://127.0.0.1:5173';
async function guest(page) {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: false, configured: false } }),
  );
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    await guest(page);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let geometryRequests = 0;
    page.on('request', (request) => {
      if (request.url().includes('world-policy-regions.geojson')) geometryRequests++;
    });
    await page.goto(origin);
    await expect(page.locator('[data-testid="world-map"]')).toHaveAttribute('data-ready', 'true', {
      timeout: 30_000,
    });
    const canvas = await page.locator('canvas').elementHandle();
    await page.getByRole('button', { name: '我的旅迹', exact: true }).click();
    await expect(page.locator('[data-testid="world-map"]')).toHaveAttribute(
      'data-map-mode',
      'journeys',
    );
    await page.locator('.my-capsule').click();
    await page.getByRole('tab', { name: '档案设置' }).click();
    const about = page.getByRole('button', { name: '关于这个原型' });
    await about.click();
    await expect(page.locator('dialog')).toHaveAttribute('data-phase', 'enter');
    await page.getByRole('button', { name: '关闭弹窗' }).click();
    await expect(page.locator('dialog')).toHaveAttribute('data-phase', 'exit');
    await expect(page.locator('dialog')).toHaveCount(0);
    await expect(about).toBeFocused();
    await page.getByRole('button', { name: '返回地图' }).click();
    expect(await canvas.evaluate((element) => element === document.querySelector('canvas'))).toBe(
      true,
    );
    expect(geometryRequests).toBe(1);
    await expect(page.locator('canvas')).toHaveCount(1);
    await page.getByRole('button', { name: '探索地图', exact: true }).click();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expect(
        page.locator('.map-view[data-active="true"] .map-panel-toggle').first(),
      ).toBeVisible();
    }
    expect(errors).toEqual([]);
    await page.close();

    const recovery = await browser.newPage();
    await guest(recovery);
    let failGeometry = true;
    await recovery.route('**/data/world-policy-regions.geojson', (route) =>
      failGeometry ? route.abort() : route.continue(),
    );
    await recovery.goto(origin);
    await expect(recovery.getByRole('button', { name: '重试地图' })).toBeVisible();
    failGeometry = false;
    await recovery.getByRole('button', { name: '重试地图' }).click();
    await expect(recovery.locator('[data-testid="world-map"]')).toHaveAttribute(
      'data-ready',
      'true',
      { timeout: 30_000 },
    );
    await recovery.close();

    const slow = await browser.newPage();
    await guest(slow);
    let releaseMain;
    const mainGate = new Promise((resolve) => {
      releaseMain = resolve;
    });
    await slow.route('**/src/main.tsx', async (route) => {
      await mainGate;
      await route.continue();
    });
    let stallPolicy = true;
    await slow.route('**/api/v1/policies/snapshot', (route) => {
      if (!stallPolicy) return route.continue();
    });
    await slow.goto(origin, { waitUntil: 'commit' });
    await expect(slow.locator('.startup-loading')).toBeVisible();
    releaseMain();
    await expect(slow.locator('.policy-service-state')).toHaveAttribute('aria-busy', 'true', {
      timeout: 30_000,
    });
    await expect(slow.locator('.policy-service-state')).toContainText('政策服务连接超时', {
      timeout: 20_000,
    });
    await expect(slow.locator('.policy-service-state')).toHaveAttribute('aria-busy', 'false');
    stallPolicy = false;
    await slow.locator('.policy-service-state').getByRole('button', { name: '重试' }).click();
    await expect(slow.locator('.policy-service-state')).toContainText('服务端校验', {
      timeout: 20_000,
    });
    await slow.close();

    const reduced = await browser.newPage({ reducedMotion: 'reduce' });
    await guest(reduced);
    await reduced.goto(origin + '/#account/settings');
    await reduced.getByRole('button', { name: '关于这个原型' }).click();
    expect(
      await reduced
        .locator('dialog')
        .evaluate((element) => getComputedStyle(element).animationDuration),
    ).toBe('0s');
    await reduced.keyboard.press('Escape');
    await expect(reduced.locator('dialog')).toHaveCount(0);
    await reduced.close();
    console.log(
      'Motion acceptance: persistent canvas, modal exit/focus, mobile, map retry, reduced motion passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
