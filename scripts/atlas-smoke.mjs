import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

export async function verify(api, password) {
  mkdirSync('artifacts/atlas', { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.CI ? undefined : 'chrome',
    headless: true,
  });
  try {
    for (const width of [1440, 390]) {
      const mobile = width <= 760;
      const page = await browser.newPage({
        viewport: { width, height: mobile ? 844 : 900 },
        isMobile: mobile,
        hasTouch: mobile,
        locale: 'zh-CN',
      });
      const errors = [];
      page.on('pageerror', (e) => {
        errors.push(e.message);
        console.log('page error', e.stack?.slice(0, 490));
      });
      page.on('response', (r) => {
        if (r.status() >= 400) console.log(r.status(), r.url());
      });
      const button = (name) => page.getByRole('button', { name, exact: true }).first();
      const click = (name) => button(name).click();
      const shot = (name) =>
        page.screenshot({ path: 'artifacts/atlas/' + width + '-' + name + '.png' });
      page.setDefaultTimeout(6500);
      try {
        await page.goto(api);
        await page.getByLabel('本地密码').fill(password);
        await click('登录本地账号');
        await page.locator('#panel').waitFor();
        await page.locator('.totals strong').waitFor();
        assert.ok(Number(await page.locator('.totals strong').innerText()) > 0);
        await page.waitForTimeout(450);
        const noLegend = async () => assert.equal(await page.locator('#legend').count(), 0);
        await noLegend();
        await shot('home');
        if (!mobile) {
          const search = page.getByPlaceholder('搜索国家、城市或景点');
          const panel = page.locator('#panel');
          for (const [code, alias] of [
            ['HK', '香港'],
            ['MO', '澳门'],
            ['TW', '台湾'],
          ]) {
            const display = '中国' + alias;
            for (const q of [alias, display]) {
              await search.fill(q);
              await panel.locator('.row').getByText(display, { exact: true }).first().waitFor();
            }
            const marker = page.locator('.marker[data-code=' + code + ']');
            assert.ok((await marker.getAttribute('aria-label'))?.startsWith(display + '，'));
          }
          for (const [name, site] of [
            ['香港', '太平山顶'],
            ['澳门', '大三巴牌坊'],
            ['新加坡', '滨海湾花园'],
            ['摩纳哥'],
            ['直布罗陀'],
            ['梵蒂冈'],
            ['圣马力诺'],
            ['纽埃'],
          ]) {
            await search.fill(name);
            await panel.locator('.row b').filter({ hasText: name }).first().click();
            await panel.locator('h1').filter({ hasText: name }).waitFor();
            assert.equal(await panel.locator('.cityFind').count(), 0, name);
            if (site) {
              await click(site);
              await panel.locator('h1').filter({ hasText: site }).waitFor();
              await panel.locator('.back').click();
              await panel.locator('h1').filter({ hasText: name }).waitFor();
            }
            await panel.locator('.back').click();
            await search.waitFor();
          }
          // Verify Vietnam partial visa-free merging & Phu Quoc city data (entry + pay + weather).
          await search.fill('越南');
          await panel
            .locator('.row')
            .filter({ hasText: '越南' })
            .filter({ hasText: '部分免签' })
            .first()
            .click();
          await panel
            .locator('.cityRow')
            .filter({ hasText: '富国岛' })
            .filter({ hasText: '免签' })
            .first()
            .click();
          await panel.locator('h1').filter({ hasText: '富国岛' }).waitFor();
          await panel
            .locator('.clItem')
            .filter({ hasText: '入境' })
            .filter({ hasText: '岛内免签' })
            .waitFor();
          await panel.locator('.clItem').filter({ hasText: '支付' }).waitFor();
          await panel.locator('.clItem').filter({ hasText: '天气' }).waitFor();
          await panel.locator('.back').click();
          await panel.locator('.back').click();
          await search.waitFor();
          const cnProvsLoaded = page.waitForResponse(
            (r) => r.url().endsWith('/api/v2/atlas/cn/provinces') && r.status() === 200,
          );
          await page.reload();
          await page.locator('.totals strong').waitFor();
          await cnProvsLoaded;
          // Verify China domestic exploration & multi-scale province loading.
          await search.fill('西安');
          await panel.locator('.cityRow b').filter({ hasText: '西安' }).first().click();
          await panel.locator('h1').filter({ hasText: '西安' }).waitFor();
          assert.equal(await panel.locator('.clItem').filter({ hasText: '入境' }).count(), 0);
          await panel.locator('.clItem').filter({ hasText: '天气' }).waitFor();
          await panel.locator('.clItem').filter({ hasText: '景点' }).click();
          await click('兵马俑');
          await panel.locator('h1').filter({ hasText: '兵马俑' }).waitFor();
          await panel.locator('.back').click();
          await panel.locator('h1').filter({ hasText: '西安' }).waitFor();
          await panel.locator('.back').click();
          await panel.locator('h1').filter({ hasText: '中国' }).waitFor();
          await shot('cn-provinces');
          await panel.locator('.back').click();
          await search.waitFor();
          await search.fill('');
          await page.locator('.totals strong').waitFor();
        }
        if (!mobile) {
          await click('证件');
          await page.locator('dialog .docRowMain').filter({ hasText: '中国护照' }).click();
          await page.getByLabel('中国护照有效期至').fill('2036-03-21');
          const update = page.waitForResponse(
            (r) => r.url().endsWith('/workspace') && r.request().method() === 'PUT',
          );
          const evaluated = page.waitForResponse((r) =>
            r.url().includes('/api/v2/evaluations?revision='),
          );
          await click('应用');
          const response = await evaluated;
          assert.equal(response.status(), 200);
          assert.equal((await response.json()).revision, (await (await update).json()).revision);
          await page.locator('.totals strong').waitFor();
          assert.equal((await update).status(), 200);
        }
        if (!mobile) {
          const flag = page.locator('.marker[data-code=JP]');
          assert.equal(await flag.getAttribute('aria-label'), '日本，需签证');
          assert.match(
            await page.locator('.marker[data-code=ID]').getAttribute('aria-label'),
            /，落地签$/,
          );
          for (const [code, label] of Object.entries({
            GE: '免签',
            TN: '免签',
            IR: '免签',
            LB: '落地签',
            KH: '落地签',
            TJ: '电子签证',
            PH: '指定机场免签',
            HK: '条件免签',
          })) {
            const node = page.locator('.marker[data-code=' + code + ']');
            assert.ok((await node.getAttribute('aria-label'))?.endsWith('，' + label), code);
          }
          const box = await flag.boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          assert.equal(await page.locator('#tip b').textContent(), '日本');
          assert.equal(await page.locator('#tip span').count(), 0);
          await page.mouse.down();
          await page.mouse.move(865, 420, { steps: 9 });
          await page.mouse.up();
          const wheel = async (n) => {
            for (let i = 0; i < n; i++) {
              await page.mouse.wheel(0, -295);
              await page.waitForTimeout(230);
            }
          };
          await wheel(2);
          const city = await button('地图定位京都').boundingBox();
          assert.ok(
            await page.locator('.marker[data-code=JP]').isVisible(),
            'flag should remain visible before street detail',
          );
          await page.mouse.move(city.x + city.width / 2, city.y + city.height / 2);
          await wheel(6);
          await button('地图定位清水寺').waitFor();
          await page.locator('#attr.detailed').waitFor();
          await page.waitForTimeout(450);
          assert.equal(
            await page.locator('.marker[data-code=JP]').isVisible(),
            false,
            'flag should fade out in street detail',
          );
          await shot('street');
          await click('地图定位清水寺');
          await page.locator('h1').filter({ hasText: '清水寺' }).waitFor();
          const saved = () =>
            page.waitForResponse(
              (r) => r.url().endsWith('/workspace') && r.request().method() === 'PUT',
            );
          const save = saved();
          await click('收藏清水寺');
          assert.equal((await save).status(), 200);
          await click('添加到行程');
          const add = saved();
          await page.locator('dialog .primary').click();
          assert.equal((await add).status(), 200);
          await page.reload();
          await page.locator('#panel').waitFor();
          await click('旅程');
          await page.locator('.station').filter({ hasText: '清水寺' }).waitFor();
          await noLegend();
          // Verify left-panel city selector works when adding a trip.
          await click('添加到行程');
          await page.getByLabel('搜索城市或国家/地区').fill('大阪');
          await page.locator('#panel .citySelectRow').filter({ hasText: '大阪' }).first().click();
          await page.locator('dialog .identity b').filter({ hasText: '大阪' }).waitFor();
          await page.keyboard.press('Escape');
          await click('探索');
          await page.locator('.geoPin.starred').filter({ hasText: '清水寺' }).first().click();
          await page.locator('h1').filter({ hasText: '清水寺' }).waitFor();
          await page.keyboard.press('Escape');
          await click('旅程');
          await page.locator('.station').filter({ hasText: '京都' }).first().click();
        } else {
          await page.locator('.marker[data-code=JP]').click();
          await page.waitForTimeout(970);
          await click('地图定位京都');
          await page.waitForTimeout(1000);
          await shot('kyoto');
          await click('旅程');
          await page.locator('.station').filter({ hasText: '京都' }).first().click();
        }
        await panel.locator('.clItem').filter({ hasText: '天气' }).click();
        await page.getByText('Open-Meteo', { exact: true }).waitFor({ timeout: 15500 });
        await page.waitForTimeout(600);
        await shot('forecast');
        await click('旅程');
        // City-bound domestic trip must survive save, city edit, and archive on both layouts.
        await click('添加到行程');
        await page.getByLabel('搜索城市或国家/地区').fill('南京');
        await page.locator('#panel .citySelectRow').filter({ hasText: '南京' }).first().click();
        await page.locator('#start').fill('2024-02-05');
        await page.locator('#end').fill('2024-02-06');
        const submitCity = async () => {
          const saved = page.waitForResponse(
            (r) => r.url().endsWith('/workspace') && r.request().method() === 'PUT',
          );
          await page.locator('dialog .primary').click();
          assert.ok((await saved).ok());
          return page.evaluate(async () => (await (await fetch('/api/v2/workspace')).json()).state);
        };
        const stopItem = (await submitCity()).line.find((t) => t.city === '南京');
        assert.ok(Number.isFinite(stopItem.cityId) && stopItem.cityId > 0);
        await page.locator('.station').filter({ hasText: '南京' }).click();
        await click('编辑行程');
        await page.getByRole('button', { name: '更换城市', exact: true }).click();
        await page.getByLabel('搜索城市或国家/地区').fill('杭州');
        await page.locator('#panel .citySelectRow').filter({ hasText: '杭州' }).first().click();
        const edited = (await submitCity()).line.find((t) => t.id === stopItem.id);
        assert.equal(edited.city, '杭州');
        assert.ok(Number.isFinite(edited.cityId) && edited.cityId > 0);
        await click('确认到访并归档');
        const archived = (await submitCity()).trips.find((t) => t.id === stopItem.id);
        assert.equal(archived.city, '杭州');
        assert.ok(Number.isFinite(archived.cityId) && archived.cityId > 0);
        await page
          .locator('.travelTabs button[aria-pressed=true]')
          .filter({ hasText: '已走过' })
          .waitFor();
        await page.locator('.tripScopeBar button').filter({ hasText: '国内' }).click();
        await page.locator('.station').filter({ hasText: '杭州' }).waitFor();
        await page.locator('.tripScopeBar button').filter({ hasText: '全部' }).click();
        await noLegend();
        await click('个人中心');
        await click('退出登录');
        await page.locator('dialog .primary').click();
        await page.getByLabel('本地密码').waitFor();
        assert.deepEqual(errors, []);
        console.log('PASS browser', width);
      } catch (e) {
        console.log('failure', width, (await page.locator('body').innerText()).slice(-235));
        await shot('error');
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
