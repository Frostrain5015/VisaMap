import { chromium, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Map as LibreMap } from 'maplibre-gl';
import { mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';

type ProbeWindow = Window & {
  motionMap?: LibreMap;
  pixels?: number[][];
  indicatorSeen?: boolean;
  failStorage?: boolean;
};
const origin = process.env.VISAMAP_URL ?? 'http://127.0.0.1:5173';
const data = seedData('2026-10-07');
data.visas[0].expiresOn = '2026-10-15';
async function guest(page: Page) {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: false, configured: false } }),
  );
}
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/final-motion', { recursive: true });
try {
  if (process.env.FINAL_MOTION_PHASE !== 'map') {
    for (const [file, label] of [
      ['WorldMap', '世界地图'],
      ['MapExplorer', '探索地图'],
      ['Journeys', '旅迹地图'],
    ]) {
      const page = await browser.newPage();
      await guest(page);
      let failing = true;
      await page.route(`**/src/components/${file}.tsx*`, (route) =>
        failing ? route.abort() : route.continue(),
      );
      await page.goto(origin);
      if (file === 'Journeys')
        await page.getByRole('button', { name: '我的旅迹', exact: true }).click();
      const module = page.locator(`[data-module="${label}"]`);
      await expect(module.getByRole('alert')).toContainText('加载失败');
      failing = false;
      await module.getByRole('button', { name: '重试加载', exact: true }).click();
      await expect(module.getByRole('alert')).toHaveCount(0);
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
        timeout: 30000,
      });
      if (file === 'Journeys') await expect(page.locator('.journey-explorer')).toBeVisible();
      await page.close();
      console.log(`Module recovery: ${file} passed.`);
    }
    const startup = await browser.newPage();
    await guest(startup);
    await startup.route('**/src/main.tsx*', (route) => route.abort());
    await startup.goto(origin);
    await expect(startup.locator('.startup-loading')).toHaveAttribute('data-failed', 'true', {
      timeout: 25000,
    });
    await startup.unroute('**/src/main.tsx*');
    await startup.getByRole('button', { name: '重新加载页面' }).click();
    await expect(startup.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
      timeout: 30000,
    });
    await startup.close();
    console.log('Startup failure and reload passed.');
    for (const [pattern, seconds, selector] of [
      ['**/src/components/MapExplorer.tsx*', 15, '[data-module="探索地图"] .module-feedback'],
      ['**/src/main.tsx*', 20, '.startup-loading[data-failed]'],
    ] as const) {
      const stalled = await browser.newPage();
      await guest(stalled);
      let releaseLoad: (() => void) | undefined;
      const gate = new Promise<void>((resolve) => {
        releaseLoad = resolve;
      });
      await stalled.route(pattern, async (route) => {
        await gate;
        await route.continue();
      });
      const start = Date.now();
      await stalled.goto(origin, { waitUntil: 'commit' });
      await expect(stalled.locator(selector)).toBeVisible({ timeout: (seconds + 10) * 1000 });
      expect(Date.now() - start).toBeGreaterThan((seconds - 1) * 1000);
      releaseLoad?.();
      await stalled.unroute(pattern);
      await stalled
        .getByRole('button', { name: seconds === 15 ? '重试加载' : '重新加载页面' })
        .click();
      await expect(stalled.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
        timeout: 30000,
      });
      await stalled.close();
      console.log(`Real ${seconds}s module/startup deadline and reload passed.`);
    }

    const busy = await browser.newPage();
    await busy.route('**/api/auth/session', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          configured: true,
          csrfToken: 'isolated-test',
          user: { id: 'isolated-test', displayName: '测试账号' },
        },
      }),
    );
    let slowPut = false;
    let release: (() => void) | undefined;
    await busy.route('**/api/archive', async (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: { data: null, revision: 0 } });
      if (slowPut)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return route.fulfill({
        status: 503,
        json: { error: slowPut ? '慢请求测试失败' : '短请求测试失败' },
      });
    });
    await busy.goto(origin + '/#account');
    await busy.evaluate(() => {
      const probe = window as ProbeWindow;
      probe.indicatorSeen = false;
      new MutationObserver(() => {
        if (document.querySelector('.busy-shield[data-indicator="true"]'))
          probe.indicatorSeen = true;
      }).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-indicator'],
      });
    });
    const account = await busy.locator('.account-view').elementHandle();
    await busy.getByRole('button', { name: '导入当前本地记录' }).click();
    await expect(busy.locator('.account-error')).toContainText('短请求测试失败');
    expect(await busy.evaluate(() => (window as ProbeWindow).indicatorSeen)).toBe(false);
    await expect(busy.locator('.busy-shield')).toHaveCount(0);
    slowPut = true;
    await busy.getByRole('button', { name: '导入当前本地记录' }).click();
    await expect(busy.locator('.busy-shield')).toHaveAttribute('data-indicator', 'true');
    await expect(busy.locator('.account-view')).toHaveAttribute('inert', '');
    expect(
      await account?.evaluate((element) => element === document.querySelector('.account-view')),
    ).toBe(true);
    release?.();
    await expect(busy.locator('.account-error')).toContainText('慢请求测试失败');
    await expect(busy.locator('.busy-shield')).toHaveCount(0);
    await busy.close();
    console.log('Short/slow request feedback and page retention passed.');

    for (const width of [1440, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await guest(page);
      await page.addInitScript((archive) => {
        localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive));
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key: string, value: string) {
          if ((window as ProbeWindow).failStorage && key === 'visamap:prototype:v1')
            throw new DOMException('Test storage quota', 'QuotaExceededError');
          return original.call(this, key, value);
        };
      }, data);
      await page.goto(origin);
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
        timeout: 30000,
      });
      await expect(page.locator('.notification-count')).toBeVisible();
      const header = await page.locator('.my-capsule').elementHandle();
      await page.locator('.my-capsule').click();
      expect(
        await header?.evaluate((element) => element === document.querySelector('.my-capsule')),
      ).toBe(true);
      await page.getByRole('tab', { name: '通知提醒' }).click();
      await page.evaluate(() => {
        (window as ProbeWindow).failStorage = true;
      });
      await page.getByLabel('启用到期提醒').uncheck();
      await expect(page.locator('.storage-error')).toBeVisible();
      await page.getByRole('button', { name: '返回地图', exact: true }).click();
      expect(
        await page.locator('.storage-error').evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const target = document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          );
          return element === target || element.contains(target);
        }),
      ).toBe(true);
      await page.evaluate(() => {
        (window as ProbeWindow).failStorage = false;
      });
      await page.locator('.my-capsule').click();
      await page.getByRole('tab', { name: '通知提醒' }).click();
      await page.getByLabel('启用到期提醒').check();
      await expect(page.locator('.storage-error')).toHaveCount(0);
      await page.getByRole('button', { name: '返回地图', exact: true }).click();
      await page.screenshot({ path: `artifacts/final-motion/${width}.png` });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.close();
      console.log(`Header, count and storage feedback: ${width}px passed.`);
    }
  }
  const map = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await guest(map);
  let releaseFlag: (() => void) | undefined;
  const flagGate = new Promise<void>((resolve) => {
    releaseFlag = resolve;
  });
  await map.route('**/flags/mn.svg', async (route) => {
    await flagGate;
    await route.continue();
  });
  await map.route('**/flags/kz.svg', (route) => route.abort());
  await map.goto(origin);
  await expect(map.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
    timeout: 30000,
  });
  const hoverCountry = async (code: string) => {
    const box = await map.locator(`.country-marker[data-country="${code}"]`).boundingBox();
    if (!box) throw new Error(`Missing anchor ${code}`);
    await map.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  };
  await hoverCountry('MN');
  const preview = map.locator('.hover-flag-preview');
  await expect(preview).toHaveAttribute('data-visible', 'true');
  await expect(preview).toHaveAttribute('data-flag-ready', 'loading');
  releaseFlag?.();
  await expect(preview).toHaveAttribute('data-flag-ready', 'true');
  await hoverCountry('KZ');
  await expect(preview).toHaveAttribute('data-hover-country', 'KZ');
  await expect(preview).toHaveAttribute('data-flag-ready', 'failed');
  await expect(preview.locator('.flag-fallback')).toBeVisible();
  await map.mouse.move(1400, 850);
  await expect(preview).toHaveAttribute('data-visible', 'false');
  await expect(preview).toHaveCSS('opacity', '0');

  const url = await map.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => name.includes('/maplibre-gl.js')),
  );
  if (!url) throw new Error('Missing shared MapLibre module URL');
  await map.evaluate(async (url) => {
    const module = (await import(url)) as typeof import('maplibre-gl');
    const setter = module.Map.prototype.setGlobalStateProperty;
    module.Map.prototype.setGlobalStateProperty = function (name: string, value: unknown) {
      const probe = window as ProbeWindow;
      if (name === 'policyBlend' && !probe.motionMap) {
        probe.motionMap = this;
        probe.pixels = [];
        this.on('render', () => {
          const point = this.project([95, 60]);
          const canvas = this.getCanvas();
          const gl = (canvas.getContext('webgl2') ??
            canvas.getContext('webgl')) as WebGLRenderingContext | null;
          if (!gl || point.x < 0 || point.y < 0) return;
          const pixel = new Uint8Array(4);
          gl.readPixels(
            Math.round(point.x),
            canvas.height - Math.round(point.y) - 1,
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixel,
          );
          if (pixel[3]) probe.pixels?.push(Array.from(pixel));
        });
      }
      return setter.call(this, name, value);
    };
  }, url);
  await map.getByRole('button', { name: '我的旅迹', exact: true }).click();
  await expect(map.locator('.map-canvas')).toHaveAttribute('data-color-blend', '1');
  await expect
    .poll(() =>
      map.evaluate(
        () => new Set((window as ProbeWindow).pixels?.map((pixel) => pixel.join(','))).size,
      ),
    )
    .toBeGreaterThan(1);
  const pixels = await map.evaluate(() => (window as ProbeWindow).pixels ?? []);
  const range = [0, 1, 2].map(
    (channel) =>
      Math.max(...pixels.map((pixel) => pixel[channel])) -
      Math.min(...pixels.map((pixel) => pixel[channel])),
  );
  expect(range.reduce((sum, value) => sum + value, 0)).toBeGreaterThan(35);
  console.log('GPU RGB ranges:', range.join(', '));
  await map.getByRole('button', { name: '探索地图', exact: true }).click();
  await map.emulateMedia({ reducedMotion: 'reduce' });
  await expect(map.locator('.map-canvas')).toHaveAttribute('data-color-blend', '1');
  expect(await map.evaluate(() => (window as ProbeWindow).motionMap?.isMoving())).toBe(false);
  await map.locator('.my-capsule').click();
  await expect(map.locator('.user-center')).toBeVisible();
  expect(
    await map.evaluate(
      () =>
        document.getAnimations().filter((animation) => animation.playState === 'running').length,
    ),
  ).toBe(0);
  await map.close();
  console.log('Hover flags, actual GPU color samples and live reduced motion passed.');
} finally {
  await browser.close();
}
