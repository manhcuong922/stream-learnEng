import { expect, test, type Page } from '@playwright/test';

// Vùng an toàn trên overlay 1080x1920: chừa phải 15% (162px) và đáy 25% (480px).
const SAFE_RIGHT = 1080 - 162;
const SAFE_BOTTOM = 1920 - 480;

const SCENES = [
  'idle',
  'countdown',
  'revealing',
  'revealing-winners',
  'urgent',
  'result',
  'result-nobody',
  'season-end',
  'long-names',
  'gift',
  'disconnected',
  'youtube',
];

async function openScene(page: Page, scene: string): Promise<void> {
  await page.goto(`/overlay?mock=${scene}`);
  await page.locator('body[data-ready="1"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700); // chờ animation pop/flip/toast chạy xong phần vào
}

/** Mọi phần tử đang hiển thị trong stage (trừ khung báo mất kết nối, viền hướng dẫn) phải nằm trong vùng an toàn. */
async function elementsOutsideSafeZone(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ right, bottom }) => {
      const bad: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('#stage *')) {
        if (el.closest('#guides, #conn')) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > right + 1 || r.bottom > bottom + 1 || r.left < -1 || r.top < -1) {
          bad.push(`${el.tagName.toLowerCase()}.${el.className} right=${Math.round(r.right)} bottom=${Math.round(r.bottom)}`);
        }
      }
      return bad;
    },
    { right: SAFE_RIGHT, bottom: SAFE_BOTTOM },
  );
}

for (const scene of SCENES) {
  test(`scene "${scene}" stays inside the safe zone`, async ({ page }, testInfo) => {
    await openScene(page, scene);

    const shot = await page.screenshot({ path: `test-results/overlay/${scene}.png` });
    await testInfo.attach(scene, { body: shot, contentType: 'image/png' });

    expect(await elementsOutsideSafeZone(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1080);
  });
}

test('countdown shows a 1–3 digit, no prompt or letters', async ({ page }) => {
  await openScene(page, 'countdown');

  await expect(page.locator('#prompt')).toHaveText(/^[1-3]$/);
  await expect(page.locator('#boxes .box')).toHaveCount(0);
  await expect(page.locator('#giftBy')).toContainText('Minh');
});

test('revealing shows the Vietnamese prompt, one box per letter, only revealed letters', async ({ page }) => {
  await openScene(page, 'revealing');

  await expect(page.locator('#prompt')).toHaveText('mong manh, dễ vỡ');
  await expect(page.locator('#boxes .box')).toHaveCount(7);
  await expect(page.locator('#boxes .box.on')).toHaveCount(3);
  await expect(page.locator('#level')).toHaveText('C1');
});

test('winners show medal, name, time and points; extra correct count', async ({ page }) => {
  await openScene(page, 'revealing-winners');

  await expect(page.locator('.winner')).toHaveCount(3);
  await expect(page.locator('.winner').first()).toContainText('Lan 🌸');
  await expect(page.locator('.winner').first()).toContainText('4.2s');
  await expect(page.locator('.winner').first()).toContainText('+3');
  await expect(page.locator('.winners .more')).toHaveText('+2 người khác cũng đúng');
});

test('result reveals every letter', async ({ page }) => {
  await openScene(page, 'result');

  await expect(page.locator('#cardLabel')).toHaveText('Đáp án');
  await expect(page.locator('#boxes')).toHaveText('fragile');
  await expect(page.locator('#cta')).toContainText('5 người trả lời đúng');
});

test('long names and 15-letter words are truncated, not overflowing', async ({ page }) => {
  await openScene(page, 'long-names');

  const boxes = await page.locator('#boxes').boundingBox();
  const card = await page.locator('#card').boundingBox();
  expect(boxes!.x + boxes!.width).toBeLessThanOrEqual(card!.x + card!.width);
  const name = page.locator('.winner .name').first();
  expect(await name.evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
});

test('season end shows a podium with the top 3', async ({ page }) => {
  await openScene(page, 'season-end');

  await expect(page.locator('#season h2')).toContainText('Kết thúc mùa 2');
  await expect(page.locator('.podium .p1')).toContainText('Lan 🌸');
  await expect(page.locator('.season .rest .row')).toHaveCount(5);
});

test('gift toast appears', async ({ page }) => {
  await openScene(page, 'gift');

  await expect(page.locator('.toast')).toContainText('Minh chọn 3 câu C2');
});

test('?guides=1 draws the forbidden zones', async ({ page }) => {
  await page.goto('/overlay?mock=revealing&guides=1');

  await expect(page.locator('#guides')).toBeVisible();
  await page.screenshot({ path: 'test-results/overlay/guides.png' });
});
