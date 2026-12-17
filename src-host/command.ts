/**
 * The `/gravity` slash command.
 *
 * The star map is a normal web page, so reopening it after the tab is closed
 * must not depend on remembering a terminal command or on the first-run marker
 * still being absent. The command re-opens the already running service, which
 * makes the plugin usable from inside DSH on every session, not only the first.
 */

export interface GravityServiceSnapshot {
  /** The local service is up and its handle is available. */
  ready: boolean;
  /** Base URL of the service, when ready. */
  url?: string;
  /** Tokenised URL that grants the browser access, when ready. */
  launchUrl?: string;
}

export interface GravityOpenState extends GravityServiceSnapshot {
  /** Whether the default browser accepted the URL. */
  opened: boolean;
}

export interface GravityCommandResult {
  kind: 'success' | 'error';
  text: string;
}

/** Shape a command answer out of the service state; pure so it stays testable. */
export function describeGravityOpen(state: GravityOpenState): GravityCommandResult {
  if (!state.ready || !state.launchUrl) {
    return {
      kind: 'error',
      text: 'Gravity is not running yet. Re-enable the gravity-radar plugin in Settings → Plugins, then try /gravity again.',
    };
  }
  const url = state.url ?? 'the local service';
  if (!state.opened) {
    // The page is gated by a per-run token, so the plain URL is not enough:
    // point at the descriptor that records the tokened link instead of printing
    // the token into the transcript.
    return {
      kind: 'error',
      text: `Gravity is running at ${url}, but the browser did not open. Copy the launchUrl from the runtime.json descriptor in your DSH gravity data directory, or set autoOpen to true in the plugin settings.`,
    };
  }
  return {
    kind: 'success',
    text: `Gravity is running at ${url} — opened in your browser.`,
  };
}

export interface GravityCommandWiring {
  /** Resolves once the Host half has finished starting (successfully or not). */
  awaitReady: () => Promise<void>;
  /** Current service state, or null when the service failed to start. */
  snapshot: () => GravityServiceSnapshot | null;
  /** Hands a URL to the default browser; false when that was not possible. */
  open: (url: string) => Promise<boolean>;
}

export interface GravityCommandDefinition {
  name: 'gravity';
  description: string;
  handler: () => Promise<GravityCommandResult>;
}

/**
 * Build the command definition with its side effects injected, so the wiring can
 * be tested without starting a server or opening a browser.
 */
export function createGravityCommand(wiring: GravityCommandWiring): GravityCommandDefinition {
  return {
    name: 'gravity',
    description: 'Open the Gravity context and plugin radar star map',
    handler: async () => {
      try { await wiring.awaitReady(); } catch { /* the start path already logged */ }
      const state = wiring.snapshot();
      if (!state?.ready || !state.launchUrl) {
        return describeGravityOpen({ ready: false, opened: false });
      }
      const opened = await wiring.open(state.launchUrl);
      return describeGravityOpen({ ...state, opened });
    },
  };
}
