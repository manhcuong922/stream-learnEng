// Serve báo cáo vitest (.vitest/) và chụp màn hình bằng Playwright.
// Dùng: node tests/report/screenshot-report.mjs <outDir>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve('.vitest');
const outDir = resolve(process.argv[2] ?? 'test-results/report-screens');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.gz': 'application/gzip' };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[/\\]+/, '');
  const file = join(root, path.endsWith('/') || path === '' || path === '.' ? join(path, 'index.html') : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await page.goto(`${base}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(outDir, '1-overview.png') });

  // Mở rộng toàn bộ cây test nếu có nút "Expand all"
  const expand = page.getByTitle(/expand/i).first();
  if (await expand.count()) { await expand.click(); await page.waitForTimeout(800); }
  await page.screenshot({ path: join(outDir, '2-tests.png'), fullPage: true });

  await page.goto(`${base}/coverage/index.html`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(outDir, '3-coverage.png'), fullPage: true });
  console.log(`Saved to ${outDir}`);
} finally {
  await browser.close();
  server.close();
}
