import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';

// 独立账号会话走完整的浏览器授权路径，不让测试客户端接触网页 Cookie。
export async function verifyConnections(api, password) {
  mkdirSync('.local/mcp-ui', { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.CI ? undefined : process.env.FONT_TEST_BROWSER || 'msedge',
    headless: true,
  });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 390 ? 844 : 900 },
        locale: 'zh-CN',
      });
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      page.setDefaultTimeout(9000);
      const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
      const shot = (name) =>
        page.screenshot({ path: '.local/mcp-ui/' + width + '-' + name + '.png' });
      const uri = api + '/';
      const { client_id } = await (
        await fetch(api + '/oauth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_name: 'Tropic Test', redirect_uris: [uri] }),
        })
      ).json();
      const verifier = randomBytes(32).toString('base64url');
      const url =
        api +
        '/oauth/authorize?' +
        new URLSearchParams({
          client_id,
          response_type: 'code',
          redirect_uri: uri,
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
          resource: api + '/mcp',
        });
      try {
        await page.goto(url);
        await page.getByLabel('本地密码').fill(password);
        await click('登录本地账号');
        await page.getByRole('button', { name: '允许只读', exact: true }).waitFor();
        await page.getByText('允许完全访问', { exact: true }).waitFor();
        await page.locator('.consentBridge .consentParty').first().waitFor();
        assert.equal(await page.locator('.consentBridge .consentParty').count(), 2);
        await page.locator('.assistantGate section').evaluate(async (el) => {
          await Promise.allSettled(el.getAnimations().map((a) => a.finished));
        });
        await shot('consent');
        await click('拒绝');
        await page.waitForURL(api + '/?error=access_denied');
        await page.locator('#panel').waitFor();
        await click('个人中心');
        await click('管理 Agent 连接');
        await page.locator('.assistantPromptText').waitFor();
        await page.waitForTimeout(350);
        await shot('clients');
        await click('返回上一级');
        await click('通知设置');
        await page.getByText('邮件服务暂未启用').waitFor();
        await page.waitForTimeout(350);
        await shot('mail');
        await page.goto(url);
        await page.getByText('允许完全访问', { exact: true }).click();
        await page.waitForURL((u) => u.searchParams.has('code'));
        const code = new URL(page.url()).searchParams.get('code');
        const response = await fetch(api + '/oauth/token', {
          method: 'POST',
          body: new URLSearchParams({
            client_id,
            code,
            redirect_uri: uri,
            code_verifier: verifier,
            grant_type: 'authorization_code',
            resource: api + '/mcp',
          }),
        });
        const { access_token } = await response.json();
        assert.ok(access_token);
        // ClientInfo may supply an icon after authentication even when DCR had none.
        const inlineIcon =
          'data:image/svg+xml;base64,' +
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#087f70"/></svg>',
          ).toString('base64');
        const initialized = await fetch(api + '/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: 'Bearer ' + access_token,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 20,
            method: 'initialize',
            params: {
              protocolVersion: '2025-11-25',
              capabilities: {},
              clientInfo: {
                name: 'Tropic Test',
                version: '1.0',
                icons: [{ src: inlineIcon, mimeType: 'image/svg+xml', sizes: ['32x32'] }],
              },
            },
          }),
        });
        assert.equal(initialized.status, 200);

        await page.locator('#panel').waitFor();
        const tripName = '关西之行 ' + width;
        const start = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10);
        const draft = await fetch(api + '/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: 'Bearer ' + access_token,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: {
              name: 'create_trip_draft',
              arguments: {
                name: tripName,
                stops: [
                  { cityId: 1857910, start, end: start },
                  { cityId: 1853909, start, end: start, sameEntry: true },
                ],
              },
            },
          }),
        });
        const item = await draft.json();
        assert.equal(item.result.isError, false, item.result.content[0].text.slice(0, 80));
        assert.equal(item.result.structuredContent.result.status, 'applied');
        await page.locator('#panel').waitFor();
        // Returning to the map refreshes committed Agent changes without a confirmation screen.
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.locator('#modes').getByRole('button', { name: '旅程', exact: true }).click();
        await page
          .locator('.journeyPill')
          .filter({ hasText: tripName })
          .waitFor({ timeout: 12000 });
        await page.goto(api + '/?drafts');
        await page.locator('#panel').waitFor();
        assert.equal(await page.locator('.draftMap, .tripDraft, .draftActions').count(), 0);
        const snapshot = await page.evaluate(async () => (await fetch('/api/v2/workspace')).json());
        assert.ok(snapshot.state.journeys?.some((j) => j.name === tripName));
        await click('个人中心');
        await click('管理 Agent 连接');
        await page.locator('.agentSessionCard').first().waitFor();
        assert.equal(await page.locator('.agentTypeTag, .agentBadge').count(), 0);
        const session = page
          .locator('.agentSessionCard')
          .filter({ hasText: 'Tropic Test' })
          .first();
        await session.locator('.agentFavicon img').waitFor();
        assert.equal(
          await session
            .locator('.agentFavicon img')
            .evaluate((img) => img.complete && img.naturalWidth > 0),
          true,
        );
        await shot('direct-write');
        // 无客户端图标和官网时，授权页与已有连接都应从同源接口按需取得图标。
        for (const name of ['ChatGPT', 'WorkBuddy Connector', 'Google']) {
          const registered = await fetch(api + '/oauth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_name: name, redirect_uris: [uri] }),
          });
          const client = (await registered.json()).client_id;
          const consent = new URL(url);
          consent.searchParams.set('client_id', client);
          await page.goto(consent.href);
          const logo = page.locator('.consentParty .agentFavicon img');
          await logo.waitFor();
          await logo.evaluate((img) => img.decode());
          assert.equal(await logo.getAttribute('src'), '/api/v2/connections/icon/' + client);
          if (name === 'Google') await shot('google-consent');
          await click('允许只读');
          await page.waitForURL((u) => u.searchParams.has('code'));
          const pair = await fetch(api + '/oauth/token', {
            method: 'POST',
            body: new URLSearchParams({
              client_id: client,
              code: new URL(page.url()).searchParams.get('code'),
              redirect_uri: uri,
              code_verifier: verifier,
              grant_type: 'authorization_code',
              resource: api + '/mcp',
            }),
          });
          assert.equal(pair.status, 200);
        }
        await page.goto(api + '/?connections');
        for (const name of ['ChatGPT', 'WorkBuddy Connector', 'Google']) {
          const card = page.locator('.agentSessionCard').filter({ hasText: name }).first();
          await card.scrollIntoViewIfNeeded();
          await card.locator('img').evaluate((img) => img.decode());
          const meta = await card.locator('.agentMetaRow').boundingBox();
          const revoke = await card.locator('.agentRevokeBtn').boundingBox();
          assert.ok(meta.y + meta.height <= revoke.y);
          assert.ok(Math.abs(meta.x + meta.width / 2 - revoke.x - revoke.width / 2) < 2);
          assert.ok((await card.boundingBox()).height < 96);
        }
        await page
          .locator('.agentSessionList')
          .screenshot({ path: '.local/mcp-ui/' + width + '-logos.png' });
        assert.deepEqual(errors, []);
        console.log('PASS consent and account panels', width);
      } catch (e) {
        await shot('failure');
        console.error(errors);
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
