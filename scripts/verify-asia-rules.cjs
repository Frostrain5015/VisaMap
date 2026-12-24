const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const output = path.resolve('artifacts/asia-rules');
  await fs.mkdir(output, { recursive: true });
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        hasTouch: width === 390,
        isMobile: width === 390,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
      await page.goto('http://127.0.0.1:5173/');
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const detail = page.getByTestId('destination-detail');
      const select = async (name) => {
        if (width === 390 && (await detail.count()))
          await page.getByRole('button', { name: '关闭目的地详情' }).click();
        await page.getByLabel('搜索国家或地区').fill(name);
        if (width === 390) {
          const mobileList = page.locator('.mobile-list-toggle');
          if ((await mobileList.getAttribute('aria-expanded')) === 'false')
            await mobileList.click();
        }
        await page.getByRole('button', { name: `查看${name}详情`, exact: true }).click();
      };
      await select('印度尼西亚');
      await expect(detail).toContainText('通常允许逗留 30 天');
      await expect(detail).toContainText('延期一次至累计60天');
      await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('ID:B1');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('30');
      await expect(page.getByLabel('允许入境次数')).toHaveValue('single');
      await page.getByLabel('签证类型', { exact: true }).selectOption('ID:C1');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('60');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await page.getByLabel('签证到期日').fill('2027-10-01');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '印度尼西亚C1类旅游签证',
      );
      await expect(detail).not.toContainText('B1可申请延期');
      await select('尼泊尔');
      await expect(detail).toContainText('15 / 30 / 90天停留档位');
      await expect(detail).toContainText('公历年旅游累计停留最多150天');
      await page.screenshot({ path: path.join(output, `nepal-${width}.png`) });
      await select('斯里兰卡');
      await expect(detail.getByTestId('missing-credential')).toContainText('申请免费');
      await expect(detail.getByTestId('missing-credential')).toContainText(
        '第二次入境不重新计算30天',
      );
      await expect(detail.locator('.detail-checks')).toHaveCount(0);
      await select('菲律宾');
      const alternative = detail
        .getByTestId('alternative-credential')
        .filter({ hasText: '统一申根' });
      await expect(alternative).toContainText('初次允许停留7天');
      await expect(alternative.locator('img')).toHaveAttribute('src', '/flags/eu.svg');
      await alternative.getByRole('button').click();
      await expect(page.getByLabel('签证目的地')).toHaveValue('SCH');
      await page.getByRole('button', { name: '关闭弹窗' }).click();
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      const setTrip = async (start, end) => {
        const conditions = page.getByRole('button', { name: /查询条件/ });
        if (width === 390 && (await conditions.getAttribute('aria-expanded')) !== 'true')
          await conditions.click();
        // Set the end first to avoid an invalid intermediate date range.
        await page.getByLabel('预计离境日').fill(end);
        await page.getByLabel('预计入境日').fill(start);
        if (width === 390 && (await conditions.getAttribute('aria-expanded')) === 'true')
          await conditions.click();
      };
      await setTrip('2026-10-10', '2026-11-08');
      await select('孟加拉国');
      await expect(detail.locator('.credential-policy-list')).toContainText('通常允许逗留 30 天');
      await expect(detail.locator('.credential-policy-list')).toContainText('500美元');
      await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('BD:VOA');
      await expect(page.getByLabel('单次可停留天数')).toHaveValue('30');
      await expect(page.getByLabel('允许入境次数')).toHaveValue('single');
      await page.getByRole('button', { name: '关闭弹窗' }).click();
      await select('巴林');
      await expect(detail.locator('.credential-policy-list')).toContainText('14 / 30天停留档位');
      await expect(detail.locator('.credential-policy-list')).toContainText('国际机场');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-07-01', '2026-09-30');
      await select('约旦');
      await expect(detail.locator('.status-badge')).toHaveText('可办理落地签');
      await expect(detail.locator('.credential-policy-list')).toContainText('通常允许逗留 3 个月');
      await expect(detail.locator('.credential-policy-list')).toContainText('侯赛因国王大桥');
      await page.screenshot({ path: path.join(output, `jordan-calendar-${width}.png`) });
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-07-01', '2026-10-01');
      await select('约旦');
      await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-10-10', '2026-11-08');
      await select('菲律宾');
      await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('PH:9(a-2)');
      await page.getByLabel('签证生效日').fill('2026-08-01');
      await page.getByLabel('签证到期日').fill('2026-10-10');
      await page.getByLabel('单次可停留天数').fill('30');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '菲律宾9(a-2)旅游访问签证',
      );
      await expect(detail.locator('.status-badge')).toHaveText('已有签证可用');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-10-15', '2026-10-28');
      await select('伊朗');
      await expect(detail.locator('.status-badge')).toHaveText('免签');
      await expect(detail.locator('.credential-policy-list')).toContainText('21 天');
      await expect(detail.locator('.credential-policy-list')).toContainText('以色列');
      await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('IR:F');
      await expect(page.getByRole('dialog')).toContainText('离境前须向移民警察局申办离境签证');
      await page.getByRole('button', { name: '关闭弹窗' }).click();
      await select('黎巴嫩');
      await expect(detail.locator('.credential-policy-list')).toContainText('通常允许逗留 1 个月');
      await expect(detail.locator('.credential-policy-list')).toContainText('落地签免费');
      await expect(detail.locator('.credential-policy-list')).toContainText('以色列');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-10-01', '2026-11-01');
      await select('黎巴嫩');
      await expect(detail.locator('.status-badge')).toHaveText('延长停留资格待确认');
      await expect(detail.getByText('注意事项', { exact: true })).toHaveCount(0);
      await expect(detail.locator('.credential-policy-list')).toContainText('确认延长至3个月');
      await page.screenshot({ path: path.join(output, `lebanon-extension-${width}.png`) });
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-10-15', '2026-10-28');
      await select('柬埔寨');
      await expect(detail.locator('.status-badge')).toHaveText('免签');
      await expect(detail).toContainText('本次入境最多允许停留 14 天');
      await expect(detail).not.toContainText('申请落地签');
      await expect(detail.getByText(/本次适用2026年6月15日至10月15日/)).toHaveCount(1);
      await page.screenshot({ path: path.join(output, `cambodia-window-${width}.png`) });
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-10-16', '2026-10-29');
      await select('柬埔寨');
      await expect(detail.locator('.status-badge')).toHaveText('可办理落地签');
      await expect(detail).toContainText('通常允许逗留 30 天');
      await expect(detail.locator('.credential-policy-list')).not.toContainText('临时免签');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-10-10', '2026-11-08');
      await select('老挝');
      await expect(detail).toContainText('磨丁铁路口岸暂不可办理落地签');
      await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
      await page.getByLabel('签证类型', { exact: true }).selectOption('LA:EVISA');
      await expect(page.getByRole('dialog')).toContainText('入境截止日');
      await page.getByLabel('签证生效日').fill('2026-10-01');
      await expect(page.getByLabel('签证到期日')).toHaveValue('2026-11-30');
      await page.getByLabel('签证到期日').fill('2026-10-10');
      await page.getByRole('button', { name: '保存签证', exact: true }).click();
      await expect(detail.locator('.credential-visa-block.usable')).toContainText(
        '老挝旅游电子签证',
      );
      await expect(detail).not.toContainText('暂不可办理落地签');
      await expect(detail).toContainText('入境后按允许停留天数计算');
      await page.getByRole('button', { name: '关闭目的地详情' }).click();
      await setTrip('2026-11-01', '2026-11-30');
      for (const name of ['哈萨克斯坦', '乌兹别克斯坦', '阿塞拜疆']) {
        await select(name);
        await expect(detail).toContainText('每180天累计停留不超过90天');
        await expect(detail).toContainText('本次入境最多允许停留 30 天');
        await expect(detail).not.toContainText('注意事项');
        if (name === '阿塞拜疆') await expect(detail).toContainText('超过15天，须办理停留住址登记');
      }
      await page.screenshot({ path: path.join(output, `azerbaijan-${width}.png`) });
      await context.close();
    }
    console.log(
      'Asia desktop/mobile rules passed: arrival duration, type defaults, note ownership, ETA and Schengen alternative.',
    );
  } finally {
    await browser.close();
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
