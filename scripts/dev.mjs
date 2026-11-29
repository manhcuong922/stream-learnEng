// npm run dev: build giao diện ở chế độ watch + chạy server (tự restart khi sửa code).
import { spawn } from 'node:child_process';
import * as esbuild from 'esbuild';

const ctx = await esbuild.context({
  entryPoints: { overlay: 'src/web/overlay.ts', admin: 'src/web/admin.ts' },
  outdir: 'web/dist',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  logLevel: 'info',
});
await ctx.rebuild();
await ctx.watch();

const server = spawn(process.execPath, ['--import', 'tsx', '--watch', 'src/server/main.ts'], { stdio: 'inherit' });
const stop = async () => {
  server.kill('SIGINT');
  await ctx.dispose();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => process.exit(code ?? 0));
