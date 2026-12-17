import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const runtime = JSON.parse(fs.readFileSync(path.join(root, '.gravity-dev', 'runtime.json'), 'utf8'));
const outDir = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const name = process.argv[2] || 'qa-default';
const fresh = process.argv.includes('--fresh');

const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`PAGEERROR: ${error.message}`));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE: ${msg.text()}`); });
await page.goto(runtime.launchUrl, { waitUntil: 'networkidle' });
await page.waitForSelector('.orrery-svg', { timeout: 15000 });
await page.waitForTimeout(1800);
if (fresh) await page.screenshot({ path: path.join(outDir, `${name}.png`) });
else await page.screenshot({ path: path.join(outDir, `${name}.png`) });
console.log(JSON.stringify({ url: page.url(), title: await page.title(), errors, planets: await page.locator('.orrery-svg [data-planet-id]').count(), bodyScroll: await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, sh: document.documentElement.scrollHeight, ih: window.innerHeight })) }, null, 2));
await browser.close();
