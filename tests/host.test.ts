import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { markFirstRunOpened, shouldOpenOnFirstRun } from '../src-host/first-run';

let dir = '';

afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = '';
});

describe('Gravity Host first-run launch', () => {
  it('opens once, then stays quiet after the marker is written', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravity-first-run-'));
    expect(shouldOpenOnFirstRun(dir, undefined)).toBe(true);
    markFirstRunOpened(dir);
    expect(fs.existsSync(path.join(dir, '.first-run-opened'))).toBe(true);
    expect(shouldOpenOnFirstRun(dir, undefined)).toBe(false);
  });

  it('can be disabled, and a missing marker never throws', () => {
    dir = path.join(os.tmpdir(), `gravity-first-run-missing-${process.pid}-${Date.now()}`);
    expect(shouldOpenOnFirstRun(dir, false)).toBe(false);
    expect(shouldOpenOnFirstRun(dir, true)).toBe(true);
    expect(() => markFirstRunOpened(path.join(dir, 'nested'))).not.toThrow();
    expect(shouldOpenOnFirstRun(path.join(dir, 'nested'), true)).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
    dir = '';
  });
});
