import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const runtime = JSON.parse(fs.readFileSync(path.join(home, 'gravity', 'runtime.json'), 'utf8'));
const target = process.argv[2] || 'bundle:@deepseek-ai/dsh-experimental-ralph-bundle';
const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(runtime.launchUrl, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.orrery-svg');
const result = await page.evaluate(async (target) => {
  const getState = async () => (await (await fetch('/api/state')).json()).state;
  const post = async (url, body) => (await (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })).json());
  const before = await getState();
  const targetBefore = before.plugins.find((p) => p.id === target);
  const staged = await post('/api/stage/mode', { pluginId: target, mode: 'dormant' });
  const apply = await post('/api/apply', {});
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const afterApply = await getState();
  const targetAfter = afterApply.plugins.find((p) => p.id === target);
  const rollback = await post('/api/rollback', {});
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const refreshed = await post('/api/refresh', {});
  const afterRollback = refreshed.state;
  const targetRollback = afterRollback.plugins.find((p) => p.id === target);
  return {
    target,
    before: { mode: targetBefore?.mode, tokens: before.totals.injectedTokens },
    stage: { ok: staged.ok, stagedCount: staged.state?.stagedCount, delta: staged.state?.totals.stagedDelta },
    apply: { ok: apply.ok, result: apply.result, lastChange: apply.state?.lastChange },
    afterApply: { mode: targetAfter?.mode, tokens: afterApply.totals.injectedTokens, lastChange: afterApply.lastChange?.application },
    rollback: { ok: rollback.ok, result: rollback.result },
    afterRollback: { mode: targetRollback?.mode, tokens: afterRollback.totals.injectedTokens, lastChange: afterRollback.lastChange ?? null },
  };
}, target);
console.log(JSON.stringify(result, null, 2));
await browser.close();
