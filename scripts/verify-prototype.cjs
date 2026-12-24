const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch({
    channel: process.env.VISAMAP_BROWSER || 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const output = path.resolve('artifacts/test-results');
    await fs.mkdir(output, { recursive: true });
    const errors = [];
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
    const baseURL = process.env.VISAMAP_TEST_URL || 'http://127.0.0.1:5173';
    const nav = page.getByRole('navigation', { name: '主导航', exact: true });
    await page.goto(baseURL);
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
      timeout: 20000,
    });
    const detail = page.getByTestId('destination-detail');
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await expect(page.locator('.country-marker[data-country="JP"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="CN"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="HK"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="MO"]')).toBeHidden();
    const japanFlag = page.locator('.country-marker[data-country="JP"]');
    const japanName = japanFlag.locator('.country-marker-name');
    await page.mouse.move(10, 100);
    await expect(japanName).toBeHidden();
    const selectedShadow = await japanFlag.evaluate(
      (element) => getComputedStyle(element).boxShadow,
    );
    await japanFlag.hover();
    await expect(japanName).toBeVisible();
    await expect(japanName).toHaveText('日本');
    const hoverShadow = await japanFlag.evaluate((element) => getComputedStyle(element).boxShadow);
    if (selectedShadow !== hoverShadow || selectedShadow === 'none')
      throw new Error('Selected flag does not retain its emphasized shadow');
    await page.mouse.move(10, 100);
    await expect(japanName).toBeHidden();
    await expect(detail.getByTestId('policy-provenance')).toContainText('参考外部链接');
    await expect(detail.getByRole('link', { name: /JAPAN eVISA/ })).toBeVisible();
    await page.screenshot({ path: path.join(output, 'desktop-map.png') });
    await page.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).uncheck();
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await expect(page.locator('.country-marker[data-country="JP"]')).not.toHaveClass(/has-visa/);
    await page.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).check();
    await expect(page.locator('.country-marker[data-country="JP"]')).not.toHaveClass(/has-visa/);
    await expect(page.locator('.map-legend')).toHaveCount(0);
    await expect(page.locator('.coverage-summary')).toHaveCount(0);
    await expect(page.locator('.access-summary strong')).toHaveCount(2);
    await expect(page.locator('.access-summary strong').first()).toContainText('个免签');
    await expect(page.locator('.access-summary strong').nth(1)).toContainText('张有效签证');
    const selectCountry = async (name) => {
      await page.getByRole('textbox', { name: '搜索国家或地区' }).fill(name);
      await page.getByRole('button', { name: `查看${name}详情`, exact: true }).click();
    };
    await selectCountry('韩国');
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await expect(page.locator('.country-marker[data-country="KR"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="KR-49"]')).toBeHidden();
    await detail.getByRole('button', { name: /济州岛/ }).click();
    await expect(detail.getByRole('heading', { name: '济州岛', exact: true })).toBeVisible();
    await expect(detail.locator('.status-badge')).toHaveText('免签');
    await expect(page.locator('.country-marker[data-country="KR-49"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="KR"]')).toBeHidden();
    await expect(page.locator('.country-marker[data-country="KR-49"]')).toHaveAttribute(
      'data-status',
      'free',
    );
    await expect(detail).toContainText('经韩国其他地区转机不适用');
    await expect(page.locator('.country-marker[data-country="KR-49"] img')).toHaveAttribute(
      'src',
      '/flags/kr.svg',
    );
    await page.screenshot({ path: path.join(output, 'jeju-policy.png') });
    await detail.getByRole('button', { name: /韩国其他地区/ }).click();
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await expect(page.locator('.country-marker[data-country="KR-49"]')).toBeHidden();
    await expect(page.locator('.country-marker[data-country="KR"]')).toBeVisible();
    // Seoul coordinates projected through the initial KR view (Mercator, zoom 4.6).
    const mapBox = await page.locator('.map-canvas').boundingBox();
    if (!mapBox) throw new Error('Map viewport is unavailable');
    const kr = JSON.parse(
      await fs.readFile('public/data/destination-catalog.json', 'utf8'),
    ).destinations.find((item) => item.code === 'KR');
    const scale = 512 * 2 ** kr.zoom;
    const mercatorY = (latitude) =>
      (1 - Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) / Math.PI) / 2;
    const seoulX = mapBox.x + mapBox.width / 2 + ((125.76 - kr.center[0]) / 360) * scale;
    const seoulY =
      mapBox.y + mapBox.height / 2 + (mercatorY(39.03) - mercatorY(kr.center[1])) * scale;
    await page.mouse.move(seoulX, seoulY);
    const preview = page.locator('.hover-flag-preview[data-hover-country="KP"]');
    await expect(preview).toBeVisible();
    const before = await preview.boundingBox();
    await page.mouse.move(seoulX + 8, seoulY + 8);
    const after = await preview.boundingBox();
    if (
      !before ||
      !after ||
      Math.abs(before.x - after.x) > 0.5 ||
      Math.abs(before.y - after.y) > 0.5
    )
      throw new Error('Hover flag moved with pointer');
    await page.mouse.move(10, 100);
    await expect(page.locator('.hover-flag-preview')).toBeHidden();
    const persistent = await page
      .locator('.country-marker[data-country]')
      .evaluateAll((elements) =>
        elements
          .filter((element) => getComputedStyle(element).display !== 'none')
          .map((element) => ({ code: element.dataset.country, status: element.dataset.status })),
      );
    if (persistent.some((item) => item.code === 'KP' || item.code === 'MN'))
      throw new Error('Non-priority flags persisted without a personal visa');
    // Selecting a non-priority region pins its fixed flag until the selection changes.
    await page.mouse.click(seoulX, seoulY);
    await expect(detail.getByRole('heading', { name: '朝鲜', exact: true })).toBeVisible();
    await page.mouse.move(10, 100);
    const pinned = page.locator('.country-marker[data-country="KP"]');
    await expect(pinned).toBeVisible();
    await expect(pinned).toHaveClass(/selected/);
    if (await pinned.evaluate((element) => getComputedStyle(element).outlineStyle !== 'none'))
      throw new Error('Selected flag retains an outline');
    await selectCountry('韩国');
    await expect(pinned).toBeHidden();
    await selectCountry('朝鲜');
    await expect(pinned).toBeVisible();
    // East of Korea and north of Japan: open ocean in the focused Pyongyang view.
    const oceanBox = await page.locator('.map-canvas').boundingBox();
    const kp = JSON.parse(
      await fs.readFile('public/data/destination-catalog.json', 'utf8'),
    ).destinations.find((item) => item.code === 'KP');
    const oceanScale = 512 * 2 ** kp.zoom;
    if (!oceanBox) throw new Error('Map viewport is unavailable');
    await page.mouse.click(
      oceanBox.x + oceanBox.width / 2 + ((132 - kp.center[0]) / 360) * oceanScale,
      oceanBox.y + oceanBox.height / 2 + (mercatorY(40) - mercatorY(kp.center[1])) * oceanScale,
    );
    await expect(detail).toBeHidden();
    await expect(pinned).toBeHidden();
    await selectCountry('菲律宾');
    await expect(detail.locator('.status-badge')).toHaveText('免签');
    await expect(detail).toContainText('NAIA');
    await expect(detail.getByTestId('policy-provenance')).toContainText('2027.01.15');
    await expect(page.locator('.country-marker[data-country="PH"]')).toHaveAttribute(
      'data-status',
      'free',
    );
    await page.screenshot({ path: path.join(output, 'philippines-policy.png') });
    await selectCountry('泰国');
    await expect(detail.locator('.detail-checks')).toContainText('TDAC');
    await expect(detail.locator('.detail-checks')).not.toContainText('工作');
    await expect(detail.locator('.detail-checks')).not.toContainText('护照');
    await expect(detail.locator('.credential-policy-list')).toContainText(
      '本次入境最多允许停留 30 天',
    );
    await expect(detail.locator('.credential-policy-list')).toContainText('180天内累计');
    await expect(detail.locator('.detail-checks')).not.toContainText('180天内累计');
    await selectCountry('香港特别行政区');
    await expect(detail.locator('.status-badge')).toHaveText('免签');
    await expect(detail.locator('.credential-policy-list')).toContainText('仅限过境');
    await selectCountry('阿拉伯联合酋长国');
    await expect(detail.locator('.status-badge')).toHaveText('免签');
    await expect(detail.locator('.credential-policy-list')).toContainText('90 天');
    await selectCountry('法属圭亚那');
    await expect(detail).toContainText('暂无该地区的入境规则数据。');
    await expect(page.locator('.country-marker[data-country="GF"]')).toHaveAttribute(
      'data-status',
      'unknown',
    );
    await selectCountry('巴西');
    await expect(detail.locator('.credential-policy-list')).toContainText('自首次入境起12个月累计');
    await expect(detail.locator('.detail-checks')).toHaveCount(0);
    await page.getByLabel('预计离境日').fill('2027-01-02');
    await page.getByLabel('预计入境日').fill('2027-01-01');
    await expect(detail.locator('.status-badge')).toHaveText('旅行超出已知政策期限');
    await expect(detail.locator('.credential-policy-list')).toContainText('免签条件待确认');
    await expect(detail.locator('.credential-policy-list')).not.toContainText(
      '本次入境最多允许停留',
    );
    await page.getByLabel('预计入境日').fill('2026-10-10');
    await page.getByLabel('预计离境日').fill('2026-10-16');
    await expect(detail.locator('.status-badge')).toHaveText('免签');
    await page.getByRole('textbox', { name: '搜索国家或地区' }).fill('越南');
    await page.getByRole('button', { name: '查看越南详情', exact: true }).click();
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await expect(detail.getByTestId('missing-credential')).toContainText(
      '需取得适用于旅游目的的签证',
    );
    await expect(
      detail.getByTestId('missing-credential').getByTestId('application-method'),
    ).toHaveText('根据该国政策，签证申请方式为出发前在线申请电子签证。');
    await expect(detail.locator('.detail-checks')).toHaveCount(0);
    await expect(page.locator('.country-marker[data-country="VN"]')).toHaveAttribute(
      'data-status',
      'required',
    );
    await expect(detail.getByTestId('policy-provenance')).toContainText('外部汇总');
    await detail.getByRole('button', { name: /富国岛/ }).click();
    await expect(detail.getByRole('heading', { name: '富国岛', exact: true })).toBeVisible();
    await expect(detail.locator('.status-badge')).toHaveText('免签');
    await expect(detail).toContainText('口岸过境区域');
    await expect(detail).toContainText('6个月');
    await expect(detail.getByTestId('policy-provenance')).toContainText('越南外交部');
    await expect(page.locator('.country-marker[data-country="VN-PQ"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="VN"]')).toBeHidden();
    await page.screenshot({ path: path.join(output, 'phu-quoc-policy.png') });
    await detail.getByRole('button', { name: /越南其他地区/ }).click();
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await expect(page.locator('.country-marker[data-country="VN"]')).toBeVisible();
    await expect(page.locator('.country-marker[data-country="VN-PQ"]')).toBeHidden();
    await detail.getByRole('button', { name: '录入这个目的地的签证' }).click();
    await page.getByLabel('签证类型', { exact: true }).selectOption('VN:EVISA');
    await page.getByLabel('签证生效日', { exact: true }).fill('2026-10-01');
    await page.getByLabel('签证到期日', { exact: true }).fill('2027-10-01');
    await page.getByLabel('单次可停留天数', { exact: true }).fill('30');
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(detail.locator('.status-badge')).toHaveText('已有签证可用');
    const credentialList = detail.getByRole('list', { name: '证件与签证要求' });
    await expect(credentialList.getByRole('listitem')).toHaveCount(2);
    await expect(credentialList.getByRole('listitem').first()).toContainText('中国护照');
    await expect(credentialList.getByRole('listitem').first().locator('img')).toHaveAttribute(
      'src',
      '/flags/cn.svg',
    );
    await expect(credentialList.getByRole('listitem').nth(1)).toContainText('越南旅游电子签证');
    await expect(credentialList.getByRole('listitem').nth(1)).toContainText('1年多次');
    await expect(credentialList.getByRole('listitem').first()).toContainText('证件有效');
    await expect(credentialList.getByRole('listitem').nth(1)).toContainText('签证有效');
    await expect(credentialList.getByRole('listitem').nth(1)).toHaveClass(
      /credential-visa-block.*usable/,
    );
    await expect(credentialList.getByRole('listitem').nth(1)).toContainText(
      '本次入境最多允许停留 30 天',
    );
    await expect(detail.locator('.trip-detail')).toHaveCount(0);
    await expect(detail.getByRole('heading', { name: '日期与停留校验' })).toHaveCount(0);
    await expect(page.locator('.query-stay')).toHaveText('计划停留 7 天');
    await expect(credentialList.getByRole('listitem').nth(1).locator('img')).toHaveAttribute(
      'src',
      '/flags/vn.svg',
    );
    await expect(detail.locator('.detail-description')).toHaveCount(0);
    await expect(page.locator('.country-marker[data-country="VN"]')).toHaveAttribute(
      'data-status',
      'owned',
    );
    await page.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).uncheck();
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await page.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).check();
    await expect(detail.locator('.status-badge')).toHaveText('已有签证可用');
    await nav.getByRole('button', { name: '我的证件' }).click();
    await expect(
      page.getByRole('heading', { name: '越南旅游电子签证', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('progressbar', { name: '日本短期滞在旅游签证剩余有效期' }),
    ).toHaveAttribute('aria-valuenow', '61');
    await page.screenshot({ path: path.join(output, 'desktop-documents.png') });
    await page.getByRole('button', { name: '折叠中国护照' }).click();
    await expect(page.getByRole('heading', { name: '越南旅游电子签证' })).not.toBeVisible();
    await page.getByRole('button', { name: '展开中国护照' }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: '越南旅游电子签证' })).toBeVisible();
    await expect(page.locator('.wallet-notes')).toHaveCount(0);
    await expect(page.locator('.prototype-badge')).toHaveCount(0);
    const originalFolder = page.locator('.passport-folder[data-passport-id="passport-cn"]');
    await originalFolder.getByRole('button', { name: '编辑证件', exact: true }).click();
    await page.getByRole('textbox', { name: '证件识别名称' }).fill('主用护照');
    await page.getByRole('button', { name: '保存证件', exact: true }).click();
    await expect(originalFolder.locator('.folder-toggle strong')).toHaveText('中国护照 主用护照');
    await expect(originalFolder.locator('.folder-tab')).toHaveCount(0);
    await expect(originalFolder.locator('.folder-toggle small')).toContainText('有效期至');
    await expect(originalFolder.locator('.folder-toggle small')).toContainText('张签证记录');
    await page.getByRole('button', { name: '添加证件', exact: true }).click();
    await page.getByRole('button', { name: '保存证件', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('textbox', { name: '证件识别名称' }).fill('主用护照');
    await page.getByLabel('证件到期日', { exact: true }).fill('2035-10-01');
    await page.getByRole('button', { name: '保存证件', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('已用于另一张旅行证件');
    await page.getByRole('textbox', { name: '证件识别名称' }).fill('备用护照');
    await page.getByRole('button', { name: '保存证件', exact: true }).click();
    const secondFolder = page.locator('.passport-folder').filter({ hasText: '备用护照' });
    await expect(secondFolder.locator('.folder-toggle strong')).toHaveText('中国护照 备用护照');
    await expect(secondFolder.getByRole('heading', { name: '越南旅游电子签证' })).toHaveCount(0);
    await secondFolder.getByRole('button', { name: '设为默认', exact: true }).click();
    await nav.getByRole('button', { name: '探索地图' }).click();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await page
      .getByRole('checkbox', { name: '查询证件：中国护照 主用护照', exact: true })
      .uncheck();
    await page.getByRole('checkbox', { name: '查询证件：中国护照 备用护照', exact: true }).check();
    await selectCountry('越南');
    await expect(detail.locator('.status-badge')).toHaveText('需提前办理签证');
    await nav.getByRole('button', { name: '我的证件' }).click();
    await originalFolder.getByRole('button', { name: '设为默认', exact: true }).click();
    await nav.getByRole('button', { name: '探索地图' }).click();
    await page
      .getByRole('checkbox', { name: '查询证件：中国护照 备用护照', exact: true })
      .uncheck();
    await page.getByRole('checkbox', { name: '查询证件：中国护照 主用护照', exact: true }).check();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await selectCountry('越南');
    await expect(detail.locator('.status-badge')).toHaveText('已有签证可用');
    await nav.getByRole('button', { name: '我的证件' }).click();
    await page.getByRole('button', { name: '编辑越南旅游电子签证' }).click();
    await page.getByLabel('签证生效日', { exact: true }).fill('2025-01-01');
    await page.getByLabel('签证到期日', { exact: true }).fill('2026-10-02');
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(page.getByRole('heading', { name: '越南旅游电子签证' })).not.toBeVisible();
    await page.getByRole('button', { name: /^已过期/ }).click();
    await expect(page.getByText('已过期 1 天', { exact: true })).toBeVisible();
    await nav.getByRole('button', { name: '探索地图' }).click();
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await page.getByRole('textbox', { name: '搜索国家或地区' }).fill('越南');
    await page.getByRole('button', { name: '查看越南详情', exact: true }).click();
    await expect(page.getByTestId('destination-detail').locator('.status-badge')).toHaveText(
      '需提前办理签证',
    );
    await expect(page.getByTestId('destination-detail').getByRole('listitem').nth(1)).toContainText(
      '签证已过期',
    );
    await page.getByRole('button', { name: '关闭目的地详情' }).click();
    await page.getByRole('button', { name: '查看世界地图' }).click();
    await nav.getByRole('button', { name: '用户中心' }).click();
    await expect(page.getByRole('heading', { name: '我的期限时间线' })).toBeVisible();
    const reminder = page.getByRole('checkbox', { name: '启用到期提醒' });
    await reminder.uncheck();
    await expect(page.getByRole('heading', { name: '提醒已关闭' })).toBeVisible();
    await reminder.check();
    const calendarDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出日历提醒' }).click();
    const calendarFile = await calendarDownload;
    await calendarFile.saveAs(path.join(output, 'reminders.ics'));
    const calendar = await fs.readFile(path.join(output, 'reminders.ics'), 'utf8');
    if (!calendar.includes('BEGIN:VEVENT') || !calendar.includes('BEGIN:VALARM'))
      throw new Error('Calendar download is incomplete');
    await nav.getByRole('button', { name: '我的证件' }).click();
    await page.getByRole('button', { name: /^已过期/ }).click();
    await page.getByRole('button', { name: '删除越南旅游电子签证' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '删除签证', exact: true }).click();
    await expect(page.getByRole('heading', { name: '越南旅游电子签证' })).not.toBeVisible();
    await page.getByRole('button', { name: '本地数据管理' }).click();
    const backupDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出记录备份' }).click();
    const backupFile = await backupDownload;
    await backupFile.saveAs(path.join(output, 'backup.json'));
    const backup = JSON.parse(await fs.readFile(path.join(output, 'backup.json'), 'utf8'));
    if (backup.visas.length !== 2) throw new Error('Incorrect export record count');
    await page.locator('input[type="file"]').setInputFiles(path.join(output, 'backup.json'));
    await expect(page.getByRole('dialog')).toContainText('预览备份导入');
    await page.getByRole('button', { name: '确认导入', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(/备份已导入/);
    await page.screenshot({ path: path.join(output, 'desktop-wallet-final.png') });
    const layouts = [];
    for (const width of [1440, 1024, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await nav.getByRole('button', { name: '探索地图' }).click();
      await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
      const dimensions = await page.evaluate(() => ({
        viewport: innerWidth,
        content: document.documentElement.scrollWidth,
      }));
      if (dimensions.content > dimensions.viewport)
        throw new Error(`Horizontal overflow at ${width}px`);
      layouts.push({ width, ...dimensions });
    }
    const mobile = await context.newPage();
    mobile.on('pageerror', (error) => errors.push(error.message));
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
    await mobile.goto(baseURL);
    await expect(mobile.getByTestId('world-map')).toHaveAttribute('data-ready', 'true');
    await mobile.screenshot({ path: path.join(output, 'mobile-map.png'), fullPage: true });
    await mobile.getByRole('textbox', { name: '搜索国家或地区' }).fill('日本');
    await mobile.getByRole('button', { name: '查看日本详情', exact: true }).click();
    await expect(mobile.getByTestId('destination-detail')).toBeVisible();
    await mobile.screenshot({ path: path.join(output, 'mobile-detail.png') });
    await mobile.getByRole('button', { name: '关闭目的地详情' }).click();
    const mobileNav = mobile.getByRole('navigation', { name: '手机导航' });
    await mobileNav.getByRole('button', { name: '证件', exact: true }).click();
    await expect(
      mobile.getByRole('progressbar', { name: '日本短期滞在旅游签证剩余有效期' }),
    ).toBeVisible();
    await mobile.screenshot({ path: path.join(output, 'mobile-documents.png'), fullPage: true });
    for (const width of [390, 320]) {
      await mobile.setViewportSize({ width, height: 844 });
      for (const tab of ['地图', '证件', '我的']) {
        await mobileNav.getByRole('button', { name: tab, exact: true }).click();
        const dimensions = await mobile.evaluate(() => ({
          viewport: innerWidth,
          content: document.documentElement.scrollWidth,
        }));
        if (dimensions.content > dimensions.viewport)
          throw new Error(`Horizontal overflow at ${width}px on ${tab}`);
        layouts.push({ width, tab, ...dimensions });
      }
    }
    const permitContext = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
    });
    const permitPage = await permitContext.newPage();
    permitPage.on('pageerror', (error) => errors.push(error.message));
    await permitPage.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
    await permitPage.goto(baseURL);
    await permitPage.getByRole('button', { name: '我的证件', exact: true }).click();
    await permitPage.getByRole('button', { name: '添加证件', exact: true }).click();
    await permitPage.getByLabel('旅行证件类型').selectOption('hkmo');
    await permitPage.getByLabel('证件识别名称').fill('港澳证-test');
    await permitPage.getByLabel('证件到期日').fill('2035-01-01');
    await permitPage.getByRole('button', { name: '保存证件', exact: true }).click();
    await permitPage
      .locator('.passport-folder')
      .filter({ hasText: '港澳证-test' })
      .getByRole('button', { name: '设为默认' })
      .click();
    await permitPage.getByRole('button', { name: '探索地图', exact: true }).click();
    await permitPage.getByRole('checkbox', { name: /^查询证件：中国护照/ }).uncheck();
    await permitPage.getByRole('checkbox', { name: /^查询证件：港澳通行证/ }).check();
    await expect(permitPage.locator('.country-marker[data-country="US"]')).toBeHidden();
    await permitPage.getByRole('textbox', { name: '搜索国家或地区' }).fill('俄罗斯');
    await permitPage.getByRole('button', { name: '查看俄罗斯详情', exact: true }).click();
    const inapplicableDetail = permitPage.getByTestId('destination-detail');
    for (const purpose of ['tourism', 'other']) {
      await permitPage.getByLabel('旅行目的', { exact: true }).selectOption(purpose);
      await expect(inapplicableDetail.locator('.status-badge')).toHaveText('不适用');
      await expect(
        inapplicableDetail.locator('.credential-policy-list > li').first(),
      ).toContainText('该旅行证件不适用');
      await expect(
        inapplicableDetail.locator('.credential-policy-list > li').first(),
      ).not.toContainText('证件有效');
      await expect(inapplicableDetail.locator('.credential-check').first()).toHaveClass(/expired/);
    }
    await permitPage.getByLabel('旅行目的', { exact: true }).selectOption('tourism');
    await permitPage.getByRole('textbox', { name: '搜索国家或地区' }).fill('香港');
    await permitPage.getByRole('button', { name: '查看香港特别行政区详情', exact: true }).click();
    const permitDetail = permitPage.getByTestId('destination-detail');
    await expect(permitDetail.locator('.status-badge')).toHaveText('需专用通行证 / 许可');
    await permitDetail.getByRole('button', { name: '录入这个目的地的签证 / 许可' }).click();
    await expect(permitPage.getByRole('dialog')).toContainText('添加签证 / 许可');
    await expect(permitPage.getByRole('textbox', { name: '签证名称', exact: true })).toHaveCount(0);
    await permitPage.getByLabel('签证类型', { exact: true }).selectOption('HK:G');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-10-01');
    await permitPage.getByLabel('签证到期日', { exact: true }).fill('2027-10-01');
    await permitPage.getByLabel('单次可停留天数', { exact: true }).fill('30');
    await permitPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(permitDetail.locator('.status-badge')).toHaveText('已有许可可用');
    await expect(permitPage.locator('.country-marker[data-country="HK"]')).toHaveAttribute(
      'data-status',
      'owned',
    );
    await permitPage.reload();
    await permitPage.getByRole('textbox', { name: '搜索国家或地区' }).fill('香港');
    await permitPage.getByRole('button', { name: '查看香港特别行政区详情', exact: true }).click();
    await expect(permitDetail.locator('.status-badge')).toHaveText('已有许可可用');
    await permitPage.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).uncheck();
    await expect(permitDetail.locator('.status-badge')).toHaveText('需专用通行证 / 许可');
    await permitPage.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).check();
    await expect(permitDetail.locator('.status-badge')).toHaveText('已有许可可用');
    await permitPage.screenshot({ path: path.join(output, 'special-permit.png') });
    await permitPage.getByRole('checkbox', { name: /^查询证件：港澳通行证/ }).uncheck();
    await permitPage.getByRole('checkbox', { name: /^查询证件：中国护照/ }).check();
    const selectCredentialDestination = async (name) => {
      await permitPage.getByRole('textbox', { name: '搜索国家或地区' }).fill(name);
      await permitPage.getByRole('button', { name: `查看${name}详情`, exact: true }).click();
    };
    await selectCredentialDestination('日本');
    await permitDetail.getByRole('button', { name: '录入这个目的地的签证' }).click();
    await permitPage.getByLabel('签证类型', { exact: true }).selectOption('JP:短期滞在-观光');
    await expect(permitPage.getByLabel('允许入境次数').locator('option')).toHaveText([
      '多次',
      '单次',
    ]);
    await permitPage.getByLabel('允许入境次数').selectOption('single');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-10-03');
    await expect(permitPage.getByLabel('签证到期日', { exact: true })).toHaveValue('2027-01-03');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-11-03');
    await expect(permitPage.getByLabel('签证到期日', { exact: true })).toHaveValue('2027-02-03');
    await permitPage.getByLabel('签证到期日', { exact: true }).fill('2027-03-10');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-12-03');
    await expect(permitPage.getByLabel('签证到期日', { exact: true })).toHaveValue('2027-03-10');
    await permitPage.getByRole('button', { name: '关闭弹窗' }).click();
    await selectCredentialDestination('韩国');
    await expect(permitDetail.getByTestId('missing-credential')).toContainText('韩国旅游签证');
    await expect(permitDetail.getByTestId('missing-credential')).toContainText('C-3-9');
    await permitPage.screenshot({ path: path.join(output, 'missing-visa.png') });
    await selectCredentialDestination('墨西哥');
    await expect(permitDetail.getByTestId('alternative-credential')).toContainText(
      '有效美国多次签证',
    );
    await permitDetail.getByRole('button', { name: '录入美国签证', exact: true }).click();
    await expect(permitPage.getByLabel('签证目的地', { exact: true })).toHaveValue('US');
    await permitPage.getByRole('button', { name: '取消', exact: true }).click();
    await selectCredentialDestination('菲律宾');
    await expect(
      permitDetail.getByTestId('alternative-credential').filter({ hasText: '日本签证' }),
    ).toContainText('初次允许停留7天');
    await selectCredentialDestination('美国');
    await expect(permitDetail.getByTestId('missing-credential')).toContainText('B-2 或 B1/B2');
    await permitPage.getByLabel('旅行目的', { exact: true }).selectOption('other');
    await expect(permitPage.locator('.basis-controls')).toHaveCount(0);
    await expect(permitPage.locator('.country-marker[data-country="CN"]')).toHaveAttribute(
      'data-status',
      'home',
    );
    await expect(permitPage.locator('.country-marker[data-country="TH"]')).toBeHidden();
    await expect(permitDetail.getByTestId('missing-credential')).toHaveCount(0);
    await permitDetail.getByRole('button', { name: '录入这个目的地的签证' }).click();
    await permitPage.getByLabel('签证类型', { exact: true }).selectOption('US:H-1B');
    await expect(permitPage.getByLabel('签证旅行用途')).toHaveValue('work');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-10-01');
    await permitPage.getByLabel('签证到期日', { exact: true }).fill('2027-10-01');
    await permitPage.getByLabel('单次可停留天数', { exact: true }).fill('365');
    await permitPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(permitDetail.locator('.status-badge')).toHaveText('工作签证可用');
    await expect(permitPage.locator('.country-marker[data-country="US"]')).toHaveAttribute(
      'data-status',
      'work',
    );
    await expect(permitPage.locator('.country-marker[data-country="US"]')).toBeVisible();
    await permitPage.screenshot({ path: path.join(output, 'non-tourism-map.png') });
    await expect(permitDetail.getByRole('button', { name: '录入这个目的地的签证' })).toBeVisible();
    await permitPage.getByLabel('旅行目的', { exact: true }).selectOption('tourism');
    await expect(permitDetail.locator('.status-badge')).not.toHaveText('已有签证可用');
    await expect(permitDetail.getByTestId('missing-credential')).toContainText('B-2 或 B1/B2');
    await permitDetail.getByRole('button', { name: '录入这个目的地的签证' }).click();
    await permitPage.getByLabel('签证类型', { exact: true }).selectOption('US:B1/B2');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-10-01');
    await permitPage.getByLabel('签证到期日', { exact: true }).fill('2027-10-01');
    await permitPage.getByLabel('单次可停留天数', { exact: true }).fill('180');
    await permitPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(permitDetail.locator('.credential-policy-row')).toHaveCount(3);
    await expect(permitDetail.locator('.status-badge')).toHaveText('已有签证可用');
    await expect(permitDetail.locator('.credential-visa-block.usable')).toHaveCount(1);
    await expect(permitDetail.locator('.credential-visa-block.usable').first()).toContainText(
      '美国B1/B2类旅游签证',
    );
    await permitPage.screenshot({ path: path.join(output, 'multiple-visa-purposes.png') });
    await selectCredentialDestination('墨西哥');
    await expect(permitDetail.locator('.status-badge')).toHaveText('凭美国签证免签');
    await expect(permitDetail.locator('.credential-visa-block.usable').first()).toContainText(
      '美国H-1B类工作签证',
    );
    await expect(permitDetail.locator('.credential-visa-block.usable').first()).toContainText(
      '最多允许停留 180 天',
    );
    await expect(permitDetail.getByTestId('missing-credential')).toHaveCount(0);
    await expect(permitDetail.locator('.policy-provenance')).toContainText(
      '墨西哥使馆：第三国签证入境便利',
    );
    await permitPage.screenshot({ path: path.join(output, 'third-country-visa.png') });
    await permitPage.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).uncheck();
    await expect(permitDetail.locator('.status-badge')).toHaveText('需提前办理签证');
    await permitPage.getByRole('checkbox', { name: '叠加所选证件绑定的签证' }).check();
    await selectCredentialDestination('美国');
    await permitPage.getByLabel('旅行目的', { exact: true }).selectOption('other');
    const touristVisaBlock = permitDetail
      .locator('.credential-visa-block')
      .filter({ hasText: '美国B1/B2类旅游签证' });
    // The recorded tourism purpose does not become business merely because B1/B2 supports it.
    await expect(touristVisaBlock).toContainText('该签证不适用于非旅游目的。');
    await expect(touristVisaBlock).not.toContainText('签证有效');
    await expect(touristVisaBlock).not.toContainText('本次入境最多允许停留');
    await expect(touristVisaBlock).not.toHaveClass(/usable/);
    const workVisaBlock = permitDetail
      .locator('.credential-visa-block')
      .filter({ hasText: '美国H-1B类工作签证' });
    await expect(workVisaBlock).toContainText('签证有效');
    await expect(workVisaBlock).toHaveClass(/usable/);
    await selectCredentialDestination('日本');
    await permitPage.getByLabel('旅行目的', { exact: true }).selectOption('other');
    await permitDetail.getByRole('button', { name: '录入这个目的地的签证' }).click();
    await permitPage.getByLabel('签证类型', { exact: true }).selectOption('JP:留学:residence');
    await permitPage.getByLabel('签证生效日', { exact: true }).fill('2026-10-01');
    await permitPage.getByLabel('签证到期日', { exact: true }).fill('2027-10-01');
    await permitPage.getByLabel('单次可停留天数', { exact: true }).fill('365');
    await permitPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(permitDetail.locator('.status-badge')).not.toHaveText('已有入境证件可用');
    await expect(permitDetail).toContainText('尚未确认入境或再入境许可');
    await permitDetail
      .locator('.credential-visa-row')
      .filter({ hasText: '日本留学在留证件' })
      .click();
    await permitPage.getByRole('checkbox', { name: '已确认入境或再入境许可' }).check();
    await permitPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(permitDetail.locator('.status-badge')).toHaveText('留学签证可用');
    await permitPage.reload();
    await selectCredentialDestination('日本');
    await expect(permitPage.getByLabel('旅行目的', { exact: true })).toHaveValue('other');
    await expect(permitDetail.locator('.status-badge')).toHaveText('留学签证可用');
    await selectCredentialDestination('加拿大');
    await permitDetail.getByRole('button', { name: '录入这个目的地的签证' }).click();
    await expect(permitPage.getByLabel('签证类型', { exact: true }).locator('option')).toHaveCount(
      1,
    );
    await expect(permitPage.getByRole('dialog')).toContainText('类型目录尚未收录');
    await expect(permitPage.getByRole('textbox', { name: '签证类别', exact: true })).toHaveCount(0);
    await permitPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(permitPage.getByRole('dialog')).toBeVisible();
    await permitPage.getByRole('button', { name: '关闭弹窗' }).click();
    await permitContext.close();
    const demoContext = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
    });
    const demoPage = await demoContext.newPage();
    await demoPage.clock.setFixedTime(new Date('2026-10-03T04:00:00Z'));
    await demoPage.goto(baseURL);
    await demoPage
      .getByRole('navigation', { name: '主导航', exact: true })
      .getByRole('button', { name: '我的证件' })
      .click();
    await demoPage.getByRole('button', { name: '编辑日本短期滞在旅游签证' }).click();
    await expect(demoPage.locator('.demo-record-check')).toHaveCount(0);
    await expect(demoPage.getByRole('textbox', { name: '签证名称', exact: true })).toHaveCount(0);
    await demoPage.getByRole('button', { name: '保存签证', exact: true }).click();
    await demoPage
      .getByRole('navigation', { name: '主导航', exact: true })
      .getByRole('button', { name: '探索地图' })
      .click();
    await expect(demoPage.getByTestId('destination-detail').locator('.status-badge')).toHaveText(
      '已有签证可用',
    );
    await expect(demoPage.getByTestId('destination-detail')).not.toContainText(
      '以上按手动录入的证件计算',
    );
    await demoContext.close();
    if (errors.length) throw new Error(`Browser errors:\n${errors.join('\n')}`);
    await fs.writeFile(
      path.join(output, 'verification.json'),
      JSON.stringify(
        {
          passed: true,
          tested: [
            'MapLibre geometry and SVG flags',
            'credential checkbox',
            'search and details',
            'visa add/edit/delete',
            'passport folder collapse',
            'refresh persistence',
            'expiry re-evaluation',
            'reminder toggle',
            'calendar download',
            'JSON export/import',
            'global directory, source attribution and coverage',
            'official corrections and special document requirements',
            'policy deadline and unresolved territories',
            'demo visas excluded from live policy computation',
            'desktop/tablet/mobile layout',
          ],
          layouts,
          browserErrors: errors,
        },
        null,
        2,
      ),
    );
    console.log(
      'Prototype verification passed: desktop, tablet, mobile, CRUD, persistence, map eligibility, reminders and exports.',
    );
  } finally {
    await browser.close();
  }
}

verify().catch((error) => {
  console.error(error);
  process.exit(1);
});
