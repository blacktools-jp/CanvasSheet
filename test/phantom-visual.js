import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 2 });
await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));
// Scroll to the bottom to see the phantom row
await page.evaluate(() => {
  const sheet = window.sheet;
  sheet.scroller.scrollTop = sheet.scroller.scrollHeight;
});
await new Promise(r => setTimeout(r, 400));
// Force max scroll
await page.evaluate(() => {
  const sheet = window.sheet;
  sheet.scroller.scrollTop = 999999;
});
await new Promise(r => setTimeout(r, 300));
await page.screenshot({ path: 'test/phantom-bottom.png' });
await browser.close();
console.log('done');
