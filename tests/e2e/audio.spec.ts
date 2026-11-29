import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { WebSocket } from 'ws';

const words = (JSON.parse(readFileSync('src/data/words.json', 'utf8')) as { words: { en: string; vi: string }[] }).words;
const answerFor = (vi: string) => words.find((w) => w.vi === vi)?.en;

/** WAV 16-bit mono 8kHz, tiếng bíp 0.2s — file âm thanh thật để upload. */
function makeWav(freq = 660, seconds = 0.2): Buffer {
  const rate = 8000;
  const samples = Math.round(rate * seconds);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), i * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

async function sendWs(baseURL: string, message: unknown): Promise<void> {
  const ws = new WebSocket(`${baseURL.replace('http', 'ws')}/ws`, { origin: 'http://localhost' });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify(message));
  await new Promise((r) => setTimeout(r, 150));
  ws.close();
}

const DEFAULT_SFX = Object.fromEntries(
  ['countdown', 'letterReveal', 'correct', 'roundEnd', 'gift', 'seasonEnd'].map((s) => [s, { mode: 'default', file: null }]),
);

test.beforeEach(async ({ baseURL }) => {
  await sendWs(baseURL!, {
    type: 'setAudio',
    patch: { music: { source: 'off', files: [], youtubeUrl: '' }, sfx: DEFAULT_SFX, volume: { master: 80, music: 35, sfx: 70, voice: 100 }, duckMusicPercent: 30 },
  });
});

async function uploadFromAdmin(page: Page, name: string, buffer: Buffer, mimeType = 'audio/wav'): Promise<string> {
  await page.goto('/admin');
  await expect(page.locator('#conn')).toHaveText('đã kết nối');
  const before = await page.locator('#audioFiles tr[data-file]').count();
  await page.locator('#audioUpload').setInputFiles({ name, mimeType, buffer });
  await expect(page.locator('#audioFiles tr[data-file]')).toHaveCount(before + 1);
  const ids = await page.locator('#audioFiles tr[data-file]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-file')!));
  return ids.find((id) => id.startsWith(name.replace(/\..*$/, '').toLowerCase()))!;
}

test.use({ viewport: { width: 1440, height: 1200 } });

test('admin uploads a sound; fake audio files are rejected', async ({ page }) => {
  const id = await uploadFromAdmin(page, 'ting.wav', makeWav());

  expect(id).toMatch(/^ting-[0-9a-f]{6}\.wav$/);
  await expect(page.locator('#musicYoutube')).toBeHidden();
  await expect(page.locator('#musicFiles')).toBeHidden();
  await expect(page.locator('#sfxTable select').first().locator(`option[value="${id}"]`)).toHaveCount(1);

  await page.locator('#audioUpload').setInputFiles({ name: 'virus.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('MZ not audio') });
  await expect(page.locator('#audioMsg')).toContainText('Chỉ nhận file mp3, ogg hoặc wav');
  await page.screenshot({ path: 'test-results/admin/audio-panel.png', fullPage: true });
});

test('custom "correct" sound is played by the overlay when someone answers right', async ({ page, browser, baseURL }) => {
  const id = await uploadFromAdmin(page, 'dung.wav', makeWav(990));
  await page.locator('select[data-slot="correct"]').selectOption(id);
  await expect.poll(async () => ((await (await fetch(`${baseURL}/api/audio`)).json()) as { config: { sfx: { correct: { file: string } } } }).config.sfx.correct.file).toBe(id);

  const overlay = await (await browser.newContext({ viewport: { width: 1080, height: 1920 } })).newPage();
  await overlay.goto('/overlay');
  await overlay.locator('body[data-phase="countdown"]').waitFor({ timeout: 30_000 });
  await overlay.locator('body[data-phase="revealing"]').waitFor({ timeout: 10_000 });
  const answer = answerFor((await overlay.locator('#prompt').textContent())!.trim());

  const media = overlay.waitForRequest((r) => r.url().endsWith(`/media/${id}`), { timeout: 5000 });
  await sendWs(baseURL!, { type: 'simulate', event: { kind: 'comment', nickname: 'AudioTest', text: answer } });
  await media;
  await expect(overlay.locator('body')).toHaveAttribute('data-last-sfx', /^correct#/);
});

test('volume sliders apply to the overlay immediately', async ({ page, browser }) => {
  const overlay = await (await browser.newContext()).newPage();
  await overlay.goto('/overlay');
  await expect(overlay.locator('body')).toHaveAttribute('data-music-volume', '0.28'); // 80% × 35%

  await page.goto('/admin');
  await page.locator('#vol-master').fill('50');
  await page.locator('#vol-music').fill('40');

  await expect(overlay.locator('body')).toHaveAttribute('data-music-volume', '0.20');
});

test('music playlist from uploaded files starts on the overlay', async ({ page, browser }) => {
  const id = await uploadFromAdmin(page, 'nhac.wav', makeWav(440, 1));
  await page.locator('#musicSource').selectOption('files');
  await page.locator(`#playlist input[data-track="${id}"]`).check();

  const overlay = await (await browser.newContext()).newPage();
  const track = overlay.waitForRequest((r) => r.url().endsWith(`/media/${id}`), { timeout: 5000 });
  await overlay.goto('/overlay');
  await track;
  await expect(overlay.locator('body')).toHaveAttribute('data-music', 'files');
});

test('YouTube music shows a 200x200 player inside the safe zone, hidden again when off', async ({ page, browser }) => {
  const overlay = await (await browser.newContext({ viewport: { width: 1080, height: 1920 } })).newPage();
  await overlay.route(/youtube\.com|ytimg\.com|googlevideo\.com/, (route) => route.abort());
  await overlay.goto('/overlay');

  await page.goto('/admin');
  await page.locator('#musicSource').selectOption('youtube');
  await page.locator('#youtubeUrl').fill('https://www.youtube.com/watch?v=jfKfPfyJRdk');
  await page.locator('#youtubeSave').click();

  const yt = overlay.locator('#yt');
  await expect(yt).toBeVisible();
  const box = (await yt.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(200);
  expect(box.height).toBeGreaterThanOrEqual(200);
  expect(box.x + box.width).toBeLessThanOrEqual(1080 - 162);
  expect(box.y + box.height).toBeLessThanOrEqual(1920 - 480);
  await expect(overlay.locator('script[data-yt-api]')).toHaveCount(1);
  await overlay.screenshot({ path: 'test-results/overlay/youtube-live.png' });

  await page.locator('#musicSource').selectOption('off');
  await expect(yt).toBeHidden();
});

test('invalid YouTube link is rejected with a message', async ({ page }) => {
  await page.goto('/admin');
  await page.locator('#musicSource').selectOption('youtube');
  await page.locator('#youtubeUrl').fill('https://vimeo.com/123');
  await page.locator('#youtubeSave').click();

  await expect(page.locator('#ctrlMsg, #audioMsg').filter({ hasText: 'YouTube' }).first()).toBeVisible();
});

test('music ducks while the answer is read, default sounds play for letters', async ({ page }) => {
  await page.goto('/overlay');
  await page.locator('body[data-phase="revealing"]').waitFor({ timeout: 30_000 });
  await expect(page.locator('body')).toHaveAttribute('data-last-sfx', /^(letterReveal|countdown)#/, { timeout: 15_000 });

  await page.waitForFunction(() => document.body.dataset.ducked === '1', null, { timeout: 20_000 });
  await page.waitForFunction(() => document.body.dataset.ducked === '0', null, { timeout: 10_000 });
});
