import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const runtime = JSON.parse(fs.readFileSync(path.join(home, 'gravity', 'runtime.json'), 'utf8'));
const outDir = path.join(process.cwd(), 'docs', 'screenshots');
const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`CONSOLE ${m.text()}`); });
const state = async () => page.evaluate(async () => (await (await fetch('/api/state')).json()).state);
await page.goto(runtime.launchUrl, { waitUntil: 'networkidle' });
await page.waitForSelector('.orrery-svg');
await page.waitForTimeout(1500);
console.log('state.adapter', (await state()).info.kind, 'total', (await state()).totals.injectedTokens);

// Search & open the heaviest real planet.
await page.locator('.search-trigger').click();
await page.locator('.palette-input').fill('ego-browser');
await page.waitForTimeout(350);
console.log('palette results', await page.locator('.palette-item').allTextContents().then((rows) => rows.map((row) => row.replace(/\s+/g, ' ').slice(0, 90))));
await page.locator('.palette-input').press('Enter');
await page.waitForTimeout(1500);
await page.waitForSelector('.inspector-drawer');
console.log('drawer title', await page.locator('.hero-title-row h2').first().innerText(), '| switches', await page.locator('.inspector-drawer .switch').count(), '| readonly labels', await page.locator('.tool-readonly').count());
console.log('ondemand disabled', await page.locator('.drawer-footer .mode-btn').nth(1).isDisabled(), '| footer note', await page.locator('.footer-note').innerText());
console.log('first tools', await page.locator('.tool-name').allTextContents().then((rows) => rows.slice(0, 6)));
await page.screenshot({ path: path.join(outDir, '_live-drawer.png') });

// Stage the live slimming plan, inspect, then discard without touching the profile.
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.locator('.slim-trigger').click();
await page.waitForTimeout(1100);
const staged = await state();
console.log('live staged', staged.staged.map((s) => ({ name: s.pluginName, id: s.pluginId, from: s.fromMode, to: s.toMode, delta: s.deltaTokens })), 'delta', staged.totals.stagedDelta);
console.log('live staging bar', (await page.locator('.staging-bar').innerText()).replace(/\n+/g, ' | '));
await page.screenshot({ path: path.join(outDir, '_live-staged.png') });
await page.locator('.btn-quiet').click();
await page.waitForTimeout(500);
const after = await state();
console.log('after discard', { stagedCount: after.stagedCount, tokens: after.totals.injectedTokens, base: after.totals.baseInjectedTokens, journal: after.lastChange });
console.log('ERRORS', errors);
await browser.close();
