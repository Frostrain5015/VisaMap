const { chromium, expect } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of process.argv.includes('--smoke') ? [1440] : [1440, 390, 2600]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      // Expose the real camera in the test response only, without a production global.
      await page.route('**/src/components/WorldMap.tsx*', async (route) => {
        const response = await route.fetch();
        const body = await response.text();
        if (!body.includes('mapRef.current = map;')) throw new Error('Map test hook missing');
        await route.fulfill({
          response,
          body: body
            .replace('mapRef.current = map;', 'mapRef.current = map; window.__testMap = map;')
            .replace('} catch {', '} catch (error) { console.error(error);'),
        });
      });
      page.on('pageerror', (error) => console.log('PAGE ERROR', error.stack));
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.log(msg.text());
      });
      await page.goto('http://127.0.0.1:5173');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const bounds = async (scenario) => {
        const result = await page.evaluate(() => {
          const map = window.__testMap;
          const box = map.getBounds();
          return { south: box.getSouth(), north: box.getNorth(), pitch: map.getPitch() };
        });
        expect(result.south, scenario).toBeGreaterThanOrEqual(-60.0001);
        expect(result.north, scenario).toBeLessThanOrEqual(80.0001);
        expect(result.pitch).toBe(0);
      };
      await bounds('initial');
      expect(await page.evaluate(() => window.__testMap.getRenderWorldCopies())).toBe(true);
      for (const longitude of [-460, 260, 620, -255, 465]) {
        await page.evaluate(
          (lng) => window.__testMap.jumpTo({ center: [lng, 35], zoom: 3 }),
          longitude,
        );
        expect(await page.evaluate(() => window.__testMap.getCenter().lng)).toBeCloseTo(
          longitude,
          2,
        );
        await bounds('horizontal wrap');
        await page.evaluate(() => window.__testMap.fire('move'));
        const flags = await page.locator('.country-marker:visible').count();
        expect(flags).toBeGreaterThan(0);
      }
      for (const direction of [-1, -1, -1, 1, 1, 1]) {
        const before = await page.evaluate(() => window.__testMap.getCenter().lng);
        await page.evaluate(
          (sign) =>
            window.__testMap.panBy([sign * 512 * 2 ** window.__testMap.getZoom() * 0.4, 0], {
              duration: 0,
            }),
          direction,
        );
        const after = await page.evaluate(() => window.__testMap.getCenter().lng);
        const angularDistance = Math.abs(((((after - before) % 360) + 540) % 360) - 180);
        expect(angularDistance).toBeCloseTo(144, 2);
        await bounds('multi-world horizontal pan');
      }
      await page.getByRole('button', { name: '查看世界地图', exact: true }).click();
      await page.waitForFunction(() => !window.__testMap.isMoving());
      await bounds('world overview');
      await page.evaluate(() => window.__testMap.panBy([0, -100000], { duration: 0 }));
      await bounds('southern drag limit');
      await page.evaluate(() => window.__testMap.panBy([0, 100000], { duration: 0 }));
      await bounds('northern drag limit');
      await page.evaluate(() => window.__testMap.setZoom(0));
      await bounds('maximum zoom out');
      await page.setViewportSize({ width, height: 1200 });
      await page.evaluate(() => window.__testMap.resize());
      await bounds('tall viewport');
      await page.getByRole('button', { name: '回到常驻地所在大洲', exact: true }).click();
      await page.waitForFunction(() => !window.__testMap.isMoving());
      await bounds('Asia reset');
      await page.screenshot({ path: `artifacts/map-bounds-${width}.png` });
      console.log(`Map ${width}: initial/world/drag/zoom/resize/reset bounds passed`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
