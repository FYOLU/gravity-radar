import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const runtimePath = path.join(home, 'gravity', 'runtime.json');
const runtime = JSON.parse(fs.readFileSync(runtimePath, 'utf8'));
const out = path.join(process.cwd(), 'docs', 'screenshots', process.argv[2] || '_live.png');
const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`CONSOLE ${m.text()}`); });
await page.goto(runtime.launchUrl, { waitUntil: 'networkidle' });
await page.waitForTimeout(2600);
const ok = await page.locator('.top-pill').count();
if (ok) {
  const state = await page.evaluate(async () => (await (await fetch('/api/state')).json()).state);
  console.log(JSON.stringify({ adapter: state.info, totals: state.totals, plugins: state.plugins.length, tools: state.plugins.reduce((n, p) => n + p.tools.length, 0), conflicts: state.conflicts.length, pluginList: state.plugins.map((p) => ({ name: p.name, id: p.id, tokens: p.injectedTokens, total: p.totalTokens, tools: p.tools.length, mode: p.mode, attribution: p.attribution })), notes: state.info.notes }, null, 2));
  await page.screenshot({ path: out });
}
console.log('HUD', ok, 'ERRORS', errors.slice(0, 12));
await browser.close();
