import { build } from 'esbuild';
import fs from 'node:fs';

fs.mkdirSync('dist/server', { recursive: true });
await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: 'dist/server/index.mjs',
  packages: 'external',
  sourcemap: false,
  logLevel: 'info',
});
console.log('[build] server bundled to dist/server/index.mjs');
