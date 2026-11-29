// Server riêng cho Playwright: dữ liệu sạch mỗi lần chạy, không kết nối TikTok, vòng chơi ngắn.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = join('test-results', 'e2e-data');
rmSync(DATA_DIR, { recursive: true, force: true });
mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(
  join(DATA_DIR, 'config.json'),
  JSON.stringify({ countdownSeconds: 2, roundSeconds: 10, resultSeconds: 3, intermissionSeconds: 1 }),
);

await import('./build-web.mjs');

const server = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.E2E_PORT ?? '3210', DATA_DIR, DISABLE_TIKTOK: '1' },
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));
server.on('exit', (code) => process.exit(code ?? 0));
