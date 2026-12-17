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
const state = async () => page.evaluate(async () => (await (await fetch('/api/state')).json()).state);
const wait = (ms) => page.waitForTimeout(ms);
const assert = (condition, message) => { if (!condition) { errors.push(`ASSERT: ${message}`); log('ASSERT FAILED:', message); } };

await page.goto(runtime.launchUrl, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.orrery-svg', { timeout: 15000 });
await wait(1800);
const initial = await state();
assert(initial.stagedCount === 0 && initial.totals.injectedTokens === 9225, 'clean baseline expected');
await shot('01-panorama');
log('baseline', initial.totals);

// Baseline list view and batch selection.
await page.locator('.view-tab', { hasText: '列表' }).click();
await wait(650);
await shot('07-list-view');
await page.locator('.planet-row .check-btn').nth(0).click();
await page.locator('.planet-row .check-btn').nth(2).click();
await wait(300);
await shot('07b-list-batch');
assert((await page.locator('.batch-bar').count()) === 1, 'batch bar should appear');
await page.locator('.batch-clear').click();
await page.locator('.view-tab', { hasText: '星图' }).click();
await wait(650);

// Command palette + heavy planet inspector.
await page.locator('.search-trigger').click();
await page.waitForSelector('.palette');
await page.locator('.palette-input').fill('File Atlas');
await wait(350);
await shot('05-command-palette');
await page.locator('.palette-input').press('Enter');
await wait(1300);
await page.waitForSelector('.inspector-drawer');
assert((await page.locator('.hero-title-row h2').innerText()) === 'File Atlas', 'heavy planet drawer opens');
assert((await page.locator('.tool-row').count()) === 9, 'File Atlas exposes 9 tools');
await shot('02-heavy-planet');

// Tool switch enters staging only; then discard.
await page.locator('.tool-row .switch').first().click();
await wait(450);
let current = await state();
assert(current.stagedCount === 1 && current.staged[0].toolChanges.length === 1, 'tool switch staged');
await page.keyboard.press('Escape');
await wait(450);
await shot('02b-tool-toggle-staged');
await page.locator('.btn-quiet').click();
await wait(500);
assert((await state()).stagedCount === 0, 'discard clears staging');

// Conflict filter: all four gravity links carry clickable percentage capsules.
await page.locator('.filter-pill', { hasText: '有冲突' }).click();
await wait(1200);
assert((await page.locator('.orrery-svg [data-planet-id]').count()) === 7, 'conflict filter shows seven planets');
assert((await page.locator('.edge-label').count()) === 4, 'conflict view exposes four edge capsules');
await shot('03-conflict-focus');
const firstLabel = page.locator('.edge-label').first();
const hitBox = await firstLabel.locator('rect').first().boundingBox();
if (hitBox) await page.mouse.click(hitBox.x + hitBox.width / 2, hitBox.y + hitBox.height / 2);
await wait(750);
assert((await page.locator('.edge-heading').count()) === 1, 'clicking a hard-conflict capsule opens the gravity link inspector');
log('edge evidence:', (await page.locator('.evidence-row').allInnerTexts()).join(' | '));
await shot('03b-edge-drawer');
await page.keyboard.press('Escape');
await wait(450);

// Slim plan: stage everything, apply, show toast, undo.
await page.locator('.filter-pill', { hasText: '全部' }).click();
await wait(450);
await page.locator('.slim-trigger').click();
await wait(1100);
const slim = await state();
assert(slim.stagedCount === 4, 'slim plan stages four changes');
assert(slim.totals.stagedDelta === -3162, 'slim plan saves 3162 tokens');
log('slim staged', slim.staged.map((s) => `${s.pluginId}:${s.fromMode}->${s.toMode}`).join(', '));
await shot('04-slim-staged');
await page.locator('.btn-apply').click();
await wait(1100);
const applied = await state();
assert(applied.stagedCount === 0 && applied.totals.injectedTokens === 6063, 'apply commits the slim plan');
assert((await page.locator('.toast').count()) === 1, 'apply replaces older toasts with one result toast');
assert((await page.locator('.toast-action').count()) === 1, 'result toast offers undo');
const backupDir = applied.lastChange?.backupDir;
assert(Boolean(backupDir) && fs.existsSync(path.join(backupDir, 'mock-state.json')), 'timestamped backup exists');
await shot('06-applied-toast');
await page.locator('.toast-action').click();
await wait(1200);
const undone = await state();
assert(undone.totals.injectedTokens === 9225 && undone.lastChange === null, 'undo restores the baseline');
log('backup', backupDir);
await page.locator('.toast-close').click().catch(() => {});
await wait(900);

// Drag a planet across the outer boundary: arcs and labels update during the drag.
const dragStart = await page.evaluate(() => {
  const probe = document.querySelector('.orrery-svg [data-planet-id="web-scout"] > circle');
  const r = probe?.getBoundingClientRect();
  return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
});
assert(Boolean(dragStart), 'web-scout hit target found');
let dragDelta = null;
if (dragStart) {
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x + 36, dragStart.y + 16, { steps: 4 });
  await page.mouse.move(1080, 615, { steps: 14 });
  await wait(180);
  await page.mouse.up();
  await wait(520);
  const afterDrag = await state();
  const change = afterDrag.staged.find((s) => s.pluginId === 'web-scout');
  dragDelta = change?.deltaTokens ?? null;
  assert(change?.fromMode === 'core' && change?.toMode === 'dormant', 'drag stages the dormant orbit');
  await shot('08-drag-staged');
  await page.locator('.btn-quiet').click();
  await wait(300);
}

log('FINAL', JSON.stringify({ errors, dragDelta, finalStaged: (await state()).stagedCount }));
await browser.close();
if (errors.length) process.exit(1);
