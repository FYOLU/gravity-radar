import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const browser = await chromium.launch({ headless: true, executablePath: process.env.GRAVITY_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });

// 1) Raster listing tile for the community market (optional icon field needs PNG/JPG/WebP).
const iconSvg = fs.readFileSync(path.join(root, 'assets', 'icon.svg'), 'utf8');
const iconPage = await browser.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 1 });
await iconPage.setContent(`<html><body style="margin:0;background:transparent">${iconSvg.replace(/width="256" height="256"/, 'width="180" height="180"')}</body></html>`);
await iconPage.screenshot({ path: path.join(root, 'assets', 'icon-180.png'), omitBackground: true });
await iconPage.close();

// 2) Local QA render of the DSH detail preview.
const preview = fs.readFileSync(path.join(root, 'docs', 'preview.svg'), 'utf8');
const previewPage = await browser.newPage({ viewport: { width: 640, height: 300 }, deviceScaleFactor: 1 });
await previewPage.setContent(`<html><body style="margin:0;background:#04060a">${preview}</body></html>`);
await previewPage.screenshot({ path: path.join(root, 'docs', 'screenshots', '_preview-check.png') });
await previewPage.close();
await browser.close();
console.log('rendered assets/icon-180.png and docs/screenshots/_preview-check.png');
