[简体中文](README.md) | **English**

# Gravity · Context & Plugin Radar

**Context & Plugin Radar** — turns the plugin token footprint, tool conflicts and context health of DeepSeek Harness (DSH) into a planetary orrery you can inspect, rehearse and hot-swap.

**Source**: [github.com/FYOLU/gravity-radar](https://github.com/FYOLU/gravity-radar) · **Release**: [v0.2.1](https://github.com/FYOLU/gravity-radar/releases/tag/v0.2.1)

- **Local-first**: the HTTP/WS server binds to `127.0.0.1` only. No external requests, no telemetry, no CDN.
- **Two modes, one engine**: a built-in **Mock starfield** with 16 realistic plugins, and a **DSH live starfield** that runs inside the DSH process and reads the real assembled context.
- **Rehearse before writing**: every change enters a sandbox preview first. Applying creates a timestamped backup; the toast lets you undo with one click.

![Gravity panorama](docs/screenshots/01-panorama.png)

> **Since 0.2.0, Gravity is a native DSH sidebar panel**: after enabling, click **Gravity** in the sidebar's global panel list and the star map opens directly in the DSH main panel — no browser tab, no one-off first-run popup. Typing `/gravity` in any session switches to the same panel.

> **0.2.1 compatibility**: `engines.dsh` is `>=0.3.0-rc.1` — every DSH release from 0.3.0-rc.1 onward is declared supported; verified locally on DSH Desktop 0.4.0-rc.1.

## Quick start

Requirements: Node.js ≥ 20 (verified on 24.19.0) and npm. The headless QA scripts need a local Chrome (`GRAVITY_CHROME_PATH` overrides the path). From source:

```bash
git clone https://github.com/FYOLU/gravity-radar.git
cd gravity-radar
npm install              # prepare runs one build (web-dist + dist)
npm start                # = node ./bin/gravity.mjs --mock; picks a random port and opens the browser
```

Run `npm run build` after changing source.

To look around without opening a browser:

```bash
node ./bin/gravity.mjs --mock --no-open --print-url
```

The terminal prints a one-time launch link containing the startup token. Use `--port 17890` for a fixed port, or `--data-dir` to choose the runtime directory. Mock's committed state persists to `~/.dsh/gravity/mock-state.json` by default; `--reset-mock` restores the 16 sample plugins and clears the change log.

| Flag | Description |
|---|---|
| `--mock` | Force the built-in demo starfield; also the automatic fallback when no valid DSH profile is found |
| `--port <0-65535>` | Listen port, default `0` (an ephemeral free port). Always bound to `127.0.0.1` |
| `--no-open` | Do not open the browser |
| `--print-url` | Print the link with the one-time startup token (useful for headless tests) |
| `--context-window <n>` | Context window simulated in Mock mode, default `64000` |
| `--data-dir <path>` | Root for `runtime.json`, Mock state, journal and backups; default `~/.dsh/gravity` |
| `--reset-mock` | Reset Mock's committed state and journal |
| `--help` / `--version` | Help / version |

> `npm start` opens your default browser. `npm run dev` runs the Mock backend (17890) and the Vite dev server (5173, proxying `/api` and `/ws`) together for frontend work.

## The two modes

### 1. Mock — synthetic starfield (ready to use)

Ships 16 plugins across six categories, 66 tools and 3 dormant planets:

- 11 on the core orbit, 2 on the on-demand orbit, 3 on the dormant orbit; about `9.22k / 64k` (14.4%) of static context by default.
- **Hard conflict**: `File Atlas` × `Code Surgeon`, both exposing a tool named `apply_patch` (84% overlap).
- **Soft overlaps**: `Mnemo Archive` × `Notebook Memory` (56%), `Web Scout` × `Deep Research` (52%), `Web Scout` × `Browser Lens` (51%).
- Full support for per-tool switches, moving between the three orbits, cross-orbit drag, on-demand loading, smart slimming, apply and rollback.

In Mock mode, **Apply** atomically writes Gravity's own demo state file and creates a backup; it never touches your DSH profile. The state file lives under `--data-dir`.

### 2. DSH live starfield (verified against a real install)

Measured locally on **DSH Desktop 0.4.0-rc.1**, `desktop` profile. Gravity is installed as a local linked bundle through `plugin_manager install_bundle` and enabled.

**Install and enable**

This project is a DSH bundle (`dsh.bundle.patch` plus a Host entry). On **DSH Desktop**, the `desktop` profile is owned by the Electron app; running `dsh plugin --profile desktop add …` is rejected (observed: `profile "desktop" is managed exclusively by the Electron application`). The working options are:

- install a local directory from the DSH Desktop plugins page;
- or let an agent call `plugin_manager`'s `install_bundle` to install the project directory as a local `link:` bundle (how it is installed here);
- with a non-`desktop` CLI profile, use `dsh plugin --profile <name> add <package-or-path>`.

To install from GitHub, `git clone` and run `npm install` (`prepare` builds automatically); [Release v0.2.1](https://github.com/FYOLU/gravity-radar/releases/tag/v0.2.1) also provides `gravity-radar-0.2.1.tgz` with the same contents as the npm package. npm has not been published yet, so package-name installs will follow later. Once enabled, the Host half starts with DSH: the sidebar panel reads live state through DSH's own connection (`/api/gravity/*`) inside the DSH page; the optional loopback server still binds a random `127.0.0.1` port and writes the launch link to `~/.dsh/gravity/runtime.json`.

**Everyday use stays inside DSH**: after enabling, **Gravity** appears in the sidebar's global panel list (next to Plugins and Context insight) — click it to open the star map in the main panel. Typing the **`/gravity`** slash command (a client command) in any session switches to that panel too. 0.2.0 no longer opens a browser tab on first activation; set `autoOpen` to `true` in `cordis.patch.yml` only if you explicitly want the old standalone loopback page.

You can also open it from a terminal, without going through DSH:

```bash
node ./bin/gravity.mjs          # reads runtime.json, finds the running bridge and opens the browser
# once published on npm: npx gravity-radar
```

**What it actually reads (measured here)**

- 13 nodes with a context footprint, 74 visible tools, about `21.5k tokens` against a `1.0M` model window (`2.1%`).
- `64/74` tools are attributed to a bundle through first-party module mapping or source scanning; the rest go into a separate **DSH Core · unattributed** bucket. Apart from `tool:*` guidance, `System Prompt` and runtime context carry no owner field, so they land in that bucket.
- `dsh-ego-browser`'s 38 tools and ~`10.1k tokens` are attributed to its planet and listed read-only in the inspector.
- Live-mode degradation is visible in the UI: the `LIVE` badge, the `inferred attribution` pill, read-only rows instead of switches, a disabled `Make on-demand` button with the reason, and degradation notes at the top and bottom-left.

**The real write path, exercised end to end**

Staging `@deepseek-ai/dsh-experimental-ralph-bundle` as dormant in the live starfield → apply → undo:

| Stage | Result |
|---|---|
| Stage | `stagedCount = 1`, preview `−324 tokens`; profile and disk unchanged |
| Apply | `ChangeResult.application = "applied"`; hot-disabled via `pluginManager.setBundleEnabled`; footprint `21,498 → 21,174` |
| Backup | `~/.dsh/gravity/backups/<UTC timestamp>-apply/` contains `profile-package.json`, `profile-cordis.patch.yml`, `profile-pnpm-lock.yaml` and `backup-manifest.json` |
| Undo | reverses through `pluginManager`; `application = "applied"`, footprint back to `21,498`, bundle enabled again |

> Tip: when developing through a local `link:`, rebuilding `dist/host/index.js` requires re-enabling Gravity from the DSH plugins page (or calling `plugin_manager set_plugin include:gravity-radar enabled: true`) so the Host loads the new code before testing live switches. Otherwise HMR replaces Gravity during its own switch and surfaces `operation-error / HMR transactions cannot be nested`. Static packages installed from npm or a Release do not hit this dev-link case.

**Live-mode capability boundaries (reported honestly, no fake controls)**

| Capability | Mock | DSH 0.4.0-rc.1 live |
|---|---|---|
| Plugin inventory / version / enabled state | ✅ | ✅ `pluginManager.listBundles()`; categories inferred from name/description |
| Raw System Prompt / Tool Schema | ✅ built-in | ✅ `systemPrompt.assemble({})` reads the current global assembly; **no owner field**, so bundle attribution is inferred |
| Token estimate | ✅ same model as DSH | ✅ same fixed-density estimate; reads the current session's window when available, otherwise assumes 128k and says so |
| Soft overlap / keyword evidence | ✅ | ✅ derived from the live tool descriptions and parameter names |
| Hard conflict | ✅ same-name tools | ⚠️ the DSH registry itself forbids same-name tools in one scope; interceptors/guards cannot be enumerated and there is no generic cross-plugin incompatibility field. The live view never invents hard conflicts and only shows observable semantic links |
| Whole-plugin hot mount / unmount | ✅ | ✅ `pluginManager.setBundleEnabled()`, which may return `applied` / `restart-required` / `failed`; the UI reports the real result |
| Per-tool switches | ✅ | ❌ the public API provides no persistent per-tool enable/disable for third-party tools; the inspector is read-only |
| Plugin-level lazy loading | ✅ | ❌ the Loader has no plugin-level lazy field; only tool schemas carry a native `deferLoading: true` flag, shown as `deferred` but not toggleable |
| Backup / apply / rollback | ✅ demo state file | ✅ backs up profile files first, then lets DSH perform the locked atomic write; rollback uses the reverse management operation |

**Why a built-in Host?** An external Node process cannot see the running Prompt assembly or tool registry, and cannot safely reuse DSH's write lock and HMR. Live mode therefore has to be served by a Gravity Host plugin inside the running DSH process; the standalone CLI only handles Mock mode or opens an already-running live bridge.

## UI and interaction

| Area | Interaction |
|---|---|
| Top-left · context astrolabe | Hairline ring plus tabular numbers for injected / window / percentage; health dot and three-state label; mounted and hard-conflict counts; `DEMO` in Mock mode, `LIVE` plus the inferred-attribution note in live mode |
| Top-right · control pills | Search focus (`Ctrl K` / `⌘ K`); `Conflict arcs` / `Orbit labels` / `Pause orbits` toggles; a refresh button in live mode; `Smart slimming` shows the suggestion count |
| Center · starfield | Deep-space Canvas background (DPR-aware, dust and stars, pointer parallax); SVG planets with dynamic light, atmospheric rim, inclined Saturn rings (back/front layers), tool satellites and aggregated `+N` badges; three orbits: core, on-demand, dormant |
| Conflict arcs | Hard conflicts are thin solid coral arcs with percentage capsules (`84% overlap`); soft overlaps are warm amber dashed arcs with slow travelling light. Hovering/selecting slows or locks the related planets and flow; capsules open the gravity-link diagnosis |
| Bottom dock | `Starfield` / `List` switch; `All` / `Mounted` / `Dormant` / `With conflicts` filters; reset camera (or double-click empty space); a staging bar slides in above when changes are staged |
| Right inspector | Enlarged planet, version/category/orbit, composition bars (System Prompt / Tool Schemas / Rules), tool list with tokens, gravity-link diagnosis (evidence keywords, retained recommendation, dormant), raw schema summary, three-orbit actions at the bottom |
| List view | A starfield catalogue: sort by resident tokens (click a header to toggle direction); exact numbers and share, composition bars; select rows for batch rehearsals (core / on-demand / dormant) |
| Drag and hot-swap | Drag a planet across orbit boundaries to stage it; double-click toggles core ↔ dormant. Planets follow spring arcs, the star emits concentric gravity ripples, `+ / - tokens` bubbles appear, and the star's colour temperature eases with the footprint |
| Smart slimming | Up to 4 suggestions targeting hard conflicts, high soft overlap and heavy-prompt/low-tool-density plugins. Clicking only stages a preview and highlights the target planet; nothing is written |

**Shortcuts:** `Ctrl/Cmd + K` opens or closes search; `Esc` closes search, then the inspector.

**Motion and accessibility:** planets drift at roughly one revolution per 8–13 minutes; hovering or selecting eases them to a stop. `prefers-reduced-motion` disables continuous orbits, particle flow and the breathing pulse. Controls have visible focus and expose `aria-pressed` / `role="switch"` / `role="dialog"`.

## Screenshots

| Default panorama | Heavy planet inspector |
|---|---|
| ![Panorama](docs/screenshots/01-panorama.png) | ![Heavy planet drawer](docs/screenshots/02-heavy-planet.png) |

| Conflict focus (every percentage capsule is clickable) | Gravity-link diagnosis |
|---|---|
| ![Conflict filter](docs/screenshots/03-conflict-focus.png) | ![Gravity link drawer](docs/screenshots/03b-edge-drawer.png) |

| Smart slimming · sandbox preview | Applied toast (undoable) |
|---|---|
| ![Slimming preview](docs/screenshots/04-slim-staged.png) | ![Applied toast](docs/screenshots/06-applied-toast.png) |

| List view (sorted by exact tokens) | Cross-orbit drag rehearsal |
|---|---|
| ![List view](docs/screenshots/07-list-view.png) | ![Drag rehearsal](docs/screenshots/08-drag-staged.png) |

Live DSH mode and a real planet inspector:

| LIVE starfield | Real plugin inspector (read-only tools, on-demand disabled) |
|---|---|
| ![LIVE starfield](docs/screenshots/09-live-dsh.png) | ![LIVE inspector](docs/screenshots/09b-live-drawer.png) |

More screenshots live in [`docs/screenshots/`](docs/screenshots/); the implementation notes are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (currently Chinese).

## Security and change model

- **Loopback only**: HTTP/WS binds to `127.0.0.1`; non-loopback `Host` headers, cross-origin mutations and cross-origin WebSockets are rejected.
- **Short-lived session token**: each start generates a 256-bit random token that appears only in the `#t=…` fragment of the launch link (never in server logs). The frontend exchanges it via `POST /api/auth` for an `HttpOnly; SameSite=Strict` session cookie and immediately clears the fragment from the address bar. API calls and WebSocket upgrades require a valid session.
- **No external runtime dependencies**: Inter and JetBrains Mono are self-hosted in the package; there is no CDN, analytics or external font request.
- **Backup scope**: `profile/package.json`, `cordis.patch.yml`, `pnpm-lock.yaml`, plus home patches/manifests when present. Credential files such as `.env` and `.credentials.yaml` are **never copied**. Mock backs up `mock-state.json`.
- **Atomic writes**: Mock uses a temp file plus `rename`; live mode never hand-writes the profile but calls DSH's own `pluginManager` (with its file lock and HMR coordination). Gravity's backups are the audit and recovery trail; normal close/rollback go through the reverse management operation, never around DSH's write serialization.
- **Local data directory**: `~/.dsh/gravity/` holds `runtime.json`, `journal.json` and `backups/`; Mock adds `mock-state.json`. `runtime.json` contains the launch link and is written with mode `0600`.

## Architecture

```text
DSH Host (Gravity bundle · dist/host/index.js)
  ├─ DshAdapter ──┐
  │               ├─ GravityEngine ── token estimate / TF-IDF+Jaccard overlap / slimming suggestions
  └─ MockAdapter ─┘        │            sandbox staging / backups and journal / apply and rollback
                           ▼
                127.0.0.1 HTTP + WebSocket (token → HttpOnly cookie, Origin checks)
                           ▼
        React + TypeScript + Vite + Tailwind frontend
        Canvas deep space (DPR-aware) + SVG orrery + frosted-glass HUD
```

- `src-core/`: UI-agnostic data model, the `PluginAdapter` contract, `MockAdapter`, `DshAdapter`, the conflict engine, slimming suggestions and `GravityEngine`.
- `src-server/`: local HTTP/WS server, auth, static assets and CLI.
- `src-host/`: the DSH Host plugin entry (`apply(ctx, config)`), embedded server startup and HMR context isolation; `embedded-api.ts` provides the `/api/gravity/*` exact fetch routes for the sidebar panel.
- `src-client/`: the DSH Client plugin entry (`window.__ModuleLoader__.load` factory) — registers the Gravity entry in `sidebar.panellist` and the star map in `main`; a Shadow DOM island isolates the styles and reuses the same React frontend.
- `src/`: frontend (`Orrery.tsx` physics and SVG starfield, `PlanetGlyph.tsx` body rendering, `DeepSpaceCanvas.tsx`, `InspectorDrawer.tsx`, `ListView.tsx`, `CommandPalette.tsx`, `TopPill.tsx`, and others).
- `tests/`: 30 Vitest cases covering the core engine, local-service auth/WS, the `DshAdapter` contract and the `/api/gravity` panel routes.

The `PluginAdapter` contract:

```ts
interface PluginAdapter {
  readonly kind: 'mock' | 'dsh'
  capabilities(): AdapterCapabilities   // lazyLoad / toolToggle / hardConflict / exactAttribution / writesProfile …
  snapshot(): Promise<AdapterSnapshot>  // plugins, tokens, raw assembly (optional), capabilities and degradation notes
  apply(operations: StageOperation[], context: { backupDir?: string }): Promise<ApplyResult>
  rollback(previous: StageOperation[], context: { backupDir?: string }): Promise<ApplyResult>
}
```

Staging, diffs, totals, conflicts and suggestions all live in `GravityEngine`; adapters only collect state and execute confirmed operations. The frontend is driven entirely by `AdapterCapabilities`, so live mode never fabricates a capability the underlying API does not have.

## Token and overlap methodology

- **Estimator**: the same fixed-density model as DSH's `dsh-token-meter` — roughly `4 characters / token` plus structural overhead. DSH 0.4.0-rc.1 has no model-matched tokenizer vocabulary, so every number in the UI carries a `~` and is not claimed to be billing-accurate.
- **Footprint**: the star's waterline counts only the **static context prefix** plugins can influence (System Prompt / Tool Schemas / Rules), never chat history. Live mode uses the observed `contextWindow` as the denominator when available, otherwise assumes 128k and says so.
- **On-demand stub**: in Mock, an on-demand plugin keeps only a light stub (name + one-line description + tool names), which is why moving it to on-demand frees nearly all of its full footprint. Live mode does not offer this capability.
- **Soft overlap**: plugin-level weighted term frequency, TF-IDF cosine (0.8) and top-term Jaccard (0.2), calibrated to a 0–100 "overlap". Weights come from enabled tool names/descriptions/parameter names and curated trigger words. Only core-orbit plugins compete; dormant/on-demand plugins do not. Overlap is an investigation hint, not a verdict on a plugin's value.
- **Hard conflict**: triggered by a same-name enabled tool, a duplicated interceptor command or an explicit incompatibility declaration. Mock can construct these fully; the live DSH registry prevents same-name tools from coexisting, so live mode never invents hard conflicts.

## Tests and QA

```bash
npm test                    # 30 Vitest cases: engine, conflicts, suggestions, HTTP/WS auth and state flow, DshAdapter, /api/gravity panel routes
npm run build               # Vite frontend + esbuild client bundle + CLI/Host bundles
npm run pack:check          # npm pack --dry-run, inspect the published file list
node scripts/qa-final.mjs   # requires a running Mock server (--no-open --port 17890 --data-dir .gravity-dev --reset-mock)
node scripts/qa-live.mjs    # requires an installed, enabled Gravity DSH plugin; reads the live bridge and screenshots
node scripts/qa-live-flow.mjs  # live inspector / read-only tools / sandbox rehearsal (does not apply); discards staging on exit
node scripts/qa-live-apply.mjs # real hot-swap + rollback regression; switches only the ralph bundle and restores it
```

Headless QA uses the local Chrome (`GRAVITY_CHROME_PATH` overrides it) and writes screenshots to `docs/screenshots/`. Covered scenarios: default panorama, heavy-planet inspector, conflict filter and all four capsules, gravity-link drawer, single-tool rehearsal, smart-slimming sandbox, applied toast and undo, list baseline/batch selection, cross-orbit drag, live LIVE starfield and live inspector. Console errors: 0; no page scrollbars.

## Known limitations

- Live tool/prompt attribution relies on source scanning and naming maps, so it is not guaranteed to be 100% complete. Unattributed content goes into `DSH Core` rather than being passed off as some plugin's footprint. When bundles share one implementation package, the first match wins.
- DSH 0.4.0-rc.1 has no persistent per-tool switch and no plugin-level lazy loading; both are disabled in live mode with the reason shown. `deferLoading` is displayed only as a native tool-schema flag.
- Live hard conflicts are presented conservatively; interceptor commands and guards cannot be enumerated through the public API.
- After a first install or a bundle switch, DSH's `pluginManager` may return `restart-required`: the change is saved but not active in the running process. The UI labels it "takes effect after restart" and never claims a hot apply.
- The live cold-start source scan reads local plugin package files; very large installations take a little longer. It writes and uploads nothing.
- With local `link:` development, re-enable Gravity after rebuilding the Host to load the new module (see the tip above).

## Publishing and the DSH plugin marketplace

**Verified locally**: Gravity is installed as a bundle in the current `desktop` profile and enabled; the live starfield and the stage → apply → undo path have been exercised, and the profile was restored. The full Mock flow, unit/integration tests and headless screenshot QA all pass.

**Published on GitHub**: the source and full screenshot history are at [github.com/FYOLU/gravity-radar](https://github.com/FYOLU/gravity-radar), with the `dsh-plugin` topic; [Release v0.2.1](https://github.com/FYOLU/gravity-radar/releases/tag/v0.2.1) carries `gravity-radar-0.2.1.tgz` (SHA-256 in the Release notes).

**Store materials ready**:

- Installable bundle package: `gravity-radar@0.2.1` (`dsh.bundle.patch`, the `dsh.client` Client entry, `engines.dsh: ">=0.3.0-rc.1"`, bilingual locale title/description, detail docs, original SVG icon and a 640×300 preview).
- Community marketplace entry for `awesome-dsh-plugin`: [`marketplace/entry.yml`](marketplace/entry.yml) (real owner/repo) and template [`marketplace/entry.template.yml`](marketplace/entry.template.yml); submission steps in [`marketplace/README.md`](marketplace/README.md).
- Storefront screenshot list: [`screenshots.json`](screenshots.json); storefront card PNG: [`assets/icon-180.png`](assets/icon-180.png).

**Listed in the DSH plugin marketplace**: `awesome-dsh-plugin`'s entry `data/plugins/FYOLU__gravity-radar.yml` was added by [PR #23981](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23981) and merged on 2026-12-21. **The v0.2.1 entry update is [PR #27466](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27466)** — it points `tarball` at v0.2.1 and names the supported DSH range (>= 0.3.0-rc.1) in the description. The earlier v0.2.0 entry update was [PR #26525](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/26525). **npm is still unpublished** (`npm whoami` returns `ENEEDAUTH`; no npm login).

The official `plugin_market` has no index source configured right now; the community `dshmarket` reads the same listing. To use the official discovery page, add `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json` under **Plugins → Discover → Index sources**.

## License

MIT. The icon, orrery rendering and all source code are original to this project; Inter and JetBrains Mono are self-hosted through `@fontsource-variable` under the SIL Open Font License; icons come from `@phosphor-icons/react` (MIT).
