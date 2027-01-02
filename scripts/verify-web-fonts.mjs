import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';

const dist = resolve('dist');
const assets = await readdir(resolve(dist, 'assets'));
const cssName = assets.find((name) => name.startsWith('index-') && name.endsWith('.css'));
assert.ok(cssName, 'run npm run build before testing fonts');
const sample =
  '\u6843\u5712\u5340 \u54e1\u6797 \u5609\u7fa9\u5e02 \u99ac\u516c \u82b1\u84ee\u5e02 \u53f0\u6771 \u6046\u6625\u93ae';
const simplified = '\u4e25\u4e1d\u4e3e\u53bf\u5218';
const fontSource = await readFile('src/atlas/fonts.ts', 'utf8');
const mapStack = fontSource.match(/'("AtlasSC".+sans-serif)'/)[1];
const pageHtml = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/${cssName}">
<main><p id="baseline">\u4e2d\u56fd</p><p id="tc"></p><p id="sc"></p><p id="canvas-pin"></p><canvas></canvas></main>`;
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(pageHtml);
    }
    const file = resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(dist + sep)) {
      res.statusCode = 403;
      return res.end();
    }
    const data = await readFile(file);
    res.setHeader(
      'Content-Type',
      file.endsWith('.woff2')
        ? 'font/woff2'
        : file.endsWith('.css')
          ? 'text/css'
          : 'application/octet-stream',
    );
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.FONT_TEST_BROWSER || (process.env.CI ? undefined : 'msedge'),
    headless: true,
  });
  const page = await browser.newPage({ locale: 'zh-CN' });
  const fontRequests = new Set();
  page.on('response', (r) => {
    if (r.url().endsWith('.woff2') && r.ok()) fontRequests.add(new URL(r.url()).pathname);
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.evaluate(() => document.fonts.ready);
  const baselineCount = fontRequests.size;
  await page.evaluate(
    ({ sample, simplified, mapStack }) => {
      document.querySelector('#tc').textContent = sample.replaceAll(' ', '');
      document.querySelector('#sc').textContent = simplified;
      let pin = document.querySelector('#canvas-pin');
      pin.textContent = sample.replaceAll(' ', '');
      pin.style.font = '500 12px ' + mapStack;
    },
    { sample, simplified, mapStack },
  );
  await page.evaluate(
    async ({ sample, mapStack }) => {
      // Trigger the same Canvas path used in Atlas. DOM text and Canvas must
      // resolve the downloaded Noto faces, including after new shards arrive.
      const g = document.querySelector('canvas').getContext('2d');
      g.font = '500 12px ' + mapStack;
      g.fillText(sample, 2, 20);
      await document.fonts.ready;
      g.clearRect(0, 0, 300, 150);
      g.fillText(sample, 2, 20);
    },
    { sample, mapStack },
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  for (const selector of ['#tc', '#sc', '#canvas-pin']) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    console.log(
      selector,
      fonts.map(({ familyName, isCustomFont, glyphCount }) => ({
        familyName,
        isCustomFont,
        glyphCount,
      })),
    );
    assert.ok(
      fonts.length > 0 &&
        fonts.every((f) => f.isCustomFont && /Noto Sans (SC|TC)/i.test(f.familyName)),
      selector + ' should only use self-hosted Noto Chinese glyphs',
    );
    if (selector === '#tc')
      assert.ok(
        fonts.some((f) => /Noto Sans TC/i.test(f.familyName)),
        'Traditional fallback not used',
      );
  }
  const downloaded = await Promise.all(
    [...fontRequests].map((p) => stat(resolve(dist, '.' + p)).then((s) => s.size)),
  );
  console.log(
    'Font requests: baseline',
    baselineCount,
    'with TC/SC sample',
    fontRequests.size,
    'bytes',
    downloaded.reduce((a, b) => a + b, 0),
  );
  assert.ok(fontRequests.size < 35, 'font shards should load on demand');
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
}
