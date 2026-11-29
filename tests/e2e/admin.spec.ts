import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 1000 } });

test('admin shows live state, preview and controls', async ({ page }) => {
  await page.goto('/admin');

  await expect(page.locator('#conn')).toHaveText('đã kết nối');
  await expect(page.locator('#src')).toContainText('chỉ giả lập');
  await expect(page.frameLocator('#preview iframe').locator('#stage')).toBeVisible();
  await expect(page.locator('#configForm input, #configForm select')).toHaveCount(18);
});

test('simulated gift is queued and logged', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.locator('#conn')).toHaveText('đã kết nối');

  await page.locator('#simGift input[name=nickname]').fill('Playwright');
  await page.locator('#simGift input[name=diamondCount]').fill('100');
  await page.locator('#simGift button').click();

  await expect(page.locator('#log')).toContainText('Playwright → 3 câu C2');
  await expect(page.locator('#gifts')).toContainText('Playwright');
});

test('bot generates traffic and can be switched off', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.locator('#conn')).toHaveText('đã kết nối');

  await page.locator('#botEnabled').check();
  await page.locator('#botCps').fill('10');
  await page.locator('#botRatio').fill('0.5');
  await page.locator('#botGpm').fill('30');
  await page.locator('#botApply').click();

  await expect(page.locator('#log')).toContainText(/✅|🎁/, { timeout: 25_000 });
  await page.screenshot({ path: 'test-results/admin/bot-running.png', fullPage: true });

  await page.locator('#botEnabled').uncheck();
  await page.locator('#botApply').click();
  await expect(page.locator('#botEnabled')).not.toBeChecked();
});

test('config form rejects invalid values and saves valid ones', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.locator('#cfg-roundSeconds')).toHaveValue('10');

  await page.locator('#cfg-roundSeconds').fill('0');
  await page.locator('#saveConfig').click();
  await expect(page.locator('#configMsg')).toContainText('Không lưu được');

  await page.locator('#cfg-roundSeconds').fill('12');
  await page.locator('#cfg-maxRevealRatio').fill('0.5');
  await page.locator('#saveConfig').click();
  await expect(page.locator('#configMsg')).toContainText('Đã lưu');
  await expect(page.locator('#cfg-roundSeconds')).toHaveValue('12');
  await expect(page.locator('#cfg-maxRevealRatio')).toHaveValue('0.5');
});
