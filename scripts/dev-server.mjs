import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await build({
  entryPoints: [path.join(root, 'src-server/cli.ts')],
  outfile: path.join(root, 'dist/cli.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
});
const child = spawn(process.execPath, [
  path.join(root, 'bin/gravity.mjs'),
  '--mock', '--no-open', '--port', process.env.GRAVITY_DEV_PORT || '17890',
  '--data-dir', path.join(root, '.gravity-dev'),
], { stdio: 'inherit', cwd: root, env: { ...process.env, GRAVITY_DEV_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173' } });
child.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
