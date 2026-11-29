import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';

const words = (JSON.parse(readFileSync('src/data/words.json', 'utf8')) as { words: { en: string; vi: string }[] }).words;
const answerFor = (vi: string) => words.find((w) => w.vi === vi)?.en;

function openWs(baseURL: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${baseURL.replace('http', 'ws')}/ws`, { origin: 'http://localhost' });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('overlay follows the live game from the server', async ({ page }) => {
  await page.goto('/overlay');
  await page.locator('body[data-ready="1"]').waitFor();

  await page.locator('body[data-phase="revealing"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('#prompt')).not.toBeEmpty();
  await expect(page.locator('#conn')).toBeHidden();
});

test('realtime: a correct comment shows a winner card on the overlay within 300ms', async ({ page, baseURL }) => {
  await page.goto('/overlay');
  // Chờ một câu MỚI bắt đầu: câu đang chạy có thể đã đủ top N (vd bot từ test trước) → comment đúng không hiện thẻ.
  await page.locator('body[data-phase="countdown"]').waitFor({ timeout: 30_000 });
  await page.locator('body[data-phase="revealing"]').waitFor({ timeout: 10_000 });
  const prompt = (await page.locator('#prompt').textContent())!.trim();
  const answer = answerFor(prompt);
  expect(answer, `không tìm thấy đáp án cho "${prompt}"`).toBeTruthy();
  const before = await page.locator('.winner').count();
  expect(before).toBe(0);
  const ws = await openWs(baseURL!);

  const sentAt = Date.now();
  ws.send(JSON.stringify({ type: 'simulate', event: { kind: 'comment', nickname: `E2E-${sentAt % 1000}`, text: answer } }));
  await page.waitForFunction((n) => document.querySelectorAll('.winner').length > n, before, { polling: 'raf', timeout: 2000 });
  const latency = Date.now() - sentAt;

  ws.close();
  await page.screenshot({ path: 'test-results/overlay/live-winner.png' });
  console.log(`latency comment → winner card: ${latency}ms`);
  expect(latency).toBeLessThan(300);
});

test('reads the answer aloud when the round ends', async ({ page }) => {
  await page.goto('/overlay');
  await page.locator('body[data-phase="revealing"]').waitFor({ timeout: 30_000 });
  const answer = answerFor((await page.locator('#prompt').textContent())!.trim());

  const audio = await page.waitForResponse((r) => /\/audio\/words\/[a-z]+\.mp3$/.test(r.url()), { timeout: 20_000 });

  expect(audio.url()).toContain(`/audio/words/${answer}.mp3`);
  expect(audio.status()).toBe(200);
  expect(audio.headers()['content-type']).toBe('audio/mpeg');
});

test('admin preview is muted so the answer is not read twice', async ({ page }) => {
  await page.goto('/admin');

  await expect(page.locator('#preview iframe')).toHaveAttribute('src', '/overlay?mute=1');
});

test('shows "reconnecting" when the socket drops and recovers by itself', async ({ page }) => {
  let connections = 0;
  await page.routeWebSocket('**/ws', (ws) => {
    connections++;
    ws.connectToServer();
    if (connections === 1) setTimeout(() => void ws.close(), 1500);
  });

  await page.goto('/overlay');
  await page.locator('body[data-ready="1"]').waitFor();
  await expect(page.locator('#conn')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#conn')).toBeHidden({ timeout: 10_000 });
  expect(connections).toBeGreaterThanOrEqual(2);
});
