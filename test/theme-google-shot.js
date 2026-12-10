import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });
await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));
await page.select('#theme', 'google');
await new Promise(r => setTimeout(r, 400));
// Click a cell so a selection is visible
await page.mouse.click(400, 250);
await new Promise(r => setTimeout(r, 200));
await page.screenshot({ path: 'test/theme-google.png' });
await browser.close();
console.log('done');
