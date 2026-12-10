import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', defaultViewport: null });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));

// Default view
await page.screenshot({ path: 'test/01-default.png' });

// Click a cell
await page.mouse.click(400, 250);
await new Promise(r => setTimeout(r, 200));
await page.screenshot({ path: 'test/02-single-cell.png' });

// Drag range
await page.mouse.move(300, 300);
await page.mouse.down();
await page.mouse.move(700, 500, { steps: 10 });
await page.mouse.up();
await new Promise(r => setTimeout(r, 200));
await page.screenshot({ path: 'test/03-range.png' });

// Switch theme
await page.select('#theme', 'excel');
await new Promise(r => setTimeout(r, 300));
await page.screenshot({ path: 'test/04-excel-theme.png' });

// Sort: right-click column header and check menu
await page.mouse.click(500, 105, { button: 'right' });
await new Promise(r => setTimeout(r, 200));
await page.screenshot({ path: 'test/05-context-menu.png' });

await browser.close();
console.log('Screenshots saved.');
