// Đóng gói giao diện (overlay + admin) từ src/web/*.ts → web/dist/*.js
// Dùng: node scripts/build-web.mjs [--watch]
import * as esbuild from 'esbuild';

const options = {
  entryPoints: { overlay: 'src/web/overlay.ts', admin: 'src/web/admin.ts' },
  outdir: 'web/dist',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  minify: !process.argv.includes('--watch'),
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
