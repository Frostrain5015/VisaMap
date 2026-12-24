import type { Locator } from '@playwright/test';
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { seedData } from '../src/domain';
import { migrateArchiveV1 } from '../src/model/migrate';
import { allDestinations } from '../src/destinations';

const origin = process.env.VISAMAP_URL ?? 'http://127.0.0.1:5173';
async function observeExit(locator: Locator) {
  await locator.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error('Expected an HTML motion surface');
    const observer = new MutationObserver(() => {
      if (element.dataset.phase !== 'exit') return;
      element.dataset.observedExit = String(element.inert);
      element.dataset.observedAnimation = getComputedStyle(element).animationName;
      observer.disconnect();
    });
    observer.observe(element, { attributes: true, attributeFilter: ['data-phase', 'inert'] });
  });
}
async function observeMovement(locator: Locator) {
  await locator.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error('Expected a list');
    const observer = new MutationObserver(() => {
      if (
        Array.from(element.children).some((row) =>
          row
            .getAnimations()
            .some(
              (animation) =>
                animation.effect instanceof KeyframeEffect &&
                animation.effect.getKeyframes().some((frame) => 'translate' in frame),
            ),
        )
      ) {
        element.dataset.observedMovement = 'true';
        observer.disconnect();
      }
    });
    observer.observe(element, { childList: true });
  });
}
async function captureSelectionScroll(locator: Locator) {
  await locator.evaluate((element) => {
    element.addEventListener(
      'click',
      () => {
        const scroller = element.closest<HTMLElement>('.map-panel-card-body');
        if (scroller) scroller.dataset.selectionScroll = String(scroller.scrollTop);
      },
      { capture: true, once: true },
    );
  });
}

const data = seedData('2026-10-07');
data.passports[0].issuedOn = '2024-01-01';
data.passports.push({
  ...data.passports[0],
  id: 'passport-hk',
  type: 'hksar',
  issuer: 'HK',
  name: '香港特区护照',
  identifier: '测试香港护照',
});
data.selectedPassportIds = data.passports.map((p) => p.id);
data.visas = data.visas.map((visa) => ({
  ...visa,
  isDemo: false,
  maxStay: visa.destination === 'JP' ? 1 : visa.maxStay,
}));
data.visas.push({
  ...data.visas[0],
  id: 'expired-jp',
  expiresOn: '2026-01-01',
  startsOn: '2025-01-01',
});
data.normalized = migrateArchiveV1(data);
data.normalized.stays = [
  {
    id: 'journey-jp',
    travelerId: data.normalized.travelers[0].id,
    jurisdictionId: 'JP',
    entryOn: '2025-06-01',
    exitOn: '2025-06-07',
    documentId: data.passports[0].id,
    status: 'actual',
    kind: 'visit',
    title: '东京旅行',
  },
  {
    id: 'journey-fr',
    travelerId: data.normalized.travelers[0].id,
    jurisdictionId: 'FR',
    entryOn: '2025-08-01',
    exitOn: '2025-08-07',
    documentId: data.passports[0].id,
    status: 'actual',
    kind: 'visit',
    title: '巴黎旅行',
  },
];

const browser = await chromium.launch({ channel: 'chrome', headless: true });
await mkdir('artifacts/content-motion', { recursive: true });
try {
  for (const width of process.env.MOTION_WIDTH
    ? [Number(process.env.MOTION_WIDTH)]
    : [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'zh-CN' });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((archive) => {
      localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive));
    }, data);
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { authenticated: false, configured: false } }),
    );
    await page.goto(origin);
    await expect(page.getByTestId('world-map')).toHaveAttribute('data-ready', 'true', {
      timeout: 30_000,
    });
    const explore = page.locator('.map-view[data-active="true"]');
    const openPanel = async (label: string) => {
      const toggle = explore.getByRole('button', { name: label, exact: true });
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    };
    await openPanel('推荐目的地');
    await explore.getByRole('tab', { name: /全球目录/ }).click();
    await expect(explore.locator('.windowed-list')).toHaveAttribute(
      'data-total',
      String(
        allDestinations.filter((d) => !data.passports.some((p) => p.issuer === d.code)).length,
      ),
    );
    expect(await explore.locator('.discovery-card').count()).toBeLessThan(25);
    await explore.locator('.windowed-list button').first().focus();
    await page.keyboard.press('End');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.activeElement?.closest<HTMLElement>('[data-virtual-index]')?.dataset
              .virtualIndex,
        ),
      )
      .toBe(
        String(
          allDestinations.filter((d) => !data.passports.some((p) => p.issuer === d.code)).length -
            1,
        ),
      );
    await page.keyboard.press('Home');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.activeElement?.closest<HTMLElement>('[data-virtual-index]')?.dataset
              .virtualIndex,
        ),
      )
      .toBe('0');
    const body = explore.locator('.map-panel-card[data-expanded="true"] .map-panel-card-body');
    await body.evaluate((element) => {
      element.scrollTop = 30;
    });
    const japanButton = explore.getByRole('button', { name: '查看日本详情', exact: true });
    await captureSelectionScroll(japanButton);
    await japanButton.click();
    const beforeScroll = Number(await body.getAttribute('data-selection-scroll'));
    await expect(explore.getByTestId('destination-detail')).toBeVisible();
    await expect(explore.locator('.document-policy-section').first()).toHaveAttribute(
      'data-document-id',
      'passport-hk',
    );
    await explore
      .locator(
        '.document-policy-section[data-document-id="passport-cn"] li.credential-visa-block .credential-visa-row',
      )
      .first()
      .click();
    await page.getByLabel('单次可停留天数', { exact: true }).fill('30');
    await observeMovement(explore.locator('.document-policy-sections'));
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(explore.locator('.document-policy-section').first()).toHaveAttribute(
      'data-document-id',
      'passport-cn',
    );
    await expect(explore.locator('.document-policy-sections')).toHaveAttribute(
      'data-observed-movement',
      'true',
    );
    await expect(page.locator('dialog')).toHaveCount(0);
    await explore.getByRole('button', { name: '关闭目的地详情' }).click();
    await expect(explore.getByTestId('destination-discovery')).toBeVisible();
    await expect(explore.getByRole('tab', { name: /全球目录/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect
      .poll(() => body.evaluate((element) => element.scrollTop))
      .toBeGreaterThanOrEqual(beforeScroll);
    await explore.getByRole('button', { name: '查看韩国详情', exact: true }).click();
    await expect(explore.locator('.detail-heading h2')).toHaveText('韩国');
    const detailSurface = explore.locator(
      '.map-panel-card[data-expanded="true"] > .map-panel-card-body > .content-transition > .content-transition-inner',
    );
    await observeExit(detailSurface);
    await explore
      .locator('.regional-policy-picker button')
      .filter({ hasText: '济州岛' })
      .first()
      .click();
    await expect(detailSurface).toHaveAttribute('data-observed-exit', 'true');
    await expect(detailSurface).toHaveAttribute('data-observed-animation', 'content-exit');
    await expect(explore.locator('.detail-heading h2')).toHaveText('济州岛');
    await explore.getByRole('button', { name: '关闭目的地详情' }).click();
    await expect(explore.getByTestId('destination-discovery')).toBeVisible();

    await body.evaluate((element) => {
      element.scrollTop = 3000;
    });
    await expect
      .poll(() =>
        explore
          .locator('[data-virtual-index]')
          .first()
          .getAttribute('data-virtual-index')
          .then(Number),
      )
      .toBeGreaterThan(10);
    const visibleName = await body.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return Array.from(element.querySelectorAll<HTMLButtonElement>('.windowed-list button'))
        .find((button) => {
          const row = button.getBoundingClientRect();
          return row.top > bounds.top + 15 && row.bottom < bounds.bottom - 15;
        })
        ?.getAttribute('aria-label');
    });
    expect(visibleName).toBeTruthy();
    const selectedButton = explore.getByRole('button', { name: visibleName!, exact: true });
    await captureSelectionScroll(selectedButton);
    await selectedButton.click();
    const deepScroll = Number(await body.getAttribute('data-selection-scroll'));
    expect(deepScroll).toBeGreaterThan(2000);
    await expect(explore.getByTestId('destination-detail')).toBeVisible();
    await explore.getByRole('button', { name: '关闭目的地详情' }).click();
    await expect(explore.getByTestId('destination-discovery')).toBeVisible();
    await expect
      .poll(() => body.evaluate((element) => element.scrollTop))
      .toBeGreaterThanOrEqual(deepScroll - 2);

    await page.locator('.my-capsule').click();
    await expect(page.locator('.visa-card')).toHaveCount(2);
    await page.getByRole('button', { name: /已过期/ }).click();
    await expect(page.locator('.visa-tree-node[data-exiting="true"]')).not.toHaveCount(0);
    await expect(page.locator('.visa-card')).toHaveCount(1);
    await page.getByRole('button', { name: /^有效/ }).click();
    await expect(page.locator('.visa-card')).toHaveCount(2);
    await page
      .locator('.document-page-actions')
      .getByRole('button', { name: '添加签证', exact: true })
      .click();
    await page.getByLabel('签证类型', { exact: true }).selectOption('JP:短期滞在-观光');
    await page.getByLabel('签证生效日', { exact: true }).fill('2026-01-01');
    await page.getByLabel('签证到期日', { exact: true }).fill('2027-01-01');
    await page.getByRole('button', { name: '保存签证', exact: true }).click();
    await expect(page.locator('.visa-card')).toHaveCount(3);
    await expect(page.locator('dialog')).toHaveCount(0);
    const mySurface = page.locator(
      '.user-center > .content-transition > .content-transition-inner',
    );
    await observeExit(mySurface);
    await page.getByRole('tab', { name: '通知提醒' }).click();
    await expect(mySurface).toHaveAttribute('data-observed-exit', 'true');
    await page.getByRole('tab', { name: '档案设置' }).click();
    await page.getByRole('tab', { name: '证件与签证' }).click();
    await expect(page.locator('.documents-page')).toBeVisible();
    await expect(page.locator('[role="tabpanel"]')).toHaveCount(1);
    await page.getByRole('button', { name: '返回地图' }).click();

    await page.getByRole('button', { name: '我的旅迹', exact: true }).click();
    await openPanel('目的地印记');
    await expect(page.locator('.journey-stamp')).toHaveCount(2);
    await page.locator('.journey-stamp').filter({ hasText: '日本' }).click();
    await expect(page.locator('.journey-record')).toHaveCount(1);
    await page
      .getByRole('button', { name: '查看全部', exact: true })
      .click()
      .catch(async (error: unknown) => {
        await page.screenshot({ path: 'artifacts/content-motion/failure.png' });
        console.log(await page.locator('.journey-explorer').innerText());
        throw error;
      });
    await expect(page.locator('.journey-record')).toHaveCount(2);
    await page.getByRole('button', { name: '删除旅行东京旅行' }).click();
    await page.getByRole('button', { name: '删除旅行', exact: true }).click();
    await expect(page.locator('.journey-record[data-exiting="true"]')).toHaveCount(1);
    await expect(page.locator('.journey-record')).toHaveCount(1);
    await expect(page.locator('.journey-stamp')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
    await page.screenshot({ path: `artifacts/content-motion/${width}.png` });
    await page.close();
    console.log(`Content motion acceptance: ${width}px passed.`);
  }

  const sorting = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const sortingData = structuredClone(data);
  sortingData.visas.push({ ...sortingData.visas[0], id: 'jp-alternative', maxStay: 30 });
  delete sortingData.normalized;
  await sorting.addInitScript((archive) => {
    localStorage.setItem('visamap:prototype:v1', JSON.stringify(archive));
  }, sortingData);
  await sorting.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: false, configured: false } }),
  );
  await sorting.goto(origin);
  await sorting.getByRole('tab', { name: /全球目录/ }).click();
  await sorting.getByRole('button', { name: '查看日本详情', exact: true }).click();
  const credentials = sorting.locator(
    '.document-policy-section[data-document-id="passport-cn"] li[data-authorization-id]',
  );
  await expect(credentials.first()).toHaveAttribute('data-authorization-id', 'jp-alternative');
  await sorting.locator('li[data-authorization-id="visa-jp"] .credential-visa-row').click();
  await sorting.getByLabel('单次可停留天数', { exact: true }).fill('30');
  const credentialList = sorting.locator(
    '.document-policy-section[data-document-id="passport-cn"] .credential-policy-list',
  );
  await observeMovement(credentialList);
  await sorting.getByRole('button', { name: '保存签证', exact: true }).click();
  await expect(credentials.first()).toHaveAttribute('data-authorization-id', 'visa-jp');
  await expect(credentialList).toHaveAttribute('data-observed-movement', 'true');
  await sorting.close();
  console.log('Content motion acceptance: credential priority movement passed.');

  const travelerData = structuredClone(data);
  const archive = travelerData.normalized!;
  archive.travelers.push({
    id: 'second-traveler',
    label: '同行旅客',
    nationalityIds: ['HK'],
    birthOn: null,
  });
  archive.documents.find((document) => document.id === 'passport-hk')!.travelerId =
    'second-traveler';
  archive.stays[1] = {
    ...archive.stays[1],
    travelerId: 'second-traveler',
    documentId: 'passport-hk',
  };
  const travelers = await browser.newPage();
  await travelers.addInitScript((incoming) => {
    localStorage.setItem('visamap:prototype:v1', JSON.stringify(incoming));
  }, travelerData);
  await travelers.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: false, configured: false } }),
  );
  await travelers.goto(origin + '/#journeys');
  await expect(travelers.locator('.journey-stamp strong')).toHaveText('日本');
  await travelers.getByLabel('旅迹旅客', { exact: true }).selectOption('second-traveler');
  await expect(travelers.locator('.journey-stamp strong')).toHaveText('法国');
  await travelers.close();
  console.log('Content motion acceptance: traveler switch passed.');

  const reduced = await browser.newPage({ reducedMotion: 'reduce' });
  await reduced.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: false, configured: false } }),
  );
  await reduced.goto(origin + '/#account');
  await reduced.getByRole('tab', { name: '档案设置' }).click();
  await expect(reduced.locator('.my-settings')).toBeVisible();
  expect(
    await reduced
      .locator('.user-center')
      .evaluate((element) => element.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await reduced.close();
  console.log('Content motion acceptance: reduced motion passed.');
} finally {
  await browser.close();
}
