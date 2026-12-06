// Bundles the server (TypeScript) and its dependencies into one ESM file in dist/server, so the runtime image needs no
// node_modules. The database migrations are plain files the migrator reads at boot: they are copied next to the bundle.
import { cpSync } from 'node:fs';
import { build } from 'esbuild';

await build({
  entryPoints: ['server/index.ts'],
  outfile: 'dist/server/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Left out of the bundle: optional native or dev-only packages that the server loads on demand with import().
  // (pg-native: C binding pg only tries when asked; vite: dev server; node-pty and the xterm packages: terminal feature.)
  external: ['pg-native', 'vite', 'node-pty', '@xterm/headless', '@xterm/addon-serialize'],
  // CommonJS dependencies (pg) call require(): an ES module has none, so the bundle creates one.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  sourcemap: true,
  logLevel: 'info',
});

cpSync('server/db/migrations', 'dist/server/migrations', { recursive: true });
