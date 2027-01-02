import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';

// 独立账号会话走完整的浏览器授权路径，不让测试客户端接触网页 Cookie。
export async function verifyConnections(api, password) {
  mkdirSync('.local/mcp-ui', { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.CI ? undefined : 'chrome',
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
        await page.getByText('只读', { exact: true }).waitFor();
        await page.getByText('允许全部访问', { exact: true }).waitFor();
        await page.waitForTimeout(320);
        await shot('consent');
        await click('拒绝连接');
        await page.waitForURL(api + '/?error=access_denied');
        await page.locator('#panel').waitFor();
        await click('个人中心');
        await click('已连接的助手');
        await page.getByText('MCP 服务器').waitFor();
        await page.waitForTimeout(350);
        await shot('clients');
        await click('返回个人中心');
        await click('通知设置');
        await page.getByText('邮件服务暂未启用').waitFor();
        await page.waitForTimeout(350);
        await shot('mail');
        await page.goto(url);
        await page.getByText('允许全部访问', { exact: true }).click();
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
                name: '关西之行',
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
        await page.goto(api + '/?drafts');
        await page.locator('.draftMap img').first().waitFor();
        await page.waitForTimeout(450);
        await shot('draft');
        await click('确认变更');
        await page.waitForURL(api + '/');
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
