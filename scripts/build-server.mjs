import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function bundle(entry, outfile) {
  await build({
    entryPoints: [path.join(root, entry)],
    outfile: path.join(root, outfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    sourcemap: false,
    minify: false,
    packages: 'external',
    logLevel: 'info',
    banner: {
      js: "import { createRequire as __gravityCreateRequire } from 'node:module'; const require = __gravityCreateRequire(import.meta.url);",
    },
  });
}

await bundle('src-server/cli.ts', 'dist/cli.js');
await bundle('src-host/index.ts', 'dist/host/index.js');
console.log('[gravity] server + host bundles built');
