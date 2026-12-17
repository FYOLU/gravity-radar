import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GravityEngine, GravityError } from '../src-core/engine';
import { MockAdapter } from '../src-core/adapters/mock';
import { startGravityServer, type GravityServerHandle } from './server';

const VERSION = '0.1.0';

interface CliOptions {
  mock: boolean;
  port: number;
  open: boolean;
  contextWindow?: number;
  dataDir: string;
  stateFile: string;
  resetMock: boolean;
  printUrl: boolean;
  help: boolean;
  version: boolean;
  profileDir?: string;
}

function defaultDataDir(): string {
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
  return path.join(home, 'gravity');
}

function defaultWebDir(): string {
  // dist/cli.js → ../web-dist ; source via vite-node is never used for production.
  return fileURLToPath(new URL('../web-dist', import.meta.url));
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    mock: false,
    port: 0,
    open: true,
    dataDir: defaultDataDir(),
    stateFile: '',
    resetMock: false,
    printUrl: false,
    help: false,
    version: false,
  };
  const args = [...argv];
  if (args[0] === 'open') { args.shift(); }
  while (args.length) {
    const arg = args.shift()!;
    const next = () => {
      const value = args.shift();
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      return value;
    };
    switch (arg) {
      case '--mock': options.mock = true; break;
      case '--real': options.mock = false; break;
      case '--port': options.port = Number(next()); break;
      case '--no-open': options.open = false; break;
      case '--print-url': options.printUrl = true; break;
      case '--context-window': options.contextWindow = Number(next()); break;
      case '--data-dir': options.dataDir = path.resolve(next()); break;
      case '--state-file': options.stateFile = path.resolve(next()); break;
      case '--profile-dir': options.profileDir = path.resolve(next()); break;
      case '--reset-mock': options.resetMock = true; break;
      case '--open': options.open = true; break;
      case '--help': case '-h': options.help = true; break;
      case '--version': case '-v': options.version = true; break;
      default: throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) throw new Error('--port must be an integer between 0 and 65535.');
  if (options.contextWindow !== undefined && (!Number.isFinite(options.contextWindow) || options.contextWindow <= 0)) throw new Error('--context-window must be a positive number.');
  if (!options.stateFile) options.stateFile = path.join(options.dataDir, 'mock-state.json');
  return options;
}

function helpText(): string {
  return [
    'Gravity · Context & Plugin Radar',
    '',
    'Usage:',
    '  gravity --mock [options]     Start the built-in 16-plugin demo universe',
    '  gravity [options]            Open the live bridge hosted by the Gravity DSH plugin',
    '',
    'Options:',
    '  --mock                    Force the built-in simulated universe',
    '  --port <port>             Listen port (default: random free port)',
    '  --no-open                 Do not open the browser automatically',
    '  --print-url               Print the one-time launch URL (contains the session token)',
    '  --context-window <n>      Mock mode only: override the simulated context window',
    '  --data-dir <path>         Runtime descriptor, journals and backups (default: ~/.dsh/gravity)',
    '  --state-file <path>       Mock state file (default: <data-dir>/mock-state.json)',
    '  --reset-mock              Reset mock committed state before starting',
    '  --profile-dir <path>      DSH profile directory for real-mode detection',
    '  --help, -h                Show this help',
    '  --version, -v             Show version',
    '',
    'Real mode requires the Gravity DSH Host plugin to be running; the CLI opens the bridge it',
    'advertises in <data-dir>/runtime.json and never edits DSH configuration on its own.',
  ].join('\n');
}

function validProfileDir(dir: string): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Boolean(pkg && pkg.dsh && pkg.dsh.profile);
  } catch { return false; }
}

function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function openUrl(url: string): void {
  // The browser open in the server uses the full launch URL. This helper is for live bridges only.
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch { /* ignore */ }
}

export async function main(argv: string[]): Promise<void> {
  let options: CliOptions;
  try { options = parseArgs(argv); } catch (error) {
    console.error(`[gravity] ${(error as Error).message}`);
    console.error('Run gravity --help for usage.');
    process.exitCode = 2;
    return;
  }
  if (options.help) { console.log(helpText()); return; }
  if (options.version) { console.log(`gravity-radar ${VERSION}`); return; }

  fs.mkdirSync(options.dataDir, { recursive: true });
  const descriptorPath = path.join(options.dataDir, 'runtime.json');

  if (!options.mock) {
    const profileDir = options.profileDir ?? process.env.DSH_PROFILE_DIR ?? path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'profiles', 'desktop');
    let live: any = null;
    try {
      const candidate = JSON.parse(fs.readFileSync(descriptorPath, 'utf8'));
      if (candidate && typeof candidate.launchUrl === 'string' && processAlive(candidate.pid)) live = candidate;
    } catch { /* no live descriptor */ }
    if (live) {
      console.log('Gravity · live bridge found');
      console.log(`  Adapter : ${live.adapter ?? 'dsh'} (hosted by DSH, pid ${live.pid})`);
      console.log(`  Local   : ${live.url}`);
      console.log(`  Backups : ${path.join(options.dataDir, 'backups')}`);
      if (options.open) openUrl(live.launchUrl);
      else if (options.printUrl) console.log(`  Launch  : ${live.launchUrl}`);
      else console.log('  Browser : not opened (--no-open). View runtime.json for the one-time launch URL.');
      return;
    }
    const hasProfile = validProfileDir(profileDir);
    if (hasProfile) {
      console.error('Gravity · real bridge not running');
      console.error(`  Found a DSH profile at ${profileDir}, but no live Gravity bridge descriptor.`);
      console.error('  Enable gravity-radar in DSH (Plugins → Gravity · Context & Plugin Radar), then run this command again.');
      console.error('  To explore the built-in demo instead, run: gravity --mock');
      process.exitCode = 1;
      return;
    }
    console.warn('[gravity] No valid DSH profile found; falling back to the built-in demo universe.');
    options.mock = true;
  }

  const adapter = new MockAdapter({
    stateFile: options.stateFile,
    contextWindow: options.contextWindow ?? 64_000,
    reset: options.resetMock,
  });
  const engine = new GravityEngine({ adapter, dataDir: options.dataDir });
  if (options.resetMock) {
    try { fs.rmSync(path.join(options.dataDir, 'journal.json'), { force: true }); } catch { /* best effort */ }
  }
  await engine.init();
  const webDir = defaultWebDir();
  let handle: GravityServerHandle | undefined;

  try {
    handle = await startGravityServer({
      engine,
      webDir,
      port: options.port,
      open: options.open,
      descriptorPath,
    });
  } catch (error) {
    console.error(`[gravity] Could not start the local service: ${(error as Error).message}`);
    await engine.close();
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      console.error('  Web assets may be missing. Run "npm run build" in the Gravity project first.');
    }
    process.exitCode = 1;
    return;
  }

  console.log('GRAVITY · Context & Plugin Radar');
  console.log(`  Mode    : MOCK · 16-plugin simulated universe`);
  console.log(`  Local   : ${handle.url}`);
  console.log(`  Runtime : ${descriptorPath}`);
  console.log(`  Backups : ${path.join(options.dataDir, 'backups')}`);
  if (options.printUrl) console.log(`  Launch  : ${handle.launchUrl}`);
  else if (!options.open) console.log('  Browser : not opened (--no-open). Use --print-url or read runtime.json for the one-time link.');
  console.log('  Press Ctrl+C to stop.');

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`\n[gravity] ${signal} received, closing local service...`);
    try { await handle?.close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  // Keep the event loop alive while the server is listening.
  await new Promise<void>(() => { /* resolved by signals */ });
}

// Keep static imports tree-shake friendly and allow programmatic consumers.
export { GravityError };
