import fs from 'node:fs';
import path from 'node:path';

const MARKER = '.first-run-opened';

/**
 * The first time the Host starts after installation, open the star map once so a
 * storefront install is genuinely usable without reading the README. Later
 * starts stay quiet; `autoOpen` still forces a tab on every activation.
 */
export function shouldOpenOnFirstRun(dataDir: string, openOnFirstRun?: boolean): boolean {
  if (openOnFirstRun === false) return false;
  return !fs.existsSync(path.join(dataDir, MARKER));
}

/** Best-effort marker so a failed browser launch does not nag on every start. */
export function markFirstRunOpened(dataDir: string): void {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, MARKER), `${new Date().toISOString()}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* a read-only home must not break the plugin */
  }
}
