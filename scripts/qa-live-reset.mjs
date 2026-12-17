import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const runtime = JSON.parse(fs.readFileSync(path.join(home, 'gravity', 'runtime.json'), 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage();
await page.goto(runtime.launchUrl, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.orrery-svg');
const result = await page.evaluate(async () => {
  const post = async (url, body) => (await (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })).json());
  const reset = await post('/api/stage/reset');
  const refreshed = await post('/api/refresh');
  const s = refreshed.state;
  return { stagedAfterReset: reset.state?.stagedCount, totals: s?.totals, ralph: s?.plugins.find((p) => p.id === 'bundle:@deepseek-ai/dsh-experimental-ralph-bundle') && { mode: s.plugins.find((p) => p.id === 'bundle:@deepseek-ai/dsh-experimental-ralph-bundle').mode, tokens: s.plugins.find((p) => p.id === 'bundle:@deepseek-ai/dsh-experimental-ralph-bundle').injectedTokens }, lastChange: s?.lastChange ?? null };
});
console.log(JSON.stringify(result, null, 2));
await browser.close();
