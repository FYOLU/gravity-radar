import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const runtime = JSON.parse(fs.readFileSync(path.join(root, '.gravity-dev', 'runtime.json'), 'utf8'));
const outDir = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`PAGEERROR: ${error.message}`));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE: ${msg.text()}`); });
const log = (...args) => console.log(...args);
const shot = async (name) => { await page.screenshot({ path: path.join(outDir, `${name}.png`) }); log('SHOT', name); };
const state = async () => page.evaluate(async () => { const r = await fetch('/api/state'); return (await r.json()).state; });
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(runtime.launchUrl, { waitUntil: 'networkidle' });
await page.waitForSelector('.orrery-svg', { timeout: 15000 });
await wait(1700);
await shot('01-panorama');
log('initial totals', (await state()).totals);

// Command palette + heavy planet drawer
await page.locator('.search-trigger').click();
await page.waitForSelector('.palette');
await page.locator('.palette-input').fill('File Atlas');
await wait(350);
await shot('05-command-palette');
log('palette results', await page.locator('.palette-item').count());
await page.locator('.palette-input').press('Enter');
await wait(1300);
await page.waitForSelector('.inspector-drawer');
log('drawer title', await page.locator('.hero-title-row h2').first().textContent());
log('drawer box', await page.locator('.inspector-drawer').boundingBox());
await shot('02-heavy-planet');

// Tool switch staging + discard (inside the drawer)
const before = await state();
await page.locator('.tool-row .switch').first().click();
await wait(500);
const afterTool = await state();
log('tool toggle staged', afterTool.stagedCount, afterTool.staged[0]?.toolChanges);
await wait(250);
await shot('02b-tool-toggle-staged');
await page.locator('.btn-quiet').click();
await wait(700);
log('after discard stagedCount', (await state()).stagedCount);

// Close drawer, focus conflicts filter
await page.keyboard.press('Escape');
await wait(450);
await page.locator('.filter-pill', { hasText: '有冲突' }).click();
await wait(1300);
await shot('03-conflict-focus');
log('conflict filter visible planets', await page.locator('.orrery-svg [data-planet-id]').count());

// Conflict view shows clickable percentage capsules above every arc.
const edgeLabels = page.locator('.edge-label');
log('edge labels', await edgeLabels.count(), await edgeLabels.allTextContents());
let opened = false;
if (await edgeLabels.count()) {
  const labelHit = await edgeLabels.first().locator('rect').first().boundingBox();
  if (labelHit) await page.mouse.click(labelHit.x + labelHit.width / 2, labelHit.y + labelHit.height / 2);
  await wait(700);
  opened = (await page.locator('.edge-heading').count()) > 0;
}
log('drawer heading after arc label click', opened);
if (opened) {
  log('edge drawer heading', await page.locator('.edge-heading').innerText(), '| suggestion:', await page.locator('.suggestion-title').innerText().catch(() => ''));
  await shot('03b-edge-drawer');
}
await page.keyboard.press('Escape');
await wait(450);

// Back to all, slim plan
await page.locator('.filter-pill', { hasText: '全部' }).click();
await wait(400);
await page.locator('.slim-trigger').click();
await wait(1200);
log('slim staging bar:', await page.locator('.staging-bar').innerText());
const staged = await state();
log('staged count', staged.stagedCount, 'delta', staged.totals.stagedDelta, 'pct', staged.totals.stagedDeltaPct);
await shot('04-slim-staged');

// List view with staged changes
await page.locator('.view-tab', { hasText: '列表' }).click();
await wait(650);
await shot('07-list-view');
log('list rows', await page.locator('.planet-row').count());
// Select two rows to show batch bar
await page.locator('.planet-row .check-btn').nth(0).click();
await page.locator('.planet-row .check-btn').nth(2).click();
await wait(250);
await shot('07b-list-batch');
await page.locator('.batch-clear').click();
await page.locator('.view-tab', { hasText: '星图' }).click();
await wait(600);

// Apply and verify undo
const baseline = await state();
await page.locator('.btn-apply').click();
await wait(1100);
const afterApply = await state();
log('applied', { staged: afterApply.stagedCount, tokens: afterApply.totals.injectedTokens, base: afterApply.totals.baseInjectedTokens, lastChange: afterApply.lastChange?.application, backup: afterApply.lastChange?.backupDir });
log('toast', await page.locator('.toast').last().innerText());
await shot('06-applied-toast');
await page.locator('.toast-action').first().click();
await wait(1000);
const afterUndo = await state();
log('after undo', { tokens: afterUndo.totals.injectedTokens, baseline: baseline.totals.baseInjectedTokens, lastChange: afterUndo.lastChange?.application ?? null, toast: await page.locator('.toast').last().innerText().catch(() => '') });
await wait(200);

// Drag test: drag the Web Scout planet outward into the dormant belt.
await page.keyboard.press('Escape');
await wait(250);
const dragInfo = await page.evaluate(() => {
  const g = document.querySelector('.orrery-svg [data-planet-id="web-scout"]');
  const c = g?.querySelector('circle');
  const r = c?.getBoundingClientRect();
  const svg = document.querySelector('.orrery-svg');
  return { r: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null, vw: window.innerWidth, vh: window.innerHeight };
});
log('drag start bbox', dragInfo);
if (dragInfo.r) {
  const sx = dragInfo.r.x + dragInfo.r.w / 2;
  const sy = dragInfo.r.y + dragInfo.r.h / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 40, sy + 20, { steps: 4 });
  await page.mouse.move(1100, 620, { steps: 12 });
  await wait(180);
  await shot('08-drag-in-flight');
  await page.mouse.up();
  await wait(700);
  const afterDrag = await state();
  log('after drag staged', afterDrag.staged.map((s) => ({ id: s.pluginId, from: s.fromMode, to: s.toMode, delta: s.deltaTokens })));
  if (afterDrag.stagedCount > 0) await shot('08b-drag-staged');
  if (afterDrag.stagedCount > 0) { await page.locator('.btn-quiet').click(); await wait(300); }
}

log('ERRORS', errors);
await browser.close();
