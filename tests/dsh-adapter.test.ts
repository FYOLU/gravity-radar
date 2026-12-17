import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DshAdapter } from '../src-core/adapters/dsh';

let dir = '';
let profileDir = '';
let backupDir = '';
let calls: Array<[string, boolean]>;
let exitCalls = 0;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravity-dsh-'));
  profileDir = path.join(dir, 'profile');
  backupDir = path.join(dir, 'backup');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'package.json'), '{"name":"test-profile"}\n', 'utf8');
  fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '- insert: []\n', 'utf8');
  fs.writeFileSync(path.join(profileDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n', 'utf8');
  // A real third-party package for the source-scan ownership fallback.
  const pkgDir = path.join(profileDir, 'node_modules', 'third-party-memory');
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'third-party-memory', version: '1.2.3', main: 'index.js' }), 'utf8');
  fs.writeFileSync(path.join(pkgDir, 'index.js'), "export const definition = { name: 'memory_search', description: 'Search memory' };\n", 'utf8');
  calls = [];
  exitCalls = 0;
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function makeCtx() {
  let thirdPartyEnabled = true;
  const bundles = [
    {
      name: '@deepseek-ai/dsh-tool-bash', version: '1.0.0', installed: true, enabled: true, official: true,
      rows: [{ rowId: 'tool-bash', moduleName: '@deepseek-ai/dsh-tool-bash' }],
    },
    {
      name: 'third-party-memory', version: '1.2.3', installed: true, enabled: true, official: false, availability: 'profile',
      description: 'Long-term memory', meta: { title: { en: 'Memory Star', zh: '记忆星' }, description: { zh: '长期记忆' } },
      rows: [{ rowId: 'memory', moduleName: 'third-party-memory' }],
    },
    {
      name: 'failing-bundle', version: '0.1.0', installed: true, enabled: true, official: false, availability: 'profile',
      rows: [{ rowId: 'failing', moduleName: 'failing-bundle' }],
    },
    {
      name: 'restart-bundle', version: '0.1.0', installed: true, enabled: true, official: false, availability: 'profile',
      rows: [{ rowId: 'restart', moduleName: 'restart-bundle' }],
    },
    { name: 'gravity-radar', version: '0.1.0', installed: true, enabled: true, official: false, rows: [] },
  ];
  const assembly = {
    sections: [
      { name: 'tool:bash', text: 'Use bash to run one bounded shell command at a time.' },
      { name: 'tool:memory_search', text: 'Search durable memories before answering personal questions.' },
      { name: 'deployment:persona', text: 'You are a precise workspace assistant.' },
    ],
    contexts: [{ name: 'working-directory', text: 'Workspace: D:\\work\\example' }],
    tools: [
      { name: 'bash', description: 'Execute a shell command.', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
      { name: 'memory_search', description: 'Search long-term memory by query.', parameters: { type: 'object', properties: { query: { type: 'string' } } } },
      { name: 'unowned_tool', description: 'A tool whose owner cannot be inferred.', parameters: { type: 'object', properties: {} }, deferLoading: true },
    ],
  };
  const manager = {
    listBundles: async () => bundles.map((bundle) => ({ ...bundle, enabled: bundle.name === 'third-party-memory' ? thirdPartyEnabled : bundle.enabled })),
    listPlugins: async () => [],
    setBundleEnabled: async (name: string, enabled: boolean) => {
      calls.push([name, enabled]);
      if (name === 'failing-bundle') return { application: 'failed', changed: false, error: { code: 'operation-error', diagnostic: 'boom from DSH' }, stage: 'enable', target: name };
      if (name === 'restart-bundle') return { application: 'restart-required', changed: true, restartReason: 'no-hmr', stage: 'enable', target: name, enabled };
      if (name === 'third-party-memory') thirdPartyEnabled = enabled;
      return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
    },
  };
  const hmr = {
    executing: { exit: <T>(fn: () => T): T => { exitCalls += 1; return fn(); } },
  };
  const ctx = {
    get(name: string) {
      if (name === 'pluginManager') return manager;
      if (name === 'systemPrompt') return { assemble: async () => assembly };
      if (name === 'hmr') return hmr;
      if (name === 'tokenMeter' || name === 'agents' || name === 'llm') return undefined;
      return undefined;
    },
  };
  return { ctx, manager };
}

describe('DshAdapter', () => {
  it('reads live assembly, infers tool ownership, localizes titles and keeps an explicit core bucket', async () => {
    const { ctx } = makeCtx();
    const adapter = new DshAdapter({ ctx, profileDir, installDir: profileDir, homeDir: dir, contextWindow: 128_000, dshVersion: '0.3.0-rc.3' });
    const snapshot = await adapter.snapshot();
    expect(snapshot.contextWindow).toBe(128_000);
    expect(snapshot.info.kind).toBe('dsh');
    expect(snapshot.info.degraded).toBe(true);
    expect(snapshot.info.capabilities).toMatchObject({ lazyLoad: false, toolToggle: false, exactAttribution: false, writesProfile: true });
    expect(snapshot.rawTools).toHaveLength(3);
    expect(snapshot.rawTools?.[2].deferLoading).toBe(true);
    expect(snapshot.rawPrompt).toContain('deployment:persona');
    expect(snapshot.plugins.some((plugin) => plugin.id === 'bundle:gravity-radar')).toBe(false);
    expect(snapshot.plugins.some((plugin) => plugin.id === 'bundle:failing-bundle')).toBe(false);

    const bash = snapshot.plugins.find((plugin) => plugin.packageName === '@deepseek-ai/dsh-tool-bash')!;
    expect(bash.name).toBe('Bash');
    expect(bash.tools.map((tool) => tool.name)).toEqual(['bash']);
    expect(bash.rules[0]).toContain('Use bash');
    expect(bash.mode).toBe('core');
    expect(bash.tokenParts.tools).toBeGreaterThan(0);
    expect(bash.tokenParts.rules).toBeGreaterThan(0);
    expect(bash.attribution).toBe('inferred');

    const memory = snapshot.plugins.find((plugin) => plugin.packageName === 'third-party-memory')!;
    expect(memory.name).toBe('记忆星');
    expect(memory.version).toBe('1.2.3');
    expect(memory.tools.map((tool) => tool.name)).toEqual(['memory_search']);
    expect(memory.rules[0]).toContain('Search durable memories');
    expect(memory.description).toBe('长期记忆');

    const core = snapshot.plugins.find((plugin) => plugin.id === 'core:unattributed')!;
    expect(core.tools.map((tool) => tool.name)).toEqual(['unowned_tool']);
    expect(core.tools[0].deferred).toBe(true);
    expect(core.systemPrompt).toContain('precise workspace assistant');
    expect(core.rules.join(' ')).toContain('Workspace: D:\\work\\example');
    expect(core.attribution).toBe('inferred');

    const notes = snapshot.info.notes.join('\n');
    expect(notes).toContain('2/3');
    expect(notes).toContain('按需加载');
    expect(snapshot.plugins.reduce((sum, plugin) => sum + plugin.injectedTokens, 0)).toBeGreaterThan(0);
  });

  it('applies only mode changes through pluginManager outside the inherited HMR context and backs up profile files first', async () => {
    const { ctx } = makeCtx();
    const adapter = new DshAdapter({ ctx, profileDir, installDir: profileDir, homeDir: dir, contextWindow: 128_000 });
    const result = await adapter.apply([{ pluginId: 'bundle:third-party-memory', mode: 'dormant' }], { backupDir });
    expect(result.application).toBe('applied');
    expect(result.operations[0]).toMatchObject({ pluginId: 'bundle:third-party-memory', ok: true, application: 'applied' });
    expect(calls).toEqual([['third-party-memory', false]]);
    expect(exitCalls).toBe(1);
    expect(fs.existsSync(path.join(backupDir, 'profile-package.json'))).toBe(true);
    expect(fs.existsSync(path.join(backupDir, 'profile-cordis.patch.yml'))).toBe(true);
    expect(fs.existsSync(path.join(backupDir, 'profile-pnpm-lock.yaml'))).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'backup-manifest.json'), 'utf8'));
    expect(manifest.kind).toBe('dsh-profile');
    expect(manifest.note).toContain('凭据文件不在备份范围内');
    const snapshot = await adapter.snapshot();
    expect(snapshot.plugins.find((plugin) => plugin.packageName === 'third-party-memory')?.mode).toBe('dormant');
  });

  it('refuses unsupported lazy/tool operations and preserves the manager diagnostic', async () => {
    const { ctx } = makeCtx();
    const adapter = new DshAdapter({ ctx, profileDir, installDir: profileDir, homeDir: dir, contextWindow: 128_000 });
    const ondemand = await adapter.apply([{ pluginId: 'bundle:third-party-memory', mode: 'ondemand' }], { backupDir: path.join(dir, 'b1') });
    expect(ondemand.application).toBe('failed');
    expect(ondemand.operations[0].detail).toContain('按需加载');
    const toolOp = await adapter.apply([{ pluginId: 'bundle:third-party-memory', tools: { memory_search: false } }], { backupDir: path.join(dir, 'b2') });
    expect(toolOp.application).toBe('failed');
    expect(toolOp.operations[0].detail).toContain('不支持');
    const unknown = await adapter.apply([{ pluginId: 'bundle:missing', mode: 'dormant' }], { backupDir: path.join(dir, 'b3') });
    expect(unknown.application).toBe('failed');
    expect(unknown.operations[0].detail).toContain('找不到该 bundle');
    expect(calls).toHaveLength(0);
    const failed = await adapter.apply([{ pluginId: 'bundle:failing-bundle', mode: 'dormant' }], { backupDir: path.join(dir, 'b4') });
    expect(failed.application).toBe('failed');
    expect(failed.operations[0].detail).toBe('boom from DSH');
    expect(failed.summary).toContain('变更未生效');
    const restart = await adapter.apply([{ pluginId: 'bundle:restart-bundle', mode: 'dormant' }], { backupDir: path.join(dir, 'b4r') });
    expect(restart.application).toBe('restart-required');
    expect(restart.pendingRestart).toBe(1);
    expect(restart.operations[0]).toMatchObject({ ok: true, application: 'restart-required', detail: 'no-hmr' });
    expect(restart.summary).toContain('需要重启 DSH 后生效');
    const skipped = await adapter.apply([{ pluginId: 'bundle:third-party-memory', mode: 'core' }], { backupDir: path.join(dir, 'b5') });
    expect(skipped.application).toBe('applied');
    expect(skipped.operations[0].application).toBe('skipped');
    expect(calls).toEqual([['failing-bundle', false], ['restart-bundle', false]]);
  });

  it('rolls back by applying the inverse operations through the manager', async () => {
    const { ctx } = makeCtx();
    const adapter = new DshAdapter({ ctx, profileDir, installDir: profileDir, homeDir: dir, contextWindow: 128_000 });
    await adapter.apply([{ pluginId: 'bundle:third-party-memory', mode: 'dormant' }], { backupDir: path.join(dir, 'a') });
    const rollback = await adapter.rollback([{ pluginId: 'bundle:third-party-memory', mode: 'core' }], { backupDir: path.join(dir, 'r') });
    expect(rollback.application).toBe('applied');
    expect(calls).toEqual([['third-party-memory', false], ['third-party-memory', true]]);
    expect(exitCalls).toBe(2);
    expect(fs.existsSync(path.join(dir, 'r', 'backup-manifest.json'))).toBe(true);
  });

  it('reports a helpful failure when the pluginManager service is unavailable', async () => {
    const adapter = new DshAdapter({ ctx: { get: () => undefined }, profileDir, installDir: profileDir, homeDir: dir, contextWindow: 128_000 });
    await expect(adapter.snapshot()).rejects.toThrow('pluginManager 服务不可用');
    const result = await adapter.apply([{ pluginId: 'bundle:x', mode: 'dormant' }], { backupDir });
    expect(result.application).toBe('failed');
    expect(result.operations[0].detail).toBe('pluginManager-unavailable');
  });
});
