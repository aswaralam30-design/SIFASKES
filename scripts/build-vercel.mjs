// Menghasilkan Vercel Build Output API (.vercel/output): frontend statis + backend Express sebagai function /api.
import fs from 'node:fs';
import path from 'node:path';
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';

const root = process.cwd();
const outputDir = path.join(root, '.vercel', 'output');
const staticDir = path.join(outputDir, 'static');
const functionDir = path.join(outputDir, 'functions', 'api.func');

fs.rmSync(outputDir, { recursive: true, force: true });

await viteBuild();

fs.mkdirSync(staticDir, { recursive: true });
fs.cpSync(path.join(root, 'dist'), staticDir, { recursive: true });

fs.mkdirSync(functionDir, { recursive: true });
await esbuild({
  entryPoints: [path.join(root, 'server', 'vercelHandler.ts')],
  outfile: path.join(functionDir, 'index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  splitting: false,
  external: ['vite'],
  banner: {
    js: "import { createRequire as __sifaskesCreateRequire } from 'node:module'; const require = __sifaskesCreateRequire(import.meta.url);",
  },
  logLevel: 'info',
});

fs.writeFileSync(
  path.join(functionDir, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      maxDuration: 60,
    },
    null,
    2
  )
);

fs.writeFileSync(
  path.join(outputDir, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/api(?:/.*)?$', dest: '/api' },
        { handle: 'filesystem' },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
    },
    null,
    2
  )
);

console.log('Vercel build output siap di .vercel/output');
