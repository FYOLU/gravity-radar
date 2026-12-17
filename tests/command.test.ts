import { describe, expect, it, vi } from 'vitest';
import { createGravityCommand, describeGravityOpen } from '../src-host/command';

const URL = 'http://127.0.0.1:57299';
const LAUNCH = `${URL}/#t=abc123`;

describe('Gravity /gravity command', () => {
  it('opens the running service through the default browser', async () => {
    const open = vi.fn(async () => true);
    const command = createGravityCommand({
      awaitReady: async () => {},
      snapshot: () => ({ ready: true, url: URL, launchUrl: LAUNCH }),
      open,
    });

    expect(command.name).toBe('gravity');
    expect(open).not.toHaveBeenCalled();
    const result = await command.handler();

    // The tokened link must be what the browser receives; the plain URL is gated.
    expect(open).toHaveBeenCalledWith(LAUNCH);
    expect(result.kind).toBe('success');
    expect(result.text).toContain(URL);
  });

  it('waits for the Host to finish starting before reporting state', async () => {
    let ready = false;
    const command = createGravityCommand({
      awaitReady: async () => { ready = true; },
      snapshot: () => (ready ? { ready: true, url: URL, launchUrl: LAUNCH } : null),
      open: async () => true,
    });

    const result = await command.handler();
    expect(result.kind).toBe('success');
  });

  it('reports a clear error when the service never came up', async () => {
    const open = vi.fn(async () => true);
    const command = createGravityCommand({
      awaitReady: async () => {},
      snapshot: () => null,
      open,
    });

    const result = await command.handler();
    expect(open).not.toHaveBeenCalled();
    expect(result.kind).toBe('error');
    expect(result.text).toContain('not running');
  });

  it('does not claim the browser opened when the launch failed', async () => {
    const command = createGravityCommand({
      awaitReady: async () => {},
      snapshot: () => ({ ready: true, url: URL, launchUrl: LAUNCH }),
      open: async () => false,
    });

    const result = await command.handler();
    expect(result.kind).toBe('error');
    expect(result.text).toContain(URL);
    // The per-run token must never be echoed into the transcript.
    expect(result.text).not.toContain('abc123');
  });
});

describe('describeGravityOpen', () => {
  it('never leaks the session token in either branch', () => {
    for (const opened of [true, false]) {
      const result = describeGravityOpen({ ready: true, url: URL, launchUrl: LAUNCH, opened });
      expect(result.text).not.toContain('abc123');
    }
  });

  it('treats a ready service without a launch URL as not ready', () => {
    const result = describeGravityOpen({ ready: true, url: URL, opened: true });
    expect(result.kind).toBe('error');
  });
});
